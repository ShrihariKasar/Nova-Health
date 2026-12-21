"""The records Radiology attaches files to (phase 1: machines — licence copies, QA and service certificates)."""
from apps.documents.services import register

ORDER_KINDS = ['PRESCRIPTION', 'PRIOR_REPORT', 'CONTRAST_CONSENT', 'FORM_F', 'CONSENT', 'MACHINE_OUTPUT', 'DOSE_REPORT', 'KEY_IMAGE', 'DOCUMENT']
MACHINE_KINDS = ['AERB_LICENCE', 'PNDT_REGISTRATION', 'QA_CERTIFICATE', 'SERVICE_REPORT', 'DOCUMENT']


def register_owners():
    from . import permissions as p
    from .models import Machine

    def machine_exists(owner_id):
        try:
            return Machine.objects.filter(id=owner_id).exists()
        except Exception:   # not a uuid
            return False

    def order_exists(owner_id):
        from .models import RadiologyOrder
        try:
            return RadiologyOrder.objects.filter(id=owner_id).exists()
        except Exception:   # not a uuid
            return False

    # outside prescriptions and prior reports: the front desk uploads (radiology plan §4); radiology staff read
    register('radiology.order', order_exists, lambda u: p.role(u) in p.STAFF, p.is_staff, ORDER_KINDS)
    register('radiology.machine', machine_exists, lambda u: p.role(u) in p.UPLOADERS, p.is_staff, MACHINE_KINDS)
