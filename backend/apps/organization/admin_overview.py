"""Hospital Admin overview: live, hospital-wide figures read from each department's own records (read-only).

Every number comes from the database at the moment of the request; nothing is estimated or typed in. A department
whose records can't be read is reported as unavailable rather than shown as zero.
"""
from datetime import timedelta
from decimal import Decimal

from django.db.models import Count, Q, Sum
from django.utils import timezone


def _safe(fn):
    try:
        return fn()
    except Exception:  # a department app that isn't migrated or has no data yet
        return None


def _patients(today):
    from apps.patients.models import Patient
    a = Patient.objects.filter(is_deleted=False).aggregate(total=Count('id'), today=Count('id', filter=Q(created_at__date=today)))
    return {'total': a['total'], 'registered_today': a['today']}


def _opd(today):
    from apps.opd.models import CLOSED_STATUSES, OpdVisit, VisitStatus
    a = OpdVisit.objects.filter(visit_date=today).aggregate(
        n=Count('id'), done=Count('id', filter=Q(status__in=[VisitStatus.COMPLETED, VisitStatus.CHECKED_OUT])),
        waiting=Count('id', filter=~Q(status__in=CLOSED_STATUSES)),
        gone=Count('id', filter=Q(status__in=[VisitStatus.NO_SHOW, VisitStatus.CANCELLED])))
    return {'visits_today': a['n'], 'completed': a['done'], 'in_queue': a['waiting'], 'no_show_or_cancelled': a['gone']}


def _billing(today):
    from apps.billing.models import Invoice, Payment
    pays = Payment.objects.filter(payment_date__date=today, payment_status='SUCCESS')
    a = pays.aggregate(n=Count('id'), s=Sum('amount'))
    return {'payments_today': a['n'] or 0, 'collected_today': str(a['s'] or Decimal('0')),
            'unpaid_invoices': Invoice.objects.filter(status__in=['UNPAID', 'PARTIALLY_PAID']).count()}


def _lab(today):
    from apps.lab.models import LabOrder, LabOrderStatus
    a = LabOrder.objects.exclude(status=LabOrderStatus.CANCELLED).aggregate(
        today=Count('id', filter=Q(ordered_at__date=today)),
        signoff=Count('id', filter=Q(status__in=[LabOrderStatus.RESULTS_ENTERED, 'RESULT_ENTERED', 'VALIDATED'])),
        critical=Count('id', filter=Q(is_flagged_critical=True, critical_acknowledged_at__isnull=True)))
    return {'orders_today': a['today'], 'awaiting_signoff': a['signoff'], 'critical_unacknowledged': a['critical']}


def _pharmacy(today):
    from apps.pharmacy.models import DispenseOrderStatus, PharmacyDispenseOrder
    open_states = [DispenseOrderStatus.PENDING, DispenseOrderStatus.UNDER_REVIEW, DispenseOrderStatus.VERIFIED,
                   DispenseOrderStatus.AWAITING_STOCK, DispenseOrderStatus.PARTIALLY_DISPENSED]
    a = PharmacyDispenseOrder.objects.aggregate(today=Count('id', filter=Q(dispensed_at__date=today)),
                                                open=Count('id', filter=Q(status__in=open_states)))
    return {'dispensed_today': a['today'], 'open_orders': a['open']}


def _reception(today):
    from apps.appointments.models import Appointment
    from apps.patients.models import Patient
    appts = Appointment.objects.filter(appointment_date=today.isoformat())
    c = {r['status']: r['n'] for r in appts.values('status').annotate(n=Count('id'))}
    return {'registered_today': Patient.objects.filter(is_deleted=False, created_at__date=today).count(),
            'appointments_today': sum(c.values()), 'waiting': c.get('WAITING', 0) + c.get('TRIAGED', 0),
            'cancelled': c.get('CANCELLED', 0)}


def _accounts(today):
    """Accounts work waiting: journals for approval, vendor bills falling due, money owed to the hospital, open
    exceptions and whether last month is closed. Read-only."""
    from datetime import timedelta
    from apps.accounting.models import FinancialException, Journal, PeriodLock, Receivable, VendorBill
    open_bills = VendorBill.objects.exclude(status__in=['paid', 'rejected', 'cancelled', 'draft'])
    overdue = open_bills.filter(due_date__lt=today).aggregate(n=Count('id'), s=Sum('net_payable'))
    due7 = open_bills.filter(due_date__gte=today, due_date__lte=today + timedelta(days=7)).aggregate(n=Count('id'), s=Sum('net_payable'))
    recv = Receivable.objects.filter(status__in=['open', 'partially_settled', 'disputed'])
    owed = recv.aggregate(s=Sum('outstanding_amount'))['s'] or Decimal('0')
    old = recv.filter(aging_bucket='90_plus').aggregate(s=Sum('outstanding_amount'))['s'] or Decimal('0')
    exc = FinancialException.objects.exclude(status='closed').aggregate(n=Count('id'), crit=Count('id', filter=Q(severity='Critical')))
    last_month = (today.replace(day=1) - timedelta(days=1)).strftime('%Y-%m')
    lock = PeriodLock.objects.filter(period_type='month', period_key=last_month).first()
    return {'journals_waiting': Journal.objects.filter(status__in=['submitted', 'in_approval']).count(),
            'bills_overdue': overdue['n'] or 0, 'bills_overdue_amount': str(overdue['s'] or Decimal('0')),
            'bills_due_7d': due7['n'] or 0, 'bills_due_7d_amount': str(due7['s'] or Decimal('0')),
            'receivables_outstanding': str(owed), 'receivables_90_plus': str(old),
            'exceptions_open': exc['n'], 'exceptions_critical': exc['crit'],
            'last_month': last_month, 'last_month_status': lock.status if lock else 'open'}


def _inventory(today):
    """Hospital stock (every store, every item): value at cost, expiry, items below their minimum, purchase orders
    and requisitions still open. Read-only."""
    from datetime import timedelta
    from django.db.models import F
    from apps.inventory.models import PharmacyBatch, PharmacyPurchaseOrder, Requisition, RequisitionStatus
    from apps.inventory.requisitions import reorder_alerts
    worth = F('available_quantity') * F('cost_price')
    live = PharmacyBatch.all_batches.filter(available_quantity__gt=0)
    expired = Q(expiry_date__lt=today)
    b = live.aggregate(v=Sum(worth), n=Count('id'), xn=Count('id', filter=expired), xv=Sum(worth, filter=expired),
                       soon=Count('id', filter=Q(expiry_date__gte=today, expiry_date__lte=today + timedelta(days=90))))
    pos = PharmacyPurchaseOrder.objects.exclude(status__in=['COMPLETED', 'CANCELLED', 'DRAFT']).aggregate(
        n=Count('id'), late=Count('id', filter=Q(expected_delivery_date__lt=today)))
    q = lambda v: str(Decimal(v or 0).quantize(Decimal('0.01')))  # noqa: E731
    return {'stock_value': q(b['v']), 'batches': b['n'],
            'expired_batches': b['xn'], 'expired_value': q(b['xv']),
            'expiring_90d': b['soon'],
            'below_minimum': len(reorder_alerts()),
            'open_purchase_orders': pos['n'], 'late_purchase_orders': pos['late'],
            'requisitions_waiting': Requisition.objects.filter(status=RequisitionStatus.SUBMITTED).count()}


def _emergency(today):
    from apps.emergency.command import summary_card
    return summary_card(today)


def _ipd():
    from apps.audit.models import AuditLog
    from apps.ipd.models import IN_HOSPITAL_STATUSES, AdmissionReferralAdvice, InpatientAdmission
    today = timezone.localdate()
    inside = Q(status__in=IN_HOSPITAL_STATUSES)
    a = InpatientAdmission.objects.aggregate(
        now=Count('id', filter=inside), ot=Count('id', filter=inside & Q(status__in=['PRE_OP', 'IN_OT', 'POST_OP'])),
        going=Count('id', filter=inside & Q(status='DISCHARGE_INITIATED')),
        came=Count('id', filter=Q(admission_date__date=today)), left=Count('id', filter=Q(discharge_date__date=today)))
    return {'admitted_now': a['now'],   # everyone in a bed, including those in theatre or on the way out
            'in_theatre_or_recovery': a['ot'],
            'discharge_in_progress': a['going'],
            'admitted_today': a['came'],
            'discharged_today': a['left'],
            'referrals_waiting': AdmissionReferralAdvice.objects.filter(status='PENDING_ADMISSION').count(),
            # overrides are exceptions the admin supervises: who skipped a discharge gate, and why
            'gate_overrides_7d': AuditLog.objects.filter(action='IPD_DISCHARGE_GATES_OVERRIDDEN',
                                                         created_at__date__gte=today - timedelta(days=6)).count()}


def _ot(today):
    from apps.ot.models import SurgeryBooking, TheatreRelease
    now = timezone.now()
    on_list = Q(scheduled_start__date=today)
    a = SurgeryBooking.objects.aggregate(
        req=Count('id', filter=Q(status='REQUESTED')),
        listed=Count('id', filter=on_list & ~Q(status__in=['CANCELLED', 'ABANDONED'])),
        theatre=Count('id', filter=Q(status__in=['RECEIVED_IN_OT', 'IN_SURGERY'])),
        recovery=Count('id', filter=Q(status='IN_RECOVERY')),
        late=Count('id', filter=on_list & Q(status='SCHEDULED', scheduled_start__lt=now)),
        cancelled=Count('id', filter=on_list & Q(status='CANCELLED')))
    return {'requests_waiting': a['req'], 'on_list_today': a['listed'], 'in_theatre_now': a['theatre'],
            'in_recovery': a['recovery'], 'late_starts': a['late'], 'cancelled_today': a['cancelled'],
            'emergency_theatre_released': TheatreRelease.objects.filter(revoked_at__isnull=True, starts_at__lte=now, ends_at__gte=now).count()}


def _hr(today):
    """Workforce status only: the Hospital Admin has no salary access (payroll amounts stay with HR and Accounts)."""
    from apps.hr.models import AttendanceRecord, PayrollRun, WorkerExitRecord
    from apps.organization.models import StaffJoiningRequest, StaffLeaveRequest
    att = {r['status']: r['n'] for r in AttendanceRecord.objects.filter(date=today).values('status').annotate(n=Count('id'))}
    run = PayrollRun.objects.order_by('-created_at').first()
    leave = StaffLeaveRequest.objects.aggregate(
        off=Count('id', filter=Q(kind='LEAVE', status='APPROVED', start__lte=today, end__gte=today)),
        waiting=Count('id', filter=Q(status='PENDING')))
    return {'on_leave_today': leave['off'],
            'leave_requests_waiting': leave['waiting'],
            'joining_requests_waiting': StaffJoiningRequest.objects.filter(status='PENDING').count(),
            'exits_in_progress': WorkerExitRecord.objects.exclude(status__in=['REVOKED_AND_CLOSED', 'WITHDRAWN']).count(),
            'present_today': att.get('PRESENT', 0) + att.get('LATE', 0) + att.get('HALF_DAY', 0),
            'absent_today': att.get('ABSENT', 0), 'missed_checkout': att.get('MISSED_CHECKOUT', 0),
            'payroll_status': run.get_status_display() if run else None}


def _radiology(today):
    from apps.radiology.models import RadiologyOrder, RadiologyReport
    o = RadiologyOrder.objects.aggregate(today=Count('id', filter=Q(ordered_at__date=today)),
                                         scan=Count('id', filter=Q(status__in=['ORDERED', 'SCHEDULED', 'QUEUED', 'ARRIVED'])),
                                         report=Count('id', filter=Q(status='SCANNED')))
    r = RadiologyReport.objects.filter(signed_at__date=today).aggregate(
        signed=Count('id', filter=Q(status='SIGNED')), critical=Count('id', filter=Q(critical=True)))
    return {'ordered_today': o['today'], 'waiting_scan': o['scan'], 'waiting_report': o['report'],
            'reported_today': r['signed'], 'critical_today': r['critical']}


def _auditors():
    """External / internal auditors who can read the books right now (granted by the Finance Controller or CFO)."""
    from apps.accounting.models import AuditorAccessGrant
    now = timezone.now()
    grants = AuditorAccessGrant.objects.select_related('auditor', 'engagement', 'granted_by').filter(
        revoked_at__isnull=True, valid_from__lte=now, valid_until__gte=now).order_by('valid_until')
    return [{'auditor': g.auditor.get_full_name() or g.auditor.username, 'email': g.auditor.email,
             'engagement': str(g.engagement), 'until': g.valid_until.isoformat(),
             'granted_by': (g.granted_by.get_full_name() or g.granted_by.username)} for g in grants]


def _clinics(today):
    """Departments created from the OPD-style template: their patients today and prices waiting for Billing."""
    from apps.organization import clinics
    from apps.organization.models import Department, DepartmentService
    out = []
    for d in Department.objects.filter(template=clinics.CLINIC).order_by('name'):
        visits = list(clinics._visits(d, today).values_list('status', flat=True))
        out.append({'code': d.code, 'name': d.name, 'active': d.is_active, 'surgical': d.is_surgical,
                    'visits_today': len(visits), 'done': sum(1 for v in visits if v in ('COMPLETED', 'CHECKED_OUT')),
                    'staff': clinics._posted(d).count(),
                    'prices_waiting': DepartmentService.objects.filter(department=d, status='PENDING').count()})
    return out


def _beds():
    from apps.organization.models import Bed
    c = {r['status']: r['n'] for r in Bed.objects.values('status').annotate(n=Count('id'))}
    return {'total': sum(c.values()), 'occupied': c.get('OCCUPIED', 0), 'available': c.get('AVAILABLE', 0),
            'reserved': c.get('RESERVED', 0), 'maintenance': c.get('MAINTENANCE', 0)}


def _staff():
    from apps.accounts.models import RoleType, User
    from apps.organization.models import StaffDepartmentAssignment
    by_role, inactive = {}, 0
    for r in User.objects.exclude(role=RoleType.PATIENT).values('role', 'is_active').annotate(n=Count('id')).order_by():
        if r['is_active']:
            by_role[r['role']] = r['n']
        else:
            inactive += r['n']
    labels = dict(RoleType.choices)
    return {'active_accounts': sum(by_role.values()),
            'inactive_accounts': inactive,
            'by_role': sorted(({'role': k, 'label': labels.get(k, k), 'count': v} for k, v in by_role.items()),
                              key=lambda x: -x['count']),
            'department_assignments': StaffDepartmentAssignment.objects.filter(is_active=True).count()}


def _departments():
    from apps.organization.departments_admin import job_catalogue   # doctor-access Phase 3: the Assign dialog's jobs
    from apps.organization import clinics
    from apps.organization.models import Department, StaffDepartmentAssignment
    assigned = {r['department_id']: r['n'] for r in StaffDepartmentAssignment.objects.filter(is_active=True)
                .values('department_id').annotate(n=Count('id'))}
    return [{'id': str(d.id), 'code': d.code, 'name': d.name, 'type': d.department_type, 'active': d.is_active,
             'head': d.head_of_department, 'assigned_staff': assigned.get(d.id, 0), 'jobs': job_catalogue(d),
             # a template department takes only the roles switched on (the Add staff form offers just those)
             'roles': clinics.allowed_roles(d) if clinics.is_clinic(d) else None}
            for d in Department.objects.order_by('name')]


def _recent_activity(limit=15):
    from apps.audit.models import AuditLog
    out = []
    for a in AuditLog.objects.select_related('performed_by').order_by('-created_at')[:limit]:
        u = a.performed_by
        out.append({'id': str(a.id), 'action': a.action, 'entity': a.entity_name, 'entity_id': a.entity_id,
                    'by': (u.get_full_name() or u.username) if u else 'System', 'by_role': getattr(u, 'role', '') if u else '',
                    'at': a.created_at.isoformat(), 'details': a.details or {}})
    return out


def _in_thread(fn):
    # a worker thread gets its own database connection; close it so threads don't leave connections open
    from django.db import connections
    try:
        return _safe(fn)
    finally:
        connections.close_all()


def build():
    from concurrent.futures import ThreadPoolExecutor
    from django.db import connection
    today = timezone.localdate()
    sections = {
        'patients': lambda: _patients(today),
        'opd': lambda: _opd(today),
        'billing': lambda: _billing(today),
        'lab': lambda: _lab(today),
        'pharmacy': lambda: _pharmacy(today),
        'reception': lambda: _reception(today),
        'accounts': lambda: _accounts(today),
        'inventory': lambda: _inventory(today),
        'ipd': _ipd,
        'ot': lambda: _ot(today),
        'hr': lambda: _hr(today),
        'radiology': lambda: _radiology(today),
        'auditors': _auditors,
        'clinics': lambda: _clinics(today),
        'emergency': lambda: _emergency(today),
        'beds': _beds,
        'staff': _staff,
        'departments': _departments,
        'recent_activity': _recent_activity,
    }
    # On the live database every query is a round trip to another region, so the sections are read side by side.
    # SQLite (local and tests) reads them one after another: test data lives in an uncommitted transaction.
    if connection.vendor == 'postgresql' and not connection.in_atomic_block:
        with ThreadPoolExecutor(max_workers=6) as pool:
            futures = {k: pool.submit(_in_thread, fn) for k, fn in sections.items()}
            out = {k: f.result() for k, f in futures.items()}
    else:
        out = {k: _safe(fn) for k, fn in sections.items()}
    for k in ('auditors', 'clinics', 'departments', 'recent_activity'):
        out[k] = out[k] or []
    return {'date': today.isoformat(), 'generated_at': timezone.now().isoformat(), **out}
