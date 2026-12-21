"""F59: OTC discount policy. Limits live in the pharmacy department settings (Pharmacy Admin edits them):

- up to `otcDiscSelf` (default 5%)        : the pharmacist may give it
- up to `otcDisc`     (default 10%)       : a pharmacy admin approves
- above that, or a price below cost       : a hospital admin approves

Every discount needs a reason. Approval is given at the counter by the approver entering their own password, and nobody
approves their own sale. The authorised price, the discount, the reason and the approver are stored and audited.
"""
import re
from decimal import Decimal

from apps.accounts.models import RoleType

SELF_KEY, ADMIN_KEY = 'otcDiscSelf', 'otcDisc'
DEFAULTS = {SELF_KEY: Decimal('5'), ADMIN_KEY: Decimal('10')}
TIERS = ('PHARMACIST', 'PHARMACY_ADMIN', 'HOSPITAL_ADMIN')


class DiscountRefused(ValueError):
    pass


def _pct(text, default):
    m = re.search(r'\d+(?:\.\d+)?', str(text or ''))
    return Decimal(m.group(0)) if m else default


def limits():
    from .models import PharmacyDepartmentSetting
    PharmacyDepartmentSetting.objects.get_or_create(setting_key=SELF_KEY, defaults={
        'name': 'OTC discount the pharmacist may give', 'scope': 'OTC', 'value_type': 'STRING', 'string_val': '5%',
        'description': 'Above this a pharmacy admin approves (F59)', 'last_changed_by': 'System · F59 default'})
    vals = dict(PharmacyDepartmentSetting.objects.filter(setting_key__in=[SELF_KEY, ADMIN_KEY]).values_list('setting_key', 'string_val'))
    own = _pct(vals.get(SELF_KEY), DEFAULTS[SELF_KEY])
    admin = max(_pct(vals.get(ADMIN_KEY), DEFAULTS[ADMIN_KEY]), own)
    return own, admin


def validate_setting(key, value):
    """Settings edits: a percentage between 0 and 100, and the pharmacist limit never above the admin limit."""
    if key not in (SELF_KEY, ADMIN_KEY):
        return
    pct = _pct(value, None)
    if pct is None or not (Decimal('0') <= pct <= Decimal('100')):
        raise DiscountRefused('Enter the limit as a percentage between 0 and 100.')
    own, admin = limits()
    if (key == SELF_KEY and pct > admin) or (key == ADMIN_KEY and pct < own):
        raise DiscountRefused('The pharmacist limit cannot be above the pharmacy admin limit.')


def required_tier(max_pct, below_cost):
    own, admin = limits()
    if below_cost or max_pct > admin:
        return 'HOSPITAL_ADMIN'
    if max_pct > own:
        return 'PHARMACY_ADMIN'
    return 'PHARMACIST'


def tier_of(user):
    from apps.organization.access import scoped_role
    role = getattr(user, 'role', None)
    if getattr(user, 'is_superuser', False) or role in (RoleType.HOSPITAL_ADMIN, RoleType.SUPER_ADMIN):
        return 'HOSPITAL_ADMIN'
    if scoped_role(user, 'PHARMACY') == RoleType.DEPARTMENT_ADMIN:
        return 'PHARMACY_ADMIN'
    return 'PHARMACIST'


def authorise(seller, lines, sale_data):
    """`lines`: [(medicine, qty, pct, unit_price, unit_cost)]. Returns (approver or None, tier, reason); raises if refused."""
    from django.contrib.auth import get_user_model
    pcts = [l[2] for l in lines]
    if any(p < 0 or p > 100 for p in pcts):
        raise DiscountRefused('A discount must be between 0% and 100%.')
    if not any(p > 0 for p in pcts):
        return None, 'PHARMACIST', ''
    reason = str(sale_data.get('discount_reason') or '').strip()
    if len(reason) < 5:
        raise DiscountRefused('Give the reason for the discount.')
    below_cost = any(p > 0 and price * (1 - p / Decimal('100')) < (cost or 0) for _, _, p, price, cost in lines)
    need = required_tier(max(pcts), below_cost)
    if need == 'PHARMACIST':
        return None, need, reason
    approver_id = sale_data.get('discount_approver_id')
    password = sale_data.get('discount_approver_password')
    label = 'a pharmacy admin' if need == 'PHARMACY_ADMIN' else 'a hospital admin'
    why = 'below the cost price' if below_cost else f'{max(pcts)}%'
    if not approver_id or not password:
        raise DiscountRefused(f'A discount of {why} needs approval by {label}: they enter their own password.')
    approver = get_user_model().objects.filter(id=approver_id, is_active=True).first()
    if not approver or not approver.check_password(str(password)):
        raise DiscountRefused('Approver password is incorrect.')
    if approver.id == seller.id:
        raise DiscountRefused('You cannot approve your own discount.')
    if TIERS.index(tier_of(approver)) < TIERS.index(need):
        raise DiscountRefused(f'{approver.get_full_name() or approver.username} cannot approve {why}; it needs {label}.')
    return approver, need, reason


def policy_for_counter():
    """What the OTC screen needs: the two limits and who can approve above each (never the caller; filtered on screen)."""
    from apps.accounts.models import User
    own, admin = limits()
    approvers = []
    for u in User.objects.filter(is_active=True, role__in=[RoleType.DEPARTMENT_ADMIN, RoleType.HOSPITAL_ADMIN, RoleType.SUPER_ADMIN]):
        t = tier_of(u)
        if t != 'PHARMACIST':
            approvers.append({'id': str(u.id), 'name': u.get_full_name() or u.username, 'tier': t})
    return {'pharmacist_limit': float(own), 'pharmacy_admin_limit': float(admin), 'approvers': approvers}
