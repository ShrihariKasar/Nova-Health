"""Radiology demo data — LOCAL COPY ONLY (refuses to run on anything but SQLite).

Fills the Radiology department through the real services (the same code the screens use), and Billing through the real
cashier counter, so every Radiology screen has something to show:

  Set-up        studies with prices, X-ray / USG / CT / MRI machines (one licence and one QA date coming due), the RSO,
                staff credentials (PC-PNDT, TLD badge due), dose readings, an incident, a closed downtime
  Today         walk-ins waiting to pay, booked and queued patients, checked-in patients on the technologist's list,
                one scan in progress, scanned studies waiting for a report (one draft), signed reports to hand over,
                a STAT emergency let through before payment with an open critical finding, a contrast CT with an
                authorised override, an obstetric scan with Form F, a cancellation

    python manage.py seed_radiology_demo           # needs the local server running on 127.0.0.1:8000 (for the cashier)
    python manage.py seed_radiology_demo --reset   # back to how the database was before the first run

The first run saves north_hospital.before-radiology-demo.sqlite3; --reset restores it. Running again adds another day's
worth of orders (the set-up is not repeated).
"""
import random
import sqlite3
from datetime import timedelta
from pathlib import Path

from django.conf import settings
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.core.management.base import CommandError
from django.db import connection
from django.utils import timezone

from apps.opd.management.commands.opd_workflow import Command as Runner, Fail

STUDIES = [
    ('XR-CHEST-PA', 'X-ray chest PA', 'XR', 'Chest', False, False, '', 5, 4, '450'),
    ('XR-KNEE-APL', 'X-ray knee AP / lateral', 'XR', 'Knee', False, False, '', 10, 6, '550'),
    ('XR-LS-SPINE', 'X-ray lumbar spine AP / lateral', 'XR', 'Spine', False, False, '', 10, 6, '650'),
    ('US-ABD-PEL', 'USG abdomen and pelvis', 'US', 'Abdomen', False, False, 'Fasting 6 hours; full bladder (drink 1 litre water 1 hour before).', 20, 6, '1200'),
    ('US-OBS-TRI', 'USG obstetric (trimester scan)', 'US', 'Pelvis', False, True, 'Moderately full bladder.', 25, 6, '1500'),
    ('US-THY', 'USG thyroid / neck', 'US', 'Neck', False, False, '', 15, 6, '1000'),
    ('CT-HEAD-P', 'CT head (plain)', 'CT', 'Head', False, False, '', 15, 2, '2500'),
    ('CT-CHEST-HR', 'HRCT chest', 'CT', 'Chest', False, False, '', 15, 6, '4000'),
    ('CECT-ABD', 'CECT abdomen and pelvis', 'CT', 'Abdomen', True, False, 'Fasting 4 hours. Bring your latest creatinine report.', 30, 12, '6500'),
    ('MR-BRAIN-P', 'MRI brain (plain)', 'MR', 'Head', False, False, 'Remove all metal. Tell us about implants or a pacemaker.', 30, 24, '6000'),
    ('MR-LS-SPINE', 'MRI lumbar spine', 'MR', 'Spine', False, False, 'Remove all metal. Tell us about implants or a pacemaker.', 30, 24, '7000'),
]
MACHINES = [
    # code, name, modality, make, model, serial, aerb no, aerb expiry days, pndt no, pndt expiry days, qa days, maintenance days
    ('XR-01', 'Digital radiography room 1', 'XR', 'Siemens', 'Multix Impact', 'DEMO-XR-1', 'AERB/R/XR/2025/0412', 410, '', None, 120, 60),
    ('US-01', 'Ultrasound room 1', 'US', 'GE', 'Voluson E8', 'DEMO-US-1', '', None, 'PNDT/MH/2024/0199', 300, 180, 45),
    ('CT-01', 'CT 128-slice', 'CT', 'Philips', 'Incisive 128', 'DEMO-CT-1', 'AERB/R/CT/2024/0088', 17, '', None, 75, 30),
    ('MR-01', 'MRI 1.5 T', 'MR', 'Siemens', 'Magnetom Altea', 'DEMO-MR-1', '', None, '', None, 12, 90),
]
PDF = b'%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF'


class Command(Runner):
    help = 'Fill the LOCAL copy with Radiology demo activity (never runs on Supabase).'

    def add_arguments(self, parser):
        parser.add_argument('--reset', action='store_true')
        parser.add_argument('--base', default='http://127.0.0.1:8000/api/v1')

    def handle(self, *args, **opts):
        if connection.vendor != 'sqlite':
            raise CommandError(f'Refusing to run on {connection.vendor}: demo data is for the local SQLite copy only. Run with DATABASE_URL= (empty).')
        db = Path(settings.DATABASES['default']['NAME'])
        snap = db.with_name(db.stem + '.before-radiology-demo.sqlite3')
        if opts['reset']:
            if not snap.exists():
                raise CommandError(f'No snapshot at {snap}: nothing to reset to.')
            self._copy(snap, db)
            self.stdout.write(self.style.SUCCESS(f'Database restored from {snap.name}. Restart the server if pages look stale.'))
            return
        if not snap.exists():
            self._copy(db, snap)
            self.stdout.write(f'Snapshot saved: {snap.name} (seed_radiology_demo --reset brings it back)')
        self.base, self._tokens, self.rng = opts['base'].rstrip('/'), {}, random.Random()
        try:
            self.api('cashier', 'POST', '/billing/shifts/open/', {'counter_code': 'COUNTER-01', 'opening_float': '5000.00'}, expect=(200, 201, 400, 409))
        except Exception as e:  # noqa: BLE001
            raise CommandError(f'The local server is not answering at {self.base} ({e}). Start it first (it takes the payments).')
        self.people()
        self.stdout.write('\nRadiology set-up')
        for label, fn in (('studies', self.studies), ('machines', self.machines), ('staff, RSO and credentials', self.staff),
                          ('dose readings', self.doses), ('downtime and incident', self.downtime)):
            self._try(label, fn)
        self.stdout.write('\nToday\'s patients')
        self.pool = self._patients()
        for label, fn in (('walk-in, waiting to pay', self.waiting_to_pay), ('booked for later', self.booked_later),
                          ('X-ray queue, checked in', self.checked_in_xray), ('CT checked in', self.checked_in_ct),
                          ('waiting for a report (draft)', self.awaiting_report),
                          ('waiting for a report', self.awaiting_report_plain), ('contrast CT with override', self.contrast_ct),
                          ('signed, to hand over', self.signed_to_hand_over), ('signed and handed over', self.signed_handed),
                          ('STAT emergency, critical finding open', self.stat_critical), ('obstetric scan with Form F', self.obstetric),
                          ('cancelled', self.cancelled), ('scan in progress', self.scanning)):   # last: it keeps XR-01 busy
            self._try(label, fn)
        self.stdout.write(self.style.SUCCESS('\nRadiology demo ready. Sign in as radiology.desk@, radiographer@, radiologist@ or radiology.admin@ (Password123!).'))

    # ------------------------------------------------------------------ helpers
    @staticmethod
    def _copy(a, b):
        src, dst = sqlite3.connect(a), sqlite3.connect(b)
        src.backup(dst)
        src.close()
        dst.close()

    def _try(self, label, fn):
        try:
            self.stdout.write(self.style.SUCCESS(f'  ✓ {label}: {fn()}'))
        except Exception as e:  # noqa: BLE001 — one item failing must not stop the rest
            self.stdout.write(self.style.WARNING(f'  ! {label} skipped: {str(e)[:180]}'))

    def people(self):
        from apps.accounts.models import User
        if not User.objects.filter(email='radiology.desk@northhospital.com').exists():
            call_command('seed_radiology')
        get = lambda e: User.objects.get(email=e)  # noqa: E731
        self.admin, self.radiologist = get('radiology.admin@northhospital.com'), get('radiologist@northhospital.com')
        self.tech, self.desk = get('radiographer@northhospital.com'), get('radiology.desk@northhospital.com')
        self.hadmin = User.objects.filter(email='admin@northhospital.com').first()

    def _patients(self):
        from apps.patients.models import Patient
        from apps.radiology.models import RadiologyOrder
        from apps.radiology.orders import _age as age
        busy = set(RadiologyOrder.objects.filter(ordered_at__date=timezone.localdate()).values_list('patient_id', flat=True))
        rows = [p for p in Patient.objects.filter(is_deleted=False).order_by('-created_at')[:200] if p.id not in busy]
        self.rng.shuffle(rows)
        return {'men': [p for p in rows if p.gender.upper().startswith('M')],
                'women': [p for p in rows if p.gender.upper().startswith('F') and (age(p.date_of_birth) or 0) >= 20 and (age(p.date_of_birth) or 99) <= 40],
                'older_women': [p for p in rows if p.gender.upper().startswith('F') and (age(p.date_of_birth) or 0) > 50],
                'any': rows}

    def _take(self, kind='men'):
        for k in (kind, 'men', 'any'):
            while self.pool.get(k):
                p = self.pool[k].pop()
                for other in self.pool.values():
                    if p in other:
                        other.remove(p)
                return p
        raise Fail('no free registered patient left (register more at Reception or run seed_demo)')

    def _study(self, code):
        from apps.radiology.models import Study
        return Study.objects.get(code=code)

    def _machine(self, code):
        from apps.radiology.models import Machine
        return Machine.objects.get(code=code)

    def _walk_in(self, code, kind='men', priority='ROUTINE', doctor='Dr. S. Kulkarni', reg='MMC-2011-04512', indication=''):
        from apps.documents import services as files
        from apps.radiology import orders
        p = self._take(kind)
        o = orders.order_walk_in(self.desk, {'patientId': str(p.id), 'studyId': str(self._study(code).id), 'priority': priority,
                                             'referringDoctor': doctor, 'referringRegistrationNo': reg,
                                             'prescriptionDate': str(timezone.localdate()), 'indication': indication})
        files.upload(self.desk, 'radiology.order', o.id, SimpleUploadedFile('outside-prescription.pdf', PDF), kind='PRESCRIPTION')
        return o

    def _pay(self, order, mode='CASH'):
        from apps.billing.models import BillableChargeItem
        charges = list(BillableChargeItem.objects.filter(department='RADIOLOGY', source_reference_id=str(order.id), status='PENDING'))
        split = {'tender_mode': mode, 'amount': str(sum(c.total_amount for c in charges))}
        if mode == 'UPI':
            split['reference'] = f'UPI{self.rng.randint(100000, 999999)}'
        self.api('cashier', 'POST', '/billing/cashier/bill-and-collect/', {'uhid': order.patient.uhid, 'charge_ids': [str(c.id) for c in charges],
                                                                          'encounter_type': 'OPD', 'split_payments': [split]})

    def _slot(self, hours_ahead=1, minute=0):
        # from now, rounded up to the next 5 minutes, so a slot is never in the past
        t = timezone.localtime() + timedelta(hours=hours_ahead, minutes=minute + 5)
        t = t.replace(second=0, microsecond=0) + timedelta(minutes=(-t.minute) % 5)
        return t.replace(tzinfo=None).isoformat()

    def _book_or_queue(self, o, machine=None, hours=1, minute=0):
        from apps.radiology import orders
        if o.study.modality_id == 'XR':
            orders.queue(self.desk, o.id)
        else:
            orders.book(self.desk, o.id, self._machine(machine).id, self._slot(hours, minute))

    def _arrive(self, o, machine=None, hours=0, minute=0, pay='CASH'):
        from apps.radiology import orders
        self._book_or_queue(o, machine, hours, minute)
        if pay:
            self._pay(o, pay)
        orders.check_in(self.desk, o.id)

    def _scan(self, o, machine, finish=True, operator=None, **complete):
        from apps.radiology import scans
        o.refresh_from_db()
        p = o.patient
        scans.start(operator or self.tech, o.id, self._machine(machine).id, p.uhid, p.date_of_birth)
        scans.exposure(operator or self.tech, o.id)
        if finish:
            if self.rng.random() < 0.4:
                scans.exposure(operator or self.tech, o.id, 'Patient moved during the exposure')
            scans.complete(operator or self.tech, o.id, {'notes': 'Patient cooperative.', **complete})

    def _sections(self, findings, impression):
        return [{'key': 'clinical', 'text': 'As per request.'}, {'key': 'technique', 'text': 'Standard protocol.'},
                {'key': 'findings', 'text': findings}, {'key': 'impression', 'text': impression}]

    # ------------------------------------------------------------------ set-up (once)
    def studies(self):
        from apps.radiology import service
        from apps.radiology.models import Study
        made = 0
        for code, name, mod, part, contrast, pndt, prep, mins, tat, price in STUDIES:
            if Study.objects.filter(code=code).exists():
                continue
            service.save_study(self.admin, {'code': code, 'name': name, 'modality': mod, 'bodyPart': part, 'contrast': contrast, 'pndt': pndt,
                                            'preparation': prep, 'durationMinutes': mins, 'tatHours': tat, 'price': price})
            made += 1
        return f'{made} added ({Study.objects.count()} in the catalogue; prices go to Billing)'

    def machines(self):
        from apps.radiology import service
        from apps.radiology.models import Machine
        today, made = timezone.localdate(), 0
        days = lambda n: str(today + timedelta(days=n)) if n is not None else ''  # noqa: E731
        for code, name, mod, make, model, serial, aerb, aerb_d, pndt, pndt_d, qa, mnt in MACHINES:
            m = Machine.objects.filter(code=code).first()
            if m and m.make:
                continue
            service.save_machine(self.admin, {'code': code, 'name': name, 'modality': mod, 'make': make, 'model': model, 'serialNo': m.serial_no if m else serial,
                                              'aerbLicenceNo': aerb, 'aerbLicenceExpiry': days(aerb_d), 'pndtRegistrationNo': pndt,
                                              'pndtRegistrationExpiry': days(pndt_d), 'qaDue': days(qa), 'maintenanceDue': days(mnt)}, m.id if m else None)
            made += 1
        return f'{made} set up (CT-01 AERB licence due in 17 days, MR-01 QA due in 12 days)'

    def staff(self):
        from apps.organization import roster as R
        from apps.organization.models import StaffCredential
        from apps.radiology import service
        service.save_settings(self.admin, {'rsoId': str(self.radiologist.id)})
        today, out = timezone.localdate(), []
        for u, kind, number, days in ((self.radiologist, 'PC-PNDT registration (sonologist)', 'PNDT/SON/2023/311', 240),
                                      (self.radiologist, 'Medical council registration', 'MMC-2009-11872', 900),
                                      (self.tech, 'TLD badge', 'TLD-RAD-07', 9),
                                      (self.tech, 'Radiography licence', 'AERB/RT/2019/554', 400)):
            if not StaffCredential.objects.filter(user=u, kind=kind, is_active=True).exists():
                R.set_credential(self.admin, 'RADIOLOGY', u.id, kind, number, today + timedelta(days=days))
                out.append(kind)
        return f'RSO = {self.radiologist.get_full_name()}; credentials: {", ".join(out) or "already there"} (TLD badge due in 9 days)'

    def doses(self):
        from apps.radiology import safety
        from apps.radiology.models import DoseReading
        today = timezone.localdate()
        if DoseReading.objects.exists():
            return 'already recorded'
        n, months = 0, []
        end = today.replace(day=1) - timedelta(days=1)            # the last three full months
        for _ in range(3):
            months.insert(0, (end.replace(day=1), end))
            end = end.replace(day=1) - timedelta(days=1)
        for u, values in ((self.tech, ['3.10', '4.25', '5.80']), (self.radiologist, ['0.40', '0.55', '0.35'])):
            for (s, e), v in zip(months, values):
                safety.record_dose(self.admin, {'userId': str(u.id), 'badgeNo': 'TLD-RAD-07' if u == self.tech else 'TLD-RAD-02',
                                                'periodStart': str(s), 'periodEnd': str(e), 'doseMsv': v})
                n += 1
        return f'{n} monthly TLD readings'

    def downtime(self):
        from apps.radiology import safety
        from apps.radiology.models import MachineDowntime, RadiationIncident
        out = []
        xr = self._machine('XR-01')
        if not MachineDowntime.objects.filter(machine=xr).exists():
            now = timezone.now()
            MachineDowntime.objects.create(machine=xr, started_at=now - timedelta(hours=26), ended_at=now - timedelta(hours=24, minutes=40),
                                           reason='Detector calibration error', reported_by=self.tech, closed_by=self.tech,
                                           resolution='Recalibrated by the service engineer')
            out.append('XR-01 down 80 min yesterday (closed)')
        if not RadiationIncident.objects.exists():
            safety.report_incident(self.tech, {'occurredAt': (timezone.localtime() - timedelta(days=2)).replace(tzinfo=None).isoformat(),
                                               'severity': 'LOW', 'kind': 'Repeat exposure', 'machineId': str(xr.id),
                                               'description': 'Chest X-ray repeated twice: patient could not hold breath.',
                                               'immediateAction': 'Coached breath-hold; third exposure acceptable.'})
            out.append('one low incident open for the RSO')
        return ', '.join(out) or 'already there'

    # ------------------------------------------------------------------ today's patients
    def waiting_to_pay(self):
        o = self._walk_in('XR-CHEST-PA', indication='Cough for 3 weeks')
        self._book_or_queue(o)
        return f'{o.accession_number} {o.patient.first_name}: X-ray token issued, ₹ to pay at the counter'

    def booked_later(self):
        o = self._walk_in('US-ABD-PEL', kind='men', indication='Right upper quadrant pain')
        self._book_or_queue(o, 'US-01', hours=3)
        o2 = self._walk_in('MR-LS-SPINE', kind='men', indication='Low back pain radiating to the left leg')
        self._book_or_queue(o2, 'MR-01', hours=4)
        from apps.radiology import safety
        safety.answer(self.desk, o2.id, 'MRI_SCREEN', 'NONE')
        self._pay(o2, 'UPI')
        return f'{o.accession_number} USG and {o2.accession_number} MRI (paid, MRI screen done) later today'

    def checked_in_xray(self):
        o = self._walk_in('XR-KNEE-APL', indication='Knee pain on climbing stairs')
        self._arrive(o, pay='CASH')
        return f'{o.accession_number} {o.patient.first_name} on the technologist list'

    def checked_in_ct(self):
        o = self._walk_in('CT-CHEST-HR', indication='Breathlessness, ? interstitial lung disease')
        self._arrive(o, 'CT-01', hours=0, minute=0, pay='UPI')
        return f'{o.accession_number} {o.patient.first_name} paid and checked in for CT'

    def scanning(self):
        o = self._walk_in('XR-LS-SPINE', indication='Chronic low back pain')
        self._arrive(o, pay='CASH')
        self._scan(o, 'XR-01', finish=False)
        return f'{o.accession_number} on XR-01 now'

    def awaiting_report(self):
        from apps.radiology import reporting
        o = self._walk_in('CT-HEAD-P', indication='Headache with vomiting')
        self._arrive(o, 'CT-01', hours=0, minute=30, pay='CASH')
        self._scan(o, 'CT-01', dlpMgyCm='820', ctdiVolMgy='52')
        reporting.save_draft(self.radiologist, o.id, self._sections('No intracranial haemorrhage. Ventricles normal.', ''))
        return f'{o.accession_number} scanned; the radiologist has a draft open'

    def awaiting_report_plain(self):
        o = self._walk_in('XR-CHEST-PA', indication='Fever with cough')
        self._arrive(o, pay='UPI')
        self._scan(o, 'XR-01')
        return f'{o.accession_number} scanned, waiting on the reporting list'

    def contrast_ct(self):
        from apps.documents import services as files
        from apps.radiology import safety
        o = self._walk_in('CECT-ABD', indication='Abdominal pain, ? appendicitis', priority='URGENT')
        self._book_or_queue(o, 'CT-01', hours=1, minute=0)
        self._pay(o, 'CASH')
        safety.answer(self.desk, o.id, 'CONTRAST_HISTORY', 'NO')
        files.upload(self.desk, 'radiology.order', o.id, SimpleUploadedFile('contrast-consent.pdf', PDF), kind='CONTRAST_CONSENT')
        safety.override(self.radiologist, o.id, 'CREATININE', 'Outside creatinine 0.9 mg/dL from yesterday seen and filed; benefit outweighs risk')
        from apps.radiology import orders
        orders.check_in(self.desk, o.id)
        self._scan(o, 'CT-01', dlpMgyCm='1150', ctdiVolMgy='14', contrastAgent='Iohexol 350', contrastVolumeMl='90', contrastLot='IHX-2410', contrastReaction='NONE')
        return f'{o.accession_number} scanned with contrast (creatinine overridden by the radiologist)'

    def _signed(self, code, machine, findings, impression, critical=''):
        from apps.radiology import reporting
        o = self._walk_in(code, indication='Follow-up')
        self._arrive(o, machine, hours=2, minute=0, pay='UPI')
        self._scan(o, machine, **({'dlpMgyCm': '760'} if machine.startswith('CT') else {}))
        reporting.sign(self.radiologist, o.id, self._sections(findings, impression), bool(critical), critical)
        o.refresh_from_db()
        return o

    def signed_to_hand_over(self):
        o = self._signed('XR-CHEST-PA', 'XR-01', 'Lungs clear. Heart size normal. No pleural effusion.', 'Normal chest radiograph.')
        return f'{o.accession_number} signed: PDF ready, not yet handed over'

    def signed_handed(self):
        from apps.radiology import delivery
        o = self._signed('XR-KNEE-APL', 'XR-01', 'Mild medial joint space narrowing. Small marginal osteophytes.', 'Early osteoarthritis, right knee.')
        delivery.deliver(self.desk, o.id, {'kind': 'PRINT', 'handedTo': f'{o.patient.first_name} {o.patient.last_name}', 'relation': 'SELF'})
        return f'{o.accession_number} printed report handed to the patient'

    def stat_critical(self):
        from apps.radiology import orders, reporting
        from apps.radiology.models import CriticalFinding
        o = self._walk_in('CT-HEAD-P', priority='STAT', doctor='Dr. A. Mehta (Emergency, City Hospital)', reg='MMC-2015-77810',
                          indication='Fall from height, GCS 12')
        orders.emergency_exception(self.radiologist, o.id, 'Head injury with falling GCS: scan before payment')
        orders.check_in(self.desk, o.id)
        self._scan(o, 'CT-01', dlpMgyCm='900')
        reporting.sign(self.radiologist, o.id, self._sections('Acute right fronto-parietal subdural haematoma, 9 mm, with 4 mm midline shift.',
                                                              'Acute subdural haematoma with mass effect.'),
                       True, 'Acute right subdural haematoma with midline shift: neurosurgery opinion now')
        CriticalFinding.objects.filter(order=o).update(raised_at=timezone.now() - timedelta(minutes=40),
                                                       attempts=[{'at': (timezone.now() - timedelta(minutes=30)).isoformat(), 'outcome': 'NO_ANSWER',
                                                                  'note': 'Emergency desk phone busy', 'by': self.desk.get_full_name()}])
        n = reporting.escalate_overdue()
        return f'{o.accession_number} scanned before payment (exception); critical call-back open 40 min, escalated ({n} tier)'

    def obstetric(self):
        from apps.documents import services as files
        from apps.radiology import orders, reporting, safety
        o = self._walk_in('US-OBS-TRI', kind='women', doctor='Dr. R. Deshpande (Obstetrics)', reg='MMC-2012-30117', indication='Routine anomaly scan')
        self._book_or_queue(o, 'US-01', hours=1, minute=0)
        self._pay(o, 'UPI')
        lmp = timezone.localdate() - timedelta(weeks=20)
        safety.save_form_f(self.desk, o.id, {'indication': 'Anomaly scan at 20 weeks', 'weeks': 20, 'lmp': str(lmp), 'sons': 0, 'daughters': 1,
                                             'patientDeclaration': True})
        files.upload(self.desk, 'radiology.order', o.id, SimpleUploadedFile('form-f-signed.pdf', PDF), kind='FORM_F')
        orders.check_in(self.desk, o.id)
        self._scan(o, 'US-01', operator=self.radiologist)
        safety.sign_form_f(self.radiologist, o.id, 'Single live intrauterine foetus, 20 weeks, no gross anomaly seen')
        reporting.sign(self.radiologist, o.id, self._sections('Single live intrauterine foetus. Biometry consistent with 20 weeks. Placenta posterior, not low lying. Liquor adequate.',
                                                              'Single live intrauterine pregnancy of 20 weeks. No gross anomaly.'))
        return f'{o.accession_number} Form F filled and signed, report signed (PC-PNDT register)'

    def cancelled(self):
        from apps.radiology import orders
        o = self._walk_in('MR-BRAIN-P', indication='Recurrent headache')
        self._book_or_queue(o, 'MR-01', hours=5)
        orders.cancel(self.desk, o.id, 'Patient has a pacemaker: MRI not safe, referred back for CT')
        return f'{o.accession_number} cancelled (unpaid charge released)'
