"""Per-request hospital switch (Job 3).

Signed-in requests run on the hospital in their login token (step 3.3). A request that is not signed in may name a
hospital with the X-Hospital header (the login page: the hospital's name and logo before sign-in; the login itself).
A token never works for another hospital: a token for hospital A with X-Hospital: B, or a token with no hospital used
against a hospital, is refused. Off unless HMS_MULTI_HOSPITAL=1: the single-copy setup is unchanged.
"""
from django.conf import settings
from django.http import JsonResponse

from .db import use_hospital
from .models import Hospital, HospitalStatus
from .tokens import NO_TOKEN, token_hospital_code

HEADER = 'X-Hospital'


def _refuse(detail, code, status):
    return JsonResponse({'detail': detail, 'code': code}, status=status)


class HospitalMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if not getattr(settings, 'HMS_MULTI_HOSPITAL', False):
            return self.get_response(request)
        named = (request.headers.get(HEADER) or '').strip().upper() or None
        in_token = token_hospital_code(request)
        if in_token is NO_TOKEN:
            code = named                                   # not signed in: the header, or no hospital
        elif in_token is None:
            if named:                                      # a token from outside any hospital, used against one
                return _refuse('This sign-in is not for this hospital. Sign in again.', 'hospital_mismatch', 403)
            code = None
        else:
            if named and named != in_token:                # a token for hospital A, used against hospital B
                return _refuse('This sign-in is for another hospital. Sign in again.', 'hospital_mismatch', 403)
            code = in_token
        if not code:
            return self.get_response(request)
        hospital = Hospital.objects.filter(code=code).first()
        if hospital is None:
            return _refuse('Unknown hospital code.', 'hospital_unknown', 404)
        if hospital.status != HospitalStatus.ACTIVE:
            return _refuse('This hospital is not active.', 'hospital_inactive', 403)
        request.hospital = hospital
        with use_hospital(hospital):
            return self.get_response(request)
