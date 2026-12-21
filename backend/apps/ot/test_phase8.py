"""OT Phase 8 (ot-plan.md): the command view — utilisation, first-case on-time start, cancellations by reason, WHO
compliance and other safety counts, charges — and the daily OT register; for the OT in-charge / Manager and the
Hospital Admin only."""
import datetime

from .models import IntraOpEntry, SurgeryBooking
from .test_phase2 import API
from .test_phase7 import OtPhase7Base


class CommandTests(OtPhase7Base):
    def report(self, who=None, **q):
        return self.as_(who or self.manager).get(f'{API}/reports/command', q)

    def day(self):
        return SurgeryBooking.objects.get(id=self.sid).scheduled_start.astimezone().date().isoformat()

    def test_who_reads_it_and_the_range_rules(self):
        self.assertEqual(self.report(self.ot_nurse).status_code, 403)
        self.assertEqual(self.report(self.surgeon_user).status_code, 403)
        self.assertEqual(self.report(self.boss).status_code, 200)                                   # Hospital Admin reads
        self.assertEqual(self.report(**{'from': '2026-11-05', 'to': '2026-11-01'}).status_code, 400)
        self.assertEqual(self.report(**{'from': '2026-01-01', 'to': '2026-11-01'}).status_code, 400)  # > 92 days

    def test_operated_case_counts_everywhere(self):
        self.ok(self.log('IMPLANT', self.ot_nurse, item='Clip applier', serial='CA-9', batch='B1', unitPrice='900'))
        self.finish()
        out = IntraOpEntry.objects.get(surgery_id=self.sid, kind='TIME', value__mark='WHEELS_OUT')
        IntraOpEntry.objects.filter(surgery_id=self.sid, kind='TIME', value__mark='WHEELS_IN').update(at=out.at - datetime.timedelta(minutes=96))
        d = self.report(**{'from': self.day(), 'to': self.day()}).data
        self.assertEqual((d['volume']['scheduled'], d['volume']['operated']), (1, 1))
        ot1 = next(t for t in d['theatres'] if t['code'] == 'OT-1')
        self.assertEqual((ot1['usedMinutes'], ot1['utilisation']), (96, 20.0))                      # 96 of 480
        self.assertEqual((d['safety']['whoComplete'], d['safety']['whoRate']), (1, 100.0))
        self.assertEqual(d['onTime']['firstCases'], 1)
        self.assertGreater(float(d['charges']['posted']), 0)
        self.assertEqual(d['notes']['pending'], 0)
        reg = self.as_(self.manager).get(f'{API}/reports/register', {'date': self.day()}).data
        row = reg['rows'][0]
        self.assertEqual((row['bookingNumber'], row['status'], row['theatre']), (SurgeryBooking.objects.get(id=self.sid).booking_number, 'CLOSED', 'OT-1'))
        self.assertTrue(row['wheelsIn'] and row['incision'] and row['closure'] and row['wheelsOut'])
        self.assertEqual(row['implants'], ['Clip applier (SN CA-9)'])

    def test_late_first_case_and_cancellations_by_reason(self):
        s = SurgeryBooking.objects.get(id=self.sid)
        IntraOpEntry.objects.filter(surgery_id=self.sid, kind='TIME', value__mark='WHEELS_IN').update(at=s.scheduled_start + datetime.timedelta(minutes=40))
        for i in range(2):
            other = self.request(procedureId=str(self.hernia.id), urgency='URGENT' if i else 'ELECTIVE').data['id']
            self.act(other, 'schedule', theatreId=str(self.ot2.id), start=self.at(11 + 2 * i))
            self.act(other, 'cancel', reason='Patient unfit on the day')
        d = self.report(**{'from': self.day(), 'to': self.day()}).data
        self.assertEqual((d['onTime']['rate'], d['onTime']['late'][0]['minutesLate']), (0.0, 40))
        today = datetime.date.today().isoformat()
        c = self.report(**{'from': today, 'to': self.day()}).data['cancellations']
        self.assertEqual(c['byReason'][0], {'reason': 'Patient unfit on the day', 'count': 2})
