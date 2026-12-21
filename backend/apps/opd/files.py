"""Files attached to OPD records (integration plan Job A, Task 2): the scan or PDF of a patient document."""
from contextvars import ContextVar

from apps.documents.services import register

OWNER_TYPE = 'opd.patient_document'
# A document's file is attached only while the document itself is being saved: the general file endpoints
# (POST /files/, /files/<id>/withdraw/) cannot add, swap or withdraw it later, so a saved record stays as it was.
SAVING = ContextVar('opd_document_saving', default=False)


def register_owners():
    from . import records
    from .models import DocumentCategory, OpdPatientDocument

    def exists(owner_id):
        try:
            return OpdPatientDocument.objects.filter(id=owner_id).exists()
        except Exception:   # not a uuid
            return False

    def may_read(user):
        # the scan itself: nurses, the doctor's desk and admins. Reception files reports and sees the list (title, date,
        # source) but does not open the scans (security review, 8 Dec 2026).
        return records.allowed(user, records.SCAN_READ_ROLES)

    def may_upload(user):
        return SAVING.get() and records.allowed(user, records.DOCUMENT_ROLES)

    register(OWNER_TYPE, exists, may_upload, may_read, DocumentCategory.values)
