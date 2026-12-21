"""Phase 5, PREPARED AND SWITCHED OFF: the daily stock summary to the accounts ledger (central inventory plan §10).

Nothing here posts to real books. Two backend switches must both allow it:
  * `postings_enabled` (off): no summary is posted at all while it is off;
  * `postings_production_approved` (off, set by no code): until Accounts approves Q2–Q5, the posting policy and a full
    reconciliation test period, only accounts whose code starts with TEST-INV- (local test accounts) may be posted to.

One day = one journal, built from that day's stock-ledger movements at each batch's actual cost:
    receipt           Dr STOCK              Cr GRNI
    opening stock     Dr STOCK              Cr OPENING_BALANCE   (balances opened that day, once each)
    issue / sale      Dr COST_OF_ISSUES     Cr STOCK
    return restocked  Dr STOCK              Cr COST_OF_ISSUES
    department use    Dr CONSUMPTION_EXPENSE Cr STOCK
    write-off/destroy Dr WRITE_OFF_EXPENSE  Cr STOCK
    return to supplier Dr PURCHASE_RETURNS  Cr STOCK
    count gain / loss Dr STOCK / Cr STOCK_ADJUSTMENT, or the reverse
    transfers         nothing (they move stock, never value; they must net to zero)

Rules: a missing mapping, an unbalanced journal or a failed reconciliation blocks the posting with a clear error (the
attempt is kept as BLOCKED); a day is posted at most once (a re-run returns the posting already made); a correction is
a reversing journal (the original stays posted), after which the day can be posted again; it all happens in one
transaction, so a failure part-way leaves nothing behind and the run can simply be repeated.
"""
from collections import defaultdict
from datetime import date as date_cls
from decimal import Decimal

from django.db import IntegrityError, transaction
from django.db.models import F, Sum
from django.utils import timezone

from .models import (DailyPostingStatus, DailyStockPosting, InventoryPostingMap, InventorySetting, PharmacyStockTransaction,
                     PostingRole, StockBalance)

TEST_PREFIX = 'TEST-INV-'
TWO = Decimal('0.01')
# movement type → (debit role, credit role) for a positive quantity; a negative quantity swaps the sides
RULES = {
    'RECEIVE_PO': ('STOCK', 'GRNI'),
    'OPENING_STOCK': ('STOCK', 'OPENING_BALANCE'),
    'DISPENSE_OPD': ('STOCK', 'COST_OF_ISSUES'), 'SALE_OTC': ('STOCK', 'COST_OF_ISSUES'), 'ISSUE_IPD': ('STOCK', 'COST_OF_ISSUES'),
    'RETURN_RESTOCK': ('STOCK', 'COST_OF_ISSUES'),
    'CONSUMPTION': ('STOCK', 'CONSUMPTION_EXPENSE'),
    'EXPIRED_DISPOSAL': ('STOCK', 'WRITE_OFF_EXPENSE'),
    'RETURN_QUARANTINE': ('STOCK', 'PURCHASE_RETURNS'),
    'AUDIT_ADJUSTMENT': ('STOCK', 'STOCK_ADJUSTMENT'),
}
TRANSFER_TYPES = {'TRANSFER_OUT', 'TRANSFER_IN'}
DEPT_ROLES = {'CONSUMPTION_EXPENSE'}   # lines split by the consuming department, each carrying its cost centre


class PostingBlocked(Exception):
    """The summary can't be posted: switched off, a mapping missing, unbalanced, or the ledgers disagree."""


def _setting(key, default=None):
    v = InventorySetting.objects.filter(key=key).values_list('value', flat=True).first()
    return default if v is None else v


def _q(v):
    return Decimal(v).quantize(TWO)


# ---------------------------------------------------------------- the summary

def summarize(day):
    """The day's journal lines as {role: (debit, credit)} plus what went into it. Read-only."""
    moves = (PharmacyStockTransaction.all_movements.filter(created_at__date=day, location__isnull=False)
             .select_related('batch', 'location__department'))
    sides = defaultdict(lambda: [Decimal('0'), Decimal('0')])   # (role, department code or '') → [debit, credit]
    counts = defaultdict(int)
    transfer_net = Decimal('0')
    unsupported = defaultdict(lambda: {'count': 0, 'quantity': 0})
    unvalued = []      # movements with no batch: their cost is unknown and is never guessed
    zero_cost = 0      # batch cost 0 (e.g. lab items with no recorded cost): value 0, counted and shown, never repriced
    for m in moves:
        if not m.quantity_delta:
            continue
        if not m.batch_id:
            unvalued.append(str(m.id))
            continue
        value = Decimal(abs(m.quantity_delta)) * m.batch.cost_price
        if m.transaction_type in TRANSFER_TYPES:
            transfer_net += Decimal(m.quantity_delta) * m.batch.cost_price
            continue
        rule = RULES.get(m.transaction_type)
        if not rule:
            unsupported[m.transaction_type]['count'] += 1
            unsupported[m.transaction_type]['quantity'] += m.quantity_delta
            continue
        if not value:
            zero_cost += 1
            continue
        dr, cr = rule if m.quantity_delta > 0 else (rule[1], rule[0])
        dept = m.location.department.code
        sides[(dr, dept if dr in DEPT_ROLES else '')][0] += value
        sides[(cr, dept if cr in DEPT_ROLES else '')][1] += value
        counts[m.transaction_type] += 1
    openings = list(StockBalance.objects.filter(opened_at__date__lte=day, opening_posted_on__isnull=True, opening_quantity__gt=0)
                    .select_related('batch'))
    opening_value = sum((Decimal(b.opening_quantity) * b.batch.cost_price for b in openings), Decimal('0'))
    if opening_value:
        sides[('STOCK', '')][0] += opening_value
        sides[('OPENING_BALANCE', '')][1] += opening_value
        counts['OPENING_BALANCES'] = len(openings)
    lines = []
    for (r, dept), (d, c) in sorted(sides.items()):
        if _q(d) or _q(c):
            ln = {'role': r, 'debit': str(_q(d)), 'credit': str(_q(c))}
            if dept:
                ln['department'] = dept
            lines.append(ln)
    return {'lines': lines, 'counts': dict(counts), 'transfer_net': str(_q(transfer_net)), 'openings': [b.id for b in openings],
            'unsupported': dict(sorted(unsupported.items())), 'unvalued': unvalued, 'zero_cost': zero_cost}


def _journal_lines(lines):
    """Net each role to one leg (a role both debited and credited posts the difference)."""
    out = []
    for ln in lines:
        net = Decimal(ln['debit']) - Decimal(ln['credit'])
        if net:
            out.append({'role': ln['role'], 'department': ln.get('department', ''),
                        'debit': _q(net) if net > 0 else Decimal('0.00'), 'credit': _q(-net) if net < 0 else Decimal('0.00')})
    return out


# ---------------------------------------------------------------- reconciliation

def ledger_stock_value(as_of):
    """Stock value per the stock ledger at the end of `as_of`: every balance opened by then, at its opening figure,
    plus its movements up to then, at batch cost."""
    bals = StockBalance.objects.filter(opened_at__date__lte=as_of).select_related('batch')
    value = sum((Decimal(b.opening_quantity) * b.batch.cost_price for b in bals), Decimal('0'))
    moved = (PharmacyStockTransaction.all_movements.filter(location__isnull=False, created_at__date__lte=as_of, batch__isnull=False,
                                                           batch__balances__location=F('location'), batch__balances__opened_at__date__lte=as_of)
             .aggregate(v=Sum(F('quantity_delta') * F('batch__cost_price')))['v'] or 0)
    return _q(value + Decimal(moved))


def gl_stock_value(as_of):
    """The STOCK account's balance in the general ledger at the end of `as_of` (debits − credits)."""
    from apps.accounting.models import GLEntry
    m = InventoryPostingMap.objects.filter(role=PostingRole.STOCK).select_related('account').first()
    if not m or not m.account_id:
        return None
    agg = GLEntry.objects.filter(account=m.account, posting_date__lte=as_of).aggregate(d=Sum('debit'), c=Sum('credit'))
    return _q((agg['d'] or 0) - (agg['c'] or 0))


def reconcile(as_of):
    """{'ok', 'ledger', 'gl', 'difference'} — only meaningful from the first posted day (before it the accounts hold no
    stock yet)."""
    last = DailyStockPosting.objects.filter(status=DailyPostingStatus.POSTED, day__lte=as_of).order_by('-day').first()
    if not last:
        return {'ok': True, 'ledger': None, 'gl': None, 'difference': None, 'note': 'nothing posted yet'}
    ledger, gl = ledger_stock_value(last.day), gl_stock_value(last.day)
    diff = None if gl is None else _q(ledger - gl)
    return {'ok': gl is not None and diff == 0, 'ledger': str(ledger), 'gl': None if gl is None else str(gl),
            'difference': None if diff is None else str(diff), 'as_of': str(last.day)}


# ---------------------------------------------------------------- posting

def _block(day, user, summary, error):
    DailyStockPosting.objects.create(day=day, status=DailyPostingStatus.BLOCKED, lines=summary.get('lines', []), error=error, run_by=user)
    raise PostingBlocked(error)


def _check_mappings(jlines):
    """The account (and cost centre) for every journal line, or PostingBlocked saying exactly what is wrong."""
    from . import posting_config as C
    from .models import DepartmentCostCenterMap, MappingApproval
    roles = sorted({ln['role'] for ln in jlines})
    maps = {m.role: m for m in InventoryPostingMap.objects.filter(role__in=roles).select_related('account', 'cost_center')}
    missing = [r for r in roles if r not in maps or not maps[r].account_id]
    if missing:
        raise PostingBlocked('No account mapped for: ' + ', '.join(PostingRole(r).label for r in missing)
                             + '. Accounts must answer Q2–Q5 before these can post.')
    production = _setting('postings_production_approved', False) is True
    not_test = [f'{maps[r].account.code} ({r})' for r in roles if not maps[r].account.code.startswith(TEST_PREFIX)]
    if not_test and not production:
        raise PostingBlocked('Production accounts are not approved for stock postings yet: ' + ', '.join(not_test)
                             + f'. Only {TEST_PREFIX} test accounts can be used until Accounts approves.')
    if not_test and len(not_test) != len(roles):
        raise PostingBlocked('Test (TEST-INV-) and real accounts are mixed in the mapping; a journal must use one or the other.')
    inactive = [maps[r].account.code for r in roles if not maps[r].account.active or not maps[r].account.is_postable]
    if inactive:
        raise PostingBlocked('Mapped account(s) closed or not postable: ' + ', '.join(inactive))
    wrong = [p for r in roles for p in C.account_problems(r, maps[r].account)]
    if wrong:
        raise PostingBlocked('Mapping not usable: ' + '; '.join(wrong) + '.')
    accounts = [maps[r].account_id for r in roles]
    if len(set(accounts)) != len(accounts):
        raise PostingBlocked('One account is mapped to several posting roles; each role needs its own account.')
    if not_test:
        unapproved = [r for r in roles if maps[r].approval_status != MappingApproval.APPROVED]
        if unapproved:
            raise PostingBlocked('Mapping(s) not approved by Accounts: ' + ', '.join(unapproved) + '.')
    depts = {d.department.code: d for d in DepartmentCostCenterMap.objects.select_related('department', 'cost_center')}
    centres = []
    for ln in jlines:
        m = maps[ln['role']]
        cc = m.cost_center
        if ln['role'] in DEPT_ROLES:
            d = depts.get(ln['department'])
            if not d or not d.cost_center_id:
                raise PostingBlocked(f"No cost centre mapped for department {ln['department'] or '(none)'} "
                                     f"({PostingRole(ln['role']).label}). Accounts decision B4.")
            if not_test and d.approval_status != MappingApproval.APPROVED:
                raise PostingBlocked(f"Cost centre for department {ln['department']} is not approved.")
            cc = d.cost_center
        if cc is not None and not cc.active:
            raise PostingBlocked(f'Cost centre {cc.code} is inactive.')
        if cc is None and m.account.requires_cost_center:
            raise PostingBlocked(f"{m.account.code} requires a cost centre and none is mapped ({ln['role']}).")
        centres.append(cc)
    return maps, centres, not not_test


def post_day(day, user):
    """Post one day's summary. Returns the DailyStockPosting (the existing one if the day is already posted)."""
    from apps.accounting.services import JournalService
    if isinstance(day, str):
        day = date_cls.fromisoformat(day)
    if not user or not getattr(user, 'is_authenticated', False):
        raise PermissionError('Sign in to post stock summaries.')
    if _setting('postings_enabled', False) is not True:
        raise PostingBlocked('Stock postings to Accounts are switched off (setting postings_enabled). Nothing was posted.')
    existing = DailyStockPosting.objects.filter(day=day, status=DailyPostingStatus.POSTED).first()
    if existing:
        return existing  # a re-run never posts twice
    if day >= timezone.localdate():
        raise PostingBlocked('Only a finished day can be posted (the day must be over).')

    summary = summarize(day)
    try:
        if _q(Decimal(summary['transfer_net'])):
            raise PostingBlocked(f"Transfers on {day} do not net to zero (value {summary['transfer_net']}): the stock ledger is "
                                 'inconsistent; run the end-of-day check.')
        from .stock import check_balances
        problems = check_balances()
        if problems:
            raise PostingBlocked(f'The stock ledger disagrees with itself ({len(problems)} problem(s), e.g. {problems[0]}).')
        before = reconcile(day)
        if not before['ok']:
            raise PostingBlocked(f"Reconciliation failed before posting (as of {before.get('as_of')}): stock ledger {before['ledger']}, "
                                 f"stock account {before['gl']}, difference {before['difference']}. Investigate before posting more.")
        if summary.get('unsupported'):
            raise PostingBlocked(f'Movement type(s) with no posting rule on {day}: '
                                 + ', '.join(f"{t} ×{v['count']}" for t, v in summary['unsupported'].items())
                                 + '. Nothing was posted; a rule must be agreed with Accounts first.')
        if summary.get('unvalued'):
            raise PostingBlocked(f"{len(summary['unvalued'])} movement(s) on {day} have no batch, so their cost is unknown "
                                 '(no price is substituted). Nothing was posted.')
        jlines = _journal_lines(summary['lines'])
        if not jlines:
            return DailyStockPosting.objects.create(day=day, status=DailyPostingStatus.EMPTY, run_by=user)
        maps, centres, is_test = _check_mappings(jlines)
        dr = sum((ln['debit'] for ln in jlines), Decimal('0'))
        cr = sum((ln['credit'] for ln in jlines), Decimal('0'))
        if dr != cr or dr <= 0:
            raise PostingBlocked(f'The summary for {day} does not balance (debits {dr}, credits {cr}). Nothing was posted.')
    except PostingBlocked as e:
        _block(day, user, summary, str(e))

    try:
        with transaction.atomic():
            journal = JournalService.create_draft_journal(
                maker=user, journal_date=day, description=f'Daily stock summary {day}' + (' (TEST accounts)' if is_test else ''),
                lines=[{'account_id': maps[ln['role']].account, 'debit': ln['debit'], 'credit': ln['credit'],
                        'cost_center_id': str(cc.id) if cc else None,
                        'narration': f"{PostingRole(ln['role']).label}{' · ' + ln['department'] if ln['department'] else ''} · {day}"}
                       for ln, cc in zip(jlines, centres)],
                external_reference=f'INV-DAY-{day}')
            JournalService.post_journal(journal, user)
            _check_journal(journal, dr)
            rec = DailyStockPosting.objects.create(day=day, status=DailyPostingStatus.POSTED, lines=summary['lines'], total_debit=dr,
                                                   total_credit=cr, journal=journal, is_test=is_test, run_by=user)
            StockBalance.objects.filter(id__in=summary['openings']).update(opening_posted_on=day)
            after = reconcile(day)
            if not after['ok']:
                raise PostingBlocked(f"Reconciliation failed after posting {day}: stock ledger {after['ledger']}, stock account "
                                     f"{after['gl']}, difference {after['difference']}. The posting was rolled back.")
    except IntegrityError:  # someone posted the same day at the same moment: theirs stands
        existing = DailyStockPosting.objects.filter(day=day, status=DailyPostingStatus.POSTED).first()
        if existing:
            return existing
        raise
    except PostingBlocked as e:
        _block(day, user, summary, str(e))
    _audit('INVENTORY_DAILY_SUMMARY_POSTED', rec, user, journal=journal.reference_no, debit=str(dr), test=is_test)
    return rec


@transaction.atomic
def reverse_day(day, user, reason):
    """Correct a posted day with a reversing journal (never by deleting or editing it). The day can then be posted again."""
    from apps.accounting.services import JournalService
    if isinstance(day, str):
        day = date_cls.fromisoformat(day)
    if len((reason or '').strip()) < 5:
        raise ValueError('Give the reason for the reversal (at least 5 characters).')
    rec = DailyStockPosting.objects.select_for_update().filter(day=day, status=DailyPostingStatus.POSTED).first()
    if not rec:
        raise ValueError(f'{day} has no posted summary to reverse.')
    rev = JournalService.reverse_journal(rec.journal_id, user, rec.day, reason.strip())  # dated on the day it corrects
    JournalService.post_journal(rev, user)
    rec.status, rec.reversal_journal, rec.reversed_by, rec.reversed_at, rec.reversal_reason = (
        DailyPostingStatus.REVERSED, rev, user, timezone.now(), reason.strip()[:255])
    rec.save(update_fields=['status', 'reversal_journal', 'reversed_by', 'reversed_at', 'reversal_reason'])
    StockBalance.objects.filter(opening_posted_on=day).update(opening_posted_on=None)  # carried again when re-posted
    _audit('INVENTORY_DAILY_SUMMARY_REVERSED', rec, user, journal=rec.journal.reference_no, reversal=rev.reference_no, reason=reason.strip())
    return rec


def _check_journal(journal, expected):
    """The posted journal must have reached the ledger exactly: debits = credits = the summary total."""
    from apps.accounting.models import GLEntry
    agg = GLEntry.objects.filter(journal=journal).aggregate(d=Sum('debit'), c=Sum('credit'))
    d, c = _q(agg['d'] or 0), _q(agg['c'] or 0)
    if d != c or d != _q(expected):
        raise PostingBlocked(f'Journal {journal.reference_no} reached the ledger unbalanced or incomplete (debits {d}, '
                             f'credits {c}, expected {expected}). The posting was rolled back.')


def _audit(action, rec, user, **details):
    from apps.audit.models import AuditLog
    AuditLog.objects.create(action=action, entity_name='DailyStockPosting', entity_id=str(rec.id), performed_by=user,
                            details={'day': str(rec.day), **details})


def readiness():
    """What still stops postings: the switches and every unmapped role (for the screen and for Accounts)."""
    maps = {m.role: m for m in InventoryPostingMap.objects.select_related('account')}
    return {
        'postings_enabled': _setting('postings_enabled', False) is True,
        'production_approved': _setting('postings_production_approved', False) is True,
        'roles': [{'role': r, 'label': PostingRole(r).label, 'account': maps[r].account.code if r in maps and maps[r].account_id else None,
                   'test': bool(r in maps and maps[r].account_id and maps[r].account.code.startswith(TEST_PREFIX))} for r in PostingRole.values],
    }


# ---------------------------------------------------------------- the reconciliation report (read-only; it never corrects anything)

CATEGORY = {'RECEIVE_PO': 'receipts', 'OPENING_STOCK': 'opening_counts', 'DISPENSE_OPD': 'issues', 'SALE_OTC': 'issues',
            'ISSUE_IPD': 'issues', 'RETURN_RESTOCK': 'returns_restocked', 'CONSUMPTION': 'consumption',
            'EXPIRED_DISPOSAL': 'write_offs', 'RETURN_QUARANTINE': 'supplier_returns', 'AUDIT_ADJUSTMENT': 'adjustments',
            'TRANSFER_OUT': 'transfers', 'TRANSFER_IN': 'transfers'}
ROLL_KEYS = ['balances_opened', 'opening_counts', 'receipts', 'issues', 'returns_restocked', 'consumption', 'write_offs',
             'supplier_returns', 'adjustments', 'transfers', 'unsupported']
MAX_PERIOD_DAYS = 92


def _day_status(rows, d, today):
    for want in (DailyPostingStatus.POSTED, DailyPostingStatus.EMPTY, DailyPostingStatus.REVERSED, DailyPostingStatus.BLOCKED):
        if any(r.status == want for r in rows):
            return str(want)
    return 'OPEN' if d >= today else 'UNPOSTED'


def reconciliation_report(start, end):
    """Stock ledger against the stock account for a period: the roll-forward by kind of movement, day-by-day posting
    status, unposted days, duplicate or invalid journals, configuration errors, and every difference with its likely
    cause. Status RECONCILED / DISCREPANCY / NOT_STARTED. It only reports: no balance is ever adjusted here."""
    from datetime import timedelta
    from apps.accounting.models import GLEntry, Journal
    from . import posting_config as C
    start = date_cls.fromisoformat(start) if isinstance(start, str) else start
    end = date_cls.fromisoformat(end) if isinstance(end, str) else end
    if end < start:
        raise ValueError('The period ends before it starts.')
    if (end - start).days >= MAX_PERIOD_DAYS:
        raise ValueError(f'Choose a period of at most {MAX_PERIOD_DAYS} days.')
    opening, closing = ledger_stock_value(start - timedelta(days=1)), ledger_stock_value(end)

    kinds = defaultdict(Decimal)
    for row in (PharmacyStockTransaction.all_movements.filter(location__isnull=False, batch__isnull=False,
                                                              created_at__date__gte=start, created_at__date__lte=end)
                .values('transaction_type').annotate(v=Sum(F('quantity_delta') * F('batch__cost_price')))):
        kinds[CATEGORY.get(row['transaction_type'], 'unsupported')] += Decimal(row['v'] or 0)
    opened = StockBalance.objects.filter(opened_at__date__gte=start, opened_at__date__lte=end).select_related('batch')
    kinds['balances_opened'] = sum((Decimal(b.opening_quantity) * b.batch.cost_price for b in opened), Decimal('0'))
    expected_close = _q(opening + sum(kinds.values(), Decimal('0')))
    roll_diff = _q(closing - expected_close)

    recs = list(DailyStockPosting.objects.filter(day__gte=start, day__lte=end).select_related('journal', 'reversal_journal'))
    by_day = defaultdict(list)
    for r in recs:
        by_day[r.day].append(r)
    move_days = set(PharmacyStockTransaction.all_movements.filter(location__isnull=False, created_at__date__gte=start,
                                                                  created_at__date__lte=end).dates('created_at', 'day'))
    today = timezone.localdate()
    days, unposted, blocked = [], [], []
    for d in sorted(move_days | set(by_day)):
        rows = by_day.get(d, [])
        st = _day_status(rows, d, today)
        err = next((r.error for r in rows if r.status == DailyPostingStatus.BLOCKED), '')
        days.append({'day': str(d), 'status': st, 'error': err if st == 'BLOCKED' else '',
                     'journal': next((r.journal.reference_no for r in rows if r.status == DailyPostingStatus.POSTED and r.journal_id), None)})
        if st in ('UNPOSTED', 'REVERSED', 'BLOCKED'):
            unposted.append(d)
            if st == 'BLOCKED':
                blocked.append({'day': str(d), 'error': err})

    duplicates, invalid = [], []
    for d in sorted(by_day):   # more than one live (posted, not reversed) journal for one day
        live = (Journal.objects.filter(external_reference=f'INV-DAY-{d}', status='posted', reversal_of_journal__isnull=True)
                .exclude(reversal_journals__status='posted'))
        if live.count() > 1:
            duplicates.append({'day': str(d), 'journals': list(live.values_list('reference_no', flat=True))})
    for r in recs:
        if r.status not in (DailyPostingStatus.POSTED, DailyPostingStatus.REVERSED) or not r.journal_id:
            continue
        agg = GLEntry.objects.filter(journal_id=r.journal_id).aggregate(d=Sum('debit'), c=Sum('credit'))
        d_, c_ = _q(agg['d'] or 0), _q(agg['c'] or 0)
        problems = []
        if r.journal.status != 'posted':
            problems.append(f'journal status is {r.journal.status}')
        if d_ != c_:
            problems.append(f'ledger debits {d_} ≠ credits {c_}')
        if d_ != _q(r.total_debit):
            problems.append(f'ledger total {d_} ≠ summary total {r.total_debit}')
        if r.status == DailyPostingStatus.REVERSED and (not r.reversal_journal_id or r.reversal_journal.status != 'posted'):
            problems.append('reversal journal missing or not posted')
        if problems:
            invalid.append({'day': str(r.day), 'journal': r.journal.reference_no, 'problems': problems})

    config = [i for i in C.validate_config() if i['severity'] == 'error']
    gl = gl_stock_value(end)
    posted_any = DailyStockPosting.objects.filter(status=DailyPostingStatus.POSTED, day__lte=end).exists()
    unposted_value = Decimal('0')
    for d in unposted:
        unposted_value += sum((Decimal(l['debit']) - Decimal(l['credit']) for l in summarize(d)['lines'] if l['role'] == 'STOCK'),
                              Decimal('0'))
    unposted_value = _q(unposted_value)
    diff = None if gl is None else _q(closing - gl)
    causes = []
    if gl is None:
        causes.append('No stock account is mapped, so there is no ledger balance to compare.')
    elif diff:
        if unposted:
            causes.append(f'{len(unposted)} day(s) with stock movements are not posted (stock value {unposted_value}).')
        rest = _q(diff - unposted_value)
        if rest:
            causes.append(f'{rest} is not explained by unposted days: something other than the daily summary posted to the stock '
                          'account, or a summary was wrong. Investigate; nothing is corrected automatically.')
    if roll_diff:
        causes.append(f'The roll-forward differs by {roll_diff}: movements recorded before a balance was opened, or the stock '
                      'ledger disagrees with itself (run the end-of-day balance check).')
    if duplicates:
        causes.append(f'{len(duplicates)} day(s) have more than one live journal.')
    if invalid:
        causes.append(f'{len(invalid)} journal(s) are invalid.')
    if kinds.get('unsupported'):
        causes.append('Movements with no posting rule exist in the period; they cannot post until a rule is agreed.')
    if config:
        causes.append(f'{len(config)} configuration error(s) block posting.')
    ok = posted_any and gl is not None and diff == 0 and not roll_diff and not duplicates and not invalid
    return {
        'period': {'from': str(start), 'to': str(end)},
        'status': 'NOT_STARTED' if not posted_any else ('RECONCILED' if ok else 'DISCREPANCY'),
        'ledger': {'opening': str(opening), 'movements': {k: str(_q(kinds.get(k, 0))) for k in ROLL_KEYS},
                   'expected_closing': str(expected_close), 'closing': str(closing), 'roll_forward_difference': str(roll_diff)},
        'gl_stock': None if gl is None else str(gl), 'difference': None if diff is None else str(diff),
        'unposted_days': [str(d) for d in unposted], 'unposted_stock_value': str(unposted_value), 'blocked': blocked,
        'duplicates': duplicates, 'invalid_journals': invalid, 'configuration_errors': config, 'days': days, 'causes': causes,
    }
