"""Security item 1, task 2: safe settings when DEBUG is off (live servers); local (DEBUG on) unchanged.

Each case loads the settings fresh in a child process with a controlled environment. Variables a case leaves "unset"
are passed as empty strings, so a value in backend/.env cannot fill them in (load_dotenv never overrides).
"""
import json
import os
import subprocess
import sys
from pathlib import Path

from django.test import SimpleTestCase

BACKEND = Path(__file__).resolve().parents[2]
FALLBACK = 'django-insecure-north-hospital-enterprise-2026-key'
GOOD_SECRET = 'k3J9q-Zx81_vT0pLw4R7mNc2Yb6Hs5Ud9Fa0Ge3Ji8Ko1Ql7Pr4St2Vu6Wx9Yz0A'
KEYS = ('ALLOWED_HOSTS', 'CORS_ALLOW_ALL_ORIGINS', 'CORS_ALLOWED_ORIGINS', 'CSRF_TRUSTED_ORIGINS', 'SECURE_SSL_REDIRECT',
        'SECURE_PROXY_SSL_HEADER', 'SECURE_HSTS_SECONDS', 'SECURE_HSTS_INCLUDE_SUBDOMAINS', 'SESSION_COOKIE_SECURE',
        'CSRF_COOKIE_SECURE', 'X_FRAME_OPTIONS', 'SECURE_CONTENT_TYPE_NOSNIFF', 'SECURE_REFERRER_POLICY')
SCRIPT = ("import os,json,django;os.environ['DJANGO_SETTINGS_MODULE']='core.settings';django.setup();"
          "from django.conf import settings as s;"
          f"print(json.dumps({{k: getattr(s, k, None) for k in {KEYS!r}}}))")


def load(**env):
    full = {**os.environ, 'SECRET_KEY': '', 'HMS_ALLOWED_HOSTS': '', 'HMS_CORS_ORIGINS': '', 'HMS_SSL_REDIRECT': ''}
    full.update(env)
    return subprocess.run([sys.executable, '-c', SCRIPT], cwd=BACKEND, env=full, capture_output=True, text=True, timeout=120)


class LiveSettingsTests(SimpleTestCase):
    def test_live_refuses_missing_secret(self):
        r = load(DEBUG='False')
        self.assertNotEqual(r.returncode, 0)
        self.assertIn('SECRET_KEY must be set', r.stderr)

    def test_live_refuses_fallback_secret(self):
        r = load(DEBUG='False', SECRET_KEY=FALLBACK)
        self.assertNotEqual(r.returncode, 0)
        self.assertIn('SECRET_KEY must be set', r.stderr)

    def test_live_refuses_missing_hosts_or_origins(self):
        r = load(DEBUG='False', SECRET_KEY=GOOD_SECRET)
        self.assertNotEqual(r.returncode, 0)
        self.assertIn('HMS_ALLOWED_HOSTS', r.stderr)
        r = load(DEBUG='False', SECRET_KEY=GOOD_SECRET, HMS_ALLOWED_HOSTS='api.example.org')
        self.assertNotEqual(r.returncode, 0)
        self.assertIn('HMS_CORS_ORIGINS', r.stderr)

    def test_live_settings_values(self):
        r = load(DEBUG='False', SECRET_KEY=GOOD_SECRET, HMS_ALLOWED_HOSTS='api.example.org',
                 HMS_CORS_ORIGINS='https://app.example.org')
        self.assertEqual(r.returncode, 0, r.stderr)
        s = json.loads(r.stdout.strip().splitlines()[-1])
        self.assertEqual(s['ALLOWED_HOSTS'], ['api.example.org'])
        self.assertIs(s['CORS_ALLOW_ALL_ORIGINS'], False)
        self.assertEqual(s['CORS_ALLOWED_ORIGINS'], ['https://app.example.org'])
        self.assertEqual(s['CSRF_TRUSTED_ORIGINS'], ['https://app.example.org'])
        self.assertIs(s['SECURE_SSL_REDIRECT'], True)
        self.assertEqual(s['SECURE_PROXY_SSL_HEADER'], ['HTTP_X_FORWARDED_PROTO', 'https'])
        self.assertEqual(s['SECURE_HSTS_SECONDS'], 31536000)
        self.assertIs(s['SECURE_HSTS_INCLUDE_SUBDOMAINS'], True)
        self.assertIs(s['SESSION_COOKIE_SECURE'], True)
        self.assertIs(s['CSRF_COOKIE_SECURE'], True)
        self.assertEqual(s['X_FRAME_OPTIONS'], 'DENY')
        self.assertIs(s['SECURE_CONTENT_TYPE_NOSNIFF'], True)
        self.assertEqual(s['SECURE_REFERRER_POLICY'], 'same-origin')

    def test_live_redirect_can_be_switched_off_for_plain_http_health_checks(self):
        r = load(DEBUG='False', SECRET_KEY=GOOD_SECRET, HMS_ALLOWED_HOSTS='api.example.org',
                 HMS_CORS_ORIGINS='https://app.example.org', HMS_SSL_REDIRECT='0')
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIs(json.loads(r.stdout.strip().splitlines()[-1])['SECURE_SSL_REDIRECT'], False)

    def test_local_unchanged(self):
        r = load(DEBUG='True')
        self.assertEqual(r.returncode, 0, r.stderr)
        s = json.loads(r.stdout.strip().splitlines()[-1])
        self.assertEqual(s['ALLOWED_HOSTS'], ['*'])
        self.assertIs(s['CORS_ALLOW_ALL_ORIGINS'], True)
        self.assertIs(s['SECURE_SSL_REDIRECT'], False)


class RenderBlueprintTests(SimpleTestCase):
    """The Render blueprint runs with DEBUG off, so it must ask for the addresses a live server now refuses to start
    without (final review, Important 2): otherwise the next deploy fails at collectstatic."""

    def test_render_asks_for_live_addresses(self):
        text = (BACKEND.parent / 'render.yaml').read_text(encoding='utf-8')
        self.assertIn('value: "False"', text)   # the blueprint is a live (DEBUG off) server
        for key in ('HMS_ALLOWED_HOSTS', 'HMS_CORS_ORIGINS'):
            self.assertRegex(text, rf'- key: {key}\s*\n\s*sync: false', key)
