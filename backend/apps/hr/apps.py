from django.apps import AppConfig


class HrConfig(AppConfig):
    default_auto_field = 'django.db.models.BigAutoField'
    name = 'apps.hr'

    def ready(self):
        # worker documents use the shared file store (hr-plan §11.2)
        from apps.documents.services import register
        from . import access
        from .models import WorkerRecord

        def exists(owner_id):
            try:
                return WorkerRecord.objects.filter(id=owner_id).exists()
            except Exception:   # not a uuid
                return False

        kinds = ['DOCUMENT', 'IDENTITY_PROOF', 'OFFER_LETTER', 'APPOINTMENT_LETTER', 'EDUCATION_CERTIFICATE',
                 'EXPERIENCE_LETTER', 'MEDICAL_FITNESS', 'TRAINING_CERTIFICATE', 'OTHER']
        can_upload = lambda u: bool(u and getattr(u, 'is_authenticated', False) and getattr(u, 'is_active', False) and getattr(u, 'role', '') != 'PATIENT')
        can_read = lambda u: bool(u and getattr(u, 'is_authenticated', False) and getattr(u, 'is_active', False) and getattr(u, 'role', '') != 'PATIENT')
        register('hr.worker', exists, can_upload, can_read, kinds)
