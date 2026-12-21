import logging

from django.core.exceptions import ObjectDoesNotExist, ValidationError as DjangoValidationError
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import exception_handler

log = logging.getLogger(__name__)


def _lookup_values(exc):
    """The values the failing QuerySet.get() searched for, read from its frame in the traceback."""
    from django.db.models.query import QuerySet
    tb, values = exc.__traceback__, None
    while tb is not None:
        f = tb.tb_frame
        if f.f_code.co_name == 'get' and isinstance(f.f_locals.get('self'), QuerySet):
            values = [str(v) for v in (f.f_locals.get('kwargs') or {}).values()]
            values += [str(a) for a in (f.f_locals.get('args') or ()) if not hasattr(a, 'children')]  # Q objects aside
        tb = tb.tb_next
    return values


def _is_url_record(exc, context) -> bool:
    """F46: only the record the URL names is "not found" (404). The failing lookup must have searched for one of the
    URL's ids; any other missing record (a chart-of-accounts row, a related object) is a server fault."""
    view = context.get('view')
    ids = {str(v) for v in (getattr(view, 'kwargs', None) or {}).values() if v not in (None, '')}
    values = _lookup_values(exc)
    return bool(ids and values and ids & set(values))


def billing_exception_handler(exc, context):
    """DRF handler: a write refused by a financial period lock is a 403 and is recorded on the audit stream."""
    from .models import FinancialPeriodLocked, BillingAuditEvent, AuditEventType, AuditSeverity
    response = exception_handler(exc, context)
    if response is None:
        # F46: a lookup of an unknown id is "not found", not a server error; a malformed id is a bad request
        request = context.get('request')
        path = getattr(request, 'path', '')
        if isinstance(exc, ObjectDoesNotExist):
            if _is_url_record(exc, context):
                log.info('404 for unknown record on %s: %s', path, exc)
                return Response({'error': 'Not found', 'detail': str(exc)}, status=status.HTTP_404_NOT_FOUND)
            # a record the request did not name is missing: a server fault, not "not found" (it must not be hidden)
            log.error('Internal lookup failed on %s: %s', path, exc, exc_info=exc)
            return None
        if isinstance(exc, DjangoValidationError):
            return Response({'error': 'Invalid request', 'detail': exc.messages}, status=status.HTTP_400_BAD_REQUEST)
        return None
    if isinstance(exc, FinancialPeriodLocked) and response is not None:
        request = context.get('request')
        user = getattr(request, 'user', None)
        try:
            BillingAuditEvent.objects.create(
                event_type=AuditEventType.PERIOD_LOCK_DENIED, severity=AuditSeverity.HIGH,
                title='Entry refused in locked period', detail=str(exc.detail)[:500],
                actor=user if getattr(user, 'is_authenticated', False) else None,
                reference=(request.path if request else '')[:60])
        except Exception:  # the refusal itself must never fail because auditing did
            pass
        response.data = {'error': 'Financial Period Locked', 'detail': str(exc.detail)}
    return response
