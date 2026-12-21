from django.apps import AppConfig

class IpdConfig(AppConfig):
    default_auto_field = 'django.db.models.BigAutoField'
    name = 'apps.ipd'

    def ready(self):
        # Radiology -> ward: every change to a Radiology order reaches the ward order it came from
        from django.db.models.signals import post_save
        from apps.radiology.models import RadiologyOrder
        from .radiology_link import on_radiology_order_saved
        post_save.connect(on_radiology_order_saved, sender=RadiologyOrder, dispatch_uid='ipd-radiology-sync')
