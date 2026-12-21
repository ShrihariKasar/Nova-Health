"""OPD front desk → billing bridge.

The reception desk issues OPD tokens. Each token is mirrored as a server Appointment so the consultation charge
reaches the cashier queue; a fee the front desk already collected is recorded on the visit (never charged twice),
and a cancelled or no-show visit releases its pending charge.
"""
import re
from decimal import Decimal, InvalidOperation

from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from apps.accounts.models import DoctorProfile
from apps.audit.models import AuditLog
from apps.patients.models import Patient
from .models import BillableChargeItem, ChargeItemStatus, InvoiceStatus, CounterShift, ShiftStatus

# Front-desk queue status → appointment status
STATUS_MAP = {
    'WAITING': 'WAITING', 'HOLD': 'WAITING', 'EMERGENCY': 'WAITING', 'IN_TRIAGE': 'WAITING',
    'TRIAGED': 'TRIAGED', 'READY_FOR_DOCTOR': 'TRIAGED',
    'IN_CONSULTATION': 'IN_CONSULTATION', 'COMPLETED': 'COMPLETED',
    'NO_SHOW': 'CANCELLED', 'CANCELLED': 'CANCELLED',
}
TYPE_MAP = {'WALK_IN': 'WALK_IN', 'SCHEDULED': 'ONLINE', 'ONLINE': 'ONLINE', 'FOLLOW_UP': 'FOLLOW_UP', 'EMERGENCY': 'EMERGENCY'}
# B13: only these roles take OPD fees into their own counter shift at the desk
DESK_SHIFT_ROLES = ('RECEPTIONIST', 'RECEPTION_SUPERVISOR')
GENDER_MAP = {'M': 'MALE', 'MALE': 'MALE', 'F': 'FEMALE', 'FEMALE': 'FEMALE'}


class OpdFrontDeskSyncService:

    @staticmethod
    def _doctor(label: str):
        """'Dr. Anil Menon (Cardiology)' → the matching DoctorProfile, or None when the desk names someone unknown.
        Security review (12 Dec 2026): first and last name must both match one doctor (no last-name-only guess, which
        could price another doctor's fee). Step 19 B4: any split of the name into first and last name, so a two-word first
        name ('Anil Kumar' + 'Menon') matches too; still exactly one doctor."""
        name = re.sub(r'\(.*?\)', '', label or '').replace('Dr.', '').replace('Dr ', '').strip()
        parts = name.split()
        if len(parts) < 2:
            return None
        match = Q()
        for i in range(1, len(parts)):
            match |= Q(user__first_name__iexact=' '.join(parts[:i]), user__last_name__iexact=' '.join(parts[i:]))
        hits = list(DoctorProfile.objects.select_related('user').filter(match).distinct()[:2])
        return hits[0] if len(hits) == 1 else None

    @staticmethod
    def _server_fee(patient, doctor, apt_type):
        """Task 3 (11 Dec 2026): the token's fee from the OPD fee master, as a new visit is priced; None when the desk
        named a doctor the server does not know (nothing to price from, and no made-up price)."""
        if doctor is None:
            return None
        from apps.opd.models import VisitType
        from apps.opd.services import quote_fee, visit_clinic
        visit_type = {'FOLLOW_UP': VisitType.FOLLOW_UP, 'EMERGENCY': VisitType.EMERGENCY}.get(apt_type, VisitType.NEW)
        return quote_fee(patient, doctor, visit_type, clinic=visit_clinic(doctor, None))

    @staticmethod
    def _follow_up_allowed(patient, doctor):
        if doctor is None:
            return False
        from apps.opd.services import follow_up_check, visit_clinic
        return follow_up_check(patient, visit_clinic(doctor, None))[0]

    @staticmethod
    def _patient(token: dict):
        uhid = str(token.get('uhid') or '').strip()
        if not uhid:
            raise ValueError('Token has no UHID.')
        patient = Patient.objects.filter(uhid__iexact=uhid).first()
        if patient:
            return patient
        names = str(token.get('patient') or '').strip().split()
        if not names:
            raise ValueError(f'Patient {uhid} is not registered and the token has no name.')
        return Patient.objects.create(
            uhid=uhid, first_name=names[0], last_name=' '.join(names[1:]) or '-',
            date_of_birth='',  # the desk sends an age, not a date of birth — left blank rather than guessed
            gender=GENDER_MAP.get(str(token.get('gender') or '').upper(), 'OTHER'),
            phone_number=str(token.get('phone') or ''),
            blood_group=token.get('bloodGroup') or None,
        )

    @classmethod
    def sync_token(cls, token: dict, user=None) -> dict:
        from apps.appointments.models import Appointment
        from .services import DepartmentChargeIntegrationService

        ref = str(token.get('id') or token.get('aptNo') or '').strip()
        if not ref:
            raise ValueError('Token has no id.')
        today = timezone.localdate().isoformat()
        status = STATUS_MAP.get(str(token.get('status') or 'WAITING').upper(), 'WAITING')
        desk_paid = bool(token.get('feePaid'))
        with transaction.atomic():
            patient = cls._patient(token)
            apt = Appointment.objects.select_for_update().filter(source='FRONT_DESK', external_ref=ref).first()
            created = apt is None
            if created:
                apt = Appointment(
                    source='FRONT_DESK', external_ref=ref, patient=patient, doctor=cls._doctor(token.get('doctor', '')),
                    appointment_number=f"FD-{(token.get('aptNo') or ref)[-40:]}",
                    appointment_date=str(token.get('date') or today),
                    token_number=int(token.get('token') or 1),
                    type=TYPE_MAP.get(str(token.get('type') or '').upper(), 'WALK_IN'),
                )
                if Appointment.objects.filter(appointment_number=apt.appointment_number).exists():
                    apt.appointment_number = f"FD-{ref[-40:]}"
            if str(token.get('slot') or token.get('time') or ''):
                apt.slot_start_time = str(token.get('slot') or token.get('time'))[:20]
            apt.status = status
            apt.notes = f"Front desk · room {token.get('room') or '—'} · doctor {token.get('doctor') or '—'}"
            previous = apt.desk_payment or {}
            if not created and not previous.get('paid') and not previous.get('priced_by_server'):
                # nothing priced yet (the desk named an unknown doctor): the desk may correct the doctor (review R3)
                apt.doctor = cls._doctor(token.get('doctor', ''))
            if (apt.type == 'FOLLOW_UP' and apt.doctor is not None and not previous.get('priced_by_server')
                    and not cls._follow_up_allowed(patient, apt.doctor)):
                # review R3: a follow-up needs an earlier visit in its window, as on the visit screen; else a new visit.
                # Decided once the doctor is known (Step 19 B5): an unknown doctor leaves the type for the desk to correct
                apt.type = 'WALK_IN'
            if previous.get('paid'):
                # A fee recorded as paid stays paid: no screen un-pays a token, so a later 'not paid' sync must not
                # wipe it, send the fee back to the cashier, or open the way to a new amount (security re-review)
                desk_paid = True
            if desk_paid and previous.get('paid'):
                # Already recorded as paid: a re-sync keeps the amount, mode, receipt and shift as first recorded, so the
                # cash a drawer must hold cannot be changed afterwards (security review, 8 Dec 2026)
                apt.desk_payment = {k: previous[k] for k in ('paid', 'quoted_fee', 'mode', 'receipt', 'shift_id') if k in previous}
                if not apt.desk_payment.get('receipt') and token.get('invoiceNo'):
                    apt.desk_payment['receipt'] = token.get('invoiceNo')
            else:
                # Task 3 (11 Dec 2026): priced on the server, once (a later sync would no longer see registration as
                # due); the amount the browser sends is ignored and a difference is logged
                if previous.get('priced_by_server') and previous.get('quoted_fee') is not None:
                    fee = Decimal(str(previous['quoted_fee']))
                else:
                    fee = cls._server_fee(patient, apt.doctor, apt.type)
                if desk_paid and getattr(user, 'role', None) not in DESK_SHIFT_ROLES:
                    # review R4: only the reception desk marks a fee taken at the desk; a cashier collects it through a
                    # Payment, so the money lands in a drawer and is never cleared with nothing behind it
                    raise ValueError('Only the reception desk marks a fee paid here. Collect it at the cashier.')
                mode = ''
                if desk_paid:
                    from apps.opd.services import DESK_PAYMENT_MODES
                    mode = str(token.get('paymentMode') or '').strip().upper()
                    if mode not in DESK_PAYMENT_MODES:
                        raise ValueError('Choose cash, UPI or card.')
                if desk_paid and fee is None:
                    raise ValueError("The doctor on this token is not known here, so its fee cannot be priced. Choose the doctor again.")
                sent = token.get('totalFee')
                try:
                    sent_amount = Decimal(str(sent)) if sent not in (None, '') else None
                except InvalidOperation:
                    sent_amount = None
                if fee is not None and sent not in (None, '') and sent_amount != fee:
                    AuditLog.objects.create(action='DESK_FEE_MISMATCH', entity_name='Appointment', entity_id=str(apt.id or ''),
                                            performed_by=user if getattr(user, 'is_authenticated', False) else None,
                                            details={'token': ref, 'sent': str(sent), 'priced': str(fee)})
                apt.desk_payment = {
                    'paid': desk_paid,
                    'quoted_fee': float(fee) if fee is not None else None,
                    'priced_by_server': fee is not None,
                    'mode': mode,
                    'receipt': token.get('invoiceNo') or '',
                }
                if desk_paid and getattr(user, 'role', None) in DESK_SHIFT_ROLES:
                    # B13: the fee counts in the counter shift of the desk user taking it, decided once, now (unpaid ->
                    # paid); no open shift, no stamp, so it never lands in a later shift. Only the desk's own drawer;
                    # a cashier's takings are Payments.
                    open_shift = CounterShift.objects.filter(cashier=user, status=ShiftStatus.OPEN).only('id').first()
                    if not open_shift:
                        # Step 3 OPD (9 Dec 2026): as on the token screens (L6), no open shift, no money at the desk.
                        # The whole token is refused (rolled back) and reported in the batch's errors.
                        raise ValueError('Open your counter shift before taking money at the desk.')
                    apt.desk_payment['shift_id'] = str(open_shift.id)
            if desk_paid and previous.get('reconciled'):
                # The supervisor already took this cash into billing; a re-sync from the desk never undoes that
                apt.desk_payment['reconciled'] = previous['reconciled']
            apt.save()

            pending = BillableChargeItem.objects.filter(department='OPD', source_reference_id=str(apt.id), status=ChargeItemStatus.PENDING)
            if status == 'CANCELLED' or desk_paid:
                # No-show releases the charge; a fee taken at the desk must never be collected again at the cashier
                released = pending.update(status=ChargeItemStatus.CANCELLED)
                charge_state = 'PAID_AT_DESK' if desk_paid else 'CANCELLED'
            elif apt.desk_payment.get('quoted_fee') is None:
                # no doctor the server knows: no charge rather than a made-up price (Task 3)
                released = 0
                charge_state = 'NO_DOCTOR'
            else:
                DepartmentChargeIntegrationService.emit_opd_consultation_charge(apt, fee=apt.desk_payment['quoted_fee'])
                released = 0
                charge_state = 'TO_COLLECT'
            from apps.opd.services import sync_from_desk
            visit = sync_from_desk(apt, token, user=user)
        return {'appointment': apt.appointment_number, 'created': created, 'charge': charge_state, 'released': released,
                'visit': visit.visit_number if visit else None, 'visit_id': str(visit.id) if visit else None}

    @classmethod
    def sync_tokens(cls, tokens: list, user=None) -> dict:
        results, errors = [], []
        for t in tokens or []:
            try:
                results.append(cls.sync_token(t, user=user))
            except Exception as exc:  # one bad token never blocks the rest of the queue
                errors.append({'token': (t or {}).get('id') or (t or {}).get('aptNo'), 'error': str(exc)})
        return {'synced': len(results), 'results': results, 'errors': errors}

    @staticmethod
    def visit_billing(apt) -> dict:
        """How this visit stands with the cashier."""
        desk = apt.desk_payment or {}
        charge = BillableChargeItem.objects.select_related('invoice').filter(department='OPD', source_reference_id=str(apt.id)).order_by('-created_at').first()
        if desk.get('paid'):
            return {'state': 'PAID_AT_DESK', 'amount': desk.get('quoted_fee'), 'invoice': desk.get('receipt') or '', 'mode': desk.get('mode') or '',
                    'reconciled': desk.get('reconciled') or None}
        if not charge:
            return {'state': 'NO_CHARGE', 'amount': None, 'invoice': '', 'mode': ''}
        amount = float(charge.total_amount)
        if charge.status == ChargeItemStatus.PENDING:
            return {'state': 'TO_COLLECT', 'amount': amount, 'invoice': '', 'mode': '', 'charge_id': str(charge.id)}
        if charge.status == ChargeItemStatus.CANCELLED:
            return {'state': 'CANCELLED', 'amount': amount, 'invoice': '', 'mode': ''}
        inv = charge.invoice
        if inv and inv.status == InvoiceStatus.PAID:
            return {'state': 'PAID', 'amount': amount, 'invoice': inv.invoice_number, 'mode': ''}
        if inv and inv.status == InvoiceStatus.DRAFT:
            return {'state': 'DRAFT', 'amount': amount, 'invoice': inv.invoice_number, 'mode': ''}
        return {'state': 'BILLED', 'amount': amount, 'invoice': inv.invoice_number if inv else '', 'mode': '', 'balance': float(inv.balance) if inv else None}

    @classmethod
    def list_visits(cls, date: str = None) -> dict:
        from apps.appointments.models import Appointment
        day = date or timezone.localdate().isoformat()
        rows = []
        qs = Appointment.objects.select_related('patient', 'doctor__user').filter(appointment_date=day).order_by('token_number', 'created_at')
        for apt in qs:
            p = apt.patient
            doc = apt.doctor
            rows.append({
                'id': str(apt.id),
                'appointment_number': apt.appointment_number,
                'token': apt.token_number,
                'source': apt.source,
                'type': apt.type,
                'status': apt.status,
                'slot': apt.slot_start_time,
                'patient_id': str(p.id), 'patient_name': f"{p.first_name} {p.last_name}".strip(), 'uhid': p.uhid, 'mobile': p.phone_number,
                'doctor': (f"Dr. {doc.user.get_full_name()}" if doc and doc.user else ''),
                'department': doc.department if doc else '',
                'quoted_fee': (apt.desk_payment or {}).get('quoted_fee'),
                'created_at': apt.created_at.isoformat(),
                'billing': cls.visit_billing(apt),
            })
        return {'date': day, 'visits': rows}

    @classmethod
    def reconcile_desk_cash(cls, appointment_ids: list, user, note: str = '') -> dict:
        """Billing supervisor confirms the fees the front desk collected were handed over to billing.

        Stamps each desk-paid visit once (who, when, note) and writes one audit event for the batch. Visits not paid at
        the desk, or already reconciled, are skipped and reported back.
        """
        from apps.appointments.models import Appointment
        from .models import AuditEventType, AuditSeverity
        from .services import SupervisorGovernanceService

        ids = [str(i) for i in (appointment_ids or []) if i][:500]
        if not ids:
            raise ValueError('Select at least one visit paid at the front desk.')
        name = (user.get_full_name() or user.username) if user else 'Supervisor'
        stamp = {'by': name, 'by_id': str(user.id) if user else '', 'at': timezone.localtime().isoformat(), 'note': (note or '').strip()[:200]}
        done, skipped, total, modes = [], [], 0.0, {}
        with transaction.atomic():
            for apt in Appointment.objects.select_for_update().filter(id__in=ids):
                desk = dict(apt.desk_payment or {})
                if not desk.get('paid') or desk.get('reconciled'):
                    skipped.append(apt.appointment_number)
                    continue
                desk['reconciled'] = stamp
                apt.desk_payment = desk
                apt.save(update_fields=['desk_payment'])
                try:
                    amount = float(desk.get('quoted_fee') or 0)
                except (TypeError, ValueError):
                    amount = 0.0
                total += amount
                mode = (desk.get('mode') or 'CASH').upper()
                modes[mode] = modes.get(mode, 0.0) + amount
                done.append(apt.appointment_number)
            if done:
                split = ' · '.join(f"{m.title()} {v:,.2f}" for m, v in sorted(modes.items()))
                SupervisorGovernanceService.audit(
                    AuditEventType.CASH_PICKUP, 'Front-desk OPD fees received',
                    f"{len(done)} visit(s) · {total:,.2f} ({split}){' · ' + stamp['note'] if stamp['note'] else ''}",
                    AuditSeverity.MEDIUM if total >= 10000 else AuditSeverity.LOW, user, reference=f"OPD-DESK-{timezone.localdate():%Y%m%d}",
                )
        return {'reconciled': done, 'skipped': skipped, 'total': round(total, 2), 'by_mode': {k: round(v, 2) for k, v in modes.items()}, 'stamp': stamp}


def desk_fees_for_shift(shift) -> list:
    """B13: OPD fees the reception desk took into this counter shift, for the shift register (old desk sync
    FRONT_DESK and, since 9 Dec 2026 (step 3 L5), the OPD token screens' own appointments, source OPD):
    [{'at', 'ref', 'tender', 'amount' (Decimal), 'detail'}]. Read by CounterShiftControlService.compute_register."""
    from apps.appointments.models import Appointment
    rows = []
    for apt in Appointment.objects.filter(source__in=('FRONT_DESK', 'OPD'), desk_payment__shift_id=str(shift.id)).select_related('patient'):
        desk = apt.desk_payment or {}
        if not desk.get('paid'):
            continue
        try:
            amount = Decimal(str(desk.get('quoted_fee') or 0)).quantize(Decimal('0.01'))
        except (InvalidOperation, ValueError):
            amount = Decimal('0.00')
        if amount <= 0:
            continue
        who = f"{apt.patient.first_name} {apt.patient.last_name}".strip() if apt.patient else ''
        rows.append({'at': apt.updated_at, 'ref': desk.get('receipt') or apt.appointment_number,
                     'tender': (desk.get('mode') or 'CASH').upper(), 'amount': amount, 'detail': f"OPD fee at the desk · {who}".strip(' ·')})
    return rows
