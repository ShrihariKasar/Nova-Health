#!/usr/bin/env python
"""Django's command-line utility for administrative tasks."""
import os
import sys

# Demo-only commands (client onboarding, 16 Nov 2026): they fill the database with North Hospital's demo people, patients
# and activity, so a client copy (HMS_INSTANCE=client) refuses them. Every seed_* command counts, plus these.
DEMO_ONLY = {'setup_local_hospital', 'inventory_posting_test_setup'}


def _refuse_demo_commands():
    from pathlib import Path
    from dotenv import load_dotenv
    load_dotenv(Path(__file__).resolve().parent / '.env')   # HMS_INSTANCE may be set only in backend/.env
    if len(sys.argv) < 2 or os.getenv('HMS_INSTANCE', 'demo').strip().lower() != 'client':
        return
    command = sys.argv[1]
    if command.startswith('seed_') or command in DEMO_ONLY:
        sys.stderr.write(f"'{command}' adds North Hospital demo data and never runs on a client copy (HMS_INSTANCE=client).\n")
        sys.exit(2)


def main():
    """Run administrative tasks."""
    os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'core.settings')
    try:
        from django.core.management import execute_from_command_line
    except ImportError as exc:
        raise ImportError(
            "Couldn't import Django. Are you sure it's installed and "
            "available on your PYTHONPATH environment variable? Did you "
            "forget to activate a virtual environment?"
        ) from exc
    _refuse_demo_commands()
    execute_from_command_line(sys.argv)

if __name__ == '__main__':
    main()
