"""Collision-free document numbers (F49).

Many series were numbered as "count + 1": two documents created at the same moment drew the same number and one request
failed on the unique constraint (L4 group 2 found it on OTC sales). `next_doc` takes the next number from a
`DocumentSequence` row with one atomic increment. A series starts from the highest number already issued, so it never
clashes with existing documents.
"""
import re

from django.db import IntegrityError, transaction
from django.db.models import F


def _highest_issued(model, field, prefix):
    best = 0
    for value in model.objects.filter(**{f'{field}__startswith': prefix}).values_list(field, flat=True):
        m = re.search(r'(\d+)$', value or '')
        if m:
            best = max(best, int(m.group(1)))
    return best


def next_value(key, seed):
    """Next integer of series `key`; `seed()` gives the highest already issued when the series is first used."""
    from .models import DocumentSequence
    with transaction.atomic():
        if not DocumentSequence.objects.filter(key=key).update(value=F('value') + 1):
            try:
                with transaction.atomic():
                    DocumentSequence.objects.create(key=key, value=seed() + 1)
            except IntegrityError:  # another request created the series first
                DocumentSequence.objects.filter(key=key).update(value=F('value') + 1)
        return DocumentSequence.objects.get(key=key).value


def next_doc(model, field, prefix, width=4, minimum=0):
    """`prefix` followed by the next number of that series, zero-padded to `width`. `minimum` is a floor for series
    that start at a fixed offset (e.g. pharmacy token slips PH-8801)."""
    key = f'{model._meta.label}.{field}:{prefix}'
    n = next_value(key, lambda: max(_highest_issued(model, field, prefix), minimum))
    return f'{prefix}{str(n).zfill(width)}'
