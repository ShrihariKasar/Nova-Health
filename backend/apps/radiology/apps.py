from django.apps import AppConfig


class RadiologyConfig(AppConfig):
    default_auto_field = 'django.db.models.BigAutoField'
    name = 'apps.radiology'

    def ready(self):
        from .files import register_owners
        register_owners()
