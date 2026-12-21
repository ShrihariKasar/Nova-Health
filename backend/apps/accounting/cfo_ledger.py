"""F24: the CFO screens read the posted ledger (they used to show a fixed demo model).

All amounts are ₹ crore (the unit the CFO screens use). Months are the 12 calendar months ending with the current one.
- Revenue: credits less debits on income accounts (4xxx). Expense: debits less credits on expense accounts (5xxx).
- P&L lines: payroll 5000 · drugs & consumables 5100 / 5200 · professional fees 5420 · everything else in 5xxx is other.
  There are no depreciation or interest accounts yet, so those lines are 0 (never invented).
- Department revenue: posted Billing invoice events by category (the same source L5 reconciles to Billing).
  Department expense: only accounts that belong to one department (pharmacy COGS, lab reagents, doctor fees);
  payroll and overheads stay unallocated.
- Cash: month-end balance of cash and bank (1000-1020). Balance sheet: account balances by range.
"""
from datetime import date
from decimal import Decimal

from django.db.models import Q, Sum
from django.utils import timezone

CR = Decimal('10000000')
LINE_ACCOUNTS = {'pay': ['5500', '5510'], 'drg': ['5100', '5200'], 'fee': ['5420']}
DEPT_OF_CATEGORY = {'OPD': 'OPD', 'IPD': 'IPD', 'LAB': 'Laboratory', 'PHARMACY': 'Pharmacy', 'OT': 'Operation Theatre',
                    'RADIOLOGY': 'Radiology', 'EMERGENCY': 'Emergency', 'PACKAGE': 'IPD', 'GENERAL': 'OPD'}
DEPT_EXPENSE_ACCOUNTS = {'Pharmacy': ['5100'], 'Laboratory': ['5200'], 'OPD': ['5420']}
CASH_ACCOUNTS = ['1000', '1010', '1020']
MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

_cache = {}


def _cr(v):
    return float(Decimal(v or 0) / CR)  # full precision; screens format it


def _month_starts(end: date, n=12):
    y, m = end.year, end.month
    out = []
    for _ in range(n):
        out.append(date(y, m, 1))
        m -= 1
        if m == 0:
            y, m = y - 1, 12
    return list(reversed(out))


def _next_month(d: date):
    return date(d.year + (d.month == 12), 1 if d.month == 12 else d.month + 1, 1)


def _lines():
    from .models import JournalLine
    return JournalLine.objects.filter(journal__status='posted')


def _flow(start, end, codes=None, prefix=None, credit_side=False):
    q = _lines().filter(journal__journal_date__gte=start, journal__journal_date__lt=end)
    q = q.filter(account__code__in=codes) if codes else q.filter(account__code__startswith=prefix)
    a = q.aggregate(d=Sum('debit'), c=Sum('credit'))
    d, c = a['d'] or Decimal('0'), a['c'] or Decimal('0')
    return (c - d) if credit_side else (d - c)


def _balance(codes=None, prefix=None, upto=None, credit_side=False):
    q = _lines()
    if upto:
        q = q.filter(journal__journal_date__lt=upto)
    q = q.filter(account__code__in=codes) if codes else q.filter(account__code__startswith=prefix)
    a = q.aggregate(d=Sum('debit'), c=Sum('credit'))
    d, c = a['d'] or Decimal('0'), a['c'] or Decimal('0')
    return (c - d) if credit_side else (d - c)


def _month(start):
    end = _next_month(start)
    rev = _flow(start, end, prefix='4', credit_side=True)
    exp = _flow(start, end, prefix='5')
    lines = {k: _flow(start, end, codes=v) for k, v in LINE_ACCOUNTS.items()}
    lines['oth'] = exp - sum(lines.values(), Decimal('0'))
    return rev, exp, lines


def _dept_month(start):
    from .models import FinancialEvent
    end = _next_month(start)
    rev = {}
    for e in FinancialEvent.objects.filter(event_type='billing.invoice.created', status='posted', business_date__gte=start, business_date__lt=end):
        dept = DEPT_OF_CATEGORY.get(str((e.payload or {}).get('category') or 'OPD').upper(), 'OPD')
        rev[dept] = rev.get(dept, Decimal('0')) + (e.amount - (e.tax_amount or 0))
    exp = {d: _flow(start, end, codes=codes) for d, codes in DEPT_EXPENSE_ACCOUNTS.items()}
    return rev, exp


def _key():
    from .models import JournalLine, FinancialEvent
    return (timezone.localdate(), JournalLine.objects.filter(journal__status='posted').count(),
            FinancialEvent.objects.filter(status='posted').count())


def get():
    """The ledger figures for the CFO screens (recomputed whenever something new is posted)."""
    from apps.tenancy.db import hospital_key
    slot = _cache.setdefault(hospital_key(), {})   # Job 3: one cache per hospital (never another hospital's figures)
    k = _key()
    if slot.get('key') == k:
        return slot['data']
    today = timezone.localdate()
    starts = _month_starts(today)
    rev, exp, lines = [], [], []
    for st in starts:
        r, e, ln = _month(st)
        rev.append(r), exp.append(e), lines.append(ln)
    ly_rev, ly_exp = [], []
    for st in starts:
        r, e, _ = _month(date(st.year - 1, st.month, 1))
        ly_rev.append(r), ly_exp.append(e)
    cash = [_balance(codes=CASH_ACCOUNTS, upto=_next_month(st)) for st in starts]

    cur_rev, cur_exp = _dept_month(starts[-1])
    prev_rev, prev_exp = _dept_month(starts[-2])
    depts = []
    for d in sorted(set(cur_rev) | set(prev_rev) | {k for k, v in cur_exp.items() if v}):
        depts.append((d, _cr(cur_rev.get(d)), _cr(cur_exp.get(d)), _cr(prev_rev.get(d)), _cr(prev_exp.get(d)),
                      'Revenue from posted Billing invoices; expense = direct accounts only (payroll and overheads unallocated)'))

    retained = _balance(prefix='4', credit_side=True) - _balance(prefix='5')
    bs = {
        'cash': _balance(codes=CASH_ACCOUNTS), 'receivables': _balance(codes=['1100', '1110', '1120', '1150']),
        'inventory': _balance(codes=['1200']), 'payables': _balance(codes=['2000', '2020'], credit_side=True),
        'statutory': _balance(codes=['2100', '2110', '2150', '2200'], credit_side=True),
        'deposits': _balance(codes=['2300'], credit_side=True),
        'capital': _balance(codes=['3000'], credit_side=True), 'retained': retained,
    }
    total_assets = bs['cash'] + bs['receivables'] + bs['inventory']
    data = {
        'labels': [MONTHS[s.month - 1] for s in starts],
        'month_starts': starts,
        'rev': [_cr(v) for v in rev], 'exp': [_cr(v) for v in exp],
        'er': [float(e / r) if r else 0.0 for r, e in zip(rev, exp)],
        'lines': [{k: _cr(v) for k, v in ln.items()} for ln in lines],
        'ly_rev': [_cr(v) for v in ly_rev], 'ly_exp': [_cr(v) for v in ly_exp],
        'cash': [_cr(v) for v in cash], 'base_cash': _cr(bs['cash']),
        'depts': depts,
        'bs': {k: _cr(v) for k, v in bs.items()},
        'total_assets': _cr(total_assets),
        'equity': _cr(bs['capital'] + bs['retained']),
    }
    slot.update(key=k, data=data)
    return data


def period_label(start: date, end_inclusive: date):
    return f"{MONTHS[start.month - 1]} {start.year}" if start == end_inclusive else \
        f"{MONTHS[start.month - 1]}–{MONTHS[end_inclusive.month - 1]} {end_inclusive.year}"
