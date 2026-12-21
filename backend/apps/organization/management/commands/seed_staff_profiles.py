"""Demo staff details for the Billing, Accounts and Inventory departments (employee code, designation, phone,
qualification, joining date, emergency contact, usual shift, work area) and one relevant credential each.

Safe to run again: it only fills fields that are empty and never overwrites what an admin has entered. Phone numbers
use the obvious demo pattern +91 90000 0xxxx. Replace with real details before go-live."""
from datetime import date

from django.core.management.base import BaseCommand
from django.db import transaction

from apps.accounts.models import RoleType, User
from apps.organization.models import StaffCredential, StaffProfile

# email: (code, designation, qualification, joined, usual shift, area, credential, credential expiry)
DETAILS = {
    # Billing
    'billing.admin@northhospital.com': ('BIL-001', 'Head of Billing & Revenue', 'MBA (Hospital Administration)', date(2019, 4, 1), 'M', 'Billing office', 'Revenue cycle management certification', date(2027, 3, 31)),
    'billing.supervisor@northhospital.com': ('BIL-002', 'Billing Shift Supervisor', 'B.Com', date(2020, 7, 15), 'M', 'Main billing hall', 'Cash handling certification', date(2027, 1, 31)),
    'billing@northhospital.com': ('BIL-003', 'Billing Executive', 'B.Com', date(2022, 2, 10), 'M', 'Counter 1 (OPD)', 'Cash handling certification', date(2026, 11, 30)),
    'cashier@northhospital.com': ('BIL-004', 'Cashier', 'B.Com', date(2023, 8, 21), 'E', 'Counter 2 (IPD)', 'Cash handling certification', date(2027, 5, 31)),
    # Accounts
    'meera.rao@northhospital.com': ('ACC-001', 'Chief Financial Officer', 'Chartered Accountant (ICAI)', date(2018, 1, 2), 'G', 'Finance office', 'ICAI membership', date(2027, 3, 31)),
    'anil.verma@northhospital.com': ('ACC-002', 'Finance Controller', 'Chartered Accountant (ICAI)', date(2019, 6, 3), 'G', 'Finance office', 'ICAI membership', date(2027, 3, 31)),
    'accounts.admin@northhospital.com': ('ACC-003', 'Finance & Tax Manager', 'Cost Accountant (ICMAI)', date(2020, 9, 14), 'G', 'Tax & compliance desk', 'GST practitioner enrolment', date(2027, 6, 30)),
    'kavita.shah@northhospital.com': ('ACC-004', 'Accounts Manager', 'M.Com', date(2020, 11, 2), 'G', 'Accounts hall', 'Tally Prime certification', None),
    'rahul.menon@northhospital.com': ('ACC-005', 'Accounts Supervisor', 'M.Com', date(2021, 5, 17), 'G', 'Accounts hall', 'Tally Prime certification', None),
    'priya.nair@northhospital.com': ('ACC-006', 'Accounts Executive', 'B.Com', date(2023, 1, 9), 'G', 'Payables desk', 'Tally Prime certification', None),
    # Inventory (Materials Management)
    'inventory.admin@northhospital.com': ('INV-001', 'Head of Materials Management', 'MBA (Materials Management)', date(2019, 3, 11), 'G', 'Materials office', 'Certified supply chain professional', date(2027, 9, 30)),
    'rajesh.kumar@northhospital.com': ('INV-002', 'Inventory Manager', 'PG Diploma in Materials Management', date(2020, 4, 6), 'M', 'Central Store office', 'Fire safety training', date(2027, 2, 28)),
    'storekeeper@northhospital.com': ('INV-003', 'Storekeeper', 'Diploma in Materials Management', date(2023, 6, 12), 'M', 'Central Store · Bay A', 'Fire safety training', date(2026, 12, 15)),
    'procurement@northhospital.com': ('INV-004', 'Procurement Officer', 'B.Com, Diploma in Purchasing', date(2021, 10, 4), 'G', 'Purchase office', 'GeM buyer training', date(2027, 4, 30)),
    'stockcontrol@northhospital.com': ('INV-005', 'Stock Controller', 'B.Com', date(2022, 8, 1), 'E', 'All stores', 'Fire safety training', date(2027, 2, 28)),
}
CONTACTS = ['spouse', 'father', 'mother', 'brother', 'sister']


class Command(BaseCommand):
    help = 'Fill demo staff details (only empty fields) for Billing, Accounts and Inventory staff.'

    def handle(self, *args, **kw):
        recorder = User.objects.filter(role__in=[RoleType.HOSPITAL_ADMIN, RoleType.SUPER_ADMIN]).first()
        filled = creds = 0
        with transaction.atomic():
            for i, (email, (code, desig, qual, joined, shift, area, cred, cred_exp)) in enumerate(DETAILS.items()):
                u = User.objects.filter(email=email).first()
                if not u:
                    continue
                if not u.phone_number:
                    u.phone_number = f'+91 90000 0{i + 1:04d}'
                    u.save(update_fields=['phone_number'])
                sp, _ = StaffProfile.objects.get_or_create(user=u)
                values = {'employee_code': code, 'designation': desig, 'qualification': qual, 'work_area': area, 'default_shift': shift,
                          'emergency_contact': f'Family contact ({CONTACTS[i % len(CONTACTS)]}) +91 90000 1{i + 1:04d}'}
                for field, value in values.items():
                    if not getattr(sp, field):
                        setattr(sp, field, value)
                if not sp.joining_date:
                    sp.joining_date = joined
                sp.updated_by = recorder
                sp.save()
                filled += 1
                if recorder and not StaffCredential.objects.filter(user=u, kind=cred, is_active=True).exists():
                    StaffCredential.objects.create(user=u, kind=cred, expires_on=cred_exp, recorded_by=recorder)
                    creds += 1
        self.stdout.write(self.style.SUCCESS(f'{filled} staff profiles filled, {creds} credentials added (empty fields only).'))
