"""Database router (Job 3): the hospital list lives only in the registry database; everything else never does."""
from .db import REGISTRY

TENANCY_APP = 'tenancy'


class HospitalRouter:
    def db_for_read(self, model, **hints):
        return REGISTRY if model._meta.app_label == TENANCY_APP else None   # None: "default" (= the request's hospital)

    def db_for_write(self, model, **hints):
        return REGISTRY if model._meta.app_label == TENANCY_APP else None

    def allow_relation(self, obj1, obj2, **hints):
        # no foreign keys between the registry and a hospital database
        if (obj1._meta.app_label == TENANCY_APP) != (obj2._meta.app_label == TENANCY_APP):
            return False
        return None

    def allow_migrate(self, db, app_label, model_name=None, **hints):
        if app_label == TENANCY_APP:
            return db == REGISTRY
        if db == REGISTRY:
            return False
        return None
