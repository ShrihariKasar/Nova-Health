import logging
from django.db.models.signals import post_save
from django.dispatch import receiver

logger = logging.getLogger(__name__)

@receiver(post_save, sender='accounts.DoctorProfile')
def sync_doctor_tariff_signal(sender, instance, **kwargs):
    """
    Auto-syncs Doctor consultation fees to TariffMaster whenever
    a DoctorProfile is created or updated.
    """
    try:
        from apps.billing.services import DepartmentTariffSyncService
        DepartmentTariffSyncService.sync_doctor_tariff(instance)
    except Exception as exc:
        logger.warning("Failed to auto-sync DoctorProfile tariff: %s", exc)

@receiver(post_save, sender='lab.LabTest')
def sync_lab_test_tariff_signal(sender, instance, **kwargs):
    """
    Auto-syncs Laboratory diagnostic test prices to TariffMaster
    whenever a LabTest is created or updated.
    """
    try:
        from apps.billing.services import DepartmentTariffSyncService
        DepartmentTariffSyncService.sync_lab_test_tariff(instance)
    except Exception as exc:
        logger.warning("Failed to auto-sync LabTest tariff: %s", exc)

@receiver(post_save, sender='radiology.Study')
def sync_radiology_study_tariff_signal(sender, instance, **kwargs):
    """Radiology study prices go to TariffMaster on creation (Billing is the price authority afterwards)."""
    try:
        from apps.billing.services import DepartmentTariffSyncService
        DepartmentTariffSyncService.sync_radiology_study_tariff(instance)
    except Exception as exc:
        logger.warning("Failed to auto-sync radiology Study tariff: %s", exc)

@receiver(post_save, sender='ot.Procedure')
def sync_ot_procedure_tariff_signal(sender, instance, **kwargs):
    """OT procedure prices go to TariffMaster on creation (Billing is the price authority afterwards)."""
    try:
        from apps.billing.services import DepartmentTariffSyncService
        DepartmentTariffSyncService.sync_ot_procedure_tariff(instance)
    except Exception as exc:
        logger.warning("Failed to auto-sync OT procedure tariff: %s", exc)

@receiver(post_save, sender='inventory.PharmacyMedicine')  # moved to inventory in phase 1 (M1)
def sync_pharmacy_medicine_tariff_signal(sender, instance, **kwargs):
    """
    Auto-syncs Pharmacy formulary medicine prices to TariffMaster
    whenever a PharmacyMedicine is created or updated.
    """
    if getattr(instance, 'item_type', 'MEDICINE') != 'MEDICINE' or not getattr(instance, 'is_billable', True):
        return  # phase 3: lab reagents and other non-billable items never get a patient tariff
    try:
        from apps.billing.services import DepartmentTariffSyncService
        DepartmentTariffSyncService.sync_pharmacy_medicine_tariff(instance)
    except Exception as exc:
        logger.warning("Failed to auto-sync PharmacyMedicine tariff: %s", exc)
