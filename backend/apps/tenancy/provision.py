"""Creating a hospital on the shared backend (Job 3 step 3.4).

The owner form adds a hospital without a new copy: pick its code, give it its own database (a copy of a ready-made
empty template, then any newer migrations), run the existing onboarding (apps/onboarding/setup.create_hospital) inside
that database, and only then list the hospital in the registry. If anything fails, the half-made database is removed.
"""
import os
import re
import sqlite3
import uuid
from pathlib import Path

from django.conf import settings
from django.core.management import call_command
from django.db import DEFAULT_DB_ALIAS

from .db import close_hospital_connections, use_hospital
from .models import Hospital, HospitalStatus

TEMPLATE = '_template.sqlite3'


def _dir():
    d = Path(settings.HMS_HOSPITALS_DIR)
    d.mkdir(parents=True, exist_ok=True)
    return d


def _sqlite():
    return 'sqlite3' in settings.DATABASES[DEFAULT_DB_ALIAS]['ENGINE']


def ensure_template():
    """The empty template database (all tables, migrations applied, no hospital). Built once; brought up to date with
    any newer migrations every time it is used."""
    if not _sqlite():
        raise NotImplementedError('Creating hospital databases on Postgres is decided before production (plan §5.3).')
    template = Hospital(code='_TEMPLATE', name='template', db_name=TEMPLATE)
    with use_hospital(template):
        call_command('migrate', verbosity=0, interactive=False)
    close_hospital_connections()
    return _dir() / TEMPLATE


def next_code(name):
    """A unique hospital code from the name: the onboarding's own rule (short name in capitals + -01), then -02, -03…"""
    from apps.onboarding.setup import _code, _short
    base = _code(_short(name))[:-3]          # 'HARSH' from 'HARSH-01'
    n = 1
    while Hospital.objects.filter(code=f'{base}-{n:02d}').exists():
        n += 1
    return f'{base}-{n:02d}'


def _copy(src, dst):
    """A consistent copy of a SQLite database (the backup API: safe even with WAL files next to it)."""
    s, d = sqlite3.connect(str(src)), sqlite3.connect(str(dst))
    try:
        s.backup(d)
    finally:   # closed, not just committed ("with" only commits): Windows cannot move or delete a file still open
        d.close()
        s.close()


def create_hospital(data, owner_key=None, request=None, self_signup=False):
    """The owner form on the shared backend. Returns the onboarding's own result plus the new hospital's code.
    self_signup: "Register your hospital" with HMS_SELF_SIGNUP on (requests.sign_up), which needs no owner key."""
    from apps.onboarding import setup
    if not self_signup:
        setup.check_owner_key(owner_key)
    # the form itself is checked inside the new hospital's database (by setup.create_hospital: e.g. "a login with this
    # email already exists" must look at that hospital, not at another one); a refused form leaves nothing behind
    if len(str(data.get('hospitalName') or '').strip()) < 3:
        raise setup.SetupError({'hospitalName': 'Enter the hospital name.'})
    from .directory import EMAIL_TAKEN, email_taken_elsewhere
    if email_taken_elsewhere(data.get('adminEmail'), None):   # one email = one hospital (the sign-in directory)
        raise setup.SetupError({'adminEmail': EMAIL_TAKEN})
    code = next_code(str(data.get('hospitalName') or ''))
    db_name = f"{re.sub(r'[^a-z0-9-]+', '-', code.lower())}.sqlite3"
    path = _dir() / db_name
    if path.exists():
        raise setup.SetupError({'': f'A database for {code} already exists. Ask support to check it.'}, status=409)
    hospital = Hospital(code=code, name=str(data.get('hospitalName') or '').strip(), db_name=db_name,
                        status=HospitalStatus.ACTIVE)
    try:
        _copy(ensure_template(), path)
        with use_hospital(hospital):
            call_command('migrate', verbosity=0, interactive=False)    # only what is newer than the template
            result = setup.create_hospital(data, via='self' if self_signup else 'form', owner_key=owner_key, request=request)
            from apps.onboarding.models import HospitalSetup
            HospitalSetup.objects.update(hospital_code=code)           # the profile's code = the registry's code
        hospital.save()
        from .directory import rebuild
        if rebuild(hospital):   # the sign-in directory: its admin signs in with just email and password
            # another form took this admin email a moment ago (both passed the early check): undo this hospital
            raise setup.SetupError({'adminEmail': EMAIL_TAKEN})
    except Exception:
        if hospital.pk:
            hospital.delete()
        close_hospital_connections()
        for f in (path, Path(f'{path}-wal'), Path(f'{path}-shm')):
            if f.exists():
                os.remove(f)
        raise
    result['hospitalCode'] = code
    return result


OWNER_DB = '_owner.sqlite3'


def owner_desk():
    """Where the owner page keeps its own records (the wrong-owner-key lock and its audit lines) on the shared backend:
    a small database of its own. Before a hospital is chosen the default database is empty, and the template must stay
    clean because every new hospital is copied from it."""
    path = _dir() / OWNER_DB
    if not path.exists():
        # a copy of the template (every table, no hospital data): seconds instead of a full migrate. The template file is
        # used as it is when there (migrate_hospitals keeps it current), so a sign-in never migrates it. Copied under a
        # temporary name, then linked into place only if no desk exists yet: when two first requests race, the first
        # desk wins and is never overwritten (its lock counts stay).
        template = _dir() / TEMPLATE
        tmp = path.with_name(f'{OWNER_DB}.{uuid.uuid4().hex}.tmp')
        try:
            _copy(template if template.exists() else ensure_template(), tmp)
            try:
                os.link(tmp, path)
            except FileExistsError:
                pass
        finally:
            tmp.unlink(missing_ok=True)
    return use_hospital(_desk())


def _desk():
    return Hospital(code='_OWNER', name='owner desk', db_name=OWNER_DB)


def migrate_owner_desk():
    """Builds the owner desk database, or brings it up to date (migrate_hospitals runs this)."""
    with use_hospital(_desk()):
        call_command('migrate', verbosity=0, interactive=False)
    close_hospital_connections()
