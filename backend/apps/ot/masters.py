"""OT masters (Phase 1): theatres (O4, D1) and the procedure catalogue (O2). Every change is audited."""
from decimal import Decimal, InvalidOperation

from django.db import transaction

from apps.audit.models import AuditLog

from .models import AnaesthesiaType, Procedure, Theatre


class MasterError(ValueError):
    pass


def _audit(actor, action, obj, **details):
    AuditLog.objects.create(action=action, entity_name=type(obj).__name__, entity_id=str(obj.id), performed_by=actor,
                            details={'code': obj.code, **details})


def theatre_dict(t):
    return {'id': str(t.id), 'code': t.code, 'name': t.name, 'isActive': t.is_active, 'emergencyReserved': t.emergency_reserved,
            'notes': t.notes}


def procedure_dict(p, tariffs=None):
    if tariffs is None:
        from apps.billing.models import TariffMaster
        tariffs = {t.code: t for t in TariffMaster.objects.filter(code=p.code)}
    t = tariffs.get(p.code)
    return {'id': str(p.id), 'code': p.code, 'name': p.name, 'specialty': p.specialty, 'expectedMinutes': p.expected_minutes,
            'defaultAnaesthesia': p.default_anaesthesia, 'isActive': p.is_active,
            # Billing owns the price once the tariff exists (O2)
            'price': str(t.base_price if t else p.price), 'priceSource': 'BILLING' if t else 'CATALOGUE'}


def theatres():
    return [theatre_dict(t) for t in Theatre.objects.all()]


def procedures(active_only=False):
    from apps.billing.models import TariffMaster
    qs = Procedure.objects.filter(is_active=True) if active_only else Procedure.objects.all()
    items = list(qs)
    tariffs = {t.code: t for t in TariffMaster.objects.filter(code__in=[p.code for p in items])}
    return [procedure_dict(p, tariffs) for p in items]


def _text(d, key, n, what):
    v = str(d.get(key) or '').strip()
    if len(v) < n:
        raise MasterError(f'Give {what}.')
    return v


@transaction.atomic
def save_theatre(actor, d, theatre_id=None):
    t = Theatre.objects.select_for_update().get(id=theatre_id) if theatre_id else Theatre()
    code = _text(d, 'code', 2, 'the theatre code').upper()[:20] if not theatre_id else t.code
    if not theatre_id and Theatre.objects.filter(code=code).exists():
        raise MasterError(f'Theatre {code} already exists.')
    before = theatre_dict(t) if theatre_id else None
    t.code, t.name = code, _text(d, 'name', 2, 'the theatre name')[:80]
    if 'isActive' in d:
        t.is_active = bool(d['isActive'])
    if 'emergencyReserved' in d:
        t.emergency_reserved = bool(d['emergencyReserved'])
    t.notes = str(d.get('notes') or '')[:255]
    t.save()
    _audit(actor, 'OT_THEATRE_SAVED', t, before=before, after=theatre_dict(t))
    return t


@transaction.atomic
def save_procedure(actor, d, procedure_id=None):
    from apps.billing.models import TariffMaster
    p = Procedure.objects.select_for_update().get(id=procedure_id) if procedure_id else Procedure()
    if not procedure_id:
        code = _text(d, 'code', 2, 'the procedure code').upper()[:30]
        if Procedure.objects.filter(code=code).exists() or TariffMaster.objects.filter(code=code).exists():
            raise MasterError(f'{code} is already used (procedure or Billing tariff); choose another code.')
        p.code = code
    elif d.get('code') and str(d['code']).upper() != p.code:
        raise MasterError('The code cannot change: it is the Billing tariff code.')
    before = procedure_dict(p) if procedure_id else None
    p.name = _text(d, 'name', 3, 'the procedure name')[:150]
    p.specialty = str(d.get('specialty') or '')[:80]
    try:
        minutes = int(d.get('expectedMinutes') or p.expected_minutes or 60)
    except (TypeError, ValueError):
        raise MasterError('Expected minutes must be a number.')
    if not 5 <= minutes <= 1440:
        raise MasterError('Expected minutes must be between 5 and 1440.')
    p.expected_minutes = minutes
    anaes = str(d.get('defaultAnaesthesia') or p.default_anaesthesia or AnaesthesiaType.GENERAL).upper()
    if anaes not in AnaesthesiaType.values:
        raise MasterError(f"Anaesthesia must be one of {', '.join(AnaesthesiaType.values)}.")
    p.default_anaesthesia = anaes
    if 'isActive' in d:
        p.is_active = bool(d['isActive'])
    if not procedure_id:
        try:
            p.price = Decimal(str(d.get('price') or '0'))
        except InvalidOperation:
            raise MasterError('The price must be a number.')
        if p.price < 0:
            raise MasterError('The price cannot be negative.')
    elif d.get('price') is not None:
        t = TariffMaster.objects.filter(code=p.code).first()
        if t and Decimal(str(d['price'])) != t.base_price:
            raise MasterError('Billing owns this price now: ask Billing to change the tariff.')
    p.save()
    _audit(actor, 'OT_PROCEDURE_SAVED', p, before=before, after=procedure_dict(p))
    return p
