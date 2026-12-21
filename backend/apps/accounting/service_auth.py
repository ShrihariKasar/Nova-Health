"""Signed system-to-system requests (F11).

A caller sends:
    X-Service-Key-Id: <key id>
    X-Timestamp:      <unix seconds>
    X-Signature:      hex(HMAC-SHA256(secret, f"{timestamp}.{raw body}"))
The secret for a key id is HMAC-SHA256(SECRET_KEY, "svc:" + key id) — see `secret_for`.
Requests older or newer than WINDOW seconds, with a bad signature, or with a signature already used are refused.
"""
import hashlib
import hmac
import time
from datetime import timedelta

from django.conf import settings
from django.db import IntegrityError, transaction
from django.utils import timezone
from rest_framework.exceptions import AuthenticationFailed, PermissionDenied
from rest_framework.permissions import BasePermission

WINDOW = 300


def secret_for(key_id: str) -> str:
    return hmac.new(settings.SECRET_KEY.encode(), f'svc:{key_id}'.encode(), hashlib.sha256).hexdigest()


def sign(key_id: str, timestamp: str, body: bytes) -> str:
    return hmac.new(secret_for(key_id).encode(), f'{timestamp}.'.encode() + body, hashlib.sha256).hexdigest()


def verify(request):
    """Returns the active ServiceCredential for a correctly signed, fresh, unused request; raises otherwise."""
    from .models import ServiceCredential, ServiceRequestNonce
    key_id = request.headers.get('X-Service-Key-Id', '')
    ts = request.headers.get('X-Timestamp', '')
    sig = request.headers.get('X-Signature', '')
    if not (key_id and ts and sig):
        raise AuthenticationFailed('Signed service credentials are required.')
    cred = ServiceCredential.objects.filter(key_id=key_id, is_active=True).first()
    if not cred:
        raise AuthenticationFailed('Unknown or disabled service key.')
    try:
        age = abs(time.time() - int(ts))
    except ValueError:
        raise AuthenticationFailed('Bad timestamp.')
    if age > WINDOW:
        raise AuthenticationFailed('Request timestamp is outside the allowed window.')
    if not hmac.compare_digest(sign(key_id, ts, request.body), sig):
        raise AuthenticationFailed('Bad signature.')
    try:
        with transaction.atomic():
            ServiceRequestNonce.objects.create(signature=sig, credential=cred)
    except IntegrityError:
        raise PermissionDenied('Replay refused: this signed request was already accepted.')
    ServiceRequestNonce.objects.filter(created_at__lt=timezone.now() - timedelta(seconds=WINDOW * 2)).delete()
    ServiceCredential.objects.filter(pk=cred.pk).update(last_used_at=timezone.now())
    return cred


class IsSignedService(BasePermission):
    message = 'Signed service credentials are required.'

    def has_permission(self, request, view):
        request.service_credential = verify(request)
        return True
