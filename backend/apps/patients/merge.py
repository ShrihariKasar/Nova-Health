"""Unknown patients and merging (emergency plan §10.2).

An ED patient can be created with nothing known: a temporary record (ER-YYYYMMDD-NNN, placeholder details). Once the
patient is identified, the temporary record is merged into the real one: every row in every app that points at it
is re-pointed in one transaction, the uhid copies kept as text (accounting, organization) are rewritten, and the
temporary record stays as a tombstone (`merged_into`, `is_deleted`). The `PatientMerge` manifest lists every row
moved, so an authorised undo puts back exactly those rows and nothing else."""
from django.apps import apps as django_apps
from django.db import models, transaction
from django.utils import timezone

from apps.audit.models import AuditLog
from apps.organization.numbering import next_doc

from .models import Gender, Patient, PatientMerge

# text copies of a patient's uhid that a merge must follow
UHID_TEXT_FIELDS = ('patient_uhid', 'current_patient_uhid')


class MergeError(ValueError):
    """A merge or undo was refused (the view answers 400 with the message)."""


def create_temporary_patient(by, label='Unknown', gender=Gender.OTHER, approx_age=None):
    """A patient record with nothing known but a description, e.g. label 'Unknown Male ~40'."""
    now = timezone.localtime()
    uhid = next_doc(Patient, 'uhid', f"ER-{now.strftime('%Y%m%d')}-", 3)
    born = f'{now.year - approx_age}-01-01' if approx_age else '1900-01-01'
    patient = Patient.objects.create(
        uhid=uhid, first_name=label[:100], last_name='(unidentified)', date_of_birth=born, gender=gender,
        phone_number='0000000000', is_temporary=True)
    AuditLog.objects.create(action='PATIENT_TEMP_CREATED', entity_name='Patient', entity_id=str(patient.id),
                            performed_by=by, details={'uhid': uhid, 'label': label})
    return patient


def _patient_fks():
    """(model, field name) for every foreign key to Patient, except the patients app's own bookkeeping."""
    out = []
    for rel in Patient._meta.related_objects:
        if rel.related_model in (Patient, PatientMerge) or not (rel.one_to_many or rel.one_to_one):
            continue
        out.append((rel.related_model, rel.field.name))
    return out


def _uhid_text_fields():
    out = []
    for model in django_apps.get_models():
        for f in model._meta.get_fields():
            if isinstance(f, models.CharField) and f.name in UHID_TEXT_FIELDS:
                out.append((model, f.name))
    return out


@transaction.atomic
def merge_patient(source, target, by, reason):
    source = Patient.objects.select_for_update().get(pk=source.pk)
    target = Patient.objects.select_for_update().get(pk=target.pk)
    if not reason or not reason.strip():
        raise MergeError('A reason is required to merge patient records.')
    if source.pk == target.pk:
        raise MergeError('A patient cannot be merged into itself.')
    if not source.is_temporary:
        raise MergeError('Only a temporary (unidentified) patient record can be merged.')
    if source.merged_into_id:
        raise MergeError(f'{source.uhid} is already merged into another record.')
    if target.merged_into_id or target.is_deleted:
        raise MergeError(f'{target.uhid} is not an active patient record.')

    manifest = {'fk': [], 'uhid': []}
    for model, field in _patient_fks():
        pks = list(model._base_manager.filter(**{field: source}).values_list('pk', flat=True))
        if pks:
            # queryset update: no save() side effects (numbering, period locks) on rows that only change owner
            model._base_manager.filter(pk__in=pks).update(**{field: target})
            manifest['fk'].append({'model': model._meta.label, 'field': field, 'pks': [str(p) for p in pks]})
    for model, field in _uhid_text_fields():
        pks = list(model._base_manager.filter(**{field: source.uhid}).values_list('pk', flat=True))
        if pks:
            model._base_manager.filter(pk__in=pks).update(**{field: target.uhid})
            manifest['uhid'].append({'model': model._meta.label, 'field': field, 'pks': [str(p) for p in pks]})

    source.merged_into = target
    source.is_deleted = True
    source.save(update_fields=['merged_into', 'is_deleted', 'updated_at'])
    merge = PatientMerge.objects.create(source=source, target=target, source_uhid=source.uhid, target_uhid=target.uhid,
                                        reason=reason.strip(), manifest=manifest, merged_by=by)
    AuditLog.objects.create(action='PATIENT_MERGED', entity_name='Patient', entity_id=str(target.id), performed_by=by,
                            details={'merge': str(merge.id), 'from': source.uhid, 'into': target.uhid,
                                     'reason': merge.reason, 'rows': sum(len(e['pks']) for e in manifest['fk'])})
    return merge


@transaction.atomic
def undo_merge(merge, by, reason):
    merge = PatientMerge.objects.select_for_update().get(pk=merge.pk)
    if merge.undone_at:
        raise MergeError('This merge has already been undone.')
    if not reason or not reason.strip():
        raise MergeError('A reason is required to undo a merge.')
    source, target = merge.source, merge.target
    for entry in merge.manifest.get('fk', []):
        model = django_apps.get_model(entry['model'])
        model._base_manager.filter(pk__in=entry['pks'], **{entry['field']: target}).update(**{entry['field']: source})
    for entry in merge.manifest.get('uhid', []):
        model = django_apps.get_model(entry['model'])
        model._base_manager.filter(pk__in=entry['pks'], **{entry['field']: target.uhid}).update(
            **{entry['field']: source.uhid})
    source.merged_into = None
    source.is_deleted = False
    source.save(update_fields=['merged_into', 'is_deleted', 'updated_at'])
    merge.undone_by, merge.undone_at, merge.undo_reason = by, timezone.now(), reason.strip()
    merge.save(update_fields=['undone_by', 'undone_at', 'undo_reason'])
    AuditLog.objects.create(action='PATIENT_MERGE_UNDONE', entity_name='Patient', entity_id=str(source.id),
                            performed_by=by, details={'merge': str(merge.id), 'from': target.uhid,
                                                      'back_to': source.uhid, 'reason': merge.undo_reason})
    return merge
