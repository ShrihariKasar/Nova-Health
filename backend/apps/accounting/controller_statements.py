"""B4: the Finance Controller's statements (P&L, balance sheet, cash flow) are built from the posted ledger.

- A period is one calendar month, 'YYYY-MM'. The comparison is the month before.
- Amounts are rupees. One line per account that has postings, then totals.
- Account nature follows the chart's code ranges: 1 asset, 2 liability, 3 equity, 4 income, 5 expense.
- Balance sheet: balances at the end of the month; retained surplus = all income less all expense to that date.
- Cash flow: money into and out of cash and bank accounts (1000-1020) during the month.
- The lines are stored with the statement so a variance can be flagged on a line. An approved statement keeps
  the figures it was approved with; until then it is rebuilt from the ledger each time it is opened.
"""
import re
from datetime import date, timedelta
from decimal import Decimal

from django.db import transaction
from django.db.models import Sum
from django.utils import timezone

from .exceptions import AccountingDomainError

CASH_ACCOUNTS = ['1000', '1010', '1020']
TITLES = {
    'pl': ('Profit & Loss', 'Income and expenditure for the month'),
    'bs': ('Balance Sheet', 'Balances at the end of the month'),
    'cf': ('Cash Flow', 'Cash and bank movements in the month'),
}
ZERO = Decimal('0')


def last_month(today=None):
    """The closing period the controller works on: the month before today."""
    today = today or timezone.localdate()
    return (today.replace(day=1) - timedelta(days=1)).strftime('%Y-%m')


def month_bounds(period):
    """'YYYY-MM' -> (first day, first day of next month). Anything else is refused."""
    m = re.fullmatch(r'(\d{4})-(\d{2})', str(period or '').strip())
    if not m or not 1 <= int(m.group(2)) <= 12:
        raise AccountingDomainError('Choose a month as YYYY-MM (for example 2026-11).', code='PERIOD_INVALID', status_code=400)
    y, mo = int(m.group(1)), int(m.group(2))
    start = date(y, mo, 1)
    end = date(y + (mo == 12), 1 if mo == 12 else mo + 1, 1)
    return start, end


def _prev(start):
    p = start - timedelta(days=1)
    return date(p.year, p.month, 1), start


def _posted(start=None, end=None):
    from .models import JournalLine
    q = JournalLine.objects.filter(journal__status='posted')
    if start:
        q = q.filter(journal__journal_date__gte=start)
    if end:
        q = q.filter(journal__journal_date__lt=end)
    return q


def _by_account(start=None, end=None):
    """{code: (name, natural amount)}: debit-nature (1, 5) is debit - credit; the rest credit - debit."""
    out = {}
    rows = _posted(start, end).values('account__code', 'account__name').annotate(d=Sum('debit'), c=Sum('credit'))
    for r in rows:
        code, d, c = r['account__code'], r['d'] or ZERO, r['c'] or ZERO
        out[code] = (r['account__name'], (d - c) if code[:1] in ('1', '5') else (c - d))
    return out


def _var(cur, cmp):
    v = round((cur - cmp) / abs(cmp) * 100, 2) if cmp else ZERO
    return float(max(min(v, Decimal('99999.99')), Decimal('-99999.99')))   # the column holds 5 digits before the point


def _section(key, title, prefix, cur, cmp):
    """Header, one line per account in the range (either period), total."""
    codes = sorted(c for c in set(cur) | set(cmp) if c[:1] == prefix)
    lines = [(f'{key}_h', title, 'h', ZERO, ZERO)]
    tc = tp = ZERO
    for code in codes:
        name = (cur.get(code) or cmp.get(code))[0]
        a, b = cur.get(code, ('', ZERO))[1], cmp.get(code, ('', ZERO))[1]
        tc, tp = tc + a, tp + b
        lines.append((f'a{code}', f'{code} {name}', 'l', a, b))
    return lines, tc, tp


def _pl(start, end):
    ps, pe = _prev(start)
    cur, cmp = _by_account(start, end), _by_account(ps, pe)
    rev, rc, rp = _section('revenue', 'Income', '4', cur, cmp)
    exp, ec, ep = _section('expense', 'Expenditure', '5', cur, cmp)
    lines = rev + [('revenue_total', 'Total income', 't', rc, rp)] + exp + \
        [('expense_total', 'Total expenditure', 't', ec, ep), ('surplus', 'Surplus / (deficit)', 't', rc - ec, rp - ep)]
    t = _posted(start, end).aggregate(d=Sum('debit'), c=Sum('credit'))
    return lines, [{'check': 'Posted journals balance for the month (debits equal credits)',
                    'passed': (t['d'] or ZERO) == (t['c'] or ZERO)}]


def _bs(start, end):
    cur, cmp = _by_account(end=end), _by_account(end=start)

    def retained(bal):
        return sum((v for c, (_, v) in bal.items() if c[:1] == '4'), ZERO) - sum((v for c, (_, v) in bal.items() if c[:1] == '5'), ZERO)

    ast, ac, ap = _section('assets', 'Assets', '1', cur, cmp)
    lia, lc, lp = _section('liabilities', 'Liabilities', '2', cur, cmp)
    eq, qc, qp = _section('equity', 'Equity', '3', cur, cmp)
    rc, rp = retained(cur), retained(cmp)
    lines = ast + [('assets_total', 'Total assets', 't', ac, ap)] + lia + [('liabilities_total', 'Total liabilities', 't', lc, lp)] + \
        eq + [('retained', 'Retained surplus', 'l', rc, rp), ('equity_total', 'Total equity', 't', qc + rc, qp + rp),
              ('liabilities_equity_total', 'Total liabilities and equity', 't', lc + qc + rc, lp + qp + rp)]
    return lines, [{'check': 'Assets equal liabilities plus equity', 'passed': ac == lc + qc + rc}]


def _cash(start, end):
    q = _posted(start, end).filter(account__code__in=CASH_ACCOUNTS).aggregate(d=Sum('debit'), c=Sum('credit'))
    opening = _posted(end=start).filter(account__code__in=CASH_ACCOUNTS).aggregate(d=Sum('debit'), c=Sum('credit'))
    o = (opening['d'] or ZERO) - (opening['c'] or ZERO)
    return o, q['d'] or ZERO, -(q['c'] or ZERO)


def _cf(start, end):
    o, i, out = _cash(start, end)
    po, pi, pout = _cash(*_prev(start))
    closing = o + i + out
    bs_cash = sum((v for c, (_, v) in _by_account(end=end).items() if c in CASH_ACCOUNTS), ZERO)
    lines = [('cash_opening', 'Opening cash and bank', 'l', o, po), ('cash_in', 'Money received', 'l', i, pi),
             ('cash_out', 'Money paid out', 'l', out, pout), ('cash_net', 'Net change in cash', 't', i + out, pi + pout),
             ('cash_closing', 'Closing cash and bank', 't', closing, po + pi + pout)]
    return lines, [{'check': 'Closing cash matches the balance sheet', 'passed': closing == bs_cash}]


BUILDERS = {'pl': _pl, 'bs': _bs, 'cf': _cf}


def build(norm_st, period):
    """The statement row for this type and month, with its lines brought up to date (unless approved)."""
    from .models import FinancialStatement, StatementLine
    if norm_st not in BUILDERS:
        raise AccountingDomainError('Choose a statement: pl, bs or cf.', code='NOT_FOUND', status_code=404)
    start, end = month_bounds(period)
    name, sub = TITLES[norm_st]
    with transaction.atomic():
        st, _ = FinancialStatement.objects.get_or_create(statement_type=norm_st, period=period, defaults={'name': name, 'sub_title': sub})
        if st.is_approved:
            return st
        lines, tie_outs = BUILDERS[norm_st](start, end)
        StatementLine.objects.filter(statement=st).delete()
        StatementLine.objects.bulk_create([
            StatementLine(statement=st, line_key=k, label=label, line_type=t, current_amount=a, comparison_amount=b,
                          variance_pct=Decimal(str(_var(a, b))) if t != 'h' else ZERO, sort_order=n)
            for n, (k, label, t, a, b) in enumerate(lines)])
        st.name, st.sub_title, st.tie_outs = name, sub, tie_outs
        st.save(update_fields=['name', 'sub_title', 'tie_outs'])
    return st
