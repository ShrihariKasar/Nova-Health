"""OT Phase 7 — charges (ot-plan R7, D2; spec §5, O3), stock (OT store) and the Accounts implant register.

Charging from usage, once per surgery, when it is closed (or abandoned):
- PROCEDURE: the procedure's tariff (Billing owns the price, O2). Not charged for an abandoned case (O3).
- THEATRE: started 30-minute blocks of theatre time (wheels in -> wheels out; for an abandoned case, received ->
  abandoned), at the OT-THEATRE-30MIN tariff.
- ANAESTHESIA: the tariff for the anaesthesia type (none for local; for an abandoned case only if anaesthesia started).
- CONSUMABLE / IMPLANT: every recorded, not voided line — at the item's price when it came from the item list, else
  marked unpriced for Billing to price.
D2: ITEMISED charges every line; PACKAGE posts the package price once and shows the lines the package covers at nil
(the package's inclusion items decide; anything excluded or beyond the allowance is charged at tariff). Every line
is kept (OtChargeLine) either way. Lines go to the admission's running bill (IPD ledger, OT_PROCEDURE) — or, with no
admission, to the patient's pending charges. Charging never blocks closing (R6): a missing price is a flagged line.

Stock: a consumable or implant chosen from the item list is taken from the OT store at once (earliest expiry first)
and put back if the entry is voided. An implant is also written to the Accounts implant register for vendor-bill
matching. Not here yet: the Pharmacy narcotics register for anaesthesia drugs, and the ED bill roll-over."""
import math
from decimal import Decimal, InvalidOperation

from django.db import transaction
from django.utils import timezone

from apps.accounts.models import RoleType
from apps.audit.models import AuditLog

from .models import IntraOpKind, OtChargeLine, SurgeryStatus
from .permissions import can_manage_masters
from .services import OtDenied, OtError, _get

OT_STORE = 'OT-STORE'
THEATRE_TARIFF = 'OT-THEATRE-30MIN'
BLOCK_MINUTES = 30
# created on first use with no price, for Billing to price (9 Dec 2026, gap §30.6 I5: no made-up starting prices);
# until then the line is flagged "price to be set by Billing". Billing owns them (like the procedure prices, O2)
DEFAULT_TARIFFS = {
    THEATRE_TARIFF: 'Operation theatre time (per 30 min)',
    'OT-ANAES-GENERAL': 'Anaesthesia: general',
    'OT-ANAES-SPINAL': 'Anaesthesia: spinal',
    'OT-ANAES-EPIDURAL': 'Anaesthesia: epidural',
    'OT-ANAES-REGIONAL': 'Anaesthesia: regional block',
    'OT-ANAES-SEDATION': 'Anaesthesia: sedation',
}
BILLING_ROLES = {RoleType.BILLING_SUPERVISOR, RoleType.BILLING_ADMIN, RoleType.BILLING_MANAGER}
MODES = ('ITEMISED', 'PACKAGE')


def _tariff(code):
    from apps.billing.models import TariffMaster
    t = TariffMaster.objects.filter(code=code).first()
    if t or code not in DEFAULT_TARIFFS:
        return t
    return TariffMaster.objects.create(code=code, name=DEFAULT_TARIFFS[code], department='OT', base_price=Decimal('0'), owner_department='BILLING')


def _procedure_tariff(s):
    from apps.billing.models import TariffMaster
    from apps.billing.services import DepartmentTariffSyncService
    p = s.procedure
    return TariffMaster.objects.filter(code=p.code).first() or DepartmentTariffSyncService.sync_ot_procedure_tariff(p)


def line_dict(l):
    return {'id': str(l.id), 'kind': l.kind, 'code': l.code, 'description': l.description, 'quantity': l.quantity,
            'unitPrice': str(l.unit_price), 'amount': str(l.amount), 'inPackage': l.in_package, 'unpriced': l.unpriced,
            'postedTo': l.posted_to}


def summary(s):
    lines = list(s.charge_lines.all())
    return {'mode': s.billing_mode, 'package': {'code': s.package.code, 'name': s.package.name, 'price': str(s.package.package_price)} if s.package_id else None,
            'postedAt': s.charges_posted_at.isoformat() if s.charges_posted_at else None, 'lines': [line_dict(l) for l in lines],
            'total': str(sum((l.amount for l in lines), Decimal('0'))), 'unpriced': sum(1 for l in lines if l.unpriced)}


# ---------------------------------------------------------------- D2: billing mode

@transaction.atomic
def set_billing(actor, sid, d):
    """ITEMISED, or PACKAGE with an active Billing package. The OT in-charge or Billing sets it before charges post."""
    from apps.billing.models import ServicePackage
    if not (can_manage_masters(actor) or actor.role in BILLING_ROLES):
        raise OtDenied('The OT in-charge or Billing sets how the surgery is billed.')
    s = _get(sid)
    if s.charges_posted_at:
        raise OtError('The charges are already posted; Billing adjusts the bill from here.')
    mode = str(d.get('mode') or '').upper()
    if mode not in MODES:
        raise OtError('Choose itemised or package billing.')
    pkg = None
    if mode == 'PACKAGE':
        code = str(d.get('packageCode') or '').strip()
        pkg = ServicePackage.objects.filter(code=code, is_active=True).first() if code else None
        if not pkg:
            raise OtError('Choose an active Billing package.')
    s.billing_mode, s.package = mode, pkg
    s.save(update_fields=['billing_mode', 'package', 'updated_at'])
    AuditLog.objects.create(action='OT_BILLING_MODE_SET', entity_name='SurgeryBooking', entity_id=str(s.id), performed_by=actor,
                            details={'mode': mode, 'package': pkg.code if pkg else None})
    return s


# ---------------------------------------------------------------- stock and implant register (at recording time)

def take_from_store(actor, s, d, value):
    """A consumable / implant chosen from the item list: taken from the OT store now; the movements are kept on the entry."""
    from apps.inventory import labstock
    from apps.inventory.models import PharmacyMedicine
    if not d.get('itemId'):
        value['stock'] = 'NOT_TRACKED'
        return value
    item = PharmacyMedicine.all_items.filter(id=d['itemId'], is_active=True).first()
    if not item:
        raise OtError('That item is not in the item list.')
    qty = int(value.get('qty') or 1)
    try:
        moves = labstock.record_use(actor, item.id, qty, f'{s.booking_number} {s.procedure_name}', location_code=OT_STORE)
    except PermissionError as e:
        raise OtDenied(str(e))
    except ValueError as e:                      # StockError is a ValueError: not enough in the OT store
        raise OtError(f'{e} Record it without choosing from the list if it came from elsewhere.')
    value.update(itemId=str(item.id), code=item.item_code, item=item.name, unitPrice=str(item.unit_price), stock='TAKEN',
                 moves=[str(m.id) for m in moves])
    return value


def put_back(actor, entry):
    """A voided consumable / implant from the store goes back on the shelf (same batches)."""
    from apps.inventory import stock
    from apps.inventory.models import PharmacyStockTransaction
    for m in PharmacyStockTransaction.all_movements.select_related('batch', 'location').filter(id__in=entry.value.get('moves') or []):
        stock.move(m.batch, -m.quantity_delta, 'RETURN_RESTOCK', user=actor, reference_type='OT_RETURN', location=m.location,
                   balance_after='batch', notes=f'Voided on {entry.surgery.booking_number}')


def price_of(d):
    if d.get('unitPrice') in (None, ''):
        return None
    try:
        p = Decimal(str(d['unitPrice']))
    except InvalidOperation:
        raise OtError('The price must be a number.')
    if p < 0:
        raise OtError('The price cannot be negative.')
    return str(p)


def register_implant(actor, s, entry):
    from apps.accounting.models import OTImplantUsageRegister
    from apps.organization.numbering import next_doc
    v = entry.value
    OTImplantUsageRegister.objects.create(
        usage_no=next_doc(OTImplantUsageRegister, 'usage_no', f"IMP-{timezone.localtime().strftime('%Y%m%d')}-", 4),
        patient_uhid=s.patient.uhid, patient_name=f'{s.patient.first_name} {s.patient.last_name}'.strip(),
        admission_number=s.admission.admission_number if s.admission_id else '', procedure_name=s.procedure_name,
        theater_type='general_ot', implant_name=v['item'], implant_serial_no=v['serial'], batch_no=v['batch'],
        vendor_name=v.get('vendor') or 'Not recorded', unit_cost=Decimal(str(v.get('unitPrice') or '0')), quantity=1,
        used_at=entry.at, surgeon_name=s.primary_surgeon.user.get_full_name() if s.primary_surgeon_id else '', surgery=s)


def unregister_implant(entry):
    from apps.accounting.models import OTImplantUsageRegister
    row = OTImplantUsageRegister.objects.filter(surgery_id=entry.surgery_id, implant_serial_no=entry.value.get('serial')).first()
    if row and row.is_matched_to_invoice:
        raise OtError('This implant is already matched to a vendor bill in Accounts; Accounts must unmatch it first.')
    if row:
        row.delete()


# ---------------------------------------------------------------- building and posting the charges

def _minutes(s, abandoned):
    from .theatre import _live, _times
    entries = _live(s)
    times = _times(entries)
    if abandoned:
        start = next((e.at for e in s.events.all() if e.to_status == SurgeryStatus.RECEIVED_IN_OT), None)
        end = next((e.at for e in s.events.all() if e.to_status == SurgeryStatus.ABANDONED), timezone.now())
    else:
        start = times['WHEELS_IN'].at if 'WHEELS_IN' in times else None
        end = times['WHEELS_OUT'].at if 'WHEELS_OUT' in times else None
    if not start or not end or end < start:
        return None, entries, times
    return (end - start).total_seconds() / 60, entries, times


def duration_label(minutes):
    """The recorded theatre time as shown on the bill: whole minutes, or "<1 min" for a positive time under a minute
    (decision 9 Nov 2026: never show 0 for time that was spent, never invent one)."""
    if minutes is None:
        return ''
    if 0 < minutes < 1:
        return '<1 min'
    return f'{int(minutes)} min'


def build(s, abandoned=False):
    """The surgery's charge lines (unsaved): [(kind, code, description, qty, unit_price, unpriced, entry)]."""
    minutes, entries, times = _minutes(s, abandoned)
    out = []
    if not abandoned:
        t = _procedure_tariff(s)
        out.append(('PROCEDURE', t.code, f'{s.procedure_name} (surgeon / procedure)', 1, Decimal(t.base_price), False, None))
    if minutes is not None:
        t = _tariff(THEATRE_TARIFF)
        blocks = max(1, math.ceil(minutes / BLOCK_MINUTES))     # a started block counts
        out.append(('THEATRE', t.code, f'Theatre {s.theatre.code if s.theatre else ""} · {duration_label(minutes)}', blocks, Decimal(t.base_price), not t.base_price, None))
    anaes = s.anaesthesia_type
    if anaes and anaes != 'LOCAL' and (not abandoned or 'ANAESTHESIA_START' in times):
        t = _tariff(f'OT-ANAES-{anaes}')
        if t:
            out.append(('ANAESTHESIA', t.code, t.name, 1, Decimal(t.base_price), not t.base_price, None))
    for e in entries:
        if e.voided_at or e.kind not in (IntraOpKind.CONSUMABLE, IntraOpKind.IMPLANT):
            continue
        v = e.value
        price = v.get('unitPrice')
        qty = int(v.get('qty') or 1)
        desc = v['item'] + (f" · SN {v['serial']}" if e.kind == IntraOpKind.IMPLANT else '')
        out.append((e.kind, v.get('code') or ('OT-IMPLANT' if e.kind == IntraOpKind.IMPLANT else 'OT-CONSUMABLE'), desc, qty,
                    Decimal(str(price)) if price not in (None, '') else Decimal('0'), price in (None, ''), e))
    return out


def _covered(s, lines):
    """Under a package: which built lines it absorbs (by service code, within the allowance)."""
    from apps.billing.services import PackageGovernanceService
    used, covered = {}, set()
    for i, (kind, code, *_rest) in enumerate(lines):
        n = used.get(code, 0)
        if PackageGovernanceService.is_service_covered_by_package(s.package, code, n)['covered']:
            covered.add(i)
            used[code] = n + 1
    return covered


def _final_bill_raised(s):
    from apps.billing.models import FinancialDischargeClearance
    return FinancialDischargeClearance.objects.filter(admission_id=s.admission_id, final_invoice__isnull=False).exists()


def _post(s, line, actor):
    # once the stay's final bill is raised a running-bill line would be missed; it goes on as a charge the discharge
    # balance counts and the cashier bills
    if s.admission_id and not _final_bill_raised(s):
        from apps.billing.services import IPDRunningLedgerService
        desc = line.description + (' (in package)' if line.in_package else ' (price to be set by Billing)' if line.unpriced else '')
        e = IPDRunningLedgerService.add_running_charge(s.admission_id, 'OT_PROCEDURE', f'OT {s.booking_number}: {desc}'[:255],
                                                       line.amount, service_code=line.code, quantity=line.quantity,
                                                       unit_price=line.unit_price if not line.in_package else Decimal('0'), user=actor)
        e.reference_id = f'OT:{line.id}'
        e.save(update_fields=['reference_id'])
        line.posted_to, line.posted_ref = 'IPD_LEDGER', str(e.id)
    else:
        from apps.billing.models import BillableChargeItem
        c = BillableChargeItem.objects.create(patient=s.patient, department='OT', service_code=line.code, service_name=line.description,
                                              unit_price=line.unit_price, quantity=line.quantity, total_amount=line.amount,
                                              source_reference_id=f'OT:{line.id}', priority='STAT' if s.urgency == 'EMERGENCY' else 'ROUTINE')
        line.posted_to, line.posted_ref = 'CHARGE_ITEM', str(c.id)
    line.save(update_fields=['posted_to', 'posted_ref'])


def post_charges(s, actor, abandoned=False):
    """Called (in the close / abandon transaction) once per surgery. Returns the lines."""
    if s.charges_posted_at:
        return list(s.charge_lines.all())
    built = build(s, abandoned)
    package = s.billing_mode == 'PACKAGE' and s.package_id and not abandoned
    covered = _covered(s, built) if package else set()
    lines = []
    if package:
        lines.append(OtChargeLine.objects.create(surgery=s, kind='PACKAGE', code=s.package.code, description=f'Package: {s.package.name}',
                                                 quantity=1, unit_price=s.package.package_price, amount=s.package.package_price))
    for i, (kind, code, desc, qty, price, unpriced, entry) in enumerate(built):
        inp = i in covered
        lines.append(OtChargeLine.objects.create(
            surgery=s, kind=kind, code=code, description=desc[:255], quantity=qty, unit_price=price,
            amount=Decimal('0') if inp else price * qty, in_package=inp, unpriced=unpriced and not inp, entry=entry))
    for l in lines:
        _post(s, l, actor)
    s.charges_posted_at = timezone.now()
    s.save(update_fields=['charges_posted_at', 'updated_at'])
    AuditLog.objects.create(action='OT_CHARGES_POSTED', entity_name='SurgeryBooking', entity_id=str(s.id), performed_by=actor,
                            details={'mode': s.billing_mode, 'lines': len(lines), 'total': str(sum((l.amount for l in lines), Decimal('0'))),
                                     'abandoned': abandoned, 'to': lines[0].posted_to if lines else None})
    return lines


def store_items():
    """What the OT store holds now (usable batches), for the nurse to pick from."""
    from django.db.models import Sum
    from apps.inventory.models import StockBalance
    today = timezone.localdate()
    rows = (StockBalance.objects.filter(location__code=OT_STORE, quantity__gt=0, batch__is_quarantined=False, batch__expiry_date__gte=today)
            .values('batch__medicine_id', 'batch__medicine__item_code', 'batch__medicine__name', 'batch__medicine__item_type',
                    'batch__medicine__unit_price').annotate(qty=Sum('quantity')).order_by('batch__medicine__name'))
    return [{'id': str(r['batch__medicine_id']), 'code': r['batch__medicine__item_code'], 'name': r['batch__medicine__name'],
             'type': r['batch__medicine__item_type'], 'unitPrice': str(r['batch__medicine__unit_price']), 'quantity': r['qty']} for r in rows]


# the patient reached the OT but the case is not closed: its charges are not on the bill yet
_OPERATED_OPEN = (SurgeryStatus.RECEIVED_IN_OT, SurgeryStatus.IN_SURGERY, SurgeryStatus.IN_RECOVERY, SurgeryStatus.RETURNED_TO_WARD)


def unclosed_for_admission(admission):
    """Cases of this stay that went to theatre and are not closed: the final bill and the discharge pass wait for them."""
    from .models import SurgeryBooking
    return list(SurgeryBooking.objects.filter(admission=admission, status__in=_OPERATED_OPEN, charges_posted_at__isnull=True))


def discharge_blocker(admission):
    """The message that stops the final bill or the discharge pass, or '' when no surgery is open."""
    open_cases = unclosed_for_admission(admission)
    if not open_cases:
        return ''
    return ' '.join(f'Surgery {s.booking_number} ({s.get_status_display().lower()}) is not closed, so its OT charges are '
                    f'not on the bill yet: {next_step(s)}.' for s in open_cases)


def next_step(s):
    """What the case still waits for, and who does it (so the ward and Billing know whom to ask)."""
    from .recovery import notes_missing
    from .theatre import _live
    surgeon = f'Dr. {s.primary_surgeon.user.get_full_name()}' if s.primary_surgeon and s.primary_surgeon.user else 'the surgeon'
    if s.status == SurgeryStatus.IN_RECOVERY:
        return 'the OT recovery nurse hands the patient over, or a ward nurse receives them (Receive from OT)'
    if s.status != SurgeryStatus.RETURNED_TO_WARD:
        return f'the patient is still in theatre ({s.get_status_display().lower()})'
    gone = notes_missing(s, _live(s))
    who = {'operation note': f'{surgeon} signs the operation note', 'anaesthesia note': 'the anaesthetist signs the anaesthesia note'}
    steps = [who[g] for g in gone] + [f'{surgeon} closes the case in the OT']
    return ', then '.join(steps)
