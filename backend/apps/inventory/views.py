"""Inventory department set-up (phase 1): locations, settings, profiles. Read-only except giving and ending profiles,
which only a Hospital Admin can do (checked here and again in access.py). Hospital staff only: a patient login sees
nothing (F28)."""
from django.contrib.auth import get_user_model
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import IsHospitalStaff, IsHospitalStaffReadAdminWrite

from . import access
from .models import InventoryLocation, InventoryProfileAssignment, InventorySetting


def _profile(a):
    return {'id': str(a.id), 'user_id': str(a.user_id), 'user': a.user.get_full_name() or a.user.username,
            'profile': a.profile, 'profile_label': a.get_profile_display(),
            'department': a.department.code if a.department_id else None, 'is_active': a.is_active,
            'assigned_by': a.assigned_by.get_full_name() or a.assigned_by.username, 'assigned_at': a.assigned_at,
            'ended_at': a.ended_at, 'reason': a.reason}


class LocationsView(APIView):
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        return Response([{'code': l.code, 'name': l.name, 'department': l.department.code, 'type': l.location_type,
                          'type_label': l.get_location_type_display(), 'restricted': l.is_restricted, 'active': l.is_active,
                          'provisional': l.provisional}
                         for l in InventoryLocation.objects.select_related('department')])


class SettingsView(APIView):
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        return Response([{'key': s.key, 'value': s.value, 'description': s.description, 'provisional': s.provisional}
                         for s in InventorySetting.objects.all()])


class ProfilesView(APIView):
    permission_classes = [IsHospitalStaffReadAdminWrite]

    def get(self, request):
        qs = InventoryProfileAssignment.objects.select_related('user', 'department', 'assigned_by')
        if request.query_params.get('active') == '1':
            qs = qs.filter(is_active=True)
        return Response([_profile(a) for a in qs])

    def post(self, request):
        d = request.data
        user = get_user_model().objects.filter(id=d.get('user_id')).first()
        if not user:
            return Response({'detail': 'Choose the person.'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            a = access.assign_profile(user, d.get('profile'), request.user, d.get('reason', ''), d.get('department') or None)
        except PermissionError as e:
            return Response({'detail': str(e)}, status=status.HTTP_403_FORBIDDEN)
        except Exception as e:  # ValueError, or an unknown / closed department
            return Response({'detail': str(e)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(_profile(a), status=status.HTTP_201_CREATED)


class ProfileCandidatesView(APIView):
    """Active staff a Hospital Admin can give an Inventory profile to (?department=PHARMACY narrows to that
    department's own staff first). Read-only."""
    permission_classes = [IsHospitalStaffReadAdminWrite]

    def get(self, request):
        from apps.accounts.models import RoleType
        from apps.organization.models import StaffDepartmentAssignment
        dept_roles = {'PHARMACY': {RoleType.PHARMACIST}, 'LAB': {RoleType.LAB_TECH, RoleType.PATHOLOGIST}}
        assigned = {}
        for a in StaffDepartmentAssignment.objects.filter(is_active=True).select_related('department'):
            assigned.setdefault(a.user_id, []).append(a.department.code)
        dept = request.query_params.get('department')
        out = []
        for u in get_user_model().objects.filter(is_active=True).exclude(role=RoleType.PATIENT).order_by('first_name'):
            mine = dept and (u.role in dept_roles.get(dept, set()) or dept in assigned.get(u.id, []))
            out.append({'id': str(u.id), 'name': u.get_full_name() or u.username, 'email': u.email, 'role': u.role,
                        'role_label': u.get_role_display(), 'departments': assigned.get(u.id, []), 'in_department': bool(mine)})
        out.sort(key=lambda x: (not x['in_department'], x['name']))
        return Response(out)


class ProfileEndView(APIView):
    permission_classes = [IsHospitalStaffReadAdminWrite]

    def post(self, request, pk):
        try:
            a = access.end_profile(pk, request.user, request.data.get('reason', ''))
        except PermissionError as e:
            return Response({'detail': str(e)}, status=status.HTTP_403_FORBIDDEN)
        except InventoryProfileAssignment.DoesNotExist:
            return Response({'detail': 'No such profile.'}, status=status.HTTP_404_NOT_FOUND)
        except ValueError as e:
            return Response({'detail': str(e)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(_profile(a))


# ---------------------------------------------------------------- phase 2a: requisitions, transfers, reorder, stock

def _call(fn, *a, **kw):
    """Run a service call; refusals become clear errors (403 rights, 400 rules), never a made-up success."""
    from django.core.exceptions import ObjectDoesNotExist
    try:
        return fn(*a, **kw), None
    except PermissionError as e:
        return None, Response({'detail': str(e)}, status=status.HTTP_403_FORBIDDEN)
    except ObjectDoesNotExist:
        return None, Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
    except ValueError as e:
        return None, Response({'detail': str(e)}, status=status.HTTP_400_BAD_REQUEST)


def _person(u):
    return (u.get_full_name() or u.username) if u else None


def _req(r, user=None):
    from .requisitions import LEVEL_LABEL, LEVELS, held_level
    can_decide = bool(user and r.status == 'SUBMITTED' and r.requested_by_id != user.id
                      and held_level(user, r.to_location.department.code) >= LEVELS.index(r.required_level))
    return {'can_decide': can_decide, 'can_cancel': bool(user and r.requested_by_id == user.id and r.status in ('SUBMITTED', 'APPROVED')),
            'department': r.to_location.department.code, 'requested_by_id': str(r.requested_by_id),
            'id': str(r.id), 'number': r.requisition_number, 'from': r.from_location.code, 'to': r.to_location.code,
            'status': r.status, 'status_label': r.get_status_display(), 'reason': r.reason,
            'estimated_value': str(r.estimated_value), 'level_value': str(r.level_value),
            'required_level': r.required_level, 'required_level_label': LEVEL_LABEL.get(r.required_level, r.required_level),
            'split_suspected': r.split_suspected, 'split_with': r.split_with,
            'requested_by': _person(r.requested_by), 'requested_at': r.requested_at,
            'decided_by': _person(r.decided_by), 'decided_at': r.decided_at, 'decision_note': r.decision_note,
            'lines': [{'item_id': str(l.item_id), 'item': l.item.name, 'quantity': l.quantity, 'unit_cost': str(l.unit_cost)}
                      for l in r.lines.all()]}


def _tr(t):
    return {'id': str(t.id), 'number': t.transfer_number, 'from': t.from_location.code, 'to': t.to_location.code,
            'status': t.status, 'status_label': t.get_status_display(),
            'requisition': t.requisition.requisition_number if t.requisition_id else None,
            'sent_by': _person(t.sent_by), 'sent_at': t.sent_at, 'received_by': _person(t.received_by),
            'received_at': t.received_at, 'notes': t.notes,
            'lines': [{'id': str(l.id), 'batch': l.batch.batch_number, 'item': l.batch.medicine.name,
                       'sent': l.quantity_sent, 'received': l.quantity_received, 'difference': l.difference,
                       'resolution': l.resolution, 'resolution_reason': l.resolution_reason} for l in t.lines.all()]}


class RequisitionsView(APIView):
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        from .models import Requisition
        qs = (Requisition.objects.select_related('from_location', 'to_location', 'requested_by', 'decided_by')
              .prefetch_related('lines__item'))
        if request.query_params.get('status'):
            qs = qs.filter(status=request.query_params['status'])
        if request.query_params.get('department'):
            qs = qs.filter(to_location__department__code=request.query_params['department'])
        return Response([_req(r, request.user) for r in qs.select_related('to_location__department')[:200]])

    def post(self, request):
        from . import requisitions as R
        d = request.data
        r, err = _call(R.raise_requisition, request.user, d.get('from'), d.get('to'), d.get('lines') or [], d.get('reason', ''))
        return err or Response(_req(r), status=status.HTTP_201_CREATED)


class RequisitionActionView(APIView):
    permission_classes = [IsHospitalStaff]

    def post(self, request, pk, act):
        from . import requisitions as R
        note = request.data.get('note', '')
        fn = {'approve': lambda: R.approve(pk, request.user, note), 'reject': lambda: R.reject(pk, request.user, note),
              'cancel': lambda: R.cancel(pk, request.user, note), 'send': lambda: R.send_requisition(pk, request.user)}.get(act)
        if not fn:
            return Response({'detail': 'Unknown action.'}, status=status.HTTP_404_NOT_FOUND)
        out, err = _call(fn)
        if err:
            return err
        return Response(_tr(out) if act == 'send' else _req(out))


class TransfersView(APIView):
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        from .models import StockTransfer
        qs = (StockTransfer.objects.select_related('from_location', 'to_location', 'requisition', 'sent_by', 'received_by')
              .prefetch_related('lines__batch__medicine'))
        if request.query_params.get('status'):
            qs = qs.filter(status=request.query_params['status'])
        if request.query_params.get('to'):
            qs = qs.filter(to_location__code=request.query_params['to'])
        return Response([_tr(t) for t in qs[:200]])

    def post(self, request):
        """Send stock directly (no requisition): {from, to, lines: [{batch_id, quantity}], notes}."""
        from . import requisitions as R
        from .models import PharmacyBatch
        d = request.data
        try:
            picks = [(PharmacyBatch.all_batches.select_related('medicine').get(id=l['batch_id']), int(l['quantity']))
                     for l in d.get('lines') or []]
        except Exception:
            return Response({'detail': 'Each line needs a batch and a quantity.'}, status=status.HTTP_400_BAD_REQUEST)
        if not picks:
            return Response({'detail': 'Add at least one batch.'}, status=status.HTTP_400_BAD_REQUEST)
        t, err = _call(R.send_transfer, request.user, d.get('from'), d.get('to'), picks, d.get('notes', ''))
        return err or Response(_tr(t), status=status.HTTP_201_CREATED)


class TransferReceiveView(APIView):
    permission_classes = [IsHospitalStaff]

    def post(self, request, pk):
        from . import requisitions as R
        t, err = _call(R.receive_transfer, pk, request.user, request.data.get('received') or {})
        return err or Response(_tr(t))


class TransferLineResolveView(APIView):
    permission_classes = [IsHospitalStaff]

    def post(self, request, pk):
        from . import requisitions as R
        ln, err = _call(R.resolve_difference, pk, request.user, request.data.get('resolution', ''), request.data.get('reason', ''))
        return err or Response(_tr(ln.transfer))


class ReorderRulesView(APIView):
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        from .models import ReorderRule
        from .requisitions import reorder_alerts
        if request.query_params.get('alerts') == '1':
            return Response(reorder_alerts(request.query_params.get('location')))
        return Response([{'id': str(r.id), 'item_id': str(r.item_id), 'item': r.item.name, 'location': r.location.code,
                          'min': r.min_quantity, 'max': r.max_quantity, 'active': r.is_active}
                         for r in ReorderRule.objects.select_related('item', 'location')])

    def post(self, request):
        from . import requisitions as R
        d = request.data
        r, err = _call(R.set_reorder_rule, request.user, d.get('item_id'), d.get('location'), d.get('min', -1), d.get('max', -1))
        return err or Response({'id': str(r.id), 'min': r.min_quantity, 'max': r.max_quantity}, status=status.HTTP_201_CREATED)


class StockView(APIView):
    """Balances by location, from the authoritative stock balance. ?location=CS, ?item=<id>."""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        from .models import StockBalance
        qs = StockBalance.objects.filter(quantity__gt=0).select_related('batch__medicine', 'location')
        if request.query_params.get('location'):
            qs = qs.filter(location__code=request.query_params['location'])
        if request.query_params.get('item'):
            qs = qs.filter(batch__medicine_id=request.query_params['item'])
        return Response([{'location': b.location.code, 'item_id': str(b.batch.medicine_id), 'item': b.batch.medicine.name,
                          'batch_id': str(b.batch_id), 'batch': b.batch.batch_number, 'expiry': b.batch.expiry_date,
                          'quantity': b.quantity, 'controlled': b.batch.medicine.is_narcotic}
                         for b in qs.order_by('location__code', 'batch__medicine__name', 'batch__expiry_date')[:2000]])


# ---------------------------------------------------------------- phase 2b: budgets, emergency purchases

class BudgetsView(APIView):
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        from .models import DepartmentBudget
        from .purchasing import committed, period_of
        period = request.query_params.get('period') or period_of()
        return Response([{'department': b.department.code, 'period': b.period, 'amount': str(b.amount),
                          'committed': str(committed(b.department.code, b.period)), 'reason': b.reason,
                          'set_by': _person(b.set_by), 'set_at': b.set_at}
                         for b in DepartmentBudget.objects.filter(period=period).select_related('department', 'set_by')])

    def post(self, request):
        from . import purchasing as P
        d = request.data
        b, err = _call(P.set_budget, request.user, d.get('department'), d.get('period', ''), d.get('amount', -1), d.get('reason', ''))
        return err or Response({'department': b.department.code, 'period': b.period, 'amount': str(b.amount)},
                               status=status.HTTP_201_CREATED)


class ExceptionPurchasesView(APIView):
    """GET: the review list (not yet approved, overdue first; and rejected). POST: record an emergency purchase."""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        from .purchasing import review_list
        return Response(review_list())

    def post(self, request):
        from . import purchasing as P
        d = request.data
        e, err = _call(P.raise_exception_purchase, request.user, d.get('location'), d.get('supplier_id'),
                       d.get('invoice_number', ''), d.get('lines') or [], d.get('reason', ''))
        if err:
            return err
        return Response({'id': str(e.id), 'number': e.number, 'value': str(e.value), 'required_level': e.required_level,
                         'level_note': e.level_note, 'approve_by': e.approve_by,
                         'goods_receipt': e.goods_receipt.grn_number}, status=status.HTTP_201_CREATED)


class ExceptionPurchaseDecisionView(APIView):
    permission_classes = [IsHospitalStaff]

    def post(self, request, pk, act):
        from . import purchasing as P
        if act not in ('approve', 'reject'):
            return Response({'detail': 'Unknown action.'}, status=status.HTTP_404_NOT_FOUND)
        e, err = _call(P.decide_exception_purchase, pk, request.user, act == 'approve', request.data.get('note', ''))
        return err or Response({'id': str(e.id), 'number': e.number, 'status': e.status, 'approved_late': e.approved_late})


# ---------------------------------------------------------------- phase 3: one supplier list (M4)

class UnmatchedSuppliersView(APIView):
    """What a person must resolve: Lab supplier names with no hospital supplier; suppliers with no Accounts vendor."""
    permission_classes = [IsHospitalStaff]

    def get(self, request):
        from .labstock import unmatched_suppliers
        return Response(unmatched_suppliers())


class ResolveLabSupplierView(APIView):
    """POST {name, supplier_id}: every Lab item with this supplier name uses that hospital supplier (Procurement or a
    Hospital Admin)."""
    permission_classes = [IsHospitalStaff]

    def post(self, request):
        from .labstock import resolve_lab_supplier
        n, err = _call(resolve_lab_supplier, request.user, request.data.get('name', ''), request.data.get('supplier_id'))
        return err or Response({'items': n})


class SupplierVendorView(APIView):
    """POST {vendor_id}: link a supplier to its Accounts vendor record (Procurement or a Hospital Admin)."""
    permission_classes = [IsHospitalStaff]

    def post(self, request, pk):
        from .labstock import link_vendor
        s, err = _call(link_vendor, request.user, pk, request.data.get('vendor_id'))
        return err or Response({'id': str(s.id), 'vendor': s.accounts_vendor.name})
