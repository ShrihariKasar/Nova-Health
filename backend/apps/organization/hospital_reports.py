"""Hospital Admin · Finance summary and monthly reports (hospital-admin plan, phase 8). Read-only.

Finance: what Billing took and invoiced, what Accounts has posted to the ledger (marked provisional until the month is
locked), money owed both ways, bank book balances and department budgets. Nothing here posts, approves or changes money;
Accounts and Billing do that in their own workspaces.
Monthly report: one month across every department from its own records (OPD, front desk, Lab, Pharmacy, Billing,
Inventory, staff), with a CSV export that is itself audited.
A source that cannot be read is reported unavailable rather than shown as zero.
"""
import csv
import io
from calendar import monthrange
from datetime import date, datetime, time, timedelta
from decimal import Decimal

from django.db.models import Count, DecimalField, ExpressionWrapper, F, Q, Sum
from django.utils import timezone


def _safe(fn):
    try:
        return fn()
    except Exception:  # noqa: BLE001 — a department not migrated or without data is "unavailable", never 0
        return None


def _m(v):
    return str(Decimal(v or 0).quantize(Decimal('0.01')))


def month_bounds(month=None):
    """'YYYY-MM' (default: this month, hospital time) → (key, first day, last day, aware start, aware end)."""
    today = timezone.localdate()
    if month:
        try:
            y, m = (int(x) for x in str(month).split('-'))
            first = date(y, m, 1)
        except (ValueError, TypeError):
            raise ValueError('The month is YYYY-MM.')
    else:
        first = today.replace(day=1)
    last = first.replace(day=monthrange(first.year, first.month)[1])
    tz = timezone.get_current_timezone()
    start = timezone.make_aware(datetime.combine(first, time.min), tz)
    end = timezone.make_aware(datetime.combine(last + timedelta(days=1), time.min), tz)
    return first.strftime('%Y-%m'), first, last, start, end


# ---------------------------------------------------------------- finance summary


def _billing(key, start, end):
    from apps.billing.models import Invoice, InvoiceItem, Payment
    pays = Payment.objects.filter(payment_date__gte=start, payment_date__lt=end, payment_status='SUCCESS')
    by_mode = [{'mode': r['tender_mode'], 'amount': _m(r['s']), 'count': r['n']}
               for r in pays.values('tender_mode').annotate(s=Sum('amount'), n=Count('id')).order_by('-s')]
    inv = Invoice.objects.filter(date__startswith=key).exclude(status__in=['CANCELLED', 'VOID', 'VOIDED'])
    by_dept = [{'department': r['department'], 'amount': _m(r['s'])}
               for r in InvoiceItem.objects.filter(invoice__in=inv).values('department').annotate(s=Sum('total')).order_by('-s')]
    a = inv.aggregate(t=Sum('total'), d=Sum('discount'), n=Count('id'))
    return {'collected': _m(pays.aggregate(s=Sum('amount'))['s']), 'payments': pays.count(), 'by_mode': by_mode,
            'invoiced': _m(a['t']), 'invoices': a['n'] or 0, 'discounts': _m(a['d']), 'by_department': by_dept,
            'unpaid_invoices': Invoice.objects.filter(status__in=['UNPAID', 'PARTIALLY_PAID']).count()}


def _ledger(key):
    from apps.accounting.models import GLEntry, PeriodLock
    rows = GLEntry.objects.filter(period=key).values('account__type').annotate(d=Sum('debit'), c=Sum('credit'))
    t = {r['account__type']: (r['d'] or 0, r['c'] or 0) for r in rows}
    revenue = (t.get('revenue', (0, 0))[1] - t.get('revenue', (0, 0))[0])
    expense = (t.get('expense', (0, 0))[0] - t.get('expense', (0, 0))[1])
    lock = PeriodLock.objects.filter(period_type='month', period_key=key).first()
    status = lock.status if lock else 'open'
    return {'period': key, 'revenue': _m(revenue), 'expense': _m(expense), 'surplus': _m(revenue - expense),
            'entries': GLEntry.objects.filter(period=key).count(), 'period_status': status, 'provisional': status != 'locked'}


def _banks():
    from apps.accounting.models import BankAccount
    rows = list(BankAccount.objects.order_by('bank_name'))
    return {'book_balance': _m(sum((b.book_balance for b in rows), Decimal('0'))), 'frozen': sum(b.frozen for b in rows),
            'accounts': [{'bank': b.bank_name, 'account': b.account_no_masked, 'purpose': b.purpose, 'book_balance': _m(b.book_balance),
                          'statement_balance': _m(b.statement_balance), 'last_reconciled_on': b.last_reconciled_on.isoformat() if b.last_reconciled_on else None,
                          'frozen': b.frozen} for b in rows]}


def file_code():
    """This hospital's code for a download's file name (gap §30.11 HA6), e.g. 'lotus-01'; 'hospital' when none is set."""
    import re
    from apps.onboarding.models import HospitalSetup
    s = HospitalSetup.objects.order_by('pk').first()
    code = (s.hospital_code if s else '') or ''
    if not code:
        from apps.tenancy.db import current_hospital
        h = current_hospital()
        code = getattr(h, 'code', '') or ''
    return re.sub(r'[^a-z0-9-]', '', code.lower()) or 'hospital'


def _budgets():
    """This financial year's department budgets only (gap §30.11): older years are not mixed in."""
    from apps.accounting.models import Budget
    from apps.accounting.services import current_fiscal_year
    out = []
    for b in Budget.objects.filter(fiscal_year=current_fiscal_year()).order_by('department_id', 'head_name'):
        used = (b.consumed_amount or 0) + (b.committed_amount or 0)
        pct = float(used / b.allocated_amount * 100) if b.allocated_amount else None
        out.append({'department': b.department_id, 'head': b.head_name, 'fiscal_year': b.fiscal_year, 'allocated': _m(b.allocated_amount),
                    'consumed': _m(b.consumed_amount), 'committed': _m(b.committed_amount), 'used_pct': round(pct, 1) if pct is not None else None})
    return out


def finance(month=None):
    from .admin_overview import _accounts
    key, first, last, start, end = month_bounds(month)
    return {'month': key, 'from': first.isoformat(), 'to': last.isoformat(), 'billing': _safe(lambda: _billing(key, start, end)),
            'ledger': _safe(lambda: _ledger(key)), 'owed': _safe(lambda: _accounts(timezone.localdate())), 'banks': _safe(_banks),
            'budgets': _safe(_budgets)}


# ---------------------------------------------------------------- monthly report (every department)


def _opd(first, last):
    from apps.opd.models import OpdVisit, VisitStatus
    qs = OpdVisit.objects.filter(visit_date__gte=first, visit_date__lte=last)
    return [('Visits', qs.count()), ('Completed', qs.filter(status__in=[VisitStatus.COMPLETED, VisitStatus.CHECKED_OUT]).count()),
            ('No-show or cancelled', qs.filter(status__in=[VisitStatus.NO_SHOW, VisitStatus.CANCELLED]).count())]


def _reception(first, last, start, end):
    from apps.appointments.models import Appointment
    from apps.patients.models import Patient
    appts = Appointment.objects.filter(appointment_date__gte=first.isoformat(), appointment_date__lte=last.isoformat())
    return [('New patients registered', Patient.objects.filter(is_deleted=False, created_at__gte=start, created_at__lt=end).count()),
            ('Appointments', appts.count()), ('Cancelled appointments', appts.filter(status='CANCELLED').count())]


def _lab(start, end):
    from apps.lab.models import LabOrder, LabOrderStatus
    qs = LabOrder.objects.filter(ordered_at__gte=start, ordered_at__lt=end)
    return [('Orders', qs.exclude(status=LabOrderStatus.CANCELLED).count()),
            ('Reports approved', qs.filter(status__in=[LabOrderStatus.REPORT_APPROVED, 'REPORT_GENERATED']).count()),
            ('Critical values flagged', qs.filter(is_flagged_critical=True).count()), ('Cancelled', qs.filter(status=LabOrderStatus.CANCELLED).count())]


def _radiology(start, end):
    from apps.radiology.ops import monthly_rows
    return monthly_rows(start, end)


def _pharmacy(start, end):
    from apps.pharmacy.models import PharmacyDispenseOrder
    qs = PharmacyDispenseOrder.objects.filter(dispensed_at__gte=start, dispensed_at__lt=end)
    return [('Orders dispensed', qs.count())]


def _billing_rows(key, start, end):
    b = _billing(key, start, end)
    return [('Collected (₹)', b['collected']), ('Payments', b['payments']), ('Invoiced (₹)', b['invoiced']), ('Invoices', b['invoices']),
            ('Discounts given (₹)', b['discounts'])]


def _inventory(start, end):
    from apps.inventory.models import PharmacyStockTransaction
    value = ExpressionWrapper(F('quantity_delta') * F('batch__cost_price'), output_field=DecimalField(max_digits=18, decimal_places=2))
    qs = PharmacyStockTransaction.objects.filter(created_at__gte=start, created_at__lt=end)
    inn = qs.filter(quantity_delta__gt=0).aggregate(v=Sum(value), n=Count('id'))
    out = qs.filter(quantity_delta__lt=0).aggregate(v=Sum(value), n=Count('id'))
    wo = qs.filter(Q(transaction_type__icontains='EXPIR') | Q(transaction_type__icontains='DAMAGE') | Q(transaction_type__icontains='WRITE'),
                   quantity_delta__lt=0).aggregate(v=Sum(value))
    return [('Stock received (₹ at cost)', _m(inn['v'])), ('Stock issued or used (₹ at cost)', _m(-(out['v'] or 0))),
            ('Expired, damaged or written off (₹)', _m(-(wo['v'] or 0))), ('Stock movements', (inn['n'] or 0) + (out['n'] or 0))]


def _staff(start, end, first, last):
    from apps.accounts.models import RoleType, User
    from .models import StaffJoiningRequest, StaffLeaveRequest
    return [('Active staff logins', User.objects.filter(is_active=True).exclude(role=RoleType.PATIENT).count()),
            ('New joiners approved', StaffJoiningRequest.objects.filter(status='APPROVED', decided_at__gte=start, decided_at__lt=end).count()),
            ('Leave approved (requests)', StaffLeaveRequest.objects.filter(status='APPROVED', kind='LEAVE', start__lte=last, end__gte=first).count())]


def monthly(month=None):
    key, first, last, start, end = month_bounds(month)
    sections = [('OPD', 'Outpatients', lambda: _opd(first, last)), ('RECEPTION', 'Front desk', lambda: _reception(first, last, start, end)),
                ('LAB', 'Laboratory', lambda: _lab(start, end)), ('RADIOLOGY', 'Radiology', lambda: _radiology(start, end)),
                ('PHARMACY', 'Pharmacy', lambda: _pharmacy(start, end)),
                ('BILLING', 'Billing', lambda: _billing_rows(key, start, end)), ('INVENTORY', 'Central Inventory', lambda: _inventory(start, end)),
                ('STAFF', 'Staff', lambda: _staff(start, end, first, last))]
    out = []
    for code, name, fn in sections:
        rows = _safe(fn)
        out.append({'code': code, 'name': name, 'available': rows is not None,
                    'rows': [{'label': label, 'value': value} for label, value in (rows or [])]})
    today = timezone.localdate()
    return {'month': key, 'from': first.isoformat(), 'to': last.isoformat(), 'complete': last < today,
            'sections': out, 'generated_at': timezone.localtime().isoformat()}


def monthly_csv(month, actor):
    from apps.audit.models import AuditLog
    data = monthly(month)
    buf = io.StringIO()
    w = csv.writer(buf)
    from apps.onboarding.brand import name as hospital_name
    w.writerow([f'{hospital_name()} · monthly report · {data["month"]}', f'{data["from"]} to {data["to"]}',
                'complete month' if data['complete'] else 'month in progress'])
    w.writerow(['Department', 'Figure', 'Value'])
    for s in data['sections']:
        for r in s['rows'] or [{'label': 'unavailable', 'value': ''}]:
            w.writerow([s['name'], r['label'], r['value']])
    AuditLog.objects.create(action='REPORT_EXPORTED', entity_name='MonthlyReport', entity_id=data['month'], performed_by=actor,
                            details={'report': 'monthly', 'month': data['month']})
    return buf.getvalue(), data
