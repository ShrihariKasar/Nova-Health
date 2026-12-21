from django.apps import AppConfig

class BillingConfig(AppConfig):
    default_auto_field = 'django.db.models.BigAutoField'
    name = 'apps.billing'

    def ready(self):
        try:
            import apps.billing.signals  # noqa: F401  (tariff auto-sync for doctors, lab tests and medicines)
        except Exception:  # never stop the server, but never hide it either: a broken file disabled the sync for weeks
            import logging
            logging.getLogger(__name__).exception('Billing tariff auto-sync signals failed to load')
