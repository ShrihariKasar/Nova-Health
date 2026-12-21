from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from . import service
from .models import Machine, Study
from .permissions import IsRadiologyAdminOrReadOnly, IsRadiologyStaff, role
from core.http_files import content_disposition


def _run(fn):
    try:
        return fn()
    except (Study.DoesNotExist, Machine.DoesNotExist):
        raise NotFound('Not found.')
    except PermissionError as e:
        raise PermissionDenied(str(e))
    except LookupError as e:
        raise NotFound(str(e) or 'Not found.')
    except ValueError as e:
        raise ValidationError({'detail': str(e)})


class StateView(APIView):
    """The whole Radiology Admin picture: modalities, catalogue, machines, alerts, staff, settings."""
    permission_classes = [IsRadiologyStaff]

    def get(self, request):
        return Response({**service.state(), 'myRole': role(request.user), 'me': str(request.user.id)})


class StudiesView(APIView):
    permission_classes = [IsRadiologyAdminOrReadOnly]

    def post(self, request):
        s = _run(lambda: service.save_study(request.user, request.data))
        return Response({'id': str(s.id)}, status=status.HTTP_201_CREATED)


class StudyDetailView(APIView):
    permission_classes = [IsRadiologyAdminOrReadOnly]

    def put(self, request, pk):
        s = _run(lambda: service.save_study(request.user, request.data, pk))
        return Response({'id': str(s.id)})


class MachinesView(APIView):
    permission_classes = [IsRadiologyAdminOrReadOnly]

    def post(self, request):
        m = _run(lambda: service.save_machine(request.user, request.data))
        return Response({'id': str(m.id)}, status=status.HTTP_201_CREATED)


class MachineDetailView(APIView):
    permission_classes = [IsRadiologyAdminOrReadOnly]

    def put(self, request, pk):
        m = _run(lambda: service.save_machine(request.user, request.data, pk))
        return Response({'id': str(m.id)})


class SettingsView(APIView):
    permission_classes = [IsRadiologyAdminOrReadOnly]

    def put(self, request):
        _run(lambda: service.save_settings(request.user, request.data))
        return Response({'ok': True})


class HistoryView(APIView):
    permission_classes = [IsRadiologyStaff]

    def get(self, request):
        return Response(service.history())


# ---------------------------------------------------------------- phase 2: orders, scheduling, billing

from apps.accounts.permissions import IsHospitalStaff  # noqa: E402
from . import orders  # noqa: E402
from .models import RadiologyOrder  # noqa: E402


def _order_run(fn):
    try:
        return _run(fn)
    except RadiologyOrder.DoesNotExist:
        raise NotFound('Order not found.')


class CatalogueView(APIView):
    """Studies a clinician can order (any hospital staff)."""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        return Response(orders.catalogue())


class VisitOrdersView(APIView):
    """GET a visit's imaging orders; POST {studies, priority, indication}: the OPD doctor orders (retry-safe)."""
    permission_classes = [IsHospitalStaff]

    def get(self, request, visit_id):
        return Response(orders.visit_orders(visit_id))

    def post(self, request, visit_id):
        from apps.opd.models import OpdVisit
        d = request.data
        try:
            made = _order_run(lambda: orders.order_from_visit(request.user, visit_id, d.get('studies') or [], d.get('priority'), d.get('indication', '')))
        except OpdVisit.DoesNotExist:
            raise NotFound('Visit not found.')
        return Response([{'id': str(o.id), 'accession': o.accession_number, 'study': o.study.name, 'created': created} for o, created in made],
                        status=status.HTTP_201_CREATED if any(c for _, c in made) else status.HTTP_200_OK)


class OrdersView(APIView):
    """GET ?date= the front desk worklist; POST a walk-in order from an outside prescription."""
    permission_classes = [IsRadiologyStaff]

    def get(self, request):
        return Response(orders.worklist(request.query_params.get('date')))

    def post(self, request):
        o = _order_run(lambda: orders.order_walk_in(request.user, request.data))
        return Response(orders.order_detail(o.id), status=status.HTTP_201_CREATED)


class OrderDetailView(APIView):
    permission_classes = [IsRadiologyStaff]

    def get(self, request, pk):
        return Response(_order_run(lambda: orders.order_detail(pk)))


class OrderActionView(APIView):
    """POST book {machineId, startsAt, note} · queue {date} · check-in · exception {reason} · cancel {reason}."""
    permission_classes = [IsRadiologyStaff]
    ACTIONS = {
        'book': lambda u, pk, d: orders.book(u, pk, d.get('machineId'), d.get('startsAt'), d.get('note', '')),
        'queue': lambda u, pk, d: orders.queue(u, pk, d.get('date')),
        'check-in': lambda u, pk, d: orders.check_in(u, pk),
        'exception': lambda u, pk, d: orders.emergency_exception(u, pk, d.get('reason', '')),
        'cancel': lambda u, pk, d: orders.cancel(u, pk, d.get('reason', '')),
    }

    def post(self, request, pk, action):
        fn = self.ACTIONS.get(action)
        if not fn:
            raise NotFound('Unknown action.')
        _order_run(lambda: fn(request.user, pk, request.data))
        return Response(orders.order_detail(pk))


class ScheduleView(APIView):
    permission_classes = [IsRadiologyStaff]

    def get(self, request):
        q = request.query_params
        return Response(_run(lambda: orders.day_schedule(q.get('date'), q.get('modality'))))


# ---------------------------------------------------------------- phase 3: safety and compliance

from django.http import HttpResponse  # noqa: E402
from . import safety  # noqa: E402
from .models import RadiationIncident  # noqa: E402


class SafetyView(APIView):
    """GET the order's checklist; POST {action: answer|override|form-f|sign-form-f, ...}."""
    permission_classes = [IsRadiologyStaff]

    def get(self, request, pk):
        return Response(_order_run(lambda: safety.safety_state(RadiologyOrder.objects.select_related('patient', 'study').get(id=pk))))

    def post(self, request, pk):
        d, u = request.data, request.user
        act = d.get('action')
        fns = {'answer': lambda: safety.answer(u, pk, d.get('item'), d.get('value'), d.get('note', '')),
               'override': lambda: safety.override(u, pk, d.get('item'), d.get('reason', '')),
               'form-f': lambda: safety.save_form_f(u, pk, d),
               'sign-form-f': lambda: safety.sign_form_f(u, pk, d.get('findings', ''))}
        if act not in fns:
            raise ValidationError({'detail': 'Unknown action.'})
        _order_run(fns[act])
        return Response(safety.safety_state(RadiologyOrder.objects.select_related('patient', 'study').get(id=pk)))


class ProtocolView(APIView):
    """GET the safety protocol and whether it is approved; PUT changes it (provisional again); POST approves it."""
    permission_classes = [IsRadiologyStaff]

    def get(self, request):
        return Response(safety.protocol_state())

    def put(self, request):
        return Response(_run(lambda: safety.save_protocol(request.user, request.data)))

    def post(self, request):
        return Response(_run(lambda: safety.approve_protocol(request.user, request.data.get('note', ''))))


class PndtRegisterView(APIView):
    permission_classes = [IsRadiologyStaff]

    def get(self, request):
        month = request.query_params.get('month') or timezone.localdate().strftime('%Y-%m')
        if request.query_params.get('export') == 'csv':
            month, body = _run(lambda: safety.pndt_register_csv(request.user, month))
            resp = HttpResponse(body, content_type='text/csv')
            resp['Content-Disposition'] = content_disposition(f'pc-pndt-register-{month}.csv')
            return resp
        return Response(_run(lambda: safety.pndt_register(month)))


class DosimetryView(APIView):
    permission_classes = [IsRadiologyStaff]

    def get(self, request):
        return Response(safety.dosimetry())

    def post(self, request):
        r = _run(lambda: safety.record_dose(request.user, request.data))
        return Response({'id': str(r.id)}, status=status.HTTP_201_CREATED)


class IncidentsView(APIView):
    permission_classes = [IsRadiologyStaff]

    def get(self, request):
        return Response(safety.incidents())

    def post(self, request):
        i = _run(lambda: safety.report_incident(request.user, request.data))
        return Response({'id': str(i.id), 'number': i.number}, status=status.HTTP_201_CREATED)


class IncidentCloseView(APIView):
    permission_classes = [IsRadiologyStaff]

    def post(self, request, pk):
        try:
            _run(lambda: safety.close_incident(request.user, pk, request.data.get('note', '')))
        except RadiationIncident.DoesNotExist:
            raise NotFound('Incident not found.')
        return Response({'ok': True})


# ---------------------------------------------------------------- phase 4: scan execution

from . import scans  # noqa: E402


class ScanView(APIView):
    """POST {action: start {machineId, uhid, dob} | exposure {reason} | complete {...} | abandon {reason}}."""
    permission_classes = [IsRadiologyStaff]

    def post(self, request, pk):
        d, u = request.data, request.user
        fns = {'start': lambda: scans.start(u, pk, d.get('machineId'), d.get('uhid'), d.get('dob')),
               'exposure': lambda: scans.exposure(u, pk, d.get('reason', '')),
               'complete': lambda: scans.complete(u, pk, d),
               'abandon': lambda: scans.abandon(u, pk, d.get('reason', ''))}
        if d.get('action') not in fns:
            raise ValidationError({'detail': 'Unknown action.'})
        _order_run(fns[d['action']])
        return Response(orders.order_detail(pk))


class TechnologistView(APIView):
    """The technologist's worklist and what the Radiology store holds (for consumables)."""
    permission_classes = [IsRadiologyStaff]

    def get(self, request):
        return Response({**scans.technologist_worklist(request.query_params.get('date')), 'store': scans.store_stock()})


class DowntimeView(APIView):
    """POST {action: start {reason} | end {resolution}}."""
    permission_classes = [IsRadiologyStaff]

    def post(self, request, pk):
        d = request.data
        try:
            if d.get('action') == 'start':
                _run(lambda: scans.report_downtime(request.user, pk, d.get('reason', '')))
            elif d.get('action') == 'end':
                _run(lambda: scans.close_downtime(request.user, pk, d.get('resolution', '')))
            else:
                raise ValidationError({'detail': 'Unknown action.'})
        except Machine.DoesNotExist:
            raise NotFound('Machine not found.')
        return Response(scans.downtime_log(pk))


class DowntimeLogView(APIView):
    permission_classes = [IsRadiologyStaff]

    def get(self, request):
        return Response(scans.downtime_log())


# ---------------------------------------------------------------- phase 5: reporting and critical findings

from . import reporting  # noqa: E402
from .models import CriticalFinding, ReportTemplate  # noqa: E402


class ReportView(APIView):
    """POST {action: draft | sign {sections, critical, criticalFinding, takeOverReason} | addendum {text, criticalFinding}}."""
    permission_classes = [IsRadiologyStaff]

    def post(self, request, pk):
        d, u = request.data, request.user
        fns = {'draft': lambda: reporting.save_draft(u, pk, d.get('sections'), d.get('critical'), d.get('criticalFinding', ''), d.get('takeOverReason', '')),
               'sign': lambda: reporting.sign(u, pk, d.get('sections'), d.get('critical'), d.get('criticalFinding', '')),
               'addendum': lambda: reporting.addendum(u, pk, d.get('text', ''), d.get('criticalFinding', ''))}
        if d.get('action') not in fns:
            raise ValidationError({'detail': 'Unknown action.'})
        _order_run(fns[d['action']])
        return Response(orders.order_detail(pk))


class ReportingWorklistView(APIView):
    permission_classes = [IsRadiologyStaff]

    def get(self, request):
        return Response(reporting.reporting_worklist(request.query_params.get('scope', 'todo'), request.user))


class TemplatesView(APIView):
    permission_classes = [IsRadiologyStaff]

    def get(self, request):
        return Response(reporting.templates())

    def post(self, request):
        t = _run(lambda: reporting.save_template(request.user, request.data))
        return Response(reporting.template_dict(t), status=status.HTTP_201_CREATED)


class TemplateDetailView(APIView):
    permission_classes = [IsRadiologyStaff]

    def put(self, request, pk):
        try:
            t = _run(lambda: reporting.save_template(request.user, request.data, pk))
        except ReportTemplate.DoesNotExist:
            raise NotFound('Template not found.')
        return Response(reporting.template_dict(t))


class CriticalListView(APIView):
    permission_classes = [IsRadiologyStaff]

    def get(self, request):
        return Response(reporting.findings(request.query_params.get('open') == '1'))


class CriticalActionView(APIView):
    """POST {action: attempt {outcome, note} | acknowledge {receivedBy, receivedRole, readBack}}."""
    permission_classes = [IsRadiologyStaff]

    def post(self, request, pk):
        d, u = request.data, request.user
        fns = {'attempt': lambda: reporting.call_attempt(u, pk, d.get('outcome'), d.get('note', '')),
               'acknowledge': lambda: reporting.acknowledge(u, pk, d.get('receivedBy'), d.get('receivedRole'), bool(d.get('readBack')))}
        if d.get('action') not in fns:
            raise ValidationError({'detail': 'Unknown action.'})
        try:
            cf = _run(fns[d['action']])
        except CriticalFinding.DoesNotExist:
            raise NotFound('Call-back not found.')
        return Response(reporting.finding_dict(cf))


# ---------------------------------------------------------------- phase 6: delivery and closure

import datetime  # noqa: E402

from django.http import FileResponse  # noqa: E402
from rest_framework.permissions import IsAuthenticated  # noqa: E402
from . import delivery  # noqa: E402


class HandoverView(APIView):
    """POST {kind: PRINT|FILM|CD, handedTo, relation, idChecked, note}."""
    permission_classes = [IsRadiologyStaff]

    def post(self, request, pk):
        _order_run(lambda: delivery.deliver(request.user, pk, request.data))
        return Response(orders.order_detail(pk))


class VerifyView(APIView):
    """Staff check the verification code printed on a report."""
    permission_classes = [IsHospitalStaff]

    def get(self, request, code):
        return Response(delivery.verify(code))


class PortalAccountsView(APIView):
    permission_classes = [IsRadiologyStaff]

    def get(self, request):
        return Response(delivery.find_portal_accounts(request.query_params.get('q')))


class PortalLinkView(APIView):
    """POST {patientId, userId, relation, idChecked}: link a patient login after checking identity in person."""
    permission_classes = [IsRadiologyStaff]

    def post(self, request):
        from apps.patients.models import Patient
        d = request.data
        try:
            _run(lambda: delivery.link_portal(request.user, d.get('patientId'), d.get('userId'), d.get('relation'), d.get('idChecked')))
        except Patient.DoesNotExist:
            raise NotFound('Patient not found.')
        return Response({'ok': True}, status=status.HTTP_201_CREATED)


class MyReportsView(APIView):
    """A patient login: its linked patients' signed imaging reports."""
    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response(_run(lambda: delivery.my_reports(request.user)))


class MyReportPdfView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, pk):
        f = _run(lambda: delivery.my_report_pdf(request.user, pk))
        resp = FileResponse(f.file.open('rb'), content_type='application/pdf')
        resp['Content-Disposition'] = content_disposition(f.original_name, inline=True)
        resp['Cache-Control'] = 'private, no-store'
        return resp


class ReconciliationView(APIView):
    """?from=&to= (default the last 7 days): Billing against what was done. Radiology Admin and Hospital Admin."""
    permission_classes = [IsRadiologyStaff]

    def get(self, request):
        from .permissions import is_admin
        if not is_admin(request.user):
            raise PermissionDenied('Only the Radiology Admin sees the reconciliation.')
        q, today = request.query_params, timezone.localdate()
        try:
            end = datetime.date.fromisoformat(q.get('to') or today.isoformat())
            start = datetime.date.fromisoformat(q.get('from') or (end - datetime.timedelta(days=6)).isoformat())
        except ValueError:
            raise ValidationError({'detail': 'Dates must look like 2026-10-29.'})
        if start > end or (end - start).days > 92:
            raise ValidationError({'detail': 'Choose a period of at most three months.'})
        return Response(delivery.reconcile(start, end))


# ---------------------------------------------------------------- phase 7: operations and integrations

from . import ops  # noqa: E402


class OperationsView(APIView):
    """?from=&to= (default the last 30 days): turnaround, pending reports, downtime, critical findings, cancellations."""
    permission_classes = [IsRadiologyStaff]

    def get(self, request):
        q, today = request.query_params, timezone.localdate()
        try:
            end = datetime.date.fromisoformat(q.get('to') or today.isoformat())
            start = datetime.date.fromisoformat(q.get('from') or (end - datetime.timedelta(days=29)).isoformat())
        except ValueError:
            raise ValidationError({'detail': 'Dates must look like 2026-10-29.'})
        if start > end or (end - start).days > 366:
            raise ValidationError({'detail': 'Choose a period of at most a year.'})
        return Response(ops.dashboard(start, end))


class StoreView(APIView):
    """The Radiology store; stock is requested from the Central Store through /inventory/requisitions."""
    permission_classes = [IsRadiologyStaff]

    def get(self, request):
        return Response(ops.store())


# ---------------------------------------------------------------- phase 8 (optional): PACS images

from . import pacs  # noqa: E402


class OrderImagesView(APIView):
    """The order's PACS study and viewer link (off unless PACS_URL is set)."""
    permission_classes = [IsRadiologyStaff]

    def get(self, request, pk):
        o = _order_run(lambda: RadiologyOrder.objects.select_related('patient').get(id=pk))
        return Response(pacs.images_for(request.user, o))


class PacsStatusView(APIView):
    permission_classes = [IsRadiologyStaff]

    def get(self, request):
        return Response(pacs.status())
