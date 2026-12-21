from django.apps import AppConfig

class AccountingConfig(AppConfig):
    default_auto_field = 'django.db.models.BigAutoField'
    name = 'apps.accounting'
    verbose_name = 'Accounts & Financial Management'

    def ready(self):
        from . import approval_sla
        approval_sla.connect()  # AC6: approval time limits
