"""Per-request hospital database (Job 3).

For the length of a request, Django's "default" database is the hospital's own database, for this thread only. All
existing code (models, transaction.atomic(), raw cursors) keeps using "default" unchanged and so works on the right
hospital without knowing about hospitals at all. The hospital list itself is in the separate "registry" database.
"""
import contextvars
from contextlib import contextmanager
from pathlib import Path

from asgiref.local import Local
from django.conf import settings
from django.db import DEFAULT_DB_ALIAS, connections
from django.db.utils import load_backend

REGISTRY = 'registry'

_current = contextvars.ContextVar('hms_hospital', default=None)   # the Hospital the request runs for (None = default)
_wrappers = Local()                                                # per thread: hospital code -> its open connection


def current_hospital():
    """The Hospital the current request runs for, or None outside a hospital (the single-copy setup)."""
    return _current.get()


def hospital_key():
    """The current hospital's code, or '' outside a hospital. For anything kept in memory between requests (a cache, a
    class-level list): key it by this so two hospitals in one server never share it."""
    h = _current.get()
    return h.code if h is not None else ''


def hospital_db_settings(hospital):
    """Database settings for one hospital: the default database's settings with the hospital's own database."""
    base = dict(settings.DATABASES[DEFAULT_DB_ALIAS])
    if 'sqlite3' in base['ENGINE']:
        base['NAME'] = str(Path(settings.HMS_HOSPITALS_DIR) / hospital.db_name)
    else:
        base['NAME'] = hospital.db_name   # production: decided before go-live (database vs schema), plan §5.3
    return connections.configure_settings({DEFAULT_DB_ALIAS: base})[DEFAULT_DB_ALIAS]


def _wrapper_for(hospital):
    cache = getattr(_wrappers, 'by_code', None)
    if cache is None:
        cache = _wrappers.by_code = {}
    conn = cache.get(hospital.code)
    if conn is None:
        cfg = hospital_db_settings(hospital)
        conn = load_backend(cfg['ENGINE']).DatabaseWrapper(cfg, DEFAULT_DB_ALIAS)
        cache[hospital.code] = conn
    return conn


@contextmanager
def use_hospital(hospital):
    """Run the block on `hospital`'s database (as "default", this thread only); the previous one comes back after."""
    previous_conn = connections[DEFAULT_DB_ALIAS]
    token = _current.set(hospital)
    connections[DEFAULT_DB_ALIAS] = _wrapper_for(hospital)
    try:
        yield
    finally:
        conn = connections[DEFAULT_DB_ALIAS]
        conn.close_if_unusable_or_obsolete()
        connections[DEFAULT_DB_ALIAS] = previous_conn
        _current.reset(token)


def close_hospital_connections():
    """Close this thread's hospital connections (tests, and before a hospital database file is moved)."""
    for conn in (getattr(_wrappers, 'by_code', None) or {}).values():
        conn.close()
    _wrappers.by_code = {}
