"""Hospital Admin tool: assign a staff member to a department, end an assignment, or list them.

    python manage.py department_assignment list
    python manage.py department_assignment assign --user lab.admin@northhospital.com --dept LAB --by admin@northhospital.com --reason "Lab Admin"
    python manage.py department_assignment end --user ... --dept LAB --by ... --reason "Moved"
"""
from django.core.management.base import BaseCommand, CommandError

from apps.accounts.models import User
from apps.organization import access
from apps.organization.models import StaffDepartmentAssignment


class Command(BaseCommand):
    help = 'Manage server-side staff department assignments (Hospital Admin).'

    def add_arguments(self, parser):
        parser.add_argument('action', choices=['list', 'assign', 'end'])
        parser.add_argument('--user')
        parser.add_argument('--dept')
        parser.add_argument('--by', help='email of the Hospital Admin making the change')
        parser.add_argument('--reason', default='')

    def handle(self, *args, **o):
        if o['action'] == 'list':
            for a in StaffDepartmentAssignment.objects.select_related('user', 'department', 'assigned_by').order_by('department__code'):
                self.stdout.write(f"{a.department.code:10} {a.user.email:40} {a.user.role:18} {'active' if a.is_active else 'ended'}  by {a.assigned_by.email}")
            return
        if not (o['user'] and o['dept'] and o['by']):
            raise CommandError('--user, --dept and --by are required')
        try:
            user, actor = User.objects.get(email=o['user']), User.objects.get(email=o['by'])
            fn = access.assign if o['action'] == 'assign' else access.end
            a = fn(user, o['dept'], actor, o['reason'])
        except (User.DoesNotExist, PermissionError, Exception) as e:
            raise CommandError(str(e))
        self.stdout.write(self.style.SUCCESS(f"{o['action']}: {o['user']} -> {o['dept']} ({'done' if a else 'nothing to change'})"))
