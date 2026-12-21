"""Daily job (doctor-access Phase 5): apply approved posting requests whose from-date has come.
Listings and the approvals inbox do the same as they open; this covers the days nobody opens them.
    python manage.py apply_access_requests"""
from django.core.management.base import BaseCommand


class Command(BaseCommand):
    help = 'Apply approved posting requests whose from-date has come.'

    def handle(self, *args, **options):
        from apps.organization.access_requests import apply_due
        self.stdout.write(f'Applied {apply_due()} posting request(s).')
