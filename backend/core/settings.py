import os
import sys
from pathlib import Path
from datetime import timedelta
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent

load_dotenv(BASE_DIR / '.env')

# Add apps directory to sys.path so apps can be discovered
sys.path.insert(0, str(BASE_DIR / 'apps'))

_LOCAL_SECRET_KEY = 'django-insecure-north-hospital-enterprise-2026-key'   # local only: refused when DEBUG is off
DEBUG = os.getenv('DEBUG', 'True').lower() in ('true', '1', 't')
SECRET_KEY = os.getenv('SECRET_KEY') or _LOCAL_SECRET_KEY


def _env_list(name):
    return [v.strip() for v in os.getenv(name, '').split(',') if v.strip()]


# Security item 1: a live server (DEBUG off) must be told its own address and the app's address, and must have a private
# secret key; it refuses to start otherwise. Local (DEBUG on) keeps the open settings below.
if DEBUG:
    ALLOWED_HOSTS = ['*']
else:
    from django.core.exceptions import ImproperlyConfigured
    if SECRET_KEY == _LOCAL_SECRET_KEY:
        raise ImproperlyConfigured('SECRET_KEY must be set to a private value when DEBUG is off.')
    ALLOWED_HOSTS = _env_list('HMS_ALLOWED_HOSTS')
    if not ALLOWED_HOSTS:
        raise ImproperlyConfigured("HMS_ALLOWED_HOSTS must list this server's address when DEBUG is off.")
    if not _env_list('HMS_CORS_ORIGINS'):
        raise ImproperlyConfigured("HMS_CORS_ORIGINS must list the app's https address when DEBUG is off.")

INSTALLED_APPS = [
    'django.contrib.admin',
    'django.contrib.auth',
    'django.contrib.contenttypes',
    'django.contrib.sessions',
    'django.contrib.messages',
    'django.contrib.staticfiles',

    # Third-party
    'corsheaders',
    'rest_framework',
    'rest_framework_simplejwt',

    # North Hospital Domain Apps
    'apps.accounts',
    'apps.organization',
    'apps.patients',
    'apps.appointments',
    'apps.clinical',
    'apps.lab',
    'apps.ot',
    'apps.ipd',
    'apps.billing',
    'apps.pharmacy',
    'apps.inventory',
    'apps.audit',
    'apps.accounting',
    'apps.opd',
    'apps.documents',
    'apps.radiology',
    'apps.hr',
    'apps.emergency',
    'apps.onboarding',   # client onboarding branch: sign-in safety, new-hospital setup
    'apps.tenancy',      # Job 3: hospital list (registry) and per-request hospital database
]

MIDDLEWARE = [
    'corsheaders.middleware.CorsMiddleware',
    'django.middleware.security.SecurityMiddleware',
    'whitenoise.middleware.WhiteNoiseMiddleware',  # serves the admin/static files on Render
    'apps.tenancy.middleware.HospitalMiddleware',  # Job 3: the request runs on its hospital's database (HMS_MULTI_HOSPITAL)
    'django.contrib.sessions.middleware.SessionMiddleware',
    'django.middleware.common.CommonMiddleware',
    'django.middleware.csrf.CsrfViewMiddleware',
    'django.contrib.auth.middleware.AuthenticationMiddleware',
    'apps.accounting.middleware.AuditorReadOnlyMiddleware',
    'apps.onboarding.gate.ModuleGateMiddleware',   # client copy: an off module's routes answer "not in your plan"
    'django.contrib.messages.middleware.MessageMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
]

ROOT_URLCONF = 'core.urls'

TEMPLATES = [
    {
        'BACKEND': 'django.template.backends.django.DjangoTemplates',
        'DIRS': [],
        'APP_DIRS': True,
        'OPTIONS': {
            'context_processors': [
                'django.template.context_processors.debug',
                'django.template.context_processors.request',
                'django.contrib.auth.context_processors.auth',
                'django.contrib.messages.context_processors.messages',
            ],
        },
    },
]

WSGI_APPLICATION = 'core.wsgi.application'
ASGI_APPLICATION = 'core.asgi.application'

# What this copy is (client onboarding, 16 Nov 2026): 'demo' = North Hospital with its demo data (default, unchanged);
# 'client' = a hospital set up from zero, where the demo seed commands refuse to run (manage.py).
HMS_INSTANCE = os.getenv('HMS_INSTANCE', 'demo').strip().lower()
# Task 2 (11 Dec 2026): how many proxies of ours stand in front of the server; 0 = X-Forwarded-For is never believed
HMS_TRUSTED_PROXIES = int(os.getenv('HMS_TRUSTED_PROXIES', '0') or 0)
if HMS_INSTANCE not in ('demo', 'client'):
    raise RuntimeError("HMS_INSTANCE must be 'demo' or 'client'.")

DATABASES = {
    'default': {
        'ENGINE': 'django.db.backends.sqlite3',
        # the local database file: the demo keeps north_hospital.sqlite3; a client copy names its own (HMS_SQLITE_NAME)
        'NAME': BASE_DIR / os.getenv('HMS_SQLITE_NAME', 'north_hospital.sqlite3'),
        # Several screens write at once (doctor orders, lab steps, billing charges). SQLite allows one
        # writer: take the write lock at the start of each transaction and wait for it (instead of
        # failing with "database is locked"), and use WAL so reads never block on a write.
        'OPTIONS': {
            'timeout': 20,
            'transaction_mode': 'IMMEDIATE',
            'init_command': 'PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;',
        },
    }
}

# Supabase / any Postgres: Render sets DATABASE_URL in its dashboard and the app uses it instead of SQLite.
# Use Supabase's "Session pooler" connection string (port 5432); it needs SSL.
# On a developer machine the live address is kept as LIVE_DATABASE_URL in backend/.env and is used ONLY when asked
# for explicitly (HMS_USE_LIVE_DB=1): by default every local command and the local server use the SQLite copy.
# (Running local development against Supabase made every query ~180 ms and put test data on the live database.)
# Tests always run on a local SQLite copy, never against the Supabase database.
_RUNNING_TESTS = len(sys.argv) > 1 and sys.argv[1] == 'test'
_DB_URL = os.getenv('DATABASE_URL') or (os.getenv('LIVE_DATABASE_URL') if os.getenv('HMS_USE_LIVE_DB') == '1' else '')
if HMS_INSTANCE == 'client' and not os.getenv('DATABASE_URL'):
    _DB_URL = ''   # a client copy never uses the demo's LIVE_DATABASE_URL (the North Hospital Supabase)
if _DB_URL and not _RUNNING_TESTS:
    import dj_database_url
    DATABASES['default'] = dj_database_url.parse(_DB_URL, conn_max_age=60, conn_health_checks=True, ssl_require=True)
    if not os.getenv('RENDER') and len(sys.argv) > 1:
        sys.stderr.write('\n*** LIVE DATABASE (Supabase): this command changes the real hospital data ***\n\n')

# Job 3 (one backend, one database per hospital). Off unless HMS_MULTI_HOSPITAL=1; with it off nothing changes.
# The registry database holds only the hospital list (apps.tenancy); each hospital's own database is a SQLite file in
# HMS_HOSPITALS_DIR locally (production: database vs schema decided before go-live).
HMS_MULTI_HOSPITAL = os.getenv('HMS_MULTI_HOSPITAL') == '1'
# Self sign-up (decided 13 Dec 2026, for test copies only): "Register your hospital" creates the hospital and its Hospital
# Admin login at once, with no owner key, and "Request access" is switched off. Off unless HMS_SELF_SIGNUP=1; with it
# off the owner approves every request. Turn it off before going live.
HMS_SELF_SIGNUP = os.getenv('HMS_SELF_SIGNUP') == '1' and not _RUNNING_TESTS   # tests switch it on themselves
HMS_HOSPITALS_DIR = BASE_DIR / os.getenv('HMS_HOSPITALS_DIR', 'hospitals')
DATABASES['registry'] = {
    'ENGINE': 'django.db.backends.sqlite3',
    'NAME': BASE_DIR / os.getenv('HMS_REGISTRY_SQLITE_NAME', 'registry.sqlite3'),
    'OPTIONS': {'timeout': 20},
}
DATABASE_ROUTERS = ['apps.tenancy.router.HospitalRouter']

if _RUNNING_TESTS:
    # tests only (the real server is unchanged): the test databases live in files, so `manage.py test --keepdb` reuses
    # them between runs instead of rebuilding them (minutes each run); and a fast password hasher, since tests create
    # many logins. Run one test command at a time: two at once would share these files.
    DATABASES['default']['TEST'] = {'NAME': BASE_DIR / 'test_hms_default.sqlite3'}
    DATABASES['registry']['TEST'] = {'NAME': BASE_DIR / 'test_hms_registry.sqlite3'}
    PASSWORD_HASHERS = ['django.contrib.auth.hashers.MD5PasswordHasher']

AUTH_USER_MODEL = 'accounts.User'

AUTH_PASSWORD_VALIDATORS = [
    {'NAME': 'django.contrib.auth.password_validation.UserAttributeSimilarityValidator'},
    {'NAME': 'django.contrib.auth.password_validation.MinimumLengthValidator'},
    {'NAME': 'django.contrib.auth.password_validation.CommonPasswordValidator'},
    {'NAME': 'django.contrib.auth.password_validation.NumericPasswordValidator'},
]

LANGUAGE_CODE = 'en-us'
TIME_ZONE = 'Asia/Kolkata'  # India (IST): 'today', day-close and every date filter follow the hospital's clock
USE_I18N = True
USE_TZ = True

STATIC_URL = 'static/'
STATIC_ROOT = BASE_DIR / 'staticfiles'
# uploaded files (documents app): a local folder for now; the private Supabase Storage bucket replaces it before live use
MEDIA_ROOT = BASE_DIR / 'media'
HMS_UPLOAD_MAX_MB = 25
# Radiology phase 8 (optional): a DICOM PACS such as Orthanc. Empty = off; Radiology then works from uploaded files only.
PACS_URL = os.environ.get('PACS_URL', '').rstrip('/')               # e.g. http://localhost:8042 (the PACS REST API)
PACS_VIEWER_URL = os.environ.get('PACS_VIEWER_URL', '').rstrip('/')  # what a browser opens; defaults to PACS_URL
PACS_USER = os.environ.get('PACS_USER', '')
PACS_PASSWORD = os.environ.get('PACS_PASSWORD', '')
STORAGES = {'staticfiles': {'BACKEND': 'whitenoise.storage.CompressedManifestStaticFilesStorage'},
            'default': {'BACKEND': 'django.core.files.storage.FileSystemStorage'}}
DEFAULT_AUTO_FIELD = 'django.db.models.BigAutoField'

# CORS: any site locally; a live server answers only the app's own addresses (HMS_CORS_ORIGINS)
CORS_ALLOW_ALL_ORIGINS = DEBUG
if not DEBUG:
    CORS_ALLOWED_ORIGINS = _env_list('HMS_CORS_ORIGINS')
    CSRF_TRUSTED_ORIGINS = CORS_ALLOWED_ORIGINS
    # https only: behind the host's proxy, its X-Forwarded-Proto header says the visit was https
    SECURE_PROXY_SSL_HEADER = ('HTTP_X_FORWARDED_PROTO', 'https')
    SECURE_SSL_REDIRECT = os.getenv('HMS_SSL_REDIRECT', '1') != '0'   # 0 only if the host's health check uses plain http
    SECURE_HSTS_SECONDS = 31536000            # browsers use https for this site for a year
    SECURE_HSTS_INCLUDE_SUBDOMAINS = True
    SESSION_COOKIE_SECURE = True
    CSRF_COOKIE_SECURE = True
    X_FRAME_OPTIONS = 'DENY'                  # no other site may show these pages inside its own
    SECURE_CONTENT_TYPE_NOSNIFF = True
    SECURE_REFERRER_POLICY = 'same-origin'
CORS_ALLOW_CREDENTIALS = True
CORS_ALLOW_HEADERS = [
    'accept',
    'accept-encoding',
    'authorization',
    'content-type',
    'dnt',
    'origin',
    'user-agent',
    'x-csrftoken',
    'x-requested-with',
    'x-billing-assist-shift',
    'x-hospital',   # Job 3: the hospital code the frontend sends with every request
]

# Django slash behavior for REST APIs
APPEND_SLASH = False

# REST Framework
REST_FRAMEWORK = {
    'DEFAULT_AUTHENTICATION_CLASSES': (
        'apps.accounts.authentication.SessionAwareJWTAuthentication',   # security item 1: signed-out tokens refused
    ),
    'DEFAULT_PERMISSION_CLASSES': (
        'rest_framework.permissions.IsAuthenticated',   # security item 1: closed by default; public views say AllowAny themselves
    ),
    'DEFAULT_PAGINATION_CLASS': None,
    'EXCEPTION_HANDLER': 'apps.billing.exceptions.billing_exception_handler',
}

# SimpleJWT
SIMPLE_JWT = {
    'ACCESS_TOKEN_LIFETIME': timedelta(hours=12),   # one shift (security item 1)
    'REFRESH_TOKEN_LIFETIME': timedelta(days=7),
    'ROTATE_REFRESH_TOKENS': False,
    'BLACKLIST_AFTER_ROTATION': False,
    'ALGORITHM': 'HS256',
    'SIGNING_KEY': SECRET_KEY,
    'AUTH_HEADER_TYPES': ('Bearer',),
}

# Critical lab result read-back window (minutes). Phase 4 moves this into Lab Admin settings.
LAB_CRITICAL_ACK_MINUTES = 15

# Billing (decision 9 Nov 2026): a day with a bed move is charged once, at the higher bed. Needs hospital
# management's approval before it is switched on in production (HMS_SAME_DAY_HIGHER_BED_RATE=1).
SAME_DAY_TRANSFER_HIGHER_BED_RATE = os.environ.get('HMS_SAME_DAY_HIGHER_BED_RATE', '1' if DEBUG else '0') == '1'

# Testing phase (decision 10 Nov 2026): the login screen lists every department's staff for one-click sign-in,
# on the live site too, and new logins get the shared demo password. Turn off before real patient use:
# HMS_DEMO_LOGINS=0 on Render (and VITE_SHOW_DEMO_LOGINS=false on Vercel).
SHOW_DEMO_LOGINS = HMS_INSTANCE != 'client' and os.environ.get('HMS_DEMO_LOGINS', '1') == '1'   # never on a client copy
DEMO_PASSWORD = 'Password123!'

# the onboarding form sends the hospital's logo (up to 2 MB) inside its request, which base64 makes about a third larger
DATA_UPLOAD_MAX_MEMORY_SIZE = 4 * 1024 * 1024
