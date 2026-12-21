from django.conf import settings
from django.db import transaction
from django.http import HttpResponse
from rest_framework import status
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from rest_framework.permissions import IsAuthenticated

from . import checklist, gate, sections, setup, shifts, signin
from .models import HospitalSetup
from core.http_files import content_disposition

OWNER_KEY_THROTTLE = 'onboarding owner key'   # wrong owner keys are limited like wrong passwords


class InstanceView(APIView):
    """GET /onboarding/instance (public): what the sign-in page needs before anyone signs in. Whether this copy is the
    demo or a client hospital, whether a hospital has been set up, and the hospital's name and logo. Nothing else."""
    permission_classes = [AllowAny]
    authentication_classes = []

    def get(self, request):
        if getattr(settings, 'HMS_MULTI_HOSPITAL', False):
            # Job 3: one login page for every hospital. Before a hospital code is given there is no hospital to describe
            # (and the default database is not a hospital's): the page asks for the code first.
            from apps.tenancy.db import current_hospital
            if current_hospital() is None:
                return Response({'multiHospital': True, 'instance': 'client', 'onboarded': True, 'live': True,
                                 'modules': None, 'hospital': None})
        from apps.organization.models import HospitalProfile
        h = HospitalProfile.objects.order_by('created_at').first()
        s = HospitalSetup.objects.filter(profile=h).only('short_name', 'logo_type', 'updated_at', 'live_at').first() if h else None
        logo = (h.logo_url or '') if h else ''
        if s and s.logo_type:
            # 18 Dec 2026: the address names its hospital — the browser loads it as a plain image, which carries neither
            # the X-Hospital header nor a sign-in (on a server shared by many hospitals)
            from apps.tenancy.db import current_hospital
            here = current_hospital()
            which = f'hospital={here.code}&' if here is not None else ''
            logo = request.build_absolute_uri(f'/api/v1/onboarding/logo/?{which}v={int(s.updated_at.timestamp())}')
        from .brand import instance, is_client   # Job 3: per hospital
        return Response({
            'instance': instance(),
            'onboarded': h is not None,
            'live': bool(s and s.live_at) or not is_client(),
            # what the plan switched on, so screens hide buttons that lead to a module that is off (null on the demo)
            'modules': gate.modules_on() if is_client() and h else None,
            'hospital': {'name': h.name, 'shortName': s.short_name if s else '', 'logoUrl': logo} if h else None,
            # Job 3: the login page offers "Change hospital" on a server shared by every hospital
            'multiHospital': bool(getattr(settings, 'HMS_MULTI_HOSPITAL', False)),
        })


class LogoView(APIView):
    """GET /onboarding/logo[?hospital=CODE] (public): the hospital's logo, as uploaded. An SVG is served locked down (no
    scripts). On a server shared by many hospitals an <img> request names its hospital in ?hospital= (it carries no
    X-Hospital header and no sign-in); an unknown or inactive hospital, or none at all, is a plain 404 (18 Dec 2026)."""
    permission_classes = [AllowAny]
    authentication_classes = []

    def get(self, request):
        if getattr(settings, 'HMS_MULTI_HOSPITAL', False):
            from apps.tenancy.db import current_hospital, use_hospital
            if current_hospital() is None:
                from apps.tenancy.models import Hospital, HospitalStatus
                code = (request.query_params.get('hospital') or '').strip().upper()
                hospital = Hospital.objects.filter(code=code, status=HospitalStatus.ACTIVE).first() if code else None
                if hospital is None:
                    return Response({'error': 'This hospital has no logo.'}, status=status.HTTP_404_NOT_FOUND)
                with use_hospital(hospital):
                    return self._logo()
        return self._logo()

    def _logo(self):
        s = HospitalSetup.objects.exclude(logo_type='').first()
        if not s or not s.logo:
            return Response({'error': 'This hospital has no logo.'}, status=status.HTTP_404_NOT_FOUND)
        resp = HttpResponse(bytes(s.logo), content_type=s.logo_type)
        resp['Content-Security-Policy'] = "default-src 'none'; style-src 'unsafe-inline'; sandbox"
        resp['X-Content-Type-Options'] = 'nosniff'
        resp['Cache-Control'] = 'public, max-age=86400'
        return resp


class OptionsView(APIView):
    """GET /onboarding/options (public): plans and modules for the owner form, and whether it can be used here."""
    permission_classes = [AllowAny]
    authentication_classes = []

    def get(self, request):
        return Response(setup.options())


def _owner_desk():
    """Job 3: on the shared backend no hospital is chosen on the owner page, so the wrong-owner-key lock is kept in the
    owner desk database (tenancy/provision.py). Elsewhere it stays where it always was."""
    from contextlib import nullcontext
    if getattr(settings, 'HMS_MULTI_HOSPITAL', False):
        from apps.tenancy.db import current_hospital
        if current_hospital() is None:
            from apps.tenancy.provision import owner_desk
            return owner_desk()
    return nullcontext()


class HospitalView(APIView):
    """POST /onboarding/hospital (owner only, once): the owner form. Needs the owner key; refused on the demo copy and
    when a hospital already exists."""
    permission_classes = [AllowAny]
    authentication_classes = []

    def post(self, request):
        with _owner_desk():
            wait = signin.locked_seconds(OWNER_KEY_THROTTLE)
        if wait:
            minutes = max((wait + 59) // 60, 1)
            return Response({'errors': {'ownerKey': f"Too many wrong owner keys. Try again in {minutes} minute{'' if minutes == 1 else 's'}."}},
                            status=status.HTTP_429_TOO_MANY_REQUESTS)
        try:
            if getattr(settings, 'HMS_MULTI_HOSPITAL', False):
                # Job 3: a new hospital gets its own database and its own registry entry (apps/tenancy/provision.py)
                from apps.tenancy.db import current_hospital
                from apps.tenancy.provision import create_hospital
                if current_hospital() is not None:
                    raise setup.SetupError('A new hospital is set up from the owner page, not from inside a hospital.', status=409)
                return Response(create_hospital(request.data, owner_key=request.data.get('ownerKey'), request=request),
                                status=status.HTTP_201_CREATED)
            return Response(setup.create_hospital(request.data, via='form', owner_key=request.data.get('ownerKey'), request=request),
                            status=status.HTTP_201_CREATED)
        except setup.SetupError as e:
            if 'ownerKey' in e.errors and e.status == 403 and setup.setup_key_required():
                with _owner_desk():
                    signin.failed(OWNER_KEY_THROTTLE, request)
            return Response({'errors': e.errors}, status=e.status)


# ---------------------------------------------------------------- new accounts (gap doc 27.1): requests from the sign-in page

def _wait_minutes(seconds):
    minutes = max((seconds + 59) // 60, 1)
    return f"{minutes} minute{'' if minutes == 1 else 's'}"


def _public_form(request, key, run):
    """A public form on the shared backend (Register your hospital, Request access): every send counts against its address
    in an hourly window (form_limit, Step 19 B3), kept in the owner desk. 201 {received: true} whatever happened, unless a
    field is wrong."""
    if not getattr(settings, 'HMS_MULTI_HOSPITAL', False):
        return Response(status=status.HTTP_404_NOT_FOUND)   # the page says "This server does not take requests yet."
    from core.client_ip import client_ip
    from .form_limit import take
    with _owner_desk():
        wait = take(f'{key} {client_ip(request)}')
    if wait:
        return Response({'errors': {'': f'Too many requests from here. Try again in {_wait_minutes(wait)}.'}},
                        status=status.HTTP_429_TOO_MANY_REQUESTS)
    from apps.tenancy.requests import RequestError
    try:
        out = run(request.data)
    except RequestError as e:
        return Response({'errors': e.errors}, status=e.status)
    # a self sign-up (HMS_SELF_SIGNUP) answers with the new hospital; every other send just says it was received
    return Response(out if isinstance(out, dict) else {'received': True}, status=status.HTTP_201_CREATED)


def _owner_call(request, run, ok_status=status.HTTP_200_OK):
    """The owner page's request list and decisions: the owner key in the body, wrong keys limited as on the owner form."""
    if not getattr(settings, 'HMS_MULTI_HOSPITAL', False):
        return Response(status=status.HTTP_404_NOT_FOUND)
    from apps.tenancy.db import current_hospital
    if current_hospital() is not None:
        return Response({'errors': {'': 'Requests are handled on the owner page, not from inside a hospital.'}}, status=409)
    with _owner_desk():
        wait = signin.locked_seconds(OWNER_KEY_THROTTLE)
    if wait:
        return Response({'errors': {'ownerKey': f'Too many wrong owner keys. Try again in {_wait_minutes(wait)}.'}},
                        status=status.HTTP_429_TOO_MANY_REQUESTS)
    from apps.tenancy.requests import RequestError
    data = request.data if isinstance(request.data, dict) else {}
    try:
        setup.check_owner_key(data.get('ownerKey'))
        return Response(run(data), status=ok_status)
    except setup.SetupError as e:
        if 'ownerKey' in e.errors and e.status == 403 and setup.setup_key_required():
            with _owner_desk():
                signin.failed(OWNER_KEY_THROTTLE, request)
        return Response({'errors': e.errors}, status=e.status)
    except RequestError as e:
        return Response({'errors': e.errors}, status=e.status)


class RegisterView(APIView):
    """POST /onboarding/register/ (public): "Register your hospital". A request for the owner; nothing is created yet.
    With HMS_SELF_SIGNUP on (test copies) the hospital and its Hospital Admin login are created at once instead."""
    permission_classes = [AllowAny]
    authentication_classes = []

    def post(self, request):
        from apps.tenancy import requests as hospital_requests
        run = hospital_requests.sign_up if getattr(settings, 'HMS_SELF_SIGNUP', False) else hospital_requests.submit
        return _public_form(request, 'register', lambda d: run(d, request))


class AccessRequestView(APIView):
    """POST /onboarding/access-request/ (public): "Request access" with a hospital code. A self-asked joining request
    in that hospital, for its Hospital Admin; nothing else is created."""
    permission_classes = [AllowAny]
    authentication_classes = []

    def post(self, request):
        if getattr(settings, 'HMS_SELF_SIGNUP', False):
            # self sign-up copies: the Hospital Admin creates every staff login; nobody asks to join from outside
            return Response(status=status.HTTP_404_NOT_FOUND)
        from .access import submit_access
        return _public_form(request, 'access', lambda d: submit_access(d, request))


class RequestsView(APIView):
    """POST /onboarding/requests/ {ownerKey} (owner only): every hospital registration request."""
    permission_classes = [AllowAny]
    authentication_classes = []

    def post(self, request):
        from apps.tenancy import requests as hospital_requests
        return _owner_call(request, lambda d: {'requests': hospital_requests.listing()})


class RequestDecideView(APIView):
    """POST /onboarding/requests/<id>/approve/ {ownerKey, plan, extraModules, hospitalName}: creates the hospital and its
    Hospital Admin login (the owner form's result). POST /onboarding/requests/<id>/decline/ {ownerKey, reason}."""
    permission_classes = [AllowAny]
    authentication_classes = []

    def post(self, request, pk, decision):
        from apps.tenancy import requests as hospital_requests
        if decision == 'approve':
            return _owner_call(request, lambda d: hospital_requests.approve(pk, d, request), status.HTTP_201_CREATED)

        def decline(d):
            hospital_requests.decline(pk, d.get('reason'))
            return {'status': 'DECLINED'}
        return _owner_call(request, decline)


class SetupView(APIView):
    """GET /onboarding/setup: the Hospital Admin's setup page (sections and progress).
    POST /onboarding/setup/<section>: save one section (hospital, contact, campuses, modules, shifts, profile)."""
    permission_classes = [IsAuthenticated]

    def get(self, request, section=None):
        try:
            return Response(sections.state(request.user))
        except sections.SectionError as e:
            return Response({'errors': e.errors}, status=e.status)

    def post(self, request, section=None):
        try:
            return Response(sections.save(request.user, section, request.data))
        except sections.SectionError as e:
            return Response({'errors': e.errors}, status=e.status)


class ModulesView(APIView):
    """GET /onboarding/modules: every module and whether it is on. POST /onboarding/modules {key}: the Hospital Admin
    adds one (simulated purchase, no payment yet)."""
    permission_classes = [IsAuthenticated]

    def get(self, request):
        s = HospitalSetup.objects.first()
        return Response({'modules': gate.status(), 'purchaseMode': 'simulated', 'plan': s.plan if s else '',
                         'planName': setup.M.PLANS[s.plan][0] if s and s.plan in setup.M.PLANS else ''})

    def post(self, request):
        try:
            on, added = gate.add_module(request.user, request.data.get('key'))
        except PermissionError as e:
            return Response({'error': str(e)}, status=status.HTTP_403_FORBIDDEN)
        except ValueError as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)
        return Response({'modules': gate.status(), 'added': added})


class GoLiveView(APIView):
    """GET /onboarding/golive: the go-live checklist. POST: the Hospital Admin goes live (only when everything required is done)."""
    permission_classes = [IsAuthenticated]

    def get(self, request):
        try:
            st = sections.state(request.user)
        except sections.SectionError as e:
            return Response({'errors': e.errors}, status=e.status)
        s = HospitalSetup.objects.first()
        return Response({**checklist.build(s), 'mineReady': st['progress']['ready'],
                         'live': bool(s.live_at), 'liveAt': s.live_at})

    def post(self, request):
        try:
            st = sections.state(request.user)
            with transaction.atomic():
                s = checklist.go_live(request.user, st['progress']['ready'])
        except sections.SectionError as e:
            return Response({'errors': e.errors}, status=e.status)
        except ValueError as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)
        return Response({'live': True, 'liveAt': s.live_at})


class ShiftsView(APIView):
    """GET /onboarding/shifts: the hospital's shifts (HR's shift table), who uses each, and waiting changes.
    POST {action: ADD|EDIT|REMOVE, code?, data?, reason?}: change a shift (HR's hospital-wide changes wait for approval).
    POST /onboarding/shifts/decide {id, approve, note}: the Hospital Admin approves or rejects a waiting change."""
    permission_classes = [IsAuthenticated]

    def get(self, request, decide=None):
        try:
            return Response(shifts.listing(request.user))
        except shifts.ShiftError as e:
            return Response({'errors': e.errors}, status=e.status)

    def post(self, request, decide=None):
        d = request.data
        try:
            if decide:
                out = shifts.decide(request.user, d.get('id'), bool(d.get('approve')), d.get('note', ''))
            else:
                out = shifts.change(request.user, d.get('action'), d.get('code'), d.get('data'), d.get('reason', ''))
            return Response({**out, **shifts.listing(request.user)})
        except shifts.ShiftError as e:
            return Response({'errors': e.errors}, status=e.status)


class DutyView(APIView):
    """GET /onboarding/duty?worker=<id>: a staff member's duty type. POST {worker, duty}: HR sets it."""
    permission_classes = [IsAuthenticated]

    def get(self, request):
        from . import duty
        if request.user.role not in duty.EDIT:
            return Response({'error': 'Only HR sees duty types.'}, status=status.HTTP_403_FORBIDDEN)
        return Response(duty.describe(request.query_params.get('worker')))

    def post(self, request):
        from . import duty
        try:
            return Response(duty.set_duty(request.user, request.data.get('worker'), request.data.get('duty')))
        except PermissionError as e:
            return Response({'error': str(e)}, status=status.HTTP_403_FORBIDDEN)
        except LookupError as e:
            return Response({'error': str(e)}, status=status.HTTP_404_NOT_FOUND)
        except ValueError as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


class ImportView(APIView):
    """GET /onboarding/import: the lists this person may import, with columns and counts.
    GET /onboarding/import/<kind>/template: the CSV template.
    POST /onboarding/import/<kind> {csv | starter: true, dryRun}: preview (dryRun) or save."""
    permission_classes = [IsAuthenticated]

    def get(self, request, kind=None, template=None):
        from . import imports
        try:
            if kind and template:
                if kind.upper() not in imports.KINDS:
                    raise imports.ImportError_('Unknown list.', 404)
                if not imports._may(request.user, kind.upper()):
                    raise imports.ImportError_('You cannot import this list.', 403)
                resp = HttpResponse(imports.template(kind.upper()), content_type='text/csv; charset=utf-8')
                resp['Content-Disposition'] = content_disposition(f'{kind.lower()}-template.csv')
                return resp
            return Response(imports.overview(request.user))
        except imports.ImportError_ as e:
            return Response({'error': e.message}, status=e.status)

    def post(self, request, kind=None, template=None):
        from . import imports
        d = request.data
        try:
            return Response(imports.run(request.user, (kind or '').upper(), d.get('csv'), bool(d.get('starter')), d.get('dryRun', True) is not False))
        except imports.ImportError_ as e:
            return Response({'error': e.message}, status=e.status)
