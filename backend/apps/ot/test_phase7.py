"""OT Phase 7 (ot-plan.md R7, D2; spec O3): charges posted once at close — procedure, theatre time in 30-minute blocks,
anaesthesia, consumables and implants — to the admission's running bill; package billing absorbs the lines its
inclusions cover (every line kept); unpriced lines are flagged, never block; an abandoned case gets theatre time and
items but no surgeon fee; catalogue consumables come out of the OT store and go back on void; implants reach the
Accounts implant register; the IPD financial gate waits for the Surgery NOC (every surgery closed)."""
import datetime
from decimal import Decimal

from django.utils import timezone

from apps.accounting.models import OTImplantUsageRegister
from apps.billing.models import IPDRunningLedger, PackageInclusionItem, ServicePackage, TariffMaster
from apps.inventory import stock
from apps.inventory.models import InventoryLocation, PharmacyBatch, PharmacyMedicine

from .models import IntraOpEntry, OtChargeLine, SurgeryBooking, SurgeryEvent
from .test_phase2 import API
from .test_phase4 import OtPhase4Base, SIGN_IN
from .test_phase5 import ANAES_NOTE, GOOD, OP_NOTE, SBAR, OtPhase5Base


# what Billing has priced in these tests (9 Dec 2026, gap §30.6 I5: OT no longer makes up a starting price)
BILLING_PRICES = (('OT-THEATRE-30MIN', 'Operation theatre time (per 30 min)', '2500'), ('OT-ANAES-GENERAL', 'Anaesthesia: general', '6000'),
                  ('OT-ANAES-SPINAL', 'Anaesthesia: spinal', '4000'), ('OT-ANAES-EPIDURAL', 'Anaesthesia: epidural', '4500'),
                  ('OT-ANAES-REGIONAL', 'Anaesthesia: regional block', '3500'), ('OT-ANAES-SEDATION', 'Anaesthesia: sedation', '2500'))


class OtPhase7Base(OtPhase5Base):
    def setUp(self):
        super().setUp()
        for code, name, price in BILLING_PRICES:
            TariffMaster.objects.update_or_create(code=code, defaults={'name': name, 'department': 'OT', 'base_price': Decimal(price),
                                                                       'owner_department': 'BILLING'})

    def finish(self):
        self.ok(self.log('ALDRETE', self.anaes, **GOOD))
        self.ok(self.log('FIT_FOR_WARD', self.anaes))
        self.ok(self.handover(), 200)
        self.ok(self.log('OP_NOTE', self.surgeon_user, **OP_NOTE))
        self.ok(self.log('ANAES_NOTE', self.anaes, **ANAES_NOTE))
        return self.ok(self.act(self.sid, 'close', self.surgeon_user), 200)

    def set_minutes(self, minutes):
        """Wheels in `minutes` before wheels out."""
        out = IntraOpEntry.objects.get(surgery_id=self.sid, kind='TIME', value__mark='WHEELS_OUT')
        IntraOpEntry.objects.filter(surgery_id=self.sid, kind='TIME', value__mark='WHEELS_IN').update(at=out.at - datetime.timedelta(minutes=minutes))

    def lines(self):
        return {l.kind: l for l in OtChargeLine.objects.filter(surgery_id=self.sid)}


class ItemisedTests(OtPhase7Base):
    def test_close_posts_every_line_once_to_the_running_bill(self):
        self.ok(self.log('CONSUMABLE', self.ot_nurse, item='Vicryl 2-0', qty=2, unitPrice='150'))
        self.ok(self.log('CONSUMABLE', self.ot_nurse, item='Gauze roll', qty=1))                    # no price: flagged
        self.set_minutes(75)                                                                        # -> 3 blocks
        self.finish()
        rows = list(OtChargeLine.objects.filter(surgery_id=self.sid))
        kinds = sorted(l.kind for l in rows)
        self.assertEqual(kinds, ['ANAESTHESIA', 'CONSUMABLE', 'CONSUMABLE', 'PROCEDURE', 'THEATRE'])
        theatre = next(l for l in rows if l.kind == 'THEATRE')
        self.assertEqual((theatre.quantity, theatre.amount), (3, Decimal('7500')))
        vicryl = next(l for l in rows if l.description.startswith('Vicryl'))
        self.assertEqual(vicryl.amount, Decimal('300'))
        gauze = next(l for l in rows if l.description.startswith('Gauze'))
        self.assertTrue(gauze.unpriced)
        ledger = IPDRunningLedger.objects.filter(admission=self.admission, item_type='OT_PROCEDURE')
        self.assertEqual(ledger.count(), 5)
        self.assertTrue(all(e.reference_id.startswith('OT:') for e in ledger))
        self.assertIn('price to be set by Billing', ledger.get(reference_id=f'OT:{gauze.id}').description)
        d = self.as_(self.manager).get(f'{API}/surgeries/{self.sid}').data['charges']
        self.assertEqual((d['mode'], len(d['lines']), d['unpriced']), ('ITEMISED', 5, 1))
        # charged once: posting again changes nothing, and the card is closed for voids
        from .charges import post_charges
        post_charges(SurgeryBooking.objects.get(id=self.sid), self.manager)
        self.assertEqual(IPDRunningLedger.objects.filter(admission=self.admission, item_type='OT_PROCEDURE').count(), 5)

    def test_abandoned_case_gets_theatre_time_and_items_but_no_surgeon_fee(self):
        other = self.request(procedureId=str(self.hernia.id)).data['id']
        self.act(other, 'schedule', theatreId=str(self.ot2.id), start=self.at(13), anaesthetistId=str(self.anaes.id))
        self.complete(sid=other)
        self.assertEqual(self.receive(sid=other).status_code, 200)
        SurgeryEvent.objects.filter(surgery_id=other, to_status='RECEIVED_IN_OT').update(at=timezone.now() - datetime.timedelta(minutes=40))
        self.ok(self.log('CONSUMABLE', self.ot_nurse, sid=other, item='IV cannula 18G', qty=1, unitPrice='80'))
        self.ok(self.act(other, 'abandon', self.anaes, reason='Uncontrolled hypertension on the table'), 200)
        kinds = sorted(OtChargeLine.objects.filter(surgery_id=other).values_list('kind', flat=True))
        self.assertEqual(kinds, ['CONSUMABLE', 'THEATRE'])           # spinal never started: no anaesthesia either


class StartingPriceTests(OtPhase7Base):
    """I5: a hospital whose Billing has not priced theatre time or anaesthesia gets flagged lines, not made-up amounts."""

    def setUp(self):
        super().setUp()
        TariffMaster.objects.filter(code__in=[c for c, _n, _p in BILLING_PRICES]).delete()

    def test_unpriced_theatre_time_and_anaesthesia_are_flagged_for_billing(self):
        self.set_minutes(75)
        self.finish()
        lines = self.lines()
        for kind in ('THEATRE', 'ANAESTHESIA'):
            self.assertTrue(lines[kind].unpriced, kind)
            self.assertEqual(lines[kind].amount, Decimal('0'), kind)
            ledger = IPDRunningLedger.objects.get(admission=self.admission, reference_id=f'OT:{lines[kind].id}')
            self.assertIn('price to be set by Billing', ledger.description)
        # the tariffs now exist for Billing to price, with no price of their own
        self.assertEqual(TariffMaster.objects.get(code='OT-THEATRE-30MIN').base_price, Decimal('0'))
        self.assertEqual(TariffMaster.objects.get(code=lines['ANAESTHESIA'].code).base_price, Decimal('0'))


class PackageTests(OtPhase7Base):
    def test_package_absorbs_its_inclusions_and_keeps_every_line(self):
        pkg = ServicePackage.objects.create(code='PKG-LAPCHOLE', name='Lap chole package', package_price=Decimal('55000'))
        PackageInclusionItem.objects.create(package=pkg, service_code='OT-LAP-CHOLE', service_name='Lap chole', max_quantity_covered=1)
        PackageInclusionItem.objects.create(package=pkg, service_code='OT-THEATRE-30MIN', service_name='Theatre', max_quantity_covered=1)
        PackageInclusionItem.objects.create(package=pkg, service_code='OT-ANAES-GENERAL', service_name='GA', max_quantity_covered=1)
        self.assertEqual(self.act(self.sid, 'billing', self.ot_nurse, mode='PACKAGE', packageCode='PKG-LAPCHOLE').status_code, 403)
        self.assertEqual(self.act(self.sid, 'billing', self.manager, mode='PACKAGE', packageCode='NOPE').status_code, 400)
        self.ok(self.act(self.sid, 'billing', self.manager, mode='PACKAGE', packageCode='PKG-LAPCHOLE'), 200)
        self.ok(self.log('IMPLANT', self.ot_nurse, item='Hem-o-lok clips', serial='HL-55', batch='B7', unitPrice='1200'))
        self.finish()
        lines = self.lines()
        self.assertEqual(lines['PACKAGE'].amount, Decimal('55000'))
        self.assertTrue(all(lines[k].in_package and lines[k].amount == 0 for k in ('PROCEDURE', 'THEATRE', 'ANAESTHESIA')))
        self.assertEqual((lines['IMPLANT'].in_package, lines['IMPLANT'].amount), (False, Decimal('1200')))   # not included
        self.assertEqual(self.act(self.sid, 'billing', self.manager, mode='ITEMISED').status_code, 400)          # posted


class StockAndImplantTests(OtPhase7Base):
    def stocked_item(self, qty=5, kind='CONSUMABLE'):
        item = PharmacyMedicine.all_items.create(item_code=f'OT-{kind[:3]}-1', name='Prolene mesh 15x15' if kind == 'IMPLANT' else 'Vicryl 2-0',
                                                 category='OTHER', unit_of_measure='nos', item_type=kind, unit_price=Decimal('450'),
                                                 cost_price=Decimal('300'))
        batch = PharmacyBatch.all_batches.create(medicine=item, batch_number='L1', manufacturing_date=timezone.localdate(),
                                                 expiry_date=timezone.localdate() + datetime.timedelta(days=300), initial_quantity=qty,
                                                 available_quantity=0, cost_price=Decimal('300'), received_by=self.manager)
        stock.put(batch, qty, 'OPENING_STOCK', user=self.manager, reference_type='TEST', location=InventoryLocation.objects.get(code='OT-STORE'))
        return item, batch

    def test_catalogue_consumable_comes_out_of_the_ot_store_and_goes_back_on_void(self):
        item, batch = self.stocked_item()
        r = self.ok(self.log('CONSUMABLE', self.ot_nurse, itemId=str(item.id), item='ignored', qty=2))
        self.assertEqual(stock.quantity_at(batch, 'OT-STORE'), 3)
        c = r.data['consumables'][-1]
        self.assertEqual((c['value']['stock'], c['value']['unitPrice'], c['value']['item']), ('TAKEN', '450.00', 'Vicryl 2-0'))
        self.assertEqual(self.log('CONSUMABLE', self.ot_nurse, itemId=str(item.id), item='x', qty=9).status_code, 400)  # not enough
        v = self.as_(self.ot_nurse).post(f'{API}/intraop/{c["id"]}/void', {'reason': 'Opened in error'}, format='json')
        self.assertEqual(v.status_code, 200, v.data)
        self.assertEqual(stock.quantity_at(batch, 'OT-STORE'), 5)

    def test_implant_reaches_the_accounts_register(self):
        item, _ = self.stocked_item(qty=1, kind='IMPLANT')
        r = self.ok(self.log('IMPLANT', self.ot_nurse, itemId=str(item.id), item='Mesh', serial='PM-001', batch='L1', vendor='Ethicon'))
        reg = OTImplantUsageRegister.objects.get(surgery_id=self.sid)
        self.assertEqual((reg.implant_serial_no, reg.unit_cost, reg.admission_number, reg.patient_uhid),
                         ('PM-001', Decimal('450.00'), self.admission.admission_number, self.admission.patient.uhid))
        reg.is_matched_to_invoice = True
        reg.save()
        iid = r.data['implants'][-1]['id']
        self.assertEqual(self.as_(self.ot_nurse).post(f'{API}/intraop/{iid}/void', {'reason': 'Wrong size'}, format='json').status_code, 400)


class SurgeryNocTests(OtPhase7Base):
    def test_financial_gate_waits_for_every_surgery_to_close(self):
        from apps.ipd.services import InpatientDischargeService
        with self.assertRaisesRegex(ValueError, 'Surgery NOC|is not closed'):   # since 9 Nov 2026 caught at the start of the discharge
            InpatientDischargeService.update_financial_gate(self.admission.id, self.boss)
        self.finish()
        try:
            InpatientDischargeService.update_financial_gate(self.admission.id, self.boss)
        except ValueError as e:
            self.assertNotIn('not closed', str(e))
