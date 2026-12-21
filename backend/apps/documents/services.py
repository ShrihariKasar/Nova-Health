"""Shared file store. A department registers the records its files may belong to (`register`), with who may upload and
who may read; the store checks the file (PDF/JPG/PNG only, real content not just the name, size limit), keeps a
checksum, never overwrites, and audits every upload, withdrawal and view.

Storage is Django's default storage: a local folder for now. The private Supabase Storage bucket is connected later
by changing STORAGES['default'] only (Render's disk is wiped on deploy, so live files must not stay on it)."""
import hashlib

from django.conf import settings
from django.db import transaction
from django.utils import timezone

from apps.audit.models import AuditLog
from .models import StoredFile

# owner_type -> {'exists': f(owner_id) -> bool, 'can_upload': f(user) -> bool, 'can_read': f(user) -> bool, 'kinds': [...]}
OWNERS = {}
TYPES = {'pdf': ('application/pdf', (b'%PDF',)), 'png': ('image/png', (b'\x89PNG',)),
         'jpg': ('image/jpeg', (b'\xff\xd8\xff',)), 'jpeg': ('image/jpeg', (b'\xff\xd8\xff',))}


def register(owner_type, exists, can_upload, can_read, kinds):
    OWNERS[owner_type] = {'exists': exists, 'can_upload': can_upload, 'can_read': can_read, 'kinds': list(kinds)}


def max_bytes():
    return int(getattr(settings, 'HMS_UPLOAD_MAX_MB', 25)) * 1024 * 1024


def _owner(owner_type, owner_id):
    o = OWNERS.get(owner_type)
    if not o:
        raise ValueError('Files cannot be attached to this kind of record.')
    if not o['exists'](owner_id):
        raise LookupError('That record does not exist.')
    return o


def _audit(action, f, actor, **details):
    AuditLog.objects.create(action=action, entity_name='StoredFile', entity_id=str(f.id), performed_by=actor,
                            details={'owner': f'{f.owner_type}:{f.owner_id}', 'kind': f.kind, 'name': f.original_name, **details})


def as_dict(f):
    return {'id': str(f.id), 'kind': f.kind, 'name': f.original_name, 'contentType': f.content_type, 'size': f.size,
            'sha256': f.sha256, 'note': f.note, 'version': f.version, 'replaces': str(f.replaces_id) if f.replaces_id else None,
            'uploadedBy': (f.uploaded_by.get_full_name() or f.uploaded_by.username), 'uploadedAt': f.uploaded_at.isoformat(),
            'withdrawn': bool(f.withdrawn_at), 'withdrawnAt': f.withdrawn_at.isoformat() if f.withdrawn_at else None,
            'withdrawReason': f.withdraw_reason}


def can_read(user, owner_type):
    o = OWNERS.get(owner_type)
    return bool(o and user and user.is_authenticated and o['can_read'](user))


def list_files(user, owner_type, owner_id):
    o = _owner(owner_type, owner_id)
    if not o['can_read'](user):
        raise PermissionError('You cannot see these files.')
    return [as_dict(f) for f in StoredFile.objects.filter(owner_type=owner_type, owner_id=str(owner_id)).select_related('uploaded_by')]


@transaction.atomic
def upload(user, owner_type, owner_id, upload_file, kind='DOCUMENT', note='', replaces=None):
    o = _owner(owner_type, owner_id)
    if not o['can_upload'](user):
        raise PermissionError('Your role cannot upload files here.')
    kind = (kind or 'DOCUMENT').upper()
    if kind not in o['kinds']:
        raise ValueError(f'Choose what the file is: {", ".join(o["kinds"])}.')
    name = (getattr(upload_file, 'name', '') or 'file').strip()
    ext = name.rsplit('.', 1)[-1].lower() if '.' in name else ''
    if ext not in TYPES:
        raise ValueError('Only PDF, JPG or PNG files can be uploaded.')
    if upload_file.size > max_bytes():
        raise ValueError(f'The file is larger than {max_bytes() // (1024 * 1024)} MB.')
    if not upload_file.size:
        raise ValueError('The file is empty.')
    head = upload_file.read(8)
    upload_file.seek(0)
    if not any(head.startswith(m) for m in TYPES[ext][1]):
        raise ValueError(f'The file is not a real .{ext} file.')
    digest = hashlib.sha256()
    for chunk in upload_file.chunks():
        digest.update(chunk)
    upload_file.seek(0)
    old = None
    if replaces:
        old = StoredFile.objects.select_for_update().filter(id=replaces, owner_type=owner_type, owner_id=str(owner_id)).first()
        if not old:
            raise LookupError('The file being replaced is not on this record.')
    f = StoredFile(owner_type=owner_type, owner_id=str(owner_id), kind=kind, original_name=name[:255],
                   content_type=TYPES[ext][0], size=upload_file.size, sha256=digest.hexdigest(), note=(note or '')[:255],
                   uploaded_by=user, replaces=old, version=(old.version + 1) if old else 1)
    f.file.save(f'{f.id}.{ext}', upload_file, save=False)
    f.save()
    if old and not old.withdrawn_at:
        old.withdrawn_at, old.withdrawn_by, old.withdraw_reason = timezone.now(), user, f'Replaced by version {f.version}'
        old.save(update_fields=['withdrawn_at', 'withdrawn_by', 'withdraw_reason'])
    _audit('FILE_UPLOADED', f, user, size=f.size, sha256=f.sha256, version=f.version)
    return f


@transaction.atomic
def withdraw(user, file_id, reason):
    f = StoredFile.objects.select_for_update().get(id=file_id)
    o = _owner(f.owner_type, f.owner_id)
    if not o['can_upload'](user):
        raise PermissionError('Your role cannot withdraw files here.')
    if f.withdrawn_at:
        raise ValueError('This file is already withdrawn.')
    if len((reason or '').strip()) < 5:
        raise ValueError('Say why the file is withdrawn (at least 5 characters).')
    f.withdrawn_at, f.withdrawn_by, f.withdraw_reason = timezone.now(), user, reason.strip()[:255]
    f.save(update_fields=['withdrawn_at', 'withdrawn_by', 'withdraw_reason'])
    _audit('FILE_WITHDRAWN', f, user, reason=f.withdraw_reason)
    return f


def open_for(user, file_id):
    """The file to send, after the permission check; every view is audited."""
    f = StoredFile.objects.get(id=file_id)
    if not can_read(user, f.owner_type):
        raise PermissionError('You cannot open this file.')
    _audit('FILE_VIEWED', f, user)
    return f


@transaction.atomic
def store_generated(actor, owner_type, owner_id, kind, name, content, note=''):
    """A file the system generates (e.g. the signed report PDF): stored like an upload, never overwritten. The newest
    file of this kind on the record is the current one; the previous one is withdrawn as superseded."""
    from django.core.files.base import ContentFile
    _owner(owner_type, owner_id)
    old = StoredFile.objects.select_for_update().filter(owner_type=owner_type, owner_id=str(owner_id), kind=kind,
                                                        withdrawn_at__isnull=True).order_by('-version').first()
    ext = name.rsplit('.', 1)[-1].lower()
    f = StoredFile(owner_type=owner_type, owner_id=str(owner_id), kind=kind, original_name=name[:255], content_type=TYPES[ext][0],
                   size=len(content), sha256=hashlib.sha256(content).hexdigest(), note=(note or '')[:255], uploaded_by=actor,
                   replaces=old, version=(old.version + 1) if old else 1)
    f.file.save(f'{f.id}.{ext}', ContentFile(content), save=False)
    f.save()
    if old:
        old.withdrawn_at, old.withdrawn_by, old.withdraw_reason = timezone.now(), actor, f'Superseded by version {f.version}'
        old.save(update_fields=['withdrawn_at', 'withdrawn_by', 'withdraw_reason'])
    _audit('FILE_GENERATED', f, actor, size=f.size, sha256=f.sha256, version=f.version)
    return f
