from django.apps import AppConfig


class OpdConfig(AppConfig):
    default_auto_field = 'django.db.models.BigAutoField'
    name = 'apps.opd'

    def ready(self):
        # integration plan Job A, Task 2: patient documents keep their files in the private file store
        from .files import register_owners
        register_owners()
