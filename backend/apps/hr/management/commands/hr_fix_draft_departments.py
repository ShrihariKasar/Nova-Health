"""Correct the department on draft HR worker records made before 11 Nov 2026 (the draft used to be made before the
person's posting, so it guessed the department from the role: a Gynaecology nurse showed OPD). Never run by a migration.

    DATABASE_URL= python manage.py hr_fix_draft_departments            # dry run (default): what would change
    DATABASE_URL= python manage.py hr_fix_draft_departments --apply    # change them (audited)

Only DRAFT records (HR has not confirmed them) whose person has exactly one active posting, to another department, are
changed; confirmed records are never touched. On the live database run only with the owner's approval: dry run first."""
from django.core.management.base import BaseCommand
from django.db import connection, transaction

from apps.accounts.models import User
from apps.audit.models import AuditLog
from apps.hr.models import RecordStatus, WorkerRecord
from apps.organization.models import StaffDepartmentAssignment


def mismatched():
    out = []
    for w in WorkerRecord.objects.filter(record_status=RecordStatus.DRAFT, user__isnull=False).select_related('user', 'primary_department'):
        posts = list(StaffDepartmentAssignment.objects.filter(user=w.user, is_active=True).select_related('department'))
        if len(posts) == 1 and posts[0].department_id != w.primary_department_id:
            out.append((w, posts[0].department))
    return out


class Command(BaseCommand):
    help = 'Correct the department on draft HR worker records to the person\'s posting (dry run unless --apply).'

    def add_arguments(self, parser):
        parser.add_argument('--apply', action='store_true')
        parser.add_argument('--by', default='admin@northhospital.com', help='Who is recorded as running it')

    def handle(self, *args, **o):
        actor = User.objects.filter(email=o['by']).first()
        rows = mismatched()
        self.stdout.write(f'Database: {connection.vendor} · {len(rows)} draft record(s) with another department than their posting')
        for w, dept in rows:
            self.stdout.write(f"  {w.full_name:<30} {getattr(w.primary_department, 'code', None) or '—':<10} -> {dept.code}")
        if not o['apply']:
            self.stdout.write('Dry run: nothing changed. Add --apply to correct them.')
            return
        with transaction.atomic():
            for w, dept in rows:
                before = getattr(w.primary_department, 'code', None)
                w.primary_department = dept
                w.save(update_fields=['primary_department'])
                AuditLog.objects.create(action='WORKER_DEPARTMENT_CORRECTED', entity_name='WorkerRecord', entity_id=str(w.id),
                                        performed_by=actor, details={'before': before, 'after': dept.code, 'reason': 'draft made before the posting'})
        self.stdout.write(self.style.SUCCESS(f'Corrected {len(rows)} record(s).'))
