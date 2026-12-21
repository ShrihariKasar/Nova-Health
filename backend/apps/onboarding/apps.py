from django.apps import AppConfig


class OnboardingConfig(AppConfig):
    default_auto_field = 'django.db.models.BigAutoField'
    name = 'apps.onboarding'

    def ready(self):
        from django.db.models.signals import post_save
        from apps.accounts.models import User

        def clear_sign_in_lock(sender, instance, update_fields=None, **kwargs):
            # a new password (own change, or a reset by the Hospital Admin) lifts the wrong-password lock
            if update_fields and 'password' in update_fields:
                from .models import SignInThrottle
                SignInThrottle.objects.filter(key=f'user:{instance.id}').delete()

        post_save.connect(clear_sign_in_lock, sender=User, weak=False, dispatch_uid='onboarding_clear_sign_in_lock')
