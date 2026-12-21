"""AC4: import a bank statement, auto-match what is certain, and leave everything else as an exception for review.

Format: CSV with a header row. Columns (case-insensitive): date, value_date (optional), reference (optional), narration,
and either debit + credit (one per row) or a signed amount (+ money in, - money out). Dates YYYY-MM-DD, DD-MM-YYYY or
DD/MM/YYYY. The import is all or nothing: any invalid row, a date outside the statement period, or totals that don't tie
(opening + credits - debits = closing) refuses the whole file and saves nothing.

Duplicates: the same file (by content hash) for the same account is refused; a line already on file for the account
(same date, reference, amount and direction) is skipped and counted.

Matching never confirms anything. A line is auto-proposed only when exactly one candidate fits (credit: a receipt for the
exact amount within 3 days whose receipt / invoice number appears in the narration; debit: a released payment batch from
this account for the exact amount within 3 days). The proposal waits for a second person (maker-checker, as manual
matches do). Several candidates -> 'suggested'. None -> stays 'unmatched' (an exception), and unmatched lines from earlier
statements carry forward in the summary until they are matched or excluded.
"""
import csv
import hashlib
import io
from datetime import date, datetime, timedelta
from decimal import Decimal, InvalidOperation

from django.db import transaction
from django.db.models import Q, Sum

DATE_FORMATS = ('%Y-%m-%d', '%d-%m-%Y', '%d/%m/%Y')
WINDOW = timedelta(days=3)
OPEN_MATCH = ('proposed', 'confirmed')


class StatementRejected(Exception):
    def __init__(self, message, errors=None, code='VALIDATION_FAILED', status=422):
        super().__init__(message)
        self.errors, self.code, self.status = errors or [], code, status


def _date(v):
    v = (v or '').strip()
    for f in DATE_FORMATS:
        try:
            return datetime.strptime(v, f).date()
        except ValueError:
            pass
    raise ValueError(f'"{v}" is not a date (use YYYY-MM-DD, DD-MM-YYYY or DD/MM/YYYY)')


def _money(v):
    v = (v or '').strip().replace(',', '')
    if not v:
        return Decimal('0')
    try:
        d = Decimal(v)
    except InvalidOperation:
        raise ValueError(f'"{v}" is not an amount')
    if d != d.quantize(Decimal('0.01')):
        raise ValueError(f'"{v}" has more than 2 decimals')
    return d


def parse(text, period_from, period_to):
    """Rows -> [{txn_date, value_date, reference, narration, amount, direction}] or StatementRejected with every error."""
    reader = csv.DictReader(io.StringIO(text.lstrip('﻿')))
    cols = {(c or '').strip().lower(): c for c in (reader.fieldnames or [])}
    if 'date' not in cols or 'narration' not in cols or not ({'debit', 'credit'} <= set(cols) or 'amount' in cols):
        raise StatementRejected('The file needs columns: date, narration, and debit + credit (or amount).')
    get = lambda row, k: row.get(cols[k], '') if k in cols else ''
    rows, errors = [], []
    for i, row in enumerate(reader, start=2):  # row 1 is the header
        if not any((v or '').strip() for v in row.values()):
            continue
        try:
            d = _date(get(row, 'date'))
            vd = _date(get(row, 'value_date')) if get(row, 'value_date').strip() else d
            if not (period_from <= d <= period_to):
                raise ValueError(f'{d} is outside the statement period {period_from} to {period_to}')
            if 'amount' in cols and not ({'debit', 'credit'} <= set(cols)):
                a = _money(get(row, 'amount'))
                amount, direction = abs(a), 'credit' if a > 0 else 'debit'
            else:
                dr, cr = _money(get(row, 'debit')), _money(get(row, 'credit'))
                if (dr > 0) == (cr > 0):
                    raise ValueError('give exactly one of debit or credit')
                amount, direction = (cr, 'credit') if cr > 0 else (dr, 'debit')
            if amount <= 0:
                raise ValueError('the amount must be more than zero')
            narration = get(row, 'narration').strip()
            if not narration:
                raise ValueError('the narration is empty')
            rows.append({'txn_date': d, 'value_date': vd, 'reference': get(row, 'reference').strip()[:100],
                         'narration': narration, 'amount': amount, 'direction': direction, 'row': i})
        except ValueError as e:
            errors.append(f'row {i}: {e}')
    if errors:
        raise StatementRejected(f'{len(errors)} row(s) are invalid; nothing was imported.', errors)
    if not rows:
        raise StatementRejected('The file has no statement lines.')
    return rows


def _receipt_candidates(txn):
    from .models import ReconciliationMatch, Receipt
    taken = ReconciliationMatch.objects.filter(matched_type='receipt', status__in=OPEN_MATCH).values_list('matched_id', flat=True)
    qs = (Receipt.objects.filter(amount=txn.amount, received_on__range=[txn.txn_date - WINDOW, txn.txn_date + WINDOW])
          .exclude(status='reversed').exclude(receipt_no__in=list(taken)).select_related('financial_event'))
    text = f'{txn.narration} {txn.bank_reference}'.upper()
    named = [r for r in qs if r.receipt_no.upper() in text
             or (r.financial_event and r.financial_event.correlation_id and r.financial_event.correlation_id.upper() in text)]
    return named, list(qs)


def _batch_candidates(txn):
    from .models import PaymentBatch, ReconciliationMatch
    taken = ReconciliationMatch.objects.filter(matched_type='payment_batch', status__in=OPEN_MATCH).values_list('matched_id', flat=True)
    start = datetime.combine(txn.txn_date - WINDOW, datetime.min.time())
    end = datetime.combine(txn.txn_date + WINDOW, datetime.max.time())
    return list(PaymentBatch.objects.filter(status='Released', total_amount=txn.amount, source_bank=txn.bank_account,
                                            released_at__range=[start, end]).exclude(batch_no__in=list(taken)))


def match_line(txn, user):
    """Auto-propose a certain match, list suggestions when it is ambiguous, or leave the line unmatched."""
    from .models import ReconciliationMatch
    if txn.direction == 'credit':
        named, near = _receipt_candidates(txn)
        sure = named if len(named) == 1 else []
        sugg = [{'matched_type': 'receipt', 'matched_id': r.receipt_no, 'amount': str(r.amount), 'date': str(r.received_on)}
                for r in (named or near)][:5]
        pick = ('receipt', sure[0].receipt_no) if sure else None
    else:
        batches = _batch_candidates(txn)
        sugg = [{'matched_type': 'payment_batch', 'matched_id': b.batch_no, 'amount': str(b.total_amount)} for b in batches][:5]
        pick = ('payment_batch', batches[0].batch_no) if len(batches) == 1 else None
    if pick:
        ReconciliationMatch.objects.create(bank_transaction=txn, matched_type=pick[0], matched_id=pick[1], confidence=98,
                                           method='auto', proposed_by=user, status='proposed')
        txn.match_status = 'matched'  # proposed: a second person confirms it
    elif sugg:
        txn.match_status = 'suggested'
    txn.suggested_matches = sugg
    txn.save(update_fields=['match_status', 'suggested_matches'])
    return 'auto' if pick else 'suggested' if sugg else 'unmatched'


def import_statement(bank, file_name, text, period_from, period_to, opening, closing, user):
    from .models import BankStatement, BankTransaction, JournalLine
    from .services import AuditService
    if period_from > period_to:
        raise StatementRejected('The period starts after it ends.')
    digest = hashlib.sha256(text.encode('utf-8')).hexdigest()
    if BankStatement.objects.filter(bank_account=bank, file_hash=digest).exists():
        raise StatementRejected(f'This file was already imported for {bank.bank_name} {bank.account_no_masked}.', code='DUPLICATE_IMPORT', status=409)
    rows = parse(text, period_from, period_to)
    credits = sum((r['amount'] for r in rows if r['direction'] == 'credit'), Decimal('0'))
    debits = sum((r['amount'] for r in rows if r['direction'] == 'debit'), Decimal('0'))
    if opening + credits - debits != closing:
        raise StatementRejected(f'Totals do not tie: opening {opening} + credits {credits} - debits {debits} = '
                                f'{opening + credits - debits}, but the closing balance is {closing}.')
    outcome = {'auto': 0, 'suggested': 0, 'unmatched': 0}
    with transaction.atomic():
        st = BankStatement.objects.create(bank_account=bank, period_from=period_from, period_to=period_to, opening_balance=opening,
                                          closing_balance=closing, format='csv', imported_by=user, file_name=file_name[:255],
                                          file_hash=digest)
        dup, new = [], []
        for r in rows:
            exists = BankTransaction.objects.filter(bank_account=bank, txn_date=r['txn_date'], amount=r['amount'], direction=r['direction'],
                                                    bank_reference=r['reference']).exists()
            if exists and r['reference']:
                dup.append(r['row'])
                continue
            new.append(BankTransaction.objects.create(statement=st, bank_account=bank, txn_date=r['txn_date'], value_date=r['value_date'],
                                                      bank_reference=r['reference'], narration=r['narration'], amount=r['amount'],
                                                      direction=r['direction'], type='other'))
        for t in new:
            outcome[match_line(t, user)] += 1
        st.line_count = len(new)
        st.save(update_fields=['line_count'])
        AuditService.log_action(actor_user=user, module='reconciliation', action='statement_import', entity_type='bank_statement',
                                entity_id=str(st.id), reference_no=file_name[:50],
                                new_state={'bank': str(bank.id), 'lines': len(new), 'duplicates_skipped': len(dup), **outcome,
                                           'credits': str(credits), 'debits': str(debits), 'closing': str(closing), 'sha256': digest},
                                reason=f'{len(new)} line(s) imported, {len(dup)} duplicate(s) skipped')
    carried = BankTransaction.objects.filter(bank_account=bank, match_status__in=['unmatched', 'suggested', 'for_review'],
                                             txn_date__lt=period_from)
    ledger = None
    if bank.gl_account_id:
        a = JournalLine.objects.filter(journal__status='posted', account=bank.gl_account,
                                       journal__journal_date__lte=period_to).aggregate(d=Sum('debit'), c=Sum('credit'))
        ledger = (a['d'] or Decimal('0')) - (a['c'] or Decimal('0'))
    return {
        'statement_id': str(st.id), 'lines_imported': len(new), 'duplicates_skipped': len(dup), 'duplicate_rows': dup,
        'auto_proposed': outcome['auto'], 'suggested': outcome['suggested'], 'unmatched': outcome['unmatched'],
        'credits': str(credits), 'debits': str(debits), 'opening_balance': str(opening), 'closing_balance': str(closing),
        'carried_forward': {'count': carried.count(), 'amount': str(carried.aggregate(s=Sum('amount'))['s'] or Decimal('0'))},
        'ledger_balance_at_period_end': None if ledger is None else str(ledger),
        'difference_to_ledger': None if ledger is None else str(closing - ledger),
        'exceptions': [{'id': str(t.id), 'date': str(t.txn_date), 'narration': t.narration, 'amount': str(t.amount),
                        'direction': t.direction, 'status': t.match_status}
                       for t in BankTransaction.objects.filter(statement=st).exclude(match_status='matched')],
    }
