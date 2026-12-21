from django.apps import AppConfig


class TenancyConfig(AppConfig):
    """Job 3 (one backend, one database per hospital): the hospital list and the per-request database switch."""
    default_auto_field = 'django.db.models.BigAutoField'
    name = 'apps.tenancy'

    def ready(self):
        # the sign-in directory follows every login saved or deleted inside a hospital (apps/tenancy/directory.py)
        from django.conf import settings
        from django.db.models.signals import post_delete, post_save, pre_save
        from apps.accounts.models import User

        def multi():
            return getattr(settings, 'HMS_MULTI_HOSPITAL', False)

        # a save that does not touch the email or username (e.g. last sign-in time) leaves the directory alone; the
        # directory changes only once the hospital's own save has committed, so a rolled-back login leaves no entry
        # (a failure there is logged, not raised: the login is already saved; build_login_directory repairs the list)
        def before_save(sender, instance, update_fields=None, **kwargs):
            if multi() and (update_fields is None or 'email' in update_fields):
                from .directory import check_email
                check_email(instance)

        def after_save(sender, instance, update_fields=None, **kwargs):
            if multi() and (update_fields is None or {'email', 'username'} & set(update_fields)):
                from django.db import transaction
                from .db import current_hospital
                from .directory import sync_user
                hospital = current_hospital()
                transaction.on_commit(lambda: sync_user(instance, hospital), robust=True)

        def after_delete(sender, instance, **kwargs):
            if multi():
                from django.db import transaction
                from .db import current_hospital
                from .directory import forget_user
                hospital, user_id = current_hospital(), instance.pk
                transaction.on_commit(lambda: forget_user(instance, hospital, user_id), robust=True)

        pre_save.connect(before_save, sender=User, weak=False, dispatch_uid='tenancy_login_email_check')
        post_save.connect(after_save, sender=User, weak=False, dispatch_uid='tenancy_login_directory_sync')
        post_delete.connect(after_delete, sender=User, weak=False, dispatch_uid='tenancy_login_directory_forget')
