"""The patient behind a journal (plan A, 17 Dec 2026).

A journal made from a Billing event is linked to that event: `Journal.financial_event`, or, on older entries, only
`FinancialEvent.journal`. The event names the payer (`party_type`, `party_id`); for a patient the party_id is the UHID.
Read-only: nothing is stored on the journal, so every entry, old or new, shows its patient the same way. Insurer,
vendor, payroll and hand-made journals have no patient. Three queries for up to 900 journals (one more of each per further 900).
"""
from typing import Iterable

PATIENT = 'patient'
BATCH = 900   # ids per query: well under every database's limit (SQLite takes at most 32,766 values in one query)


def _batches(values):
    values = list(values)
    for i in range(0, len(values), BATCH):
        yield values[i:i + BATCH]


def journal_patients(journal_ids: Iterable) -> dict:
    """{str(journal id): {'uhid': str, 'name': str}} for the journals whose source event is a patient's."""
    from apps.patients.models import Patient

    from .models import FinancialEvent, Journal

    ids = {str(i) for i in journal_ids if i}
    if not ids:
        return {}
    uhids = {}
    # older entries: linked only from the event
    for part in _batches(ids):
        for jid, party in FinancialEvent.objects.filter(party_type=PATIENT, journal_id__in=part).values_list('journal_id', 'party_id'):
            if party:
                uhids[str(jid)] = party
    # the direct link wins when both exist
    for part in _batches(ids):
        for jid, party in Journal.objects.filter(id__in=part, financial_event__party_type=PATIENT).values_list('id', 'financial_event__party_id'):
            if party:
                uhids[str(jid)] = party
    if not uhids:
        return {}
    names = {}
    for part in _batches(set(uhids.values())):
        names.update({u: f'{f} {l}'.strip() for u, f, l in Patient.objects.filter(uhid__in=part).values_list('uhid', 'first_name', 'last_name')})
    return {jid: {'uhid': u, 'name': names.get(u, '')} for jid, u in uhids.items()}
