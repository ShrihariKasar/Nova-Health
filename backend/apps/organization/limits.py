"""Approval limits register (hospital-admin plan, phase 5).

Every money limit in the hospital in one list, read from where each department keeps it, with its approval state:
  provisional - the amount in use has not been approved by Finance (every amount starts here; none is invented)
  proposed    - a value (new, or the current one to confirm) is waiting for Finance
  approved    - Finance approved exactly the value in use (change it anywhere and it is provisional again)
Hospital management or Finance proposes; only Finance approves (organization/authority.py), never the proposer, and
the approval records which members of hospital management were consulted. Approving applies the value where the
department reads it. Every step is audited.
"""
import json
from decimal import Decimal, InvalidOperation

from django.db import transaction
from django.utils import timezone

from . import authority
from .models import LimitApproval, LimitApprovalStatus as ST


def _audit(action, row, actor, **details):
    from apps.audit.models import AuditLog
    AuditLog.objects.create(action=action, entity_name='LimitApproval', entity_id=str(row.id), performed_by=actor,
                            details={'source': row.source, 'key': row.key, **details})


def _amount(v, what, allow_none=False):
    if v in (None, '') and allow_none:
        return None
    try:
        d = Decimal(str(v).replace(',', '').replace('₹', '').strip())
    except (InvalidOperation, ValueError):
        raise ValueError(f'{what}: enter an amount in rupees.')
    if d < 0:
        raise ValueError(f'{what} cannot be negative.')
    return str(d.quantize(Decimal('0.01')))


def _pct(v, what, allow_none=False):
    if v in (None, '') and allow_none:
        return None
    d = Decimal(_amount(str(v).replace('%', ''), what))
    if d > 100:
        raise ValueError(f'{what} is a percentage between 0 and 100.')
    return str(d)


def _same(a, b):
    return json.dumps(a, sort_keys=True, default=str) == json.dumps(b, sort_keys=True, default=str)


def _money(v):
    """₹1,00,000 (Indian grouping)."""
    if v in (None, ''):
        return '—'
    n = str(int(Decimal(str(v)).quantize(Decimal('1'))))
    head, tail = n[:-3], n[-3:]
    while len(head) > 2:
        tail, head = head[-2:] + ',' + tail, head[:-2]
    return f'₹{head + "," if head else ""}{tail}'


# ---------------------------------------------------------------- sources (each department's own store)

class InventoryLevels:
    """Central Inventory approval levels per document (inventory setting 'approval_levels')."""
    source, department = 'inventory_levels', 'INVENTORY'
    LABEL = {'requisition': 'Stock requisition', 'purchase_order': 'Purchase request / order', 'adjustment': 'Stock count difference'}

    def _setting(self):
        from apps.inventory.models import InventorySetting
        return InventorySetting.objects.filter(key='approval_levels').first()

    def items(self):
        s = self._setting()
        from apps.inventory.requisitions import LEVEL_LABEL
        for doc, cfg in ((s.value if s else {}) or {}).items():
            if not isinstance(cfg, dict) or 'levels' not in cfg:
                continue
            value = self.normalise(doc, cfg)
            yield {'key': doc, 'label': f'{self.LABEL.get(doc, doc.replace("_", " ").title())}: approval levels',
                   'value': value, 'display': ' · '.join(f'{LEVEL_LABEL.get(l, l)} up to {_money(a)}' for l, a in value['levels'])
                   + f' · above: {LEVEL_LABEL.get(value["above"], value["above"])}', 'shape': 'levels'}

    def normalise(self, key, v):
        levels = v.get('levels') or []
        out, last = [], Decimal('-1')
        for lvl, amt in levels:
            a = Decimal(_amount(amt, f'{lvl} limit'))
            if a <= last:
                raise ValueError('Each level must allow more than the level below it.')
            last = a
            out.append([lvl, str(a)])
        return {'levels': out, 'above': v.get('above') or 'FINANCE_AUTHORITY'}

    def current(self, key):
        s = self._setting()
        return self.normalise(key, s.value[key]) if s and key in (s.value or {}) else None

    def apply(self, key, value, actor):
        s = self._setting()
        data = dict(s.value)
        data[key] = {'levels': [[l, float(a)] for l, a in value['levels']], 'above': value['above']}
        s.value, s.updated_by = data, actor
        s.save(update_fields=['value', 'updated_by', 'updated_at'])


class InventorySettings:
    """Single-value inventory settings that are money limits (two moved out of the code in phase 5)."""
    source, department = 'inventory_setting', 'INVENTORY'
    KEYS = {'po_price_tolerance': ('Order price above the approved request, before it needs approval again', 'fraction', Decimal('0.10')),
            'lab_purchase_finance_limit': ('Lab purchase that goes to Finance', 'amount', Decimal('50000'))}

    def items(self):
        for key in self.KEYS:
            v = self.current(key)
            label, shape, _ = self.KEYS[key]
            yield {'key': key, 'label': label, 'value': v, 'shape': shape,
                   'display': f'{Decimal(v) * 100:.0f}%' if shape == 'fraction' else f'Above {_money(v)}',
                   'department_override': 'LAB' if key.startswith('lab_') else None}

    def normalise(self, key, v):
        if self.KEYS[key][1] == 'fraction':  # 0.10 or 10 (%) both mean ten per cent
            d = Decimal(_amount(str(v).replace('%', ''), 'Tolerance'))
            d = d / 100 if d > 1 else d
            if d > 1:
                raise ValueError('The tolerance is a percentage between 0 and 100.')
            return str(d.quantize(Decimal('0.0001')))
        return _amount(v, 'Limit')

    def current(self, key):
        from apps.inventory.requisitions import _setting
        return self.normalise(key, _setting(key, self.KEYS[key][2]))

    def apply(self, key, value, actor):
        from apps.inventory.models import InventorySetting
        InventorySetting.objects.update_or_create(key=key, defaults={
            'value': float(value), 'description': self.KEYS[key][0][:255], 'updated_by': actor})


class BillingMatrix:
    """Billing approval matrix: the most each tier may approve per action (rows edited by the Billing Admin)."""
    source, department = 'billing_matrix', 'BILLING'

    def _rows(self):
        from apps.billing.models import ApprovalMatrixTier
        from apps.billing.services import BillingAdminGovernanceService as G
        rows = {(r.tier_level, r.action_type): r for r in ApprovalMatrixTier.objects.filter(is_active=True)}
        out = {}
        for tier, act, pct, amt, _ in G.DEFAULT_MATRIX:
            r = rows.get((tier, act))
            out[f'{tier}:{act}'] = {'max_amount': r.max_amount if r else amt, 'max_percentage': r.max_percentage if r else pct}
        for (tier, act), r in rows.items():
            out.setdefault(f'{tier}:{act}', {'max_amount': r.max_amount, 'max_percentage': r.max_percentage})
        return out

    def items(self):
        from apps.billing.models import MatrixActionType, TierLevel
        for key, v in self._rows().items():
            tier, act = key.split(':')
            value = self.normalise(key, v)
            pct = f' / {value["max_percentage"]}%' if value['max_percentage'] is not None else ''
            yield {'key': key, 'label': f'{MatrixActionType(act).label if act in MatrixActionType.values else act} · '
                                        f'{TierLevel(tier).label if tier in TierLevel.values else tier}',
                   'value': value, 'display': f'Up to {_money(value["max_amount"])}{pct}', 'shape': 'amount_pct'}

    def normalise(self, key, v):
        return {'max_amount': _amount(v.get('max_amount'), 'Amount', True), 'max_percentage': _pct(v.get('max_percentage'), 'Percentage', True)}

    def current(self, key):
        v = self._rows().get(key)
        return self.normalise(key, v) if v is not None else None

    def apply(self, key, value, actor):
        from apps.billing.models import ApprovalMatrixTier
        tier, act = key.split(':')
        ApprovalMatrixTier.objects.update_or_create(tier_level=tier, action_type=act, defaults={
            'max_amount': value['max_amount'], 'max_percentage': value['max_percentage'], 'is_active': True})


class AccountsDelegation:
    """Accounts delegation of authority: the most each finance level may approve per document."""
    source, department = 'accounts_delegation', 'ACCOUNTS'

    def _qs(self):
        from apps.accounting.models import DelegationLimit
        return DelegationLimit.objects.filter(effective_to__isnull=True)

    def items(self):
        from apps.accounting.models import ApprovalLevel
        for r in self._qs().order_by('document_type', 'max_amount'):
            key = f'{r.role}:{r.document_type}'
            value = self.normalise(key, {'max_amount': r.max_amount, 'cosign_role': r.requires_cosign_role, 'cosign_above': r.cosign_above_amount})
            role = ApprovalLevel(r.role).label if r.role in ApprovalLevel.values else r.role
            yield {'key': key, 'label': f'{r.document_type.replace("_", " ").capitalize()} · {role}', 'value': value, 'shape': 'amount_none',
                   'display': ('No upper limit' if value['max_amount'] is None else f'Up to {_money(value["max_amount"])}')
                   + (f' · co-sign {value["cosign_role"]} above {_money(value["cosign_above"])}' if value['cosign_role'] else '')}

    def normalise(self, key, v):
        return {'max_amount': _amount(v.get('max_amount'), 'Amount', True), 'cosign_role': (v.get('cosign_role') or '').strip(),
                'cosign_above': _amount(v.get('cosign_above'), 'Co-sign amount', True)}

    def current(self, key):
        role, doc = key.split(':', 1)
        r = self._qs().filter(role=role, document_type=doc).first()
        return self.normalise(key, {'max_amount': r.max_amount, 'cosign_role': r.requires_cosign_role, 'cosign_above': r.cosign_above_amount}) if r else None

    def apply(self, key, value, actor):
        role, doc = key.split(':', 1)
        self._qs().filter(role=role, document_type=doc).update(
            max_amount=value['max_amount'], requires_cosign_role=value['cosign_role'], cosign_above_amount=value['cosign_above'])


class PharmacyLimits:
    """Pharmacy limits kept in its department settings."""
    source, department = 'pharmacy_setting', 'PHARMACY'
    KEYS = {'otcDiscSelf': ('OTC discount the pharmacist may give', 'pct', '5'),
            'otcDisc': ('OTC discount the Pharmacy Admin may give', 'pct', '10'),
            'adjApproval': ('Stock count difference posted without approval', 'amount', '5000')}

    def items(self):
        for key, (label, shape, _) in self.KEYS.items():
            v = self.current(key)
            yield {'key': key, 'label': label, 'value': v, 'shape': shape,
                   'display': f'Up to {v}%' if shape == 'pct' else f'Up to {_money(v)}',
                   'department_override': 'INVENTORY' if key == 'adjApproval' else None}

    def normalise(self, key, v):
        return _pct(v, 'Percentage') if self.KEYS[key][1] == 'pct' else _amount(v, 'Amount')

    def current(self, key):
        from apps.pharmacy.models import PharmacyDepartmentSetting
        s = PharmacyDepartmentSetting.objects.filter(setting_key=key).values_list('string_val', flat=True).first()
        try:
            return self.normalise(key, (s or '').replace('%', '') or self.KEYS[key][2])
        except ValueError:
            return self.normalise(key, self.KEYS[key][2])

    def apply(self, key, value, actor):
        from apps.pharmacy.models import PharmacyDepartmentSetting
        label, shape, _ = self.KEYS[key]
        PharmacyDepartmentSetting.objects.update_or_create(setting_key=key, defaults={
            'name': label, 'scope': 'OTC' if shape == 'pct' else 'Store', 'value_type': 'STRING',
            'string_val': f'{value}%' if shape == 'pct' else value,
            'last_changed_by': f'{actor.get_full_name() or actor.username} · Finance approved'})


SOURCES = {s.source: s for s in (InventoryLevels(), InventorySettings(), BillingMatrix(), AccountsDelegation(), PharmacyLimits())}
DEPARTMENT_NAME = {'INVENTORY': 'Central Inventory', 'BILLING': 'Billing', 'ACCOUNTS': 'Accounts', 'PHARMACY': 'Pharmacy', 'LAB': 'Laboratory',
                   'RADIOLOGY': 'Radiology'}
# Rules still decided in code (not amounts): listed so nobody mistakes them for approved policy.
RULES_IN_CODE = [
    {'label': 'Hospital Admin approves inventory requests up to the Inventory Department Admin level',
     'where': 'inventory/requisitions.py · held_level', 'note': 'Provisional governance rule; a level, not an amount.'},
    {'label': 'Radiology: a radiologist or the Radiology Admin may let an URGENT/STAT patient be scanned before payment (emergency exception)',
     'where': 'radiology/orders.py · emergency_exception', 'note': 'Authority rule, no amount; the charge stays with Billing. Refunds follow the Billing rules.'},
    {'label': 'Radiology: a radiologist or the Radiology Admin may override a failed safety check (never PC-PNDT Form F)',
     'where': 'radiology/safety.py · override', 'note': 'Clinical authority rule; the protocol itself is approved by the Radiology Admin.'},
]


def _name(u):
    return (u.get_full_name() or u.username) if u else None


def _row_out(r):
    return {'id': str(r.id), 'value': r.value, 'previous_value': r.previous_value, 'status': r.status, 'reason': r.reason,
            'proposed_by': _name(r.proposed_by), 'proposed_by_id': str(r.proposed_by_id), 'proposed_at': r.proposed_at.isoformat(),
            'decided_by': _name(r.decided_by), 'decided_at': r.decided_at.isoformat() if r.decided_at else None,
            'decision_note': r.decision_note, 'consulted_with': r.consulted_with}


def register(user):
    approved = {(r.source, r.key): r for r in LimitApproval.objects.filter(status=ST.APPROVED).select_related('decided_by', 'proposed_by')}
    pending = {(r.source, r.key): r for r in LimitApproval.objects.filter(status=ST.PROPOSED).select_related('proposed_by')}
    rows = []
    for src in SOURCES.values():
        for it in src.items():
            k = (src.source, it['key'])
            a, p = approved.get(k), pending.get(k)
            is_approved = bool(a and _same(a.value, it['value']))
            dept = it.get('department_override') or src.department
            rows.append({'source': src.source, 'key': it['key'], 'department': dept, 'department_name': DEPARTMENT_NAME.get(dept, dept),
                         'label': it['label'], 'value': it['value'], 'display': it['display'], 'shape': it['shape'],
                         'status': 'proposed' if p else ('approved' if is_approved else 'provisional'),
                         'changed_since_approval': bool(a and not is_approved),
                         'approved': _row_out(a) if a else None, 'proposal': _row_out(p) if p else None,
                         'can_decide': bool(p) and authority.holds(user, 'approve_financial_limit') and p.proposed_by_id != user.id})
    return {'rows': rows, 'rules_in_code': RULES_IN_CODE,
            'counts': {'provisional': sum(r['status'] == 'provisional' for r in rows), 'proposed': sum(r['status'] == 'proposed' for r in rows),
                       'approved': sum(r['status'] == 'approved' for r in rows), 'all': len(rows)},
            'can_propose': authority.holds(user, 'propose_financial_limit'), 'can_approve': authority.holds(user, 'approve_financial_limit')}


@transaction.atomic
def propose(actor, source, key, value, reason):
    authority.require(actor, 'propose_financial_limit')
    src = SOURCES.get(source)
    if not src:
        raise ValueError('Unknown limit.')
    current = src.current(key)
    if current is None:
        raise ValueError('That limit no longer exists.')
    if len((reason or '').strip()) < 5:
        raise ValueError('Say why (at least 5 characters), e.g. "confirm the current limit" or the policy reference.')
    value = src.normalise(key, current if value in (None, '') else value)
    if LimitApproval.objects.filter(source=source, key=key, status=ST.PROPOSED).exists():
        raise ValueError('A proposal for this limit is already waiting for Finance.')
    r = LimitApproval.objects.create(source=source, key=key, value=value, previous_value=current, reason=reason.strip()[:255], proposed_by=actor)
    _audit('LIMIT_PROPOSED', r, actor, value=value, previous=current, confirm=_same(value, current))
    return r


@transaction.atomic
def decide(actor, proposal_id, approve, note='', consulted_with=''):
    authority.require(actor, 'approve_financial_limit')
    r = LimitApproval.objects.select_for_update().get(id=proposal_id)
    if r.status != ST.PROPOSED:
        raise ValueError(f'This proposal is already {r.get_status_display().lower()}.')
    if r.proposed_by_id == actor.id:
        raise PermissionError('You proposed this limit, so another Finance approver must decide it.')
    note, consulted_with = (note or '').strip(), (consulted_with or '').strip()
    if approve and len(consulted_with) < 3:
        raise ValueError('Record who in hospital management was consulted (name and role).')
    if not approve and len(note) < 5:
        raise ValueError('Give the reason (at least 5 characters).')
    src = SOURCES[r.source]
    now = timezone.now()
    if approve:
        live = src.current(r.key)
        if not _same(live, r.previous_value) and not _same(live, r.value):
            raise ValueError('The limit was changed since this was proposed; propose it again from its current value.')
        src.apply(r.key, r.value, actor)
        LimitApproval.objects.filter(source=r.source, key=r.key, status=ST.APPROVED).update(status=ST.SUPERSEDED)
        r.status = ST.APPROVED
    else:
        r.status = ST.REJECTED
    r.decided_by, r.decided_at, r.decision_note, r.consulted_with = actor, now, note[:255], consulted_with[:255]
    r.save(update_fields=['status', 'decided_by', 'decided_at', 'decision_note', 'consulted_with'])
    if r.source.startswith('inventory'):
        _sync_inventory_provisional()
    _audit('LIMIT_APPROVED' if approve else 'LIMIT_REJECTED', r, actor, value=r.value, consulted_with=consulted_with, note=note)
    return r


@transaction.atomic
def withdraw(actor, proposal_id):
    r = LimitApproval.objects.select_for_update().get(id=proposal_id)
    if r.status != ST.PROPOSED:
        raise ValueError(f'This proposal is already {r.get_status_display().lower()}.')
    if r.proposed_by_id != actor.id and not authority.holds(actor, 'approve_financial_limit'):
        raise PermissionError('Only the person who proposed it, or Finance, can withdraw it.')
    r.status, r.decided_by, r.decided_at = ST.WITHDRAWN, actor, timezone.now()
    r.save(update_fields=['status', 'decided_by', 'decided_at'])
    _audit('LIMIT_WITHDRAWN', r, actor)
    return r


def _sync_inventory_provisional():
    """Keep Central Inventory's own 'provisional' flags true to the register: off only when Finance approved the value."""
    from apps.inventory.models import InventorySetting
    approved = {(r.source, r.key): r.value for r in LimitApproval.objects.filter(status=ST.APPROVED, source__startswith='inventory')}
    lv = SOURCES['inventory_levels']
    s = InventorySetting.objects.filter(key='approval_levels').first()
    if s:
        ok = all(_same(approved.get(('inventory_levels', it['key'])), it['value']) for it in lv.items())
        if s.provisional == ok:
            s.provisional = not ok
            s.save(update_fields=['provisional'])
    for key in InventorySettings.KEYS:
        st = InventorySetting.objects.filter(key=key).first()
        if st:
            ok = _same(approved.get(('inventory_setting', key)), SOURCES['inventory_setting'].current(key))
            if st.provisional == ok:
                st.provisional = not ok
                st.save(update_fields=['provisional'])
