"""Demo data for presentations — LOCAL COPY ONLY (refuses to run on anything but SQLite).

Fills every department with realistic activity for TODAY, through the real workflows (the same API and services the
screens use), so dashboards, queues, inboxes and reports have something to show:

  Reception / OPD   new patients with tokens at every stage: waiting, triaged, with the doctor, awaiting reports, done
  Billing           consultation, lab and pharmacy bills paid at the counter (cash / UPI / card)
  Lab               orders paid, collected, analysed; one critical value; some reports signed, some waiting
  Pharmacy          prescriptions dispensed after payment, one waiting at the counter
  Inventory         a requisition at the top approval level, one at department level, a pending count difference,
                    a purchase request waiting for approval
  Staff             published rosters (Billing, Accounts, Inventory), leave requests (one escalated), a new joiner,
                    a credential due for renewal
  Hospital Admin    all of the above reach the approvals inbox, staff board, overview and audit trail; an approval-limit
                    proposal waits for Finance

    python manage.py seed_demo                 # needs the local server running on 127.0.0.1:8000
    python manage.py seed_demo --patients 6    # fewer patients
    python manage.py seed_demo --reset         # put the database back to how it was before the first demo run

The first run saves north_hospital.before-demo.sqlite3 next to the database; --reset restores it.
"""
import random
import shutil
from datetime import timedelta
from pathlib import Path

from django.conf import settings
from django.core.management.base import CommandError
from django.db import connection
from django.utils import timezone

from apps.opd.management.commands.opd_workflow import Command as Runner, Fail

FIRST_F = ['Ananya', 'Priya', 'Kavya', 'Sneha', 'Meera', 'Lakshmi', 'Pooja', 'Divya', 'Ritu', 'Neha', 'Aishwarya', 'Shreya']
FIRST_M = ['Rahul', 'Arjun', 'Vikram', 'Suresh', 'Imran', 'Rohan', 'Karthik', 'Aditya', 'Manoj', 'Sanjay', 'Farhan', 'Nikhil']
LAST = ['Sharma', 'Iyer', 'Reddy', 'Nair', 'Patil', 'Gupta', 'Khan', 'Desai', 'Menon', 'Joshi', 'Kulkarni', 'Banerjee', 'Singh', 'Rao']
COMPLAINTS = [('Fever and sore throat for 3 days', 'Acute pharyngitis'), ('Cough with mild breathlessness', 'Acute bronchitis'),
              ('Burning while passing urine', 'Urinary tract infection'), ('Headache and body ache', 'Viral fever'),
              ('Loose stools since yesterday', 'Acute gastroenteritis'), ('Knee pain while climbing stairs', 'Early osteoarthritis knee')]
CRITICAL_CBC = {'Hemoglobin': '12.1', 'WBC Count': '32.5', 'Platelet Count': '210', 'RBC Count': '4.6'}   # WBC critical
NORMAL_CBC = {'Hemoglobin': '13.4', 'WBC Count': '8.2', 'Platelet Count': '245', 'RBC Count': '4.9'}
LFT = {'Total Bilirubin': '0.9', 'SGOT (AST)': '32', 'SGPT (ALT)': '38', 'Alkaline Phosphatase': '96'}
MEDICINES = [{'name': 'Azithromycin 500 mg tablet', 'dose': '1 tab', 'frequency': 'OD', 'days': 3, 'timing': 'After food'},
             {'name': 'Amoxicillin + Clavulanic acid 625 mg tablet', 'dose': '1 tab', 'frequency': '1-0-1', 'days': 5, 'timing': 'After food'}]
# for a penicillin-allergic patient (the pharmacy rightly refuses amoxicillin to them)
MEDICINES_NO_PENICILLIN = [MEDICINES[0], {'name': 'Paracetamol 650 mg tablet', 'dose': '1 tab', 'frequency': '1-1-1', 'days': 3, 'timing': 'After food'}]
# how far each new patient gets today (cycled): the mix a real OPD has by mid-morning
STAGES = ['waiting', 'triaged', 'done_paid', 'labs_critical', 'with_doctor', 'done_at_pharmacy', 'labs_signed', 'waiting',
          'done_paid', 'triaged', 'labs_waiting_signoff', 'done_paid']


class Command(Runner):
    help = 'Fill the LOCAL copy with realistic demo activity for today across every department (never runs on Supabase).'

    def add_arguments(self, parser):
        parser.add_argument('--patients', type=int, default=10)
        parser.add_argument('--reset', action='store_true')
        parser.add_argument('--base', default='http://127.0.0.1:8000/api/v1')

    # ------------------------------------------------------------------ safety
    def _db_file(self):
        return Path(settings.DATABASES['default']['NAME'])

    def handle(self, *args, **opts):
        if connection.vendor != 'sqlite':
            raise CommandError(f'Refusing to run on {connection.vendor}: demo data is for the local SQLite copy only. '
                               'Run with DATABASE_URL= (empty) so the local copy is used.')
        db = self._db_file()
        snap = db.with_name(db.stem + '.before-demo.sqlite3')
        if opts['reset']:
            if not snap.exists():
                raise CommandError(f'No snapshot at {snap}: nothing to reset to.')
            import sqlite3
            src, dst = sqlite3.connect(snap), sqlite3.connect(db)
            src.backup(dst)
            src.close()
            dst.close()
            self.stdout.write(self.style.SUCCESS(f'Database restored from {snap.name}. Restart the server if pages look stale.'))
            return
        if not snap.exists():
            import sqlite3
            src, dst = sqlite3.connect(db), sqlite3.connect(snap)
            src.backup(dst)
            src.close()
            dst.close()
            self.stdout.write(f'Snapshot saved: {snap.name} (seed_demo --reset brings it back)')
        self.base, self._tokens, self.rows, self.ctx = opts['base'].rstrip('/'), {}, [], {}
        try:
            self.api('reception', 'GET', '/opd/visits/')
        except Exception as e:  # noqa: BLE001
            raise CommandError(f'The local server is not answering at {self.base} ({e}). Start it first.')
        self.rng = random.Random()
        self.done = {}
        self.stdout.write('\nPatients and today\'s OPD → Lab → Pharmacy → Billing')
        self._counters()
        # a doctor has one patient in the chamber at a time: whoever is "with the doctor" goes last
        plan = sorted((STAGES[i % len(STAGES)] for i in range(opts['patients'])), key=lambda st: st == 'with_doctor')
        for i, stage in enumerate(plan):
            try:
                name = self.patient_journey(stage)
                self.done[stage] = self.done.get(stage, 0) + 1
                self.stdout.write(self.style.SUCCESS(f'  ✓ {name:<24} {stage.replace("_", " ")}'))
            except Fail as e:
                self.stdout.write(self.style.WARNING(f'  ! patient {i + 1} ({stage}) stopped: {str(e)[:160]}'))
        self.stdout.write('\nStaff, inventory and Hospital Admin items')
        for label, fn in (('rosters', self.rosters), ('leave & joiners', self.staff_requests), ('credentials', self.credentials),
                          ('inventory approvals', self.inventory), ('approval limit for Finance', self.limit_proposal),
                          ('emergency board', self.emergency)):
            try:
                self.stdout.write(self.style.SUCCESS(f'  ✓ {label}: {fn()}'))
            except Exception as e:  # noqa: BLE001 — one area failing must not stop the rest
                self.stdout.write(self.style.WARNING(f'  ! {label} skipped: {str(e)[:160]}'))
        self.stdout.write(self.style.SUCCESS('\nDemo data ready. Open the Hospital Admin overview, Approvals and Staff on duty first.'))

    # ------------------------------------------------------------------ helpers
    def _user(self, **kw):
        from apps.accounts.models import User
        u = User.objects.filter(is_active=True, **kw).order_by('date_joined').first()
        if not u:
            raise Fail(f'no active login with {kw}')
        return u

    def _counters(self):
        self.api('cashier', 'POST', '/billing/shifts/open/', {'counter_code': 'COUNTER-01', 'opening_float': '5000.00'}, expect=(200, 201, 400, 409))
        self.api('pharmacist', 'POST', '/pharmacy/billing/shift-drawer/', {'action': 'open', 'counter_code': 'PHARM-01', 'opening_float': '1000'},
                 expect=(200, 201, 400, 409))

    def _pay(self, uhid, charges, category, mode):
        total = sum(ch.total_amount for ch in charges)
        split = {'tender_mode': mode, 'amount': str(total)}
        if mode == 'UPI':
            split['reference'] = f'UPI{self.rng.randint(100000, 999999)}'
        if mode == 'CARD':
            split.update({'card_last_four': str(self.rng.randint(1000, 9999)), 'auth_code': f'A{self.rng.randint(10000, 99999)}'})
        body = {'uhid': uhid, 'charge_ids': [str(c.id) for c in charges], 'encounter_type': 'OPD', 'split_payments': [split]}
        if category:
            body['category'] = category
        self.api('cashier', 'POST', '/billing/cashier/bill-and-collect/', body)

    # ------------------------------------------------------------------ one patient's day
    def patient_journey(self, stage):
        from apps.billing.models import BillableChargeItem
        from apps.lab.models import Equipment, LabOrder
        from apps.opd.models import OpdVisit
        from apps.pharmacy.models import PharmacyDispenseOrder
        female = self.rng.random() < 0.5
        first = self.rng.choice(FIRST_F if female else FIRST_M)
        last = self.rng.choice(LAST)
        age = self.rng.randint(19, 72)
        dob = (timezone.localdate() - timedelta(days=365 * age + self.rng.randint(0, 300))).isoformat()
        complaint, diagnosis = self.rng.choice(COMPLAINTS)
        allergies = self.rng.choice([['NKDA'], ['NKDA'], ['Penicillin'], ['Sulfa drugs']])
        p = self.api('reception', 'POST', '/patients/', {
            'firstName': first, 'lastName': last, 'dateOfBirth': dob, 'gender': 'FEMALE' if female else 'MALE',
            'phoneNumber': f'9{self.rng.randint(100000000, 999999999)}', 'allergies': [], 'chronicConditions': []})
        uhid, name = p['uhid'], f'{first} {last}'
        v = self.api('reception', 'POST', '/opd/visits/', {'uhid': uhid, 'doctor': 'stf-1', 'visit_type': 'NEW'})
        vid = v['id']
        visit = OpdVisit.objects.get(id=vid)
        consult = BillableChargeItem.objects.get(department='OPD', source_reference_id=str(visit.appointment_id))
        self._pay(uhid, [consult], None, self.rng.choice(['CASH', 'CASH', 'UPI']))
        if stage == 'waiting':
            return name
        self.api('nurse', 'POST', f'/opd/visits/{vid}/transition/', {'action': 'call_triage'})
        self.api('nurse', 'POST', f'/opd/visits/{vid}/transition/', {'action': 'start_triage'})
        self.api('nurse', 'POST', f'/opd/visits/{vid}/triage/submit/', {
            'chief_complaint': complaint, 'pain_score': self.rng.randint(1, 5), 'triage_category': 'STANDARD', 'allergies': allergies, 'conditions': [],
            'vitals': {'bpSys': self.rng.randint(112, 142), 'bpDia': self.rng.randint(72, 92), 'pulse': self.rng.randint(70, 102),
                       'temp': round(self.rng.uniform(97.8, 101.2), 1), 'spo2': self.rng.randint(95, 99), 'rr': self.rng.randint(14, 20),
                       'height': self.rng.randint(150, 182), 'weight': self.rng.randint(48, 88)}})
        if stage == 'triaged':
            return name
        self.api('doctor', 'POST', f'/opd/visits/{vid}/transition/', {'action': 'call_in'})
        self.api('doctor', 'POST', f'/opd/visits/{vid}/transition/', {'action': 'seat'})
        if stage == 'with_doctor':
            return name
        if stage.startswith('labs'):
            self.api('doctor', 'POST', f'/opd/visits/{vid}/send-for-tests/', {
                'tests': [{'code': 'HEM-CBC-01', 'priority': 'ROUTINE', 'notes': complaint}, {'code': 'BIO-LFT-01', 'priority': 'ROUTINE', 'notes': ''}],
                'draft': {'diagnosis': diagnosis, 'notes': 'Review CBC / LFT'}})
            orders = list(LabOrder.objects.filter(encounter_id=str(vid)).select_related('test'))
            charges = list(BillableChargeItem.objects.filter(patient__uhid=uhid, department='LAB', status='PENDING'))
            self._pay(uhid, charges, 'LAB', 'CARD')
            for t, analyzer in (('HEM-CBC-01', 'Sysmex CA-600'), ('BIO-LFT-01', 'Beckman AU680')):
                eq = Equipment.objects.filter(name=analyzer).first()
                if eq:
                    self.api('lab_tech', 'POST', f'/lab/equipment/{eq.id}/qc/', {'level': 'Level 1 (normal)', 'lot': 'QC-DEMO', 'passed': True}, expect=(200, 201, 400))
            for o in orders:
                self.api('nurse', 'POST', f'/lab/orders/{o.id}/collect-sample/', {})
                self.api('lab_tech', 'POST', f'/lab/orders/{o.id}/receive-sample/', {})
                self.api('lab_tech', 'POST', f'/lab/orders/{o.id}/start-analysis/', {'analyzerName': 'Sysmex CA-600' if o.test.test_code == 'HEM-CBC-01' else 'Beckman AU680'})
                values = (CRITICAL_CBC if stage == 'labs_critical' else NORMAL_CBC) if o.test.test_code == 'HEM-CBC-01' else LFT
                self.api('lab_tech', 'POST', f'/lab/orders/{o.id}/results/', {'submit': True, 'parameters': [{'paramName': k, 'observedValue': val} for k, val in values.items()]})
            if stage == 'labs_signed':
                for o in orders:
                    self.api('pathologist', 'POST', '/lab/reports/approve/', {'orderId': str(o.id), 'remarks': 'Within normal limits.'})
            return name
        meds = MEDICINES_NO_PENICILLIN if 'Penicillin' in allergies else MEDICINES
        body = {'diagnosis': diagnosis, 'advice': 'Plenty of fluids, review if not better in 3 days', 'medicines': meds}
        self.api('doctor', 'POST', f'/opd/visits/{vid}/complete/', body)
        self.api('assistant', 'POST', f'/opd/visits/{vid}/checkout/', {'routes': ['PHARMACY']})
        order = PharmacyDispenseOrder.objects.filter(prescription__visit_id=vid).first()
        if not order:
            return name
        self.api('pharmacist', 'POST', f'/pharmacy/dispense-orders/{order.id}/dispense/', {'settlement': {'settlement_mode': 'PAY_AT_RECEPTION'}})
        if stage == 'done_at_pharmacy':
            return name   # waiting at the cash counter for the pharmacy bill
        charge = BillableChargeItem.objects.filter(patient__uhid=uhid, department='PHARMACY', status='PENDING').first()
        if charge:
            self._pay(uhid, [charge], 'PHARMACY', 'UPI')
            self.api('pharmacist', 'POST', f'/pharmacy/dispense-orders/{order.id}/dispense/', {'settlement': {'settlement_mode': 'PAY_AT_RECEPTION'}})
        return name

    # ------------------------------------------------------------------ staff, inventory, governance (services directly)
    def rosters(self):
        from apps.accounts.models import RoleType
        from apps.organization import roster as R
        today = timezone.localdate()
        managers = {'BILLING': self._user(role=RoleType.BILLING_ADMIN), 'ACCOUNTS': self._user(role=RoleType.FINANCE_CONTROLLER),
                    'INVENTORY': self._user(email='inventory.admin@northhospital.com')}
        made = []
        for code, mgr in managers.items():
            staff = R.staff_of(code)
            shifts = [s for s in R.SHIFTS[code]]
            for i, u in enumerate(staff):
                for d in range(7):
                    day = R.monday(today) + timedelta(days=d)
                    R.set_shift(mgr, code, u.id, day, 'O' if (i + d) % 6 == 5 else shifts[(i + d) % len(shifts)])
            R.publish(mgr, code, today)
            made.append(f'{code.lower()} ({len(staff)} staff)')
        return 'published this week for ' + ', '.join(made)

    def staff_requests(self):
        from apps.accounts.models import RoleType
        from apps.organization import roster as R
        from apps.organization.models import StaffJoiningRequest, StaffLeaveRequest
        today = timezone.localdate()
        badmin = self._user(role=RoleType.BILLING_ADMIN)
        cashier = self._user(role=RoleType.CASHIER)
        out = []
        if not StaffLeaveRequest.objects.filter(user=badmin, status='PENDING').exists():
            R.raise_request(badmin, 'BILLING', badmin.id, 'LEAVE', today + timedelta(days=4), today + timedelta(days=5), 'Family function in Pune')
            out.append("Billing Admin's own leave (escalated to Hospital Admin)")
        if not StaffLeaveRequest.objects.filter(user=cashier, status='PENDING').exists():
            R.raise_request(cashier, 'BILLING', cashier.id, 'LEAVE', today + timedelta(days=2), today + timedelta(days=2), 'Medical appointment')
            out.append('cashier leave (department level)')
        if not StaffJoiningRequest.objects.filter(email='rohit.verma.demo@northhospital.com').exists():
            R.raise_joining(badmin, 'BILLING', {'first_name': 'Rohit', 'last_name': 'Verma', 'email': 'rohit.verma.demo@northhospital.com',
                                               'phone': '+91 98200 11223', 'role': RoleType.CASHIER, 'designation': 'Cashier (evening)',
                                               'default_shift': 'E', 'work_area': 'Counter 2', 'qualification': 'B.Com',
                                               'joining_date': (today + timedelta(days=7)).isoformat(), 'note': 'Replacing a cashier on long leave'})
            out.append('new joiner Rohit Verma (cashier)')
        return ', '.join(out) or 'already there'

    def credentials(self):
        from apps.accounts.models import RoleType
        from apps.organization import roster as R
        from apps.organization.models import StaffCredential
        badmin = self._user(role=RoleType.BILLING_ADMIN)
        cashier = self._user(role=RoleType.CASHIER)
        if StaffCredential.objects.filter(user=cashier, kind='Fire safety training').exists():
            return 'already there'
        R.set_credential(badmin, 'BILLING', cashier.id, 'Fire safety training', 'FST-2025-118', timezone.localdate() + timedelta(days=12))
        return "cashier's fire safety training due in 12 days"

    def inventory(self):
        from apps.accounts.models import RoleType
        from apps.inventory import counts, requisitions as REQ
        from apps.inventory.models import PharmacyBatch, Requisition, StockBalance
        out = []
        pharmacist = self._user(role=RoleType.PHARMACIST)
        src = 'CS' if StockBalance.objects.filter(location__code='CS', quantity__gt=50).exists() else 'PH-STORE'
        dst = 'PH-STORE' if src == 'CS' else 'PH-CTR1'
        bal = (StockBalance.objects.filter(location__code=src, quantity__gt=50, batch__medicine__is_narcotic=False)
               .select_related('batch__medicine').order_by('-quantity').first())
        if not bal:
            return 'no store stock to ask for'
        item, cost = bal.batch.medicine, (bal.batch.cost_price or 1)
        if not Requisition.objects.filter(status='SUBMITTED', reason__startswith='Demo:').exists():
            small = max(1, int(1500 / float(cost)))
            REQ.raise_requisition(pharmacist, src, dst, [{'item_id': str(item.id), 'quantity': min(small, bal.quantity)}], 'Demo: weekly top-up for the OPD counter')
            big = max(1, int(60000 / float(cost)))
            REQ.raise_requisition(pharmacist, src, dst, [{'item_id': str(item.id), 'quantity': big}], 'Demo: monsoon stock for the pharmacy')
            out.append(f'2 requisitions for {item.name}, {src} → {dst} (one at the top approval level)')
        store = self._user(email='storekeeper@northhospital.com') if src == 'CS' else pharmacist
        if not PharmacyBatch.all_batches.filter(stock_adjustments__status='Pending approval', stock_adjustments__reason__startswith='Demo').exists():
            counts.raise_count(store, bal.batch_id, src, max(0, bal.quantity - max(5, int(9000 / float(cost)))), 'Demo cycle count', 'Shelf B-3 short')
            out.append('a count difference waiting for approval')
        return ', '.join(out) or 'already there'

    def emergency(self):
        from apps.emergency.demo import seed
        return seed()

    def limit_proposal(self):
        from apps.organization import limits
        from apps.organization.models import LimitApproval
        ha = self._user(email='admin@northhospital.com')
        if LimitApproval.objects.filter(status='PROPOSED').exists():
            return 'already there'
        limits.propose(ha, 'billing_matrix', 'SUPERVISOR:REFUND', None, 'Confirm the cashier-supervisor refund limit for the policy draft')
        return 'refund limit sent to Finance to confirm'
