from django.core.management.base import BaseCommand
from django.utils import timezone
from apps.accounts.models import User, RoleType
from apps.organization.models import Department, StaffDepartmentAssignment
from apps.hr.models import WorkerRecord, RecordStatus, EngagementType, EmploymentStatus, Source

class Command(BaseCommand):
    help = 'Seeds HR department demo user accounts with universal password Password123!'

    def handle(self, *args, **options):
        hr_dept, _ = Department.objects.get_or_create(
            code='HR',
            defaults={'name': 'Human Resources', 'department_type': 'SUPPORT'}
        )

        hr_accounts = [
            {
                'username': 'hr_admin',
                'email': 'hr.admin@northhospital.com',
                'first_name': 'Ananya',
                'last_name': 'Roy',
                'role': RoleType.HR_ADMIN,
                'code': 'EMP-HR-001',
                'designation': 'Chief Human Resources Officer (CHRO)',
            },
            {
                'username': 'hr_executive',
                'email': 'hr.executive@northhospital.com',
                'first_name': 'Vikram',
                'last_name': 'Malhotra',
                'role': RoleType.HR_EXECUTIVE,
                'code': 'EMP-HR-002',
                'designation': 'Senior HR Executive (Talent & Ops)',
            },
            {
                'username': 'payroll_officer',
                'email': 'payroll.officer@northhospital.com',
                'first_name': 'Neha',
                'last_name': 'Kapoor',
                'role': RoleType.PAYROLL_OFFICER,
                'code': 'EMP-HR-003',
                'designation': 'Payroll & Compensation Officer',
            },
            {
                'username': 'hr_hod',
                'email': 'hr.hod@northhospital.com',
                'first_name': 'Suresh',
                'last_name': 'Nambiar',
                'role': RoleType.DEPARTMENT_ADMIN,
                'code': 'EMP-HR-HOD',
                'designation': 'HR Department Head & Admin',
            },
        ]

        for acc in hr_accounts:
            u, created = User.objects.get_or_create(
                email=acc['email'],
                defaults={
                    'username': acc['username'],
                    'first_name': acc['first_name'],
                    'last_name': acc['last_name'],
                    'role': acc['role'],
                    'is_staff': True,
                }
            )
            u.set_password('Password123!')
            u.role = acc['role']
            u.is_active = True
            u.save()

            StaffDepartmentAssignment.objects.get_or_create(
                user=u,
                department=hr_dept,
                defaults={'is_active': True, 'assigned_by': u}
            )

            w = WorkerRecord.objects.filter(user=u).first()
            if not w:
                w = WorkerRecord.objects.filter(worker_code=acc['code']).first()
            if not w:
                w = WorkerRecord.objects.create(
                    worker_code=acc['code'],
                    employee_code=acc['code'],
                    user=u,
                    full_name=f"{acc['first_name']} {acc['last_name']}",
                    designation=acc['designation'],
                    joining_date=timezone.localdate(),
                    engagement_type=EngagementType.PERMANENT,
                    record_status=RecordStatus.ACTIVE,
                    employment_status=EmploymentStatus.ACTIVE,
                    primary_department=hr_dept,
                    work_email=acc['email'],
                    source=Source.HR_CREATED,
                )
            else:
                w.user = u
                w.full_name = f"{acc['first_name']} {acc['last_name']}"
                w.designation = acc['designation']
                w.primary_department = hr_dept
                w.record_status = RecordStatus.ACTIVE
                w.employment_status = EmploymentStatus.ACTIVE
                w.save()

            self.stdout.write(self.style.SUCCESS(f"  [+] Configured {acc['email']} ({acc['role']}) -> {w.worker_code}"))
