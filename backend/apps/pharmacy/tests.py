import uuid
from datetime import date, timedelta
from django.test import TestCase, override_settings
from django.utils import timezone
from django.db.utils import IntegrityError
from apps.accounts.models import User, RoleType
from apps.patients.models import Patient
from apps.ipd.models import InpatientAdmission, MedicationAdministration
from apps.pharmacy.models import (
    PharmacyMedicine,
    PharmacySupplier,
    PharmacyPurchaseRequest,
    PharmacyPurchaseRequestItem,
    PharmacyPurchaseOrder,
    PharmacyPurchaseOrderItem,
    PharmacyBatch,
    PharmacyStockTransaction,
    PharmacyDispenseOrder,
    PharmacyDispenseOrderItem,
    PharmacyOTCSale,
    PharmacyOTCSaleItem,
    PharmacyReturn,
    PharmacyReturnItem,
    PharmacyControlledDrugRegister,
    PharmacyVaultReconciliation,
    PharmacyGoodsReceipt,
    PharmacyGoodsReceiptItem,
    PharmacyStockAdjustment,
    PharmacyTransferRequest,
    PharmacyDutySchedule,
    PharmacyGovernanceAuditLog,
    PharmacyDepartmentSetting,
    GoodsReceiptStatus,
    AdjustmentStatus,
    TransferStatus,
    MedicineCategory,
    PRPriority,
    PRStatus,
    POStatus,
    BatchStatus,
    StockTransactionType,
    EncounterType,
    SettlementMode,
    DispensePaymentStatus,
    DispenseOrderStatus,
    ReturnAction,
    ReturnType,
)
from apps.pharmacy.serializers import (
    PharmacyMedicineSerializer,
    PharmacyBatchSerializer,
    PharmacyDispenseOrderSerializer,
)
from apps.pharmacy.services import PharmacyStockService


def procurement_officer(username='proc_officer'):
    """Phase 2b: only a Procurement Officer issues purchase orders; a Hospital Admin gives the profile, with a reason."""
    from apps.inventory import access as inv_access
    ha = User.objects.create_user(username=f'{username}_ha', password='x', role=RoleType.HOSPITAL_ADMIN)
    u = User.objects.create_user(username=username, password='x', role=RoleType.INVENTORY_MANAGER, first_name=username)
    inv_access.assign_profile(u, 'PROCUREMENT', ha, 'Purchasing desk')
    return u

class PharmacyDatabaseModelsTestCase(TestCase):
    def setUp(self):
        self.pharmacist = User.objects.create_user(
            username='pharmacist1',
            password='Password123!',
            role=RoleType.PHARMACIST,
            first_name='Sarah',
            last_name='Connor'
        )
        self.nurse = User.objects.create_user(
            username='nurse1',
            password='Password123!',
            role=RoleType.NURSE,
            first_name='Priya',
            last_name='Sharma'
        )
        self.patient = Patient.objects.create(
            uhid='UHID-TEST-0001',
            first_name='John',
            last_name='Doe',
            date_of_birth='1985-05-15',
            gender='MALE',
            phone_number='+1555123456'
        )
        self.supplier = PharmacySupplier.objects.create(
            supplier_code='SUP-TEST-01',
            name='Apex Pharma Distributors',
            phone='+1555987654',
            drug_license_number='DL-APEX-8891'
        )
        self.medicine = PharmacyMedicine.objects.create(
            item_code='MED-PAR-500',
            name='Paracetamol 500mg',
            generic_name='Paracetamol',
            category=MedicineCategory.TABLET,
            unit_price=0.50,
            cost_price=0.20,
            reorder_level=50,
            reorder_quantity=200,
            is_narcotic=False
        )

    def test_medicine_creation_and_serializer(self):
        self.assertEqual(self.medicine.item_code, 'MED-PAR-500')
        serializer = PharmacyMedicineSerializer(self.medicine)
        self.assertEqual(serializer.data['available_stock'], 0)

    def test_batch_creation_and_fefo_stock(self):
        batch = PharmacyBatch.objects.create(
            medicine=self.medicine,
            supplier=self.supplier,
            batch_number='B-2026-001',
            manufacturing_date=date.today() - timedelta(days=30),
            expiry_date=date.today() + timedelta(days=365),
            initial_quantity=100,
            available_quantity=100,
            cost_price=0.20,
            received_by=self.pharmacist
        )
        self.assertEqual(batch.available_quantity, 100)
        serializer = PharmacyMedicineSerializer(self.medicine)
        self.assertEqual(serializer.data['available_stock'], 100)

    def test_stock_transaction_audit(self):
        batch = PharmacyBatch.objects.create(
            medicine=self.medicine,
            supplier=self.supplier,
            batch_number='B-2026-002',
            manufacturing_date=date.today() - timedelta(days=30),
            expiry_date=date.today() + timedelta(days=365),
            initial_quantity=100,
            available_quantity=100,
            cost_price=0.20,
            received_by=self.pharmacist
        )
        tx = PharmacyStockTransaction.objects.create(
            medicine=self.medicine,
            batch=batch,
            transaction_type=StockTransactionType.RECEIVE_PO,
            quantity_delta=100,
            balance_after=100,
            reference_type='PURCHASE_ORDER',
            performed_by=self.pharmacist
        )
        self.assertEqual(tx.quantity_delta, 100)
        self.assertEqual(tx.balance_after, 100)

    def test_dispense_order_with_settlement_modes(self):
        batch = PharmacyBatch.objects.create(
            medicine=self.medicine,
            supplier=self.supplier,
            batch_number='B-2026-003',
            manufacturing_date=date.today() - timedelta(days=30),
            expiry_date=date.today() + timedelta(days=365),
            initial_quantity=50,
            available_quantity=50,
            cost_price=0.20,
            received_by=self.pharmacist
        )
        dispense = PharmacyDispenseOrder.objects.create(
            order_number='DSP-TEST-0001',
            patient=self.patient,
            encounter_type=EncounterType.OPD,
            settlement_mode=SettlementMode.PAY_AT_PHARMACY,
            payment_status=DispensePaymentStatus.PAID,
            total_amount=10.00,
            status=DispenseOrderStatus.DISPENSED,
            dispensed_by=self.pharmacist
        )
        item = PharmacyDispenseOrderItem.objects.create(
            dispense_order=dispense,
            medicine=self.medicine,
            batch=batch,
            prescribed_quantity=20,
            dispensed_quantity=20,
            unit_price=0.50,
            line_total=10.00
        )
        self.assertEqual(dispense.items.count(), 1)
        serializer = PharmacyDispenseOrderSerializer(dispense)
        self.assertEqual(serializer.data['patient_name'], 'John Doe')
        self.assertEqual(serializer.data['settlement_mode'], 'PAY_AT_PHARMACY')

    def test_controlled_drug_register_dual_witness(self):
        narcotic = PharmacyMedicine.objects.create(
            item_code='MED-MOR-010',
            name='Morphine 10mg/mL',
            generic_name='Morphine Sulfate',
            category=MedicineCategory.INJECTION,
            unit_price=12.00,
            cost_price=6.00,
            is_narcotic=True
        )
        batch = PharmacyBatch.objects.create(
            medicine=narcotic,
            supplier=self.supplier,
            batch_number='MOR-VAULT-01',
            manufacturing_date=date.today() - timedelta(days=60),
            expiry_date=date.today() + timedelta(days=700),
            initial_quantity=30,
            available_quantity=28,
            cost_price=6.00,
            received_by=self.pharmacist
        )
        dispense = PharmacyDispenseOrder.objects.create(
            order_number='DSP-NAR-0001',
            patient=self.patient,
            encounter_type=EncounterType.IPD,
            settlement_mode=SettlementMode.IPD_RUNNING_BILL,
            payment_status=DispensePaymentStatus.UNPAID,
            total_amount=24.00,
            status=DispenseOrderStatus.DISPENSED,
            dispensed_by=self.pharmacist
        )
        log = PharmacyControlledDrugRegister.objects.create(
            entry_number='NAR-202610-0001',
            medicine=narcotic,
            batch=batch,
            patient=self.patient,
            prescribing_doctor_name='Dr. Kevin Vance',
            doctor_license_number='MCI-SURG-88192',
            quantity_dispensed=2,
            balance_stock_after=28,
            primary_pharmacist=self.pharmacist,
            witness_staff=self.nurse,
            witness_role='ICU Head Nurse',
            dispense_order=dispense
        )
        self.assertEqual(log.quantity_dispensed, 2)
        self.assertEqual(log.witness_staff.username, 'nurse1')


from rest_framework.test import APITestCase

class PharmacyInventoryManagerAPITestCase(APITestCase):
    def setUp(self):
        self.im_user = User.objects.create_user(
            username='inventory_mgr_test',
            password='Password123!',
            role=RoleType.INVENTORY_MANAGER,
            first_name='Rajesh',
            last_name='Kumar'
        )
        self.client.force_authenticate(user=self.im_user)

        self.supplier = PharmacySupplier.objects.create(
            supplier_code='SUP-01',
            name='MedLine Distributors',
            phone='+91 80 12345678',
            drug_license_number='DL-MED-01',
            lead_time_days=3,
            on_time_delivery_rate=96.0
        )
        self.medicine = PharmacyMedicine.objects.create(
            item_code='PCM650',
            name='Paracetamol 650 mg tablet',
            generic_name='Paracetamol',
            category=MedicineCategory.TABLET,
            schedule='OTC',
            unit_price=2.10,
            cost_price=1.60,
            reorder_level=100,
            reorder_quantity=300,
            default_supplier=self.supplier
        )
        self.batch = PharmacyBatch.objects.create(
            medicine=self.medicine,
            supplier=self.supplier,
            batch_number='PCM2408A',
            manufacturing_date=date.today() - timedelta(days=90),
            expiry_date=date.today() + timedelta(days=180),
            initial_quantity=50,
            available_quantity=50,
            cost_price=1.60,
            mrp_price=2.10,
            received_by=self.im_user,
            status=BatchStatus.ACTIVE
        )

    def test_inventory_kpis_endpoint(self):
        response = self.client.get('/api/pharmacy/inventory/kpis/')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['total_skus'], 1)
        self.assertEqual(response.data['low_stock_count'], 1) # 50 < 100 par
        self.assertEqual(response.data['stock_valuation'], 80.0) # 50 * 1.60

    def test_medicines_list_endpoint(self):
        response = self.client.get('/api/pharmacy/medicines/?pill=low')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.data), 1)
        self.assertEqual(response.data[0]['item_code'], 'PCM650')

    def test_bulk_reorder_endpoint(self):
        response = self.client.post('/api/pharmacy/purchase-requests/bulk-reorder/')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['count'], 1)
        self.assertEqual(PharmacyPurchaseRequest.objects.count(), 1)
        pr = PharmacyPurchaseRequest.objects.first()
        self.assertEqual(pr.status, 'Draft')

    def test_pr_workflow_transitions(self):
        pr_response = self.client.post('/api/pharmacy/purchase-requests/', {
            'medicine_id': str(self.medicine.id),
            'quantity': 250,
            'supplier_id': str(self.supplier.id),
            'notes': 'Urgent requirement'
        })
        self.assertEqual(pr_response.status_code, 201)
        pr_id = pr_response.data['id']

        # 1. Submit for approval
        sub_resp = self.client.post(f'/api/pharmacy/purchase-requests/{pr_id}/transition/', {'action': 'submit'})
        self.assertEqual(sub_resp.data['status'], 'Pending approval')

        # 2. The requester can't approve their own requisition (F7); a Hospital Admin approves
        self_resp = self.client.post(f'/api/pharmacy/purchase-requests/{pr_id}/transition/', {'action': 'approve'})
        self.assertEqual(self_resp.status_code, 403)
        approver = User.objects.create_user(username='pr_approver_test', password='Password123!',
                                            role=RoleType.HOSPITAL_ADMIN)
        self.client.force_authenticate(user=approver)
        app_resp = self.client.post(f'/api/pharmacy/purchase-requests/{pr_id}/transition/', {'action': 'approve'})
        self.assertEqual(app_resp.data['status'], 'Approved')
        self.client.force_authenticate(user=self.im_user)

        # 3. Issue PO: central purchasing (phase 2b): the Inventory Manager is refused, the Procurement Officer issues it
        self.assertEqual(self.client.post(f'/api/pharmacy/purchase-requests/{pr_id}/transition/', {'action': 'issue_po'}).status_code, 403)
        self.client.force_authenticate(user=procurement_officer())
        po_resp = self.client.post(f'/api/pharmacy/purchase-requests/{pr_id}/transition/', {'action': 'issue_po'})
        self.assertEqual(po_resp.data['status'], 'PO issued')
        self.client.force_authenticate(user=self.im_user)
        self.assertTrue(PharmacyPurchaseOrder.objects.filter(purchase_request_id=pr_id).exists())

        # 4. Record Delivery
        rec_resp = self.client.post(f'/api/pharmacy/purchase-requests/{pr_id}/transition/', {'action': 'record_delivery'})
        self.assertEqual(rec_resp.data['status'], 'Receiving')
        self.assertTrue(PharmacyGoodsReceipt.objects.filter(purchase_request_id=pr_id).exists())

    def test_goods_receipt_posting(self):
        grn = PharmacyGoodsReceipt.objects.create(
            grn_number='GRN-TEST-001',
            supplier=self.supplier,
            invoice_number='INV-TEST-01',
            received_by=self.im_user,
            status=GoodsReceiptStatus.PENDING_QC
        )
        PharmacyGoodsReceiptItem.objects.create(
            goods_receipt=grn,
            medicine=self.medicine,
            batch_number='PCM2501X',
            expiry_date=date.today() + timedelta(days=365),
            received_quantity=200,
            unit_cost=1.60
        )

        post_resp = self.client.post(f'/api/pharmacy/goods-receipts/{grn.id}/post/', {
            'checks': {'quantities_match': True, 'batches_captured': True, 'packaging_intact': True}
        }, format='json')
        self.assertEqual(post_resp.status_code, 200)
        self.assertEqual(post_resp.data['status'], 'Posted')

        # Verify batch was created and live
        new_batch = PharmacyBatch.objects.get(batch_number='PCM2501X')
        self.assertEqual(new_batch.available_quantity, 200)
        self.assertEqual(new_batch.status, 'Active')
        self.assertEqual(PharmacyStockService.get_medicine_stock(self.medicine.id), 250) # 50 + 200

    def test_stock_adjustment_creation(self):
        # Small non-CD adjustment should auto-post
        adj_resp = self.client.post('/api/pharmacy/stock-adjustments/', {
            'medicine_id': str(self.medicine.id),
            'batch_id': str(self.batch.id),
            'quantity_delta': -5,
            'reason': 'Damage',
            'note': 'Broken foil'
        })
        self.assertEqual(adj_resp.status_code, 201)
        self.assertEqual(adj_resp.data['status'], 'Posted')
        self.batch.refresh_from_db()
        self.assertEqual(self.batch.available_quantity, 45) # 50 - 5

    def test_transfer_request_dispatch_and_receive(self):
        tr_resp = self.client.post('/api/pharmacy/transfers/', {
            'medicine_id': str(self.medicine.id),
            'quantity': 10,
            'destination': 'OPD Counter 1'
        })
        self.assertEqual(tr_resp.status_code, 201)
        tr_id = tr_resp.data['id']

        disp_resp = self.client.post(f'/api/pharmacy/transfers/{tr_id}/dispatch/')
        self.assertEqual(disp_resp.status_code, 200)
        self.assertEqual(disp_resp.data['status'], 'Dispatched')
        from apps.inventory import stock
        from apps.pharmacy.services import PharmacyStockService
        self.batch.refresh_from_db()
        # phase 2 (P8): the 10 left the Pharmacy Store and are in transit to OPD Counter 1; nothing disappears
        self.assertEqual((stock.quantity_at(self.batch, 'PH-STORE'), stock.quantity_at(self.batch, 'TRANSIT'),
                          self.batch.available_quantity), (40, 10, 50))

        recv_resp = self.client.post(f'/api/pharmacy/transfers/{tr_id}/receive/')
        self.assertEqual(recv_resp.status_code, 403)  # the sender can't confirm their own delivery
        other = User.objects.create_user(username='tr_rcv', password='x', role=RoleType.PHARMACIST)
        self.client.force_authenticate(user=other)
        recv_resp = self.client.post(f'/api/pharmacy/transfers/{tr_id}/receive/')
        self.assertEqual(recv_resp.status_code, 200)
        self.assertEqual(recv_resp.data['status'], 'Received')
        self.assertEqual(stock.quantity_at(self.batch, 'PH-CTR1'), 10)
        self.assertEqual(PharmacyStockService.get_medicine_stock(self.medicine.id), 50)  # the counter is the Pharmacy's
        self.assertEqual(stock.check_balances(), [])

    def test_controlled_drug_verify_count(self):
        resp = self.client.post('/api/pharmacy/controlled-drugs/verify-count/', {
            'batch_id': str(self.batch.id),
            'physical_count': 50
        })
        self.assertEqual(resp.status_code, 200)
        self.assertTrue(resp.data['matches'])
        self.assertEqual(resp.data['difference'], 0)


class Phase3DoctorPharmacyIntegrationTestCase(APITestCase):
    def setUp(self):
        self.doctor_user = User.objects.create_user(
            username='doctor_test',
            password='Password123!',
            role=RoleType.DOCTOR,
            first_name='Marcus',
            last_name='Welby'
        )
        self.pharmacist = User.objects.create_user(
            username='pharmacist_test',
            password='Password123!',
            role=RoleType.PHARMACIST,
            first_name='Lisa',
            last_name='Cuddy'
        )
        self.patient_penicillin_allergic = Patient.objects.create(
            uhid='UHID-2026-P3001',
            first_name='John',
            last_name='Doe',
            date_of_birth='1985-05-15',
            gender='MALE',
            phone_number='9876543210',
            allergies=['Penicillin', 'Dust']
        )
        self.patient_aspirin_allergic = Patient.objects.create(
            uhid='UHID-2026-P3002',
            first_name='Jane',
            last_name='Smith',
            date_of_birth='1990-08-20',
            gender='FEMALE',
            phone_number='9876543211',
            allergies=['Aspirin']
        )
        self.patient_no_allergies = Patient.objects.create(
            uhid='UHID-2026-P3003',
            first_name='Bob',
            last_name='Johnson',
            date_of_birth='1975-01-10',
            gender='MALE',
            phone_number='9876543212',
            allergies=[]
        )

        # Formularies
        self.amoxicillin = PharmacyMedicine.objects.create(
            item_code='MED-AMOX-500',
            name='Amoxicillin 500mg Capsule',
            generic_name='Amoxicillin',
            category=MedicineCategory.CAPSULE,
            therapeutic_class='Penicillin Antibiotic',
            unit_price=12.50,
            cost_price=8.00,
            reorder_level=50,
            reorder_quantity=200,
            known_allergens=['Penicillin', 'Beta-lactam'],
            requires_prescription=True,
            is_active=True
        )
        self.batch_amox = PharmacyBatch.objects.create(
            medicine=self.amoxicillin,
            batch_number='AMX-2026-01',
            manufacturing_date=date.today() - timedelta(days=60),
            expiry_date=date.today() + timedelta(days=365),
            initial_quantity=500,
            available_quantity=500,
            cost_price=8.00,
            mrp_price=15.00,
            received_by=self.pharmacist,
            status=BatchStatus.ACTIVE
        )

        self.ibuprofen = PharmacyMedicine.objects.create(
            item_code='MED-IBU-400',
            name='Ibuprofen 400mg Tablet',
            generic_name='Ibuprofen',
            category=MedicineCategory.TABLET,
            therapeutic_class='NSAID / Analgesic',
            unit_price=6.00,
            cost_price=4.00,
            reorder_level=50,
            reorder_quantity=200,
            known_allergens=['NSAIDs'],
            requires_prescription=False,
            is_active=True
        )
        self.batch_ibu = PharmacyBatch.objects.create(
            medicine=self.ibuprofen,
            batch_number='IBU-2026-01',
            manufacturing_date=date.today() - timedelta(days=30),
            expiry_date=date.today() + timedelta(days=400),
            initial_quantity=300,
            available_quantity=300,
            cost_price=4.00,
            mrp_price=8.00,
            received_by=self.pharmacist,
            status=BatchStatus.ACTIVE
        )

        self.client.force_authenticate(user=self.doctor_user)

    def test_allergy_direct_and_cross_reactivity(self):
        from apps.pharmacy.services import PharmacyAllergyService

        # 1. Direct match: Patient allergic to Penicillin -> Prescribed Amoxicillin (known_allergen: Penicillin)
        res1 = PharmacyAllergyService.check_allergy(self.patient_penicillin_allergic, self.amoxicillin)
        self.assertTrue(res1['has_conflict'])
        self.assertEqual(res1['severity'], 'CRITICAL')
        self.assertIn('Penicillin', res1['matched_allergen'])

        # 2. Cross-reactivity: Patient allergic to Aspirin -> Prescribed Ibuprofen (NSAID cross-reactivity)
        res2 = PharmacyAllergyService.check_allergy(self.patient_aspirin_allergic, self.ibuprofen)
        self.assertTrue(res2['has_conflict'])
        self.assertEqual(res2['severity'], 'HIGH_CROSS_REACTIVITY')

        # 3. No conflict: Patient with no allergies
        res3 = PharmacyAllergyService.check_allergy(self.patient_no_allergies, self.amoxicillin)
        self.assertFalse(res3['has_conflict'])

    def test_prescription_handoff_strict_read_only_invariant(self):
        from apps.clinical.models import Prescription, PrescriptionItem
        from apps.pharmacy.services import PharmacyClinicalHandoffService

        # Record initial stock quantities and transaction counts
        initial_amox_stock = self.batch_amox.available_quantity
        initial_tx_count = PharmacyStockTransaction.objects.count()

        # Doctor creates prescription
        rx = Prescription.objects.create(
            patient=self.patient_penicillin_allergic,
            prescription_number='RX-2026-TEST-001',
            instructions='Take after food',
            status='ACTIVE'
        )
        PrescriptionItem.objects.create(
            prescription=rx,
            medication_name='Amoxicillin 500mg Capsule',
            dosage='500mg',
            frequency='1-0-1',
            duration_days=5
        )

        # Handoff to Pharmacy Queue
        dispense_order = PharmacyClinicalHandoffService.create_dispense_order_from_prescription(rx)

        # 1. Verify queue order was created with correct header fields
        self.assertIsNotNone(dispense_order)
        self.assertEqual(dispense_order.status, DispenseOrderStatus.PENDING)
        self.assertEqual(dispense_order.encounter_type, EncounterType.OPD)
        self.assertEqual(dispense_order.items.count(), 1)

        item = dispense_order.items.first()
        self.assertEqual(item.medicine, self.amoxicillin)
        self.assertEqual(item.prescribed_quantity, 10)  # 5 days * 2 = 10
        self.assertEqual(item.dispensed_quantity, 0)
        self.assertIsNone(item.batch)  # READ-ONLY INVARIANT: no batch allocated!

        # 2. Verify Allergy Alert was flagged on the queue order
        self.assertTrue(dispense_order.has_allergy_warning)
        self.assertEqual(len(dispense_order.allergy_warning_details), 1)

        # 3. CRITICAL READ-ONLY INVARIANT CHECKS:
        # Batch stock must be COMPLETELY UNCHANGED
        self.batch_amox.refresh_from_db()
        self.assertEqual(self.batch_amox.available_quantity, initial_amox_stock)

        # Zero stock transactions created
        self.assertEqual(PharmacyStockTransaction.objects.count(), initial_tx_count)

        # Zero billing invoices created
        self.assertIsNone(dispense_order.billing_invoice)

    def test_clinical_handoff_api_endpoint(self):
        resp = self.client.post('/api/v1/pharmacy/prescriptions/handoff/', {
            'uhid': self.patient_no_allergies.uhid,
            'encounter_type': 'OPD',
            'doctor_name': 'Dr. Marcus Welby',
            'priority': 'URGENT',
            'diagnosis': 'Acute Bacterial Pharyngitis',
            'instructions': 'Complete 5-day course',
            'medications': [
                {
                    'medicationName': 'Amoxicillin 500mg Capsule',
                    'dosage': '500mg (1 Cap)',
                    'frequency': '1-0-1',
                    'durationDays': 5
                },
                {
                    'medicationName': 'Ibuprofen 400mg Tablet',
                    'dosage': '400mg (1 Tab)',
                    'frequency': '1-0-0 SOS',
                    'durationDays': 3
                }
            ]
        }, format='json')

        self.assertEqual(resp.status_code, 201)
        self.assertTrue(resp.data['success'])
        self.assertTrue(resp.data['read_only_verified'])
        self.assertFalse(resp.data['inventory_mutated'])
        self.assertFalse(resp.data['billing_mutated'])

        order_data = resp.data['dispense_order']
        self.assertEqual(order_data['status'], 'PENDING')
        self.assertEqual(order_data['priority'], 'URGENT')
        self.assertEqual(len(order_data['items']), 2)

        # Verify items have suggested_fefo_batch (read-only) but batch is None
        for itm in order_data['items']:
            self.assertIsNone(itm['batch'])
            self.assertEqual(itm['dispensed_quantity'], 0)
            self.assertIsNotNone(itm['suggested_fefo_batch'])

    def test_allergy_check_api_endpoint(self):
        resp = self.client.post('/api/v1/pharmacy/prescriptions/check-allergies/', {
            'uhid': self.patient_penicillin_allergic.uhid,
            'medications': [
                {'name': 'Amoxicillin 500mg Capsule'},
                {'name': 'Ibuprofen 400mg Tablet'}
            ]
        }, format='json')

        self.assertEqual(resp.status_code, 200)
        self.assertTrue(resp.data['has_allergy_conflict'])
        amox_result = next(m for m in resp.data['medications'] if 'Amoxicillin' in m['medicine_name'])
        self.assertTrue(amox_result['has_allergy_conflict'])
        self.assertEqual(amox_result['severity'], 'CRITICAL')
        self.assertIn('Penicillin', amox_result['matched_allergen'])

    def test_pharmacy_queue_claim_and_override_allergy(self):
        from apps.clinical.models import Prescription, PrescriptionItem
        from apps.pharmacy.services import PharmacyClinicalHandoffService

        rx = Prescription.objects.create(
            patient=self.patient_penicillin_allergic,
            prescription_number='RX-2026-CLAIM-001',
            status='ACTIVE'
        )
        PrescriptionItem.objects.create(
            prescription=rx,
            medication_name='Amoxicillin 500mg Capsule',
            dosage='500mg',
            frequency='1-0-1',
            duration_days=5
        )
        order = PharmacyClinicalHandoffService.create_dispense_order_from_prescription(rx)

        # Pharmacist logs in
        self.client.force_authenticate(user=self.pharmacist)

        # 1. Claim order
        claim_resp = self.client.post(f'/api/v1/pharmacy/dispense-queue/{order.id}/claim/')
        self.assertEqual(claim_resp.status_code, 200)
        self.assertEqual(claim_resp.data['status'], 'UNDER_REVIEW')

        # 2. Override allergy with mandatory justification
        override_resp = self.client.post(f'/api/v1/pharmacy/dispense-queue/{order.id}/override-allergy/', {
            'reason': 'Patient confirmed previous mild childhood rash only; physician consulted and advised proceeding with desensitization observation.'
        }, format='json')
        self.assertEqual(override_resp.status_code, 200)
        self.assertIn('rash only', override_resp.data['allergy_override_reason'])


from rest_framework.test import APITestCase

class PharmacyOPDPharmacistPhase4TestCase(APITestCase):
    def setUp(self):
        self.pharmacist = User.objects.create_user(
            username='pharmacist_opd',
            password='Password123!',
            role=RoleType.PHARMACIST,
            first_name='Arjun',
            last_name='Varma'
        )
        from apps.pharmacy.pay_first import open_test_shift
        open_test_shift(self.pharmacist)  # F55 / rule E: on a pharmacy-counter Billing shift
        self.witness = User.objects.create_user(
            username='pharmacist_witness',
            password='Password123!',
            role=RoleType.PHARMACIST,
            first_name='Pooja',
            last_name='Shah'
        )
        self.patient = Patient.objects.create(
            first_name='Anil',
            last_name='Kumar',
            uhid='UHID-202610-00101',
            date_of_birth=date(1985, 5, 20),
            gender='M',
            phone_number='9876543210'
        )
        self.supplier = PharmacySupplier.objects.create(
            supplier_code='SUP-001',
            name='Standard Pharma Ltd',
            phone='9876543210',
            drug_license_number='DL-2026-001'
        )
        self.pcm650 = PharmacyMedicine.objects.create(
            item_code='PCM650',
            name='Paracetamol 650 mg tablet',
            generic_name='Paracetamol',
            category=MedicineCategory.TABLET,
            unit_price=2.10,
            cost_price=1.50,
            schedule='OTC',
            requires_prescription=False
        )
        self.batch_pcm1 = PharmacyBatch.objects.create(
            batch_number='PCM2408A',
            medicine=self.pcm650,
            supplier=self.supplier,
            manufacturing_date=date(2024, 8, 1),
            expiry_date=date(2027, 3, 1), # earlier expiry
            initial_quantity=200,
            available_quantity=100,
            cost_price=1.50,
            received_by=self.pharmacist
        )
        self.batch_pcm2 = PharmacyBatch.objects.create(
            batch_number='PCM2411C',
            medicine=self.pcm650,
            supplier=self.supplier,
            manufacturing_date=date(2024, 11, 1),
            expiry_date=date(2027, 11, 1), # later expiry
            initial_quantity=500,
            available_quantity=400,
            cost_price=1.50,
            received_by=self.pharmacist
        )
        self.tramadol = PharmacyMedicine.objects.create(
            item_code='TRM50',
            name='Tramadol 50 mg capsule',
            generic_name='Tramadol',
            category=MedicineCategory.CAPSULE,
            unit_price=4.60,
            cost_price=3.00,
            schedule='H1',
            is_narcotic=True,
            requires_prescription=True
        )
        self.batch_trm = PharmacyBatch.objects.create(
            batch_number='TRM2407',
            medicine=self.tramadol,
            supplier=self.supplier,
            manufacturing_date=date(2024, 7, 1),
            expiry_date=date(2027, 2, 1),
            initial_quantity=100,
            available_quantity=80,
            cost_price=3.00,
            received_by=self.pharmacist
        )

    def test_opd_kpis_endpoint(self):
        self.client.force_authenticate(user=self.pharmacist)  # F27: pharmacy endpoints need a pharmacy login
        resp = self.client.get('/api/v1/pharmacy/opd/kpis/')
        self.assertEqual(resp.status_code, 200)
        self.assertIn('pending_verification', resp.data)
        self.assertIn('stat_count', resp.data)
        self.assertIn('otc_sales_today', resp.data)
        self.assertIn('otc_revenue_today', resp.data)
        self.assertIn('pending_returns', resp.data)
        self.assertIn('refund_requests_due', resp.data)
        self.assertIn('cd_entries_today', resp.data)

    def test_queue_sorting_stat_always_first(self):
        # Create routine, urgent, and STAT orders
        order_routine = PharmacyDispenseOrder.objects.create(
            order_number='PH-DISP-ROUTINE',
            patient=self.patient,
            priority='ROUTINE',
            encounter_type='OPD',
            status='PENDING'
        )
        order_urgent = PharmacyDispenseOrder.objects.create(
            order_number='PH-DISP-URGENT',
            patient=self.patient,
            priority='URGENT',
            encounter_type='OPD',
            status='PENDING'
        )
        order_stat = PharmacyDispenseOrder.objects.create(
            order_number='PH-DISP-STAT',
            patient=self.patient,
            priority='STAT',
            encounter_type='OPD',
            status='PENDING'
        )

        self.client.force_authenticate(user=self.pharmacist)
        resp = self.client.get('/api/v1/pharmacy/dispense-queue/?encounter_type=OPD')
        self.assertEqual(resp.status_code, 200)
        items = resp.data['results'] if 'results' in resp.data else resp.data
        order_numbers = [item['order_number'] for item in items]
        
        # STAT must appear before URGENT, and URGENT before ROUTINE
        stat_idx = order_numbers.index('PH-DISP-STAT')
        urgent_idx = order_numbers.index('PH-DISP-URGENT')
        routine_idx = order_numbers.index('PH-DISP-ROUTINE')
        self.assertLess(stat_idx, urgent_idx)
        self.assertLess(urgent_idx, routine_idx)

    def test_payment_recording_and_receipt_verification(self):
        self.client.force_authenticate(user=self.pharmacist)
        order = PharmacyDispenseOrder.objects.create(
            order_number='PH-DISP-PAY-001',
            patient=self.patient,
            total_amount=100.00,
            settlement_mode='PAY_AT_PHARMACY',
            payment_status='UNPAID',
            encounter_type='OPD',
            status='UNDER_REVIEW'
        )

        # Rule E: payment is recorded in Billing only; a typed amount or receipt number marks nothing PAID
        pay_resp = self.client.post(f'/api/v1/pharmacy/dispense-queue/{order.id}/record-payment/', {
            'method': 'UPI', 'amount_received': 100.00, 'reference': 'UPI-REF-9988'}, format='json')
        self.assertEqual(pay_resp.status_code, 410)
        rec_resp = self.client.post(f'/api/v1/pharmacy/dispense-queue/{order.id}/verify-receipt/', {'receipt_no': 'RCP-2610-0988'}, format='json')
        self.assertEqual(rec_resp.status_code, 410)
        order.refresh_from_db()
        self.assertEqual(order.payment_status, 'UNPAID')

    def _cd_dispense(self, order_number, prescription=None):
        """Dispenses 10 Tramadol (a register drug) through the OPD counter and returns its register entry."""
        order = PharmacyDispenseOrder.objects.create(
            order_number=order_number, patient=self.patient, prescription=prescription, total_amount=46.00,
            settlement_mode='PAY_AT_PHARMACY', payment_status='PAID', encounter_type='OPD', status='UNDER_REVIEW',
            doctor_name='Dr. Vikram Rao')
        PharmacyDispenseOrderItem.objects.create(dispense_order=order, medicine=self.tramadol, prescribed_quantity=10,
                                                 dispensed_quantity=0, unit_price=4.60, line_total=46.00)
        self.client.force_authenticate(user=self.pharmacist)
        resp = self.client.post(f'/api/v1/pharmacy/dispense-queue/{order.id}/dispense/', {
            'counseling': {'dosage': True, 'timing': True, 'side_effects': True, 'storage': True, 'language': 'English'},
            'cd_data': {'witness_id': str(self.witness.id), 'witness_password': 'Password123!', 'rx_sighted': True, 'photo_id': True},
            'settlement': {'settlement_mode': 'PAY_AT_PHARMACY', 'payment_method': 'CASH'},
        }, format='json')
        self.assertEqual(resp.status_code, 200, resp.content)
        return PharmacyControlledDrugRegister.objects.get(dispense_order=order)

    def _rx(self, number, licence):
        from apps.accounts.models import DoctorProfile
        from apps.clinical.models import Prescription
        doc_user = User.objects.create_user(username=f'doc_{number}', password='x', role=RoleType.DOCTOR, first_name='Vikram', last_name='Rao')
        doc = DoctorProfile.objects.create(user=doc_user, license_number=licence, department='General Medicine', qualification='MBBS')
        return Prescription.objects.create(patient=self.patient, doctor=doc, prescription_number=number)

    def test_cd_register_keeps_the_prescribing_doctors_own_registration_number(self):
        self.assertEqual(self._cd_dispense('PH-CDREG-1', self._rx('RX-CDREG-1', 'TNMC-77120')).doctor_license_number, 'TNMC-77120')

    def test_cd_register_never_invents_a_registration_number(self):
        # no prescription, or a doctor with no number on file: the register says nothing rather than a made-up number
        self.assertEqual(self._cd_dispense('PH-CDREG-2').doctor_license_number, '')
        self.assertEqual(self._cd_dispense('PH-CDREG-3', self._rx('RX-CDREG-3', '')).doctor_license_number, '')

    def test_atomic_dispense_order_fefo_and_cd_register(self):
        self.client.force_authenticate(user=self.pharmacist)

        # Create order with Tramadol (Narcotic/CD)
        order = PharmacyDispenseOrder.objects.create(
            order_number='PH-DISP-CD-001',
            patient=self.patient,
            total_amount=46.00,
            settlement_mode='PAY_AT_PHARMACY',
            payment_status='PAID',
            encounter_type='OPD',
            status='UNDER_REVIEW',
            doctor_name='Dr. Vikram Rao'
        )
        item = PharmacyDispenseOrderItem.objects.create(
            dispense_order=order,
            medicine=self.tramadol,
            prescribed_quantity=10,
            dispensed_quantity=0,
            unit_price=4.60,
            line_total=46.00
        )

        initial_batch_qty = self.batch_trm.available_quantity # 80

        # Execute dispense
        disp_resp = self.client.post(f'/api/v1/pharmacy/dispense-queue/{order.id}/dispense/', {
            'counseling': {'dosage': True, 'timing': True, 'side_effects': True, 'storage': True, 'language': 'English'},
            'cd_data': {'witness_id': str(self.witness.id), 'rx_sighted': True, 'photo_id': True, 'remarks': 'Severe lumbar strain, ID verified'}
        }, format='json')
        self.assertEqual(disp_resp.status_code, 400)  # witness named but did not sign with their password
        self.batch_trm.refresh_from_db()
        self.assertEqual(self.batch_trm.available_quantity, initial_batch_qty)

        disp_resp = self.client.post(f'/api/v1/pharmacy/dispense-queue/{order.id}/dispense/', {
            'counseling': {'dosage': True, 'timing': True, 'side_effects': True, 'storage': True, 'language': 'English'},
            'cd_data': {'witness_id': str(self.witness.id), 'witness_password': 'Password123!', 'rx_sighted': True, 'photo_id': True},
            'settlement': {'settlement_mode': 'PAY_AT_PHARMACY', 'payment_method': 'CASH'},
        }, format='json')

        self.assertEqual(disp_resp.status_code, 200, disp_resp.content)
        self.assertEqual(disp_resp.data['status'], 'DISPENSED')

        # Verify batch stock decremented
        self.batch_trm.refresh_from_db()
        self.assertEqual(self.batch_trm.available_quantity, initial_batch_qty - 10)

        # Verify stock transaction logged
        tx = PharmacyStockTransaction.objects.filter(reference_id=order.id, transaction_type='DISPENSE_OPD').first()
        self.assertIsNotNone(tx)
        self.assertEqual(tx.quantity_delta, -10)

        # Verify Controlled Drug Register entry created
        cd_entry = PharmacyControlledDrugRegister.objects.filter(dispense_order=order).first()
        self.assertIsNotNone(cd_entry)
        self.assertEqual(cd_entry.quantity_dispensed, 10)
        self.assertEqual(cd_entry.primary_pharmacist, self.pharmacist)
        self.assertEqual(cd_entry.witness_staff, self.witness)

    def test_otc_sale_execution(self):
        self.client.force_authenticate(user=self.pharmacist)
        init_pcm1_qty = self.batch_pcm1.available_quantity # 100

        # 1. Successful OTC sale of Paracetamol
        sale_resp = self.client.post('/api/v1/pharmacy/otc-sales/', {
            'customer_name': 'Ravi K',
            'customer_phone': '9900187420',
            'payment_mode': 'Cash',
            'items': [
                {'medicine_id': str(self.pcm650.id), 'quantity': 10, 'discount_percent': 0}
            ]
        }, format='json')

        self.assertEqual(sale_resp.status_code, 201)
        self.assertIn('sale_number', sale_resp.data)
        self.assertEqual(float(sale_resp.data['total_amount']), 21.00)

        # Verify FEFO batch decremented
        self.batch_pcm1.refresh_from_db()
        self.assertEqual(self.batch_pcm1.available_quantity, init_pcm1_qty - 10)

        # 2. Block Schedule H1 medicine without prescription
        fail_resp = self.client.post('/api/v1/pharmacy/otc-sales/', {
            'customer_name': 'Walk-in Customer',
            'payment_mode': 'Cash',
            'items': [
                {'medicine_id': str(self.tramadol.id), 'quantity': 5, 'prescription_verified': False}
            ]
        }, format='json')
        self.assertEqual(fail_resp.status_code, 400)
        self.assertIn('controlled drug', fail_resp.data['error'])

        # 3. F57: a controlled drug stays off the counter even when the client claims the prescription was checked
        claimed = self.client.post('/api/v1/pharmacy/otc-sales/', {
            'payment_mode': 'Cash', 'rx_number': 'RX-1234', 'prescriber_name': 'Dr Rao',
            'items': [{'medicine_id': str(self.tramadol.id), 'quantity': 5, 'prescription_verified': True}]
        }, format='json')
        self.assertEqual(claimed.status_code, 400)
        self.tramadol.refresh_from_db()

        # F33: returns are capped by what was sold, less earlier returns
        sale = PharmacyOTCSale.objects.get(id=sale_resp.data['id'])
        line = sale.items.first()
        ret = lambda q: self.client.post('/api/v1/pharmacy/returns/', {
            'otc_sale_id': str(sale.id), 'otc_item_id': str(line.id), 'quantity': q, 'reason': 'Return probe'}, format='json')
        self.assertEqual(ret(11).status_code, 400)
        self.assertEqual(ret(0).status_code, 400)
        self.assertEqual(ret(6).status_code, 201)
        self.assertEqual(ret(4).status_code, 201)  # 6 + 4 = all 10 sold
        over = ret(1)
        self.assertEqual(over.status_code, 400)
        self.assertIn('0 of', over.data['error'])

        # F47: a legacy order can only be settled against a real, paid Billing receipt for the same patient
        from apps.pharmacy.services import PharmacyBillingSettlementService
        legacy = PharmacyDispenseOrder.objects.create(order_number='PH-F47-1', patient=self.patient, total_amount=50, token_slip_number='TK-F47-1')
        with self.assertRaises(ValueError):
            PharmacyBillingSettlementService.clear_reception_payment('TK-F47-1', self.pharmacist, 'RCP-MADE-UP-1234')
        legacy.refresh_from_db()
        self.assertNotEqual(legacy.payment_status, 'PAID')

        # 4. F57: a prescription-only (not controlled) medicine needs the prescription number and prescriber
        self.pcm650.requires_prescription = True
        self.pcm650.save(update_fields=['requires_prescription'])
        flag_only = self.client.post('/api/v1/pharmacy/otc-sales/', {
            'payment_mode': 'Cash', 'items': [{'medicine_id': str(self.pcm650.id), 'quantity': 1, 'prescription_verified': True}]
        }, format='json')
        self.assertEqual(flag_only.status_code, 400)
        with_rx = self.client.post('/api/v1/pharmacy/otc-sales/', {
            'payment_mode': 'Cash', 'rx_number': 'RX-1234', 'prescriber_name': 'Dr Rao',
            'items': [{'medicine_id': str(self.pcm650.id), 'quantity': 1}]
        }, format='json')
        self.assertEqual(with_rx.status_code, 201)
        self.assertEqual(PharmacyOTCSale.objects.get(id=with_rx.data['id']).rx_number, 'RX-1234')

    def test_otc_discount_policy(self):
        """F59: pharmacist up to 5%; pharmacy admin up to 10%; hospital admin above that or below cost; reason; not self."""
        from apps.organization import access
        hadmin = User.objects.create_user(username='f59_hadmin', password='Password123!', role=RoleType.HOSPITAL_ADMIN)
        padmin = User.objects.create_user(username='f59_padmin', password='Password123!', role=RoleType.DEPARTMENT_ADMIN)
        access.assign(padmin, 'PHARMACY', hadmin, 'test')
        self.client.force_authenticate(user=self.pharmacist)
        sell = lambda pct, **extra: self.client.post('/api/v1/pharmacy/otc-sales/', {
            'payment_mode': 'Cash', 'items': [{'medicine_id': str(self.pcm650.id), 'quantity': 10, 'discount_percent': pct}], **extra}, format='json')
        self.assertEqual(sell(5).status_code, 400)  # no reason
        ok = sell(5, discount_reason='Senior citizen')
        self.assertEqual(ok.status_code, 201, ok.content)
        sale = PharmacyOTCSale.objects.get(id=ok.data['id'])
        self.assertEqual((sale.discount_tier, sale.discount_approved_by, sale.discount_total), ('PHARMACIST', None, Decimal('1.05')))
        self.assertEqual(sale.items.first().discount_percent, Decimal('5.00'))
        self.assertTrue(PharmacyGovernanceAuditLog.objects.filter(action='OTC discount', entity_reference=sale.sale_number).exists())

        self.assertEqual(sell(8, discount_reason='Staff family').status_code, 400)  # needs a pharmacy admin
        self.assertEqual(sell(8, discount_reason='Staff family', discount_approver_id=str(padmin.id), discount_approver_password='wrong').status_code, 400)
        self.assertEqual(sell(8, discount_reason='Staff family', discount_approver_id=str(self.pharmacist.id), discount_approver_password='Password123!').status_code, 400)
        r = sell(8, discount_reason='Staff family', discount_approver_id=str(padmin.id), discount_approver_password='Password123!')
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual(PharmacyOTCSale.objects.get(id=r.data['id']).discount_approved_by, padmin)

        self.assertEqual(sell(15, discount_reason='Charity case', discount_approver_id=str(padmin.id), discount_approver_password='Password123!').status_code, 400)
        r = sell(15, discount_reason='Charity case', discount_approver_id=str(hadmin.id), discount_approver_password='Password123!')
        self.assertEqual(r.status_code, 201, r.content)
        # 2.10 at 30% off is below the 1.50 cost: hospital admin only
        self.assertEqual(sell(30, discount_reason='Below cost probe', discount_approver_id=str(padmin.id), discount_approver_password='Password123!').status_code, 400)
        self.assertEqual(sell(101, discount_reason='Bad number').status_code, 400)

        # limits are settings; the pharmacist limit can't exceed the admin limit
        self.client.force_authenticate(user=hadmin)
        bad = self.client.post('/api/v1/pharmacy/admin/settings/', {'setting_key': 'otcDiscSelf', 'value': '20%'}, format='json')
        self.assertEqual(bad.status_code, 400)


    def test_return_and_refund_workflow(self):
        self.client.force_authenticate(user=self.pharmacist)

        # 1. A sale paid through Billing at the pharmacy counter
        order = PharmacyDispenseOrder.objects.create(
            order_number='PH-DISP-RET-001', patient=self.patient, total_amount=21.00, encounter_type='OPD', status='UNDER_REVIEW')
        item = PharmacyDispenseOrderItem.objects.create(
            dispense_order=order, medicine=self.pcm650, prescribed_quantity=10, unit_price=2.10, line_total=21.00)
        sold = self.client.post(f'/api/v1/pharmacy/dispense-queue/{order.id}/dispense/', {
            'settlement': {'settlement_mode': 'PAY_AT_PHARMACY', 'payment_method': 'CASH'}}, format='json')
        self.assertEqual(sold.status_code, 200, sold.content)

        # 2. Initiate return request
        ret_resp = self.client.post('/api/v1/pharmacy/returns/', {
            'dispense_order_id': str(order.id),
            'order_item_id': str(item.id),
            'quantity': 5,
            'reason': 'Patient no longer requires'
        }, format='json')
        self.assertEqual(ret_resp.status_code, 201)
        ret_id = ret_resp.data['id']
        self.assertEqual(ret_resp.data['status'], 'Requested')

        # 3. Inspect return
        insp_resp = self.client.post(f'/api/v1/pharmacy/returns/{ret_id}/inspect/', {
            'checks': {'sealed': True, 'batch_matches': True, 'expiry_ok': True, 'storage_ok': True},
            'disposition': 'restock'
        }, format='json')
        self.assertEqual(insp_resp.status_code, 200)
        self.assertEqual(insp_resp.data['status'], 'Inspected')
        self.assertEqual(insp_resp.data['disposition'], 'restock')

        # 4. Process refund & restock
        self.batch_pcm1.refresh_from_db()
        curr_batch_qty = self.batch_pcm1.available_quantity
        refund_resp = self.client.post(f'/api/v1/pharmacy/returns/{ret_id}/process-refund/')
        self.assertEqual(refund_resp.status_code, 200)
        self.assertEqual(refund_resp.data['status'], 'Refund requested')  # F32: Billing approves and pays it out
        from apps.billing.models import RefundRequest
        ref = RefundRequest.objects.get(refund_number=PharmacyReturn.objects.get(id=ret_id).billing_refund_number)
        self.assertEqual((ref.requested_amount, ref.status), (Decimal('10.50'), 'PENDING'))

        # Verify batch stock restored
        self.batch_pcm1.refresh_from_db()
        self.assertEqual(self.batch_pcm1.available_quantity, curr_batch_qty + 5)


from decimal import Decimal
from rest_framework.test import APITestCase
from apps.billing.models import Invoice, InvoiceItem, Payment, InvoiceCategory, InvoiceStatus
from apps.pharmacy.models import PharmacyCounterShift, ShiftType

class PharmacyBillingSettlementEnginesTestCase(APITestCase):
    """Rule E (pay first), F30 (no credit on a PIN), F31 (Billing counter shift), F32 (money through Billing)."""

    def setUp(self):
        from apps.billing.models import BillingCounter, CorporateAccount
        self.pharmacist = User.objects.create_user(username='pharm_settle_user', password='Password123!', role=RoleType.PHARMACIST,
                                                   first_name='Anjali', last_name='Deshmukh')
        self.counter = BillingCounter.objects.create(code='PHARM-T1', name='Pharmacy Cash Counter', station_location='PHARMACY')
        self.patient = Patient.objects.create(uhid='UHID-SETTLE-001', first_name='Amitabh', last_name='Bachchan',
                                              date_of_birth='1960-01-01', gender='MALE', phone_number='+919820011223')
        self.supplier = PharmacySupplier.objects.create(supplier_code='SUP-SETTLE-01', name='MedSupply Global', phone='+919800000000',
                                                        drug_license_number='DL-SETTLE-01')
        self.med = PharmacyMedicine.objects.create(item_code='MED-AZI-500', name='Azithromycin 500mg', generic_name='Azithromycin',
                                                   category=MedicineCategory.TABLET, unit_price=Decimal('15.00'), cost_price=Decimal('9.00'),
                                                   reorder_level=20, reorder_quantity=100)
        self.batch = PharmacyBatch.objects.create(medicine=self.med, supplier=self.supplier, batch_number='AZI-B26-001',
                                                  manufacturing_date=date.today() - timedelta(days=30), expiry_date=date.today() + timedelta(days=365),
                                                  initial_quantity=500, available_quantity=500, cost_price=Decimal('9.00'), mrp_price=Decimal('18.00'),
                                                  received_by=self.pharmacist)
        self.tpa = CorporateAccount.objects.create(code='TPA-T', name='Test TPA', account_type='TPA_INSURANCE', co_pay_percentage=Decimal('20.00'),
                                                   credit_limit=Decimal('100000.00'))
        self.corp = CorporateAccount.objects.create(code='CORP-T', name='Test Corp', account_type='CORPORATE', credit_limit=Decimal('1000.00'))
        self.client.force_authenticate(user=self.pharmacist)

    def _open_shift(self):
        r = self.client.post('/api/v1/pharmacy/billing/shift-drawer/', {'action': 'open', 'counter_code': 'PHARM-T1', 'opening_float': '2000'}, format='json')
        self.assertEqual(r.status_code, 200, r.content)

    def _order(self, num, qty=10, items=1):
        order = PharmacyDispenseOrder.objects.create(order_number=num, patient=self.patient, total_amount=Decimal('15.00') * qty * items,
                                                     payment_status=DispensePaymentStatus.UNPAID, encounter_type=EncounterType.OPD,
                                                     status=DispenseOrderStatus.UNDER_REVIEW, step=4)
        for _ in range(items):
            PharmacyDispenseOrderItem.objects.create(dispense_order=order, medicine=self.med, prescribed_quantity=qty,
                                                     unit_price=Decimal('15.00'), line_total=Decimal('15.00') * qty)
        return order

    def _dispense(self, order, settlement, items=None):
        body = {'settlement': settlement}
        if items is not None:
            body['selected_item_ids'] = [str(i.id) for i in items]
        return self.client.post(f'/api/v1/pharmacy/dispense-queue/{order.id}/dispense/', body, format='json')

    def test_pay_at_pharmacy_goes_through_billing_on_the_pharmacy_shift(self):
        order = self._order('PH-E1-01')  # 150.00
        self.assertEqual(self._dispense(order, {'settlement_mode': 'PAY_AT_PHARMACY'}).status_code, 409)  # no shift
        self._open_shift()
        self.assertEqual(self._dispense(order, {'settlement_mode': 'PAY_AT_PHARMACY', 'payment_method': 'UPI'}).status_code, 400)  # no ref
        self.assertEqual(self._dispense(order, {'settlement_mode': 'PAY_AT_PHARMACY', 'tenders': [{'tender_mode': 'CASH', 'amount': 100}]}).status_code, 400)
        self.batch.refresh_from_db()
        self.assertEqual(self.batch.available_quantity, 500)  # refused attempts moved nothing

        r = self._dispense(order, {'settlement_mode': 'PAY_AT_PHARMACY', 'payment_method': 'CASH'})
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual((r.data['status'], r.data['payment_status']), ('DISPENSED', 'PAID'))
        inv = Invoice.objects.get(id=r.data['billing_invoice'])
        self.assertEqual((inv.status, inv.total, inv.paid), (InvoiceStatus.PAID, Decimal('150.00'), Decimal('150.00')))
        pay = Payment.objects.get(invoice=inv)
        self.assertEqual((pay.amount, pay.shift.counter.code), (Decimal('150.00'), 'PHARM-T1'))
        self.batch.refresh_from_db()
        self.assertEqual(self.batch.available_quantity, 490)

    def test_pay_at_reception_bills_first_and_hands_over_only_when_paid(self):
        self._open_shift()
        order = self._order('PH-E2-01', items=2)  # two lines of 150
        first, second = list(order.items.all())
        r = self._dispense(order, {'settlement_mode': 'PAY_AT_RECEPTION'}, items=[first])
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual((r.data['payment_status'], r.data['receipt_data']['type']), ('UNPAID', 'RECEPTION_TOKEN_SLIP'))
        self.batch.refresh_from_db()
        self.assertEqual(self.batch.available_quantity, 500)  # nothing handed over yet
        from apps.billing.models import BillableChargeItem
        charge = BillableChargeItem.objects.get(department='PHARMACY', source_reference_id=str(order.id))
        self.assertEqual((charge.status, charge.total_amount), ('PENDING', Decimal('150.00')))  # only the chosen medicine
        self.assertEqual(self._dispense(order, {'settlement_mode': 'PAY_AT_RECEPTION'}, items=[first]).status_code, 400)  # still unpaid
        self.assertEqual(self.client.post(f'/api/v1/pharmacy/dispense-queue/{order.id}/verify-receipt/', {'receipt_no': 'ANY'}, format='json').status_code, 410)

        cashier = User.objects.create_user(username='central_cashier', password='Password123!', role=RoleType.CASHIER)
        from apps.billing.services import CounterShiftControlService
        from apps.billing.models import BillingCounter
        BillingCounter.objects.get_or_create(code='CNT-CENTRAL', defaults={'name': 'CNT-CENTRAL'})   # Task 4: counters are set up by the Billing Admin
        CounterShiftControlService.open_shift(cashier, 'CNT-CENTRAL', Decimal('5000.00'))
        self.client.force_authenticate(user=cashier)
        bill = self.client.post('/api/v1/billing/cashier/bill-and-collect/', {
            'patient': str(self.patient.id), 'charge_ids': [str(charge.id)], 'split_payments': [{'tender_mode': 'CASH', 'amount': 150}]}, format='json')
        self.assertEqual(bill.status_code, 201, bill.content)

        self.client.force_authenticate(user=self.pharmacist)
        r = self._dispense(order, {'settlement_mode': 'PAY_AT_RECEPTION'})
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual((r.data['status'], r.data['payment_status']), ('PARTIALLY_DISPENSED', 'PAID'))
        first.refresh_from_db(); second.refresh_from_db()
        self.assertTrue(first.is_dispensed and not second.is_dispensed)  # the paid medicine only
        self.batch.refresh_from_db()
        self.assertEqual(self.batch.available_quantity, 490)

        # Later visit: the rest is bought at the counter, on its own charge
        r = self._dispense(order, {'settlement_mode': 'PAY_AT_PHARMACY'}, items=[second])
        self.assertEqual((r.status_code, r.data['status']), (200, 'DISPENSED'))
        self.assertEqual(BillableChargeItem.objects.filter(department='PHARMACY', source_reference_id=str(order.id)).count(), 2)

    def test_insurance_needs_approved_tpa_preauth_and_copay_first(self):
        self._open_shift()
        order = self._order('PH-E3-01')  # 150.00, co-pay 20% = 30
        base = {'settlement_mode': 'INSURANCE', 'account_id': 'TPA-T', 'preauth_code': 'AUTH-998'}
        self.assertEqual(self._dispense(order, {**base, 'account_id': 'NOPE'}).status_code, 400)
        self.assertEqual(self._dispense(order, {**base, 'preauth_code': ''}).status_code, 400)
        self.assertEqual(self._dispense(order, base).status_code, 400)  # co-pay not paid
        r = self._dispense(order, {**base, 'tenders': [{'tender_mode': 'CARD', 'amount': 30, 'reference': 'EDC-4411'}]})
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(r.data['payment_status'], 'INSURANCE_PENDING')
        self.assertEqual((float(r.data['payer_covered_amount']), float(r.data['co_pay_amount'])), (120.0, 30.0))
        inv = Invoice.objects.get(id=r.data['billing_invoice'])
        self.assertEqual((inv.status, inv.paid, inv.balance), (InvoiceStatus.INSURANCE_PENDING, Decimal('30.00'), Decimal('120.00')))
        from apps.billing.models import TPAClaimRecord  # F18: the insurer's share is a filed claim
        claim = TPAClaimRecord.objects.get(claim_number=inv.tpa_claim_reference)
        self.assertEqual((claim.claim_status, claim.pre_auth_amount, claim.gop_letter_number, claim.source), ('CLAIM_FILED', Decimal('120.00'), 'AUTH-998', 'PHARMACY'))
        self.tpa.refresh_from_db()
        self.assertEqual(self.tpa.utilized_credit, Decimal('120.00'))

    def test_corporate_needs_active_account_within_limit(self):
        self._open_shift()  # the pharmacist hands over only while on shift (F55)
        order = self._order('PH-E4-01')  # 150.00
        base = {'settlement_mode': 'CORPORATE', 'account_id': 'CORP-T', 'employee_id': 'EMP-7712'}
        self.assertEqual(self._dispense(order, {**base, 'employee_id': ''}).status_code, 400)
        self.corp.valid_until = date.today() - timedelta(days=1)
        self.corp.save()
        self.assertEqual(self._dispense(order, base).status_code, 400)  # contract expired
        self.corp.valid_until = None
        self.corp.utilized_credit = Decimal('900.00')
        self.corp.save()
        self.assertEqual(self._dispense(order, base).status_code, 400)  # over the credit limit
        self.corp.utilized_credit = Decimal('0.00')
        self.corp.save()
        r = self._dispense(order, base)
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(r.data['payment_status'], 'CORPORATE_PENDING')
        inv = Invoice.objects.get(id=r.data['billing_invoice'])
        self.assertEqual((inv.status, inv.balance), (InvoiceStatus.CORPORATE_PENDING, Decimal('150.00')))

    def test_credit_on_a_pin_and_paid_on_a_click_are_gone(self):
        self._open_shift()
        order = self._order('PH-E5-01')
        r = self._dispense(order, {'settlement_mode': 'CREDIT', 'credit_data': {'authorizer_pin': '4412'}})
        self.assertEqual(r.status_code, 400)
        self.assertIn('F30', r.data['error'])
        for path in ('record-payment', 'verify-receipt', 'verify-payer'):
            self.assertEqual(self.client.post(f'/api/v1/pharmacy/dispense-queue/{order.id}/{path}/', {'amount_received': 150}, format='json').status_code, 410)
        order.refresh_from_db()
        self.assertEqual(order.payment_status, 'UNPAID')
        self.assertEqual(self.client.get('/api/v1/pharmacy/billing/credit-accounts/').data, [])

    def test_engine_6_ipd_running_bill_and_mar_handoff(self):
        self._open_shift()
        order = self._order('PH-SETTLE-E6-01')
        resp = self._dispense(order, {'settlement_mode': 'IPD_RUNNING_BILL'})
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.data['ipd_data']['mar_status'], 'READY_TO_ADMINISTER')
        inv = Invoice.objects.filter(patient=self.patient, category=InvoiceCategory.IPD).last()
        self.assertEqual(inv.total, Decimal('150.00'))

    def test_directories_list_real_accounts_and_drawer_is_a_billing_shift(self):
        tpa = self.client.get('/api/v1/pharmacy/billing/tpa-directory/').data
        corp = self.client.get('/api/v1/pharmacy/billing/corporate-directory/').data
        self.assertEqual(([t['code'] for t in tpa], [c['code'] for c in corp]), (['TPA-T'], ['CORP-T']))
        self.assertEqual(self.client.post('/api/v1/pharmacy/billing/shift-drawer/', {'action': 'open', 'counter_code': 'PHARM-T1'}, format='json').status_code, 400)  # float
        self._open_shift()
        drawer = self.client.get('/api/v1/pharmacy/billing/shift-drawer/').data
        self.assertIn('PHARM-T1', [c['code'] for c in drawer['pharmacy_counters']])
        self.assertEqual(self.client.post('/api/v1/pharmacy/billing/shift-drawer/', {'action': 'close'}, format='json').status_code, 400)  # no count
        r = self.client.post('/api/v1/pharmacy/billing/shift-drawer/', {'action': 'close', 'physical_cash_count': '1900', 'notes': 'Short 100, under review'}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        from apps.billing.models import CounterShift
        sh = CounterShift.objects.get(cashier=self.pharmacist)
        self.assertIn(sh.status, ('PENDING_APPROVAL', 'UNDER_INVESTIGATION'))  # Billing supervisor signs it off
        self.assertEqual(sh.cash_variance, Decimal('-100.00'))
        # a pharmacist can't open an ordinary Billing counter
        from apps.billing.services import CounterShiftControlService
        with self.assertRaises(PermissionError):
            CounterShiftControlService.open_shift(self.pharmacist, 'COUNTER-01', Decimal('100'))


class PharmacyIPDWorkflowsTestCase(APITestCase):
    """
    Phase 6: Inpatient Ward Supply, MAR Sync & 6-Step Right Panel Wizard Integration Tests
    """
    def setUp(self):
        self.supplier = PharmacySupplier.objects.create(
            name="Apex IPD Pharmaceuticals",
            supplier_code="APEX-IPD",
            contact_person="Ramesh Gupta",
            email="ramesh@apexipd.com",
            phone="9876543210"
        )
        self.patient = Patient.objects.create(
            uhid="UHID-IPD-001",
            first_name="Fatima",
            last_name="Zahra",
            date_of_birth="1968-04-12",
            gender="FEMALE",
            phone_number="9876543210",
            allergies=["Penicillin"]
        )
        self.doctor_user = User.objects.create_user(
            username='dr_morgan',
            email='morgan@northhospital.com',
            password='Password123!',
            first_name='Elena',
            last_name='Morgan',
            role=RoleType.DOCTOR
        )
        self.pharmacist = User.objects.create_user(
            username='sneha_nair',
            email='sneha.nair@northhospital.com',
            password='Password123!',
            first_name='Sneha',
            last_name='Nair',
            role=RoleType.PHARMACIST
        )
        self.admission = InpatientAdmission.objects.create(
            admission_number="ADM-2609-0091",
            patient=self.patient,
            ward_name="ICU",
            status="ADMITTED"
        )
        # Normal Med
        self.med_meropenem = PharmacyMedicine.objects.create(
            item_code="MER",
            name="Meropenem 1 g vial",
            category=MedicineCategory.INJECTION,
            unit_price=Decimal("540.00"),
            is_narcotic=False
        )
        self.batch_mer = PharmacyBatch.objects.create(
            medicine=self.med_meropenem,
            supplier=self.supplier,
            batch_number="MER2410",
            manufacturing_date=date(2024, 10, 1),
            expiry_date=date(2027, 8, 1),
            initial_quantity=50,
            available_quantity=30,
            cost_price=Decimal("400.00"),
            mrp_price=Decimal("540.00"),
            received_by=self.pharmacist
        )
        # Controlled Drug (Morphine)
        self.med_morphine = PharmacyMedicine.objects.create(
            item_code="MOR",
            name="Morphine 10 mg/ml ampoule",
            category=MedicineCategory.INJECTION,
            unit_price=Decimal("38.00"),
            is_narcotic=True
        )
        self.batch_mor = PharmacyBatch.objects.create(
            medicine=self.med_morphine,
            supplier=self.supplier,
            batch_number="MOR2408",
            manufacturing_date=date(2024, 8, 1),
            expiry_date=date(2027, 4, 1),
            initial_quantity=60,
            available_quantity=50,
            cost_price=Decimal("25.00"),
            mrp_price=Decimal("38.00"),
            received_by=self.pharmacist
        )

    def _create_ipd_order(self, order_num, med, qty=6, prio='ROUTINE', is_stat=False):
        order = PharmacyDispenseOrder.objects.create(
            order_number=order_num,
            patient=self.patient,
            admission=self.admission,
            encounter_type=EncounterType.IPD,
            ward_name="ICU",
            bed_number="Bed 3",
            doctor_name="Dr. Elena Morgan",
            nurse_name="Rina Thomas",
            priority=prio,
            is_emergency=is_stat,
            settlement_mode=SettlementMode.IPD_RUNNING_BILL,
            total_amount=med.unit_price * qty
        )
        PharmacyDispenseOrderItem.objects.create(
            dispense_order=order,
            medicine=med,
            prescribed_quantity=qty,
            unit_price=med.unit_price,
            line_total=med.unit_price * qty,
            dosage_instruction="1 g IV 8-hourly"
        )
        return order

    def test_ipd_kpis_and_queue_filtering(self):
        self.client.force_authenticate(user=self.pharmacist)

        self._create_ipd_order("WR-TEST-01", self.med_meropenem, qty=4, prio='ROUTINE')
        self._create_ipd_order("WR-TEST-02", self.med_meropenem, qty=2, prio='STAT', is_stat=True)

        # 1. KPIs endpoint
        kpi_resp = self.client.get('/api/v1/pharmacy/ipd/kpis/')
        self.assertEqual(kpi_resp.status_code, 200)
        self.assertGreaterEqual(kpi_resp.data['open_requests'], 1)
        self.assertGreaterEqual(kpi_resp.data['emergency_requests'], 1)

        # 2. Queue Requests Tab
        q_resp = self.client.get('/api/v1/pharmacy/ipd/queue/?tab=requests')
        self.assertEqual(q_resp.status_code, 200)
        req_numbers = [r['order_number'] for r in q_resp.data]
        self.assertIn("WR-TEST-01", req_numbers)

        # 3. Emergency Tab
        em_resp = self.client.get('/api/v1/pharmacy/ipd/queue/?tab=emergency')
        self.assertEqual(em_resp.status_code, 200)
        em_numbers = [r['order_number'] for r in em_resp.data]
        self.assertIn("WR-TEST-02", em_numbers)

        # 4. Ward filter
        ward_resp = self.client.get('/api/v1/pharmacy/ipd/queue/?tab=requests&ward=ICU')
        self.assertEqual(ward_resp.status_code, 200)
        self.assertTrue(all(r['ward'] == 'ICU' for r in ward_resp.data))

    def test_ipd_standard_issue_to_ward(self):
        self.client.force_authenticate(user=self.pharmacist)
        order = self._create_ipd_order("WR-ISSUE-01", self.med_meropenem, qty=6)

        initial_batch_qty = self.batch_mer.available_quantity # 30

        resp = self.client.post(f'/api/v1/pharmacy/ipd/issue/{order.id}/', {
            'received_by': 'Rina Thomas'
        }, format='json')

        self.assertEqual(resp.status_code, 200)
        self.assertTrue(resp.data['success'])

        # Verify Order Updated
        order.refresh_from_db()
        self.assertEqual(order.status, DispenseOrderStatus.DISPENSED)
        self.assertEqual(order.step, 6)
        self.assertEqual(order.received_by_nurse, 'Rina Thomas')
        self.assertEqual(order.settlement_mode, SettlementMode.IPD_RUNNING_BILL)

        # Verify FEFO Batch Decrement
        self.batch_mer.refresh_from_db()
        self.assertEqual(self.batch_mer.available_quantity, initial_batch_qty - 6)

        # Verify Stock Transaction
        tx = PharmacyStockTransaction.objects.filter(reference_id=order.id).first()
        self.assertIsNotNone(tx)
        self.assertEqual(tx.quantity_delta, -6)
        self.assertEqual(tx.reference_type, 'IPD_WARD_ISSUE')

        # F35: charged to the admission running bill (once), not a separate invoice marked paid
        from apps.billing.models import IPDRunningLedger
        lines = IPDRunningLedger.objects.filter(admission=self.admission, item_type='PHARMACY_ISSUE')
        self.assertEqual(lines.count(), 1)
        self.assertEqual(lines.first().amount, Decimal("3240.00"))  # 6 * 540
        self.assertFalse(Invoice.objects.filter(patient=self.patient, category=InvoiceCategory.PHARMACY).exists())

        # Verify MAR Synchronized
        mar = MedicationAdministration.objects.filter(admission=self.admission).first()
        self.assertIsNotNone(mar)
        self.assertIn("ISSUED_TO_WARD", mar.remarks)

    def test_ipd_controlled_drug_issue_dual_sign(self):
        self.client.force_authenticate(user=self.pharmacist)
        order = self._create_ipd_order("WR-CD-01", self.med_morphine, qty=4)

        resp = self.client.post(f'/api/v1/pharmacy/ipd/issue/{order.id}/', {
            'received_by': 'Rina Thomas',
            'cd_remarks': 'Schedule X post-op severe pain analgesia'
        }, format='json')

        self.assertEqual(resp.status_code, 200)

        # Verify Statutory CD Register entry created
        cd_entry = PharmacyControlledDrugRegister.objects.filter(dispense_order=order).first()
        self.assertIsNotNone(cd_entry)
        self.assertEqual(cd_entry.quantity_dispensed, 4)
        self.assertEqual(cd_entry.medicine, self.med_morphine)
        self.assertEqual(cd_entry.primary_pharmacist, self.pharmacist)
        self.assertIn("Rina Thomas", cd_entry.witness_role)

    def test_ipd_cd_register_never_invents_a_registration_number(self):
        self.client.force_authenticate(user=self.pharmacist)
        order = self._create_ipd_order("WR-CD-REG", self.med_morphine, qty=4)
        resp = self.client.post(f'/api/v1/pharmacy/ipd/issue/{order.id}/', {'received_by': 'Ward nurse'}, format='json')
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(PharmacyControlledDrugRegister.objects.get(dispense_order=order).doctor_license_number, '')

    def test_ipd_queue_shows_blank_not_made_up_people_and_places(self):
        from apps.pharmacy.ipd_services import PharmacyIPDOperationsService
        from apps.pharmacy.services import PharmacyIPDService
        order = PharmacyDispenseOrder.objects.create(
            order_number='WR-BLANK-01', patient=self.patient, encounter_type=EncounterType.IPD,
            settlement_mode=SettlementMode.IPD_RUNNING_BILL, total_amount=self.med_meropenem.unit_price)
        PharmacyDispenseOrderItem.objects.create(dispense_order=order, medicine=self.med_meropenem, prescribed_quantity=1,
                                                 unit_price=self.med_meropenem.unit_price, line_total=self.med_meropenem.unit_price)
        for queue in (PharmacyIPDOperationsService.get_ipd_queue(tab='requests'), PharmacyIPDService.get_ipd_queue(tab='requests')):
            row = next(r for r in queue if r['order_number'] == 'WR-BLANK-01')
            self.assertEqual((row['doctor_name'], row['nurse_name'], row['ward'], row['bed'], row['admission_number']),
                             ('', '', '', '', ''))

    def test_ipd_emergency_stat_release(self):
        self.client.force_authenticate(user=self.pharmacist)
        order = self._create_ipd_order("WR-EMERG-01", self.med_meropenem, qty=2, prio='STAT', is_stat=True)

        resp = self.client.post(f'/api/v1/pharmacy/ipd/emergency-release/{order.id}/', {
            'reason': 'Arrhythmia and severe sepsis shock in ICU Bed 3',
            'received_by': 'Rina Thomas'
        }, format='json')

        self.assertEqual(resp.status_code, 200)
        order.refresh_from_db()
        self.assertTrue(order.is_emergency)
        self.assertIn("Arrhythmia", order.emergency_reason)
        self.assertEqual(order.status, DispenseOrderStatus.DISPENSED)

    def test_ipd_query_and_cancel_workflows(self):
        self.client.force_authenticate(user=self.pharmacist)
        order = self._create_ipd_order("WR-QUERY-01", self.med_meropenem, qty=2)

        # Query prescriber
        q_resp = self.client.post(f'/api/v1/pharmacy/ipd/query-prescriber/{order.id}/', {
            'reason': 'Possible interaction with current ICU nephrotoxic regimen'
        }, format='json')
        self.assertEqual(q_resp.status_code, 200)
        order.refresh_from_db()
        self.assertIn("Query sent to", order.hold_reason)

        # Cancel request
        c_resp = self.client.post(f'/api/v1/pharmacy/ipd/cancel/{order.id}/', {
            'reason': 'Patient transferred to OT; prescription superseded'
        }, format='json')
        self.assertEqual(c_resp.status_code, 200)
        order.refresh_from_db()
        self.assertTrue(order.is_cancelled)
        self.assertEqual(order.status, DispenseOrderStatus.CANCELLED)

    def test_ipd_ward_returns_and_restock(self):
        self.client.force_authenticate(user=self.pharmacist)

        ret = PharmacyReturn.objects.create(
            return_number="RW-TEST-01",
            patient=self.patient,
            admission=self.admission,
            ward_name="ICU",
            bed_number="Bed 3",
            nurse_name="Rina Thomas",
            item_type="Unused",
            return_type=ReturnType.WARD_IPD,
            status="Requested",
            total_refund_amount=Decimal("1080.00"),
            reason="Unopened ampoules unused during ICU stay"
        )
        PharmacyReturnItem.objects.create(
            pharmacy_return=ret,
            medicine=self.med_meropenem,
            batch=self.batch_mer,
            quantity_returned=2,
            refund_unit_price=Decimal("540.00"),
            line_refund_total=Decimal("1080.00"),
            action=ReturnAction.RESTOCK
        )

        initial_stock = self.batch_mer.available_quantity

        # Process return: complete with restock
        resp = self.client.post(f'/api/v1/pharmacy/ipd/returns/{ret.id}/process/', {
            'action': 'complete',
            'disposition': 'restock'
        }, format='json')

        self.assertEqual(resp.status_code, 200)
        ret.refresh_from_db()
        self.assertEqual(ret.status, 'Credited')

        self.batch_mer.refresh_from_db()
        self.assertEqual(self.batch_mer.available_quantity, initial_stock + 2)

        # The routed endpoint (IPDWardReturnClassificationView -> PharmacyIPDOperationsService) records the restock as
        # a RETURN_RESTOCK movement referenced to this ward return.
        tx = PharmacyStockTransaction.objects.filter(
            reference_type='WARD_RETURN', reference_id=ret.id, transaction_type=StockTransactionType.RETURN_RESTOCK
        ).first()
        self.assertIsNotNone(tx)
        self.assertEqual(tx.quantity_delta, 2)


class PharmacyControlledDrugWorkflowsTestCase(APITestCase):
    """
    Phase 7: Controlled Drug & Narcotic System Integration Tests.
    Validates dual-credential witness authorization, statutory non-gapped register logging,
    vault physical count reconciliation, and inspection report generation.
    """

    def setUp(self):
        self.pharmacist = User.objects.create_user(
            username='arjun_rx',
            password='Password123!',
            first_name='Arjun',
            last_name='Varma',
            role=RoleType.PHARMACIST
        )
        self.second_pharmacist = User.objects.create_user(
            username='sneha_rx',
            password='Password123!',
            first_name='Sneha',
            last_name='Nair',
            role=RoleType.PHARMACIST
        )
        self.nurse_witness = User.objects.create_user(
            username='nurse_priya',
            password='Password123!',
            first_name='Priya',
            last_name='Sharma',
            role=RoleType.NURSE
        )
        self.supplier = PharmacySupplier.objects.create(
            supplier_code='SUP-TEST-NARCOTIC',
            name='Government Opium & Alkaloid Works',
            phone='+911122334455'
        )
        self.patient = Patient.objects.create(
            uhid='UHID-202610-00101',
            first_name='Kishore',
            last_name='Kumar',
            gender='MALE',
            phone_number='+919811223344',
            date_of_birth='1970-05-12'
        )

        # Schedule X Narcotic Medicine & Vault Batch
        self.med_morphine = PharmacyMedicine.objects.create(
            item_code='MED-MOR-TEST',
            name='Morphine Sulfate 10mg/mL Ampoule',
            generic_name='Morphine Sulfate',
            category=MedicineCategory.INJECTION,
            unit_price=Decimal('35.00'),
            cost_price=Decimal('15.00'),
            reorder_level=10,
            is_narcotic=True,
            schedule='Schedule X'
        )
        self.batch_morphine = PharmacyBatch.objects.create(
            medicine=self.med_morphine,
            supplier=self.supplier,
            batch_number='MOR-TEST-V01',
            manufacturing_date=date.today() - timedelta(days=60),
            expiry_date=date.today() + timedelta(days=600),
            initial_quantity=40,
            available_quantity=30,
            cost_price=Decimal('15.00'),
            mrp_price=Decimal('35.00'),
            storage_location='Vault Safe A (Dual Key Locked)',
            received_by=self.pharmacist
        )

        # Schedule H1 Medicine & Bio-Secure Batch
        self.med_midazolam = PharmacyMedicine.objects.create(
            item_code='MED-MID-TEST',
            name='Midazolam 5mg/mL Injection',
            generic_name='Midazolam',
            category=MedicineCategory.INJECTION,
            unit_price=Decimal('45.00'),
            cost_price=Decimal('20.00'),
            reorder_level=15,
            is_narcotic=False,
            schedule='Schedule H1'
        )
        self.batch_midazolam = PharmacyBatch.objects.create(
            medicine=self.med_midazolam,
            supplier=self.supplier,
            batch_number='MID-TEST-B01',
            manufacturing_date=date.today() - timedelta(days=45),
            expiry_date=date.today() + timedelta(days=500),
            initial_quantity=50,
            available_quantity=45,
            cost_price=Decimal('20.00'),
            mrp_price=Decimal('45.00'),
            storage_location='Vault Safe B (Bio-Secure Shelf)',
            received_by=self.pharmacist
        )

    def test_vault_inventory_and_kpis(self):
        """Validates that vault inventory lists Schedule X and H1 drugs with batches and KPIs."""
        self.client.force_authenticate(user=self.pharmacist)

        resp = self.client.get('/api/v1/pharmacy/controlled-drug/vault-inventory/')
        self.assertEqual(resp.status_code, 200)
        items = resp.data
        item_codes = [it['item_code'] for it in items]
        self.assertIn('MED-MOR-TEST', item_codes)
        self.assertIn('MED-MID-TEST', item_codes)

        mor = next(it for it in items if it['item_code'] == 'MED-MOR-TEST')
        self.assertEqual(mor['schedule'], 'Schedule X')
        self.assertEqual(mor['total_stock'], 30)
        self.assertIn('Vault Safe A', mor['vault_safe'])

        # Check Summary Metrics
        sum_resp = self.client.get('/api/v1/pharmacy/controlled-drug/summary/')
        self.assertEqual(sum_resp.status_code, 200)
        self.assertGreaterEqual(sum_resp.data['cd_items_tracked'], 2)
        self.assertGreaterEqual(sum_resp.data['total_vault_stock'], 75)
        self.assertEqual(sum_resp.data['dual_sign_compliance'], 100.0)

    def test_eligible_witnesses_excludes_primary_pharmacist(self):
        """Ensures dispensing pharmacist is excluded from the eligible witness list."""
        self.client.force_authenticate(user=self.pharmacist)

        resp = self.client.get('/api/v1/pharmacy/controlled-drug/eligible-witnesses/')
        self.assertEqual(resp.status_code, 200)
        witness_ids = [w['id'] for w in resp.data]
        self.assertNotIn(str(self.pharmacist.id), witness_ids)
        self.assertIn(str(self.nurse_witness.id), witness_ids)
        self.assertIn(str(self.second_pharmacist.id), witness_ids)

    def test_witness_verification_self_witness_rejected(self):
        """Validates statutory invariant: dispensing pharmacist cannot witness their own dispense."""
        self.client.force_authenticate(user=self.pharmacist)

        resp = self.client.post('/api/v1/pharmacy/controlled-drug/verify-witness/', {
            'witness_id': str(self.pharmacist.id),
            'pin': '4412'
        }, format='json')
        self.assertEqual(resp.status_code, 400)
        self.assertIn("cannot countersign as secondary witness", resp.data['error'])

    def test_witness_verification_valid_pin(self):
        """Validates successful witness verification with secondary staff PIN."""
        self.client.force_authenticate(user=self.pharmacist)

        resp = self.client.post('/api/v1/pharmacy/controlled-drug/verify-witness/', {
            'witness_id': str(self.nurse_witness.id),
            'pin': '4412'
        }, format='json')
        self.assertEqual(resp.status_code, 400)  # F29: shared PINs no longer accepted
        resp = self.client.post('/api/v1/pharmacy/controlled-drug/verify-witness/', {
            'witness_id': str(self.nurse_witness.id),
            'pin': 'Password123!'  # the witness's own password
        }, format='json')
        self.assertEqual(resp.status_code, 200)
        self.assertTrue(resp.data['valid'])
        self.assertEqual(resp.data['witness_name'], 'Priya Sharma')

    def test_dual_signed_dispense_atomic_execution(self):
        """Tests that a valid dual-signed dispense decrements stock and logs in register."""
        self.client.force_authenticate(user=self.pharmacist)
        initial_stock = self.batch_morphine.available_quantity # 30

        resp = self.client.post('/api/v1/pharmacy/controlled-drug/dispense/', {
            'medicine_id': str(self.med_morphine.id),
            'batch_id': str(self.batch_morphine.id),
            'quantity': 2,
            'patient_id': str(self.patient.id),
            'prescribing_doctor_name': 'Dr. Kevin Vance',
            'doctor_license_number': 'MCI-ANES-44120',
            'rx_number': 'RX-TEST-009',
            'witness_id': str(self.nurse_witness.id),
            'witness_pin': 'Password123!',  # F29: the witness's own password
            'remarks': 'Post-op analgesia protocol dual verified'
        }, format='json')

        self.assertEqual(resp.status_code, 201)
        self.assertIn('CDR-', resp.data['entry_number'])
        self.assertEqual(resp.data['quantity_dispensed'], 2)
        self.assertEqual(resp.data['balance_stock_after'], initial_stock - 2)

        # Verify Batch stock decremented
        self.batch_morphine.refresh_from_db()
        self.assertEqual(self.batch_morphine.available_quantity, initial_stock - 2)

        # Verify StockTransaction logged
        tx = PharmacyStockTransaction.objects.filter(
            medicine=self.med_morphine,
            reference_type='CONTROLLED_VAULT_DISPENSE'
        ).first()
        self.assertIsNotNone(tx)
        self.assertEqual(tx.quantity_delta, -2)

        # Verify Statutory Register Row
        reg = PharmacyControlledDrugRegister.objects.filter(entry_number=resp.data['entry_number']).first()
        self.assertIsNotNone(reg)
        self.assertEqual(reg.primary_pharmacist, self.pharmacist)
        self.assertEqual(reg.witness_staff, self.nurse_witness)
        self.assertEqual(reg.doctor_license_number, 'MCI-ANES-44120')
        self.assertEqual(reg.rx_number, 'RX-TEST-009')

    def test_dispense_without_witness_rejected(self):
        """Verifies that controlled drug dispense fails without witness verification."""
        self.client.force_authenticate(user=self.pharmacist)
        initial_stock = self.batch_morphine.available_quantity

        resp = self.client.post('/api/v1/pharmacy/controlled-drug/dispense/', {
            'medicine_id': str(self.med_morphine.id),
            'batch_id': str(self.batch_morphine.id),
            'quantity': 2,
            'patient_id': str(self.patient.id),
            'prescribing_doctor_name': 'Dr. Kevin Vance',
            'doctor_license_number': 'MCI-ANES-44120',
            'witness_id': '', # Missing witness
            'witness_pin': ''
        }, format='json')

        self.assertEqual(resp.status_code, 400)
        self.batch_morphine.refresh_from_db()
        self.assertEqual(self.batch_morphine.available_quantity, initial_stock) # Zero stock moved

    def test_vault_reconciliation_variance_flagged(self):
        """Verifies physical shelf count reconciliation and variance discrepancy logging."""
        self.client.force_authenticate(user=self.pharmacist)

        # Register says 30, physical shelf count is 29 (Variance: -1)
        resp = self.client.post('/api/v1/pharmacy/controlled-drug/reconcile/', {
            'batch_id': str(self.batch_morphine.id),
            'physical_count': 29,
            'reason': 'Daily morning vault audit',
            'discrepancy_reason': '1 vial broken during shelf count',
            'witness_id': str(self.nurse_witness.id)
        }, format='json')

        self.assertEqual(resp.status_code, 201)
        self.assertEqual(resp.data['variance'], -1)
        self.assertEqual(resp.data['status'], 'Discrepancy')

        # Check reconciliation record
        rec = PharmacyVaultReconciliation.objects.filter(reconciliation_number=resp.data['reconciliation_number']).first()
        self.assertIsNotNone(rec)
        self.assertEqual(rec.physical_count, 29)
        self.assertEqual(rec.register_balance, 30)

        # Check Discrepancy logged on Register
        disc_entry = PharmacyControlledDrugRegister.objects.filter(discrepancy_noted=True).first()
        self.assertIsNotNone(disc_entry)
        self.assertIn('Reconciliation Variance', disc_entry.remarks)

    def test_export_inspection_report_names_a_client_hospital(self):
        from unittest.mock import patch
        from apps.organization.models import HospitalProfile
        HospitalProfile.objects.all().delete()
        HospitalProfile.objects.create(name='Lotus Care Hospital')
        self.client.force_authenticate(user=self.pharmacist)
        with patch('apps.onboarding.brand.is_client', return_value=True):
            resp = self.client.get('/api/v1/pharmacy/controlled-drug/export-report/')
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.data['hospital_name'], 'Lotus Care Hospital')

    def test_vault_dispense_needs_a_named_prescriber_and_invents_nothing(self):
        self.client.force_authenticate(user=self.pharmacist)
        before = self.batch_morphine.available_quantity
        body = {'medicine_id': str(self.med_morphine.id), 'batch_id': str(self.batch_morphine.id), 'quantity': 1,
                'patient_id': str(self.patient.id), 'witness_id': str(self.nurse_witness.id), 'witness_pin': 'Password123!'}
        self.assertEqual(self.client.post('/api/v1/pharmacy/controlled-drug/dispense/', body, format='json').status_code, 400)
        self.batch_morphine.refresh_from_db()
        self.assertEqual(self.batch_morphine.available_quantity, before)
        resp = self.client.post('/api/v1/pharmacy/controlled-drug/dispense/', {**body, 'prescribing_doctor_name': 'Dr. Asha Rao'}, format='json')
        self.assertEqual(resp.status_code, 201, resp.content)
        reg = PharmacyControlledDrugRegister.objects.get(entry_number=resp.data['entry_number'])
        self.assertEqual((reg.prescribing_doctor_name, reg.doctor_license_number, reg.rx_number or '', reg.remarks or ''),
                         ('Dr. Asha Rao', '', '', ''))

    def test_export_inspection_report(self):
        """Verifies regulatory inspection export layout compliant with NDPS rules."""
        self.client.force_authenticate(user=self.pharmacist)

        resp = self.client.get('/api/v1/pharmacy/controlled-drug/export-report/?schedule=Schedule%20X')
        self.assertEqual(resp.status_code, 200)
        data = resp.data
        from apps.onboarding import brand
        self.assertEqual(data['hospital_name'], brand.name())   # the hospital's own name, never another hospital's
        self.assertNotIn('North Central', str(data))
        self.assertEqual((data['drug_license_number'], data['ndps_possession_permit']), ('', ''))   # no licence on file: blank
        self.assertIn('summary', data)
        self.assertIn('entries', data)


class PharmacyAdminGovernanceTestCase(APITestCase):
    """
    Automated test suite for Phase 8: Pharmacy Admin & Governance Workspace.
    Validates executive analytics, shift scheduling, procurement approvals,
    pricing updates, compliance audit logging, and Separation of Concerns.
    """

    def setUp(self):
        self.admin_user = User.objects.create_user(
            username='pooja.admin',
            email='dr.pooja.shah@northhospital.com',
            password='Password123!',
            first_name='Pooja',
            last_name='Shah',
            role=RoleType.DEPARTMENT_ADMIN,
        )
        # a Department Admin acts for Pharmacy only through a server-side PHARMACY assignment (F10)
        from apps.organization.models import Department, StaffDepartmentAssignment
        StaffDepartmentAssignment.objects.create(user=self.admin_user, department=Department.objects.get(code='PHARMACY'), assigned_by=self.admin_user)
        self.pharmacist = User.objects.create_user(
            username='arjun.pharm',
            email='arjun.varma@northhospital.com',
            password='Password123!',
            first_name='Arjun',
            last_name='Varma',
            role=RoleType.PHARMACIST,
        )
        self.patient = Patient.objects.create(
            uhid='UHID-ADM-001',
            first_name='Praveen',
            last_name='Joshi',
            gender='MALE',
            date_of_birth=date(1985, 3, 15),
            phone_number='9876543210'
        )
        self.supplier = PharmacySupplier.objects.create(
            supplier_code='SUP-TEST-01',
            name='MedLine Distributors',
            contact_person='Mr. Mehta',
            phone='9811122233'
        )
        self.medicine = PharmacyMedicine.objects.create(
            item_code='MED-ADM-01',
            name='Paracetamol 650 mg',
            generic_name='Paracetamol',
            category=MedicineCategory.TABLET,
            unit_price=12.50,
            cost_price=7.00,
            reorder_level=50,
            reorder_quantity=200,
            default_supplier=self.supplier
        )
        self.batch = PharmacyBatch.objects.create(
            medicine=self.medicine,
            batch_number='PCM2609',
            manufacturing_date=timezone.localdate() - timedelta(days=30),
            expiry_date=timezone.localdate() + timedelta(days=365),
            initial_quantity=100,
            available_quantity=100,
            cost_price=7.00,
            received_by=self.pharmacist,
            supplier=self.supplier
        )
        self.dispense_order = PharmacyDispenseOrder.objects.create(
            order_number='DSP-ADM-001',
            patient=self.patient,
            encounter_type=EncounterType.OPD,
            doctor_name='Dr. Sanjeev Rao',
            status=DispenseOrderStatus.UNDER_REVIEW,
            payment_status=DispensePaymentStatus.PAID,
            total_amount=12.50,
        )
        PharmacyDispenseOrderItem.objects.create(
            dispense_order=self.dispense_order,
            medicine=self.medicine,
            batch=self.batch,
            prescribed_quantity=10,
            dispensed_quantity=10,
            unit_price=12.50,
            line_total=12.50
        )

    def test_admin_analytics_metrics(self):
        """Verifies admin executive analytics endpoint returns KPIs and charts."""
        self.client.force_authenticate(user=self.admin_user)
        resp = self.client.get('/api/v1/pharmacy/admin/analytics/?activity_scope=All')
        self.assertEqual(resp.status_code, 200)
        data = resp.data
        self.assertIn('kpis', data)
        self.assertIn('bars', data)
        self.assertIn('alerts', data)
        self.assertIn('inv_seg', data)
        self.assertIn('perf', data)
        self.assertIn('feed', data)
        self.assertEqual(len(data['kpis']), 5)

    @override_settings(HMS_INSTANCE='client', HMS_MULTI_HOSPITAL=False)
    def test_a_new_hospital_sees_no_sample_rows(self):
        """A new (client) hospital's Pharmacy Admin lists hold only its own records: no sample counters, stock
        exceptions, shifts or audit entries."""
        self.client.force_authenticate(user=self.admin_user)
        for url in ('/api/v1/pharmacy/admin/operations/', '/api/v1/pharmacy/admin/inventory-health/',
                    '/api/v1/pharmacy/admin/shifts/', '/api/v1/pharmacy/admin/audit-logs/?pill=all'):
            r = self.client.get(url)
            self.assertEqual(r.status_code, 200, url)
            self.assertEqual(list(r.data), [], url)
        # the roster is the hospital's own pharmacy logins (this test's pharmacist and admin), none of the sample staff
        names = [x['name'] for x in self.client.get('/api/v1/pharmacy/admin/staff/').data]
        self.assertTrue(set(names) <= {'Arjun Varma', 'Pooja Shah'}, names)
        for sample in ('Karthik N', 'Sneha Nair', 'Divya R', 'Meghna S'):
            self.assertNotIn(sample, names)

    # the demo hospital's sample staff, shifts, counters and logs (North); a new hospital gets none (see test below)
    @override_settings(HMS_INSTANCE='demo', HMS_MULTI_HOSPITAL=False)
    def test_staff_roster_and_duty_scheduling(self):
        """Verifies staff roster and shift assignment creation / updates."""
        self.client.force_authenticate(user=self.admin_user)

        # Get staff roster: the real pharmacy logins (D3, 12 Dec 2026), never the old sample people
        staff_resp = self.client.get('/api/v1/pharmacy/admin/staff/')
        self.assertEqual(staff_resp.status_code, 200)
        self.assertIn('Arjun Varma', [x['name'] for x in staff_resp.data])
        self.assertNotIn('Karthik N', [x['name'] for x in staff_resp.data])

        # Get duty shifts
        shifts_resp = self.client.get('/api/v1/pharmacy/admin/shifts/')
        self.assertEqual(shifts_resp.status_code, 200)
        self.assertTrue(len(shifts_resp.data) >= 5)

        # Update shift
        update_resp = self.client.post('/api/v1/pharmacy/admin/shifts/', {
            'schedule_id': 'SH-05',
            'staff': ['Arjun Varma'],
            'status': 'Covered',
            'notes': 'Assigned by Dr. Pooja Shah'
        }, format='json')
        self.assertEqual(update_resp.status_code, 200)
        self.assertEqual(update_resp.data['status'], 'Covered')

    # the demo hospital's sample staff, shifts, counters and logs (North); a new hospital gets none (see test below)
    @override_settings(HMS_INSTANCE='demo', HMS_MULTI_HOSPITAL=False)
    def test_operations_throughput_and_inventory_exceptions(self):
        """Verifies operations throughput monitoring and inventory health exceptions."""
        self.client.force_authenticate(user=self.admin_user)

        ops_resp = self.client.get('/api/v1/pharmacy/admin/operations/')
        self.assertEqual(ops_resp.status_code, 200)
        self.assertTrue(any(p['id'] == 'OPD-C1' for p in ops_resp.data))

        invh_resp = self.client.get('/api/v1/pharmacy/admin/inventory-health/')
        self.assertEqual(invh_resp.status_code, 200)
        self.assertTrue(len(invh_resp.data) >= 4)

    def test_purchase_request_review_and_po_issue(self):
        """Verifies Pharmacy Admin PR budget review and PO formal dispatch."""
        self.client.force_authenticate(user=self.admin_user)

        # Create a pending PR
        pr = PharmacyPurchaseRequest.objects.create(
            pr_number='PR-TEST-8801',
            supplier=self.supplier,
            requested_by=self.pharmacist,
            status=PRStatus.PENDING_APPROVAL,
            priority=PRPriority.ROUTINE,
            workflow_stage=2
        )
        PharmacyPurchaseRequestItem.objects.create(
            purchase_request=pr,
            medicine=self.medicine,
            requested_quantity=100,
            estimated_unit_cost=7.00
        )

        # Review and approve PR
        rev_resp = self.client.post(f"/api/v1/pharmacy/purchase-requests/{pr.id}/review/", {
            'action': 'approve',
            'reason': 'Approved by Chief Pharmacist within quarterly allocation'
        }, format='json')
        self.assertEqual(rev_resp.status_code, 200)
        pr.refresh_from_db()
        self.assertEqual(pr.status, PRStatus.APPROVED)

        # Issue PO
        po = PharmacyPurchaseOrder.objects.create(
            po_number='PO-TEST-8801',
            purchase_request=pr,
            supplier=self.supplier,
            approved_by=self.admin_user,
            status=POStatus.DRAFT,
            total_order_amount=700.00
        )
        po_resp = self.client.post(f"/api/v1/pharmacy/purchase-orders/{po.id}/issue/", {}, format='json')
        self.assertEqual(po_resp.status_code, 403)  # phase 2b: only a Procurement Officer issues orders
        self.client.force_authenticate(user=procurement_officer())
        po_resp = self.client.post(f"/api/v1/pharmacy/purchase-orders/{po.id}/issue/", {}, format='json')
        self.assertEqual(po_resp.status_code, 200)
        po.refresh_from_db()
        self.assertEqual(po.status, POStatus.ISSUED)

    def test_medicine_pricing_update(self):
        """Verifies medicine pricing update and audit logging."""
        self.client.force_authenticate(user=self.admin_user)

        resp = self.client.patch(f"/api/v1/pharmacy/medicines/{self.medicine.id}/pricing/", {
            'unit_price': 14.00,
            'cost_price': 7.50
        }, format='json')
        self.assertEqual(resp.status_code, 200)
        self.medicine.refresh_from_db()
        self.assertEqual(float(self.medicine.unit_price), 14.00)

        # Verify audit log recorded
        audit = PharmacyGovernanceAuditLog.objects.filter(action='Formulary Price Update').first()
        self.assertIsNotNone(audit)
        self.assertIn('14.0', audit.details)

    # the demo hospital's sample staff, shifts, counters and logs (North); a new hospital gets none (see test below)
    @override_settings(HMS_INSTANCE='demo', HMS_MULTI_HOSPITAL=False)
    def test_governance_audit_logs_and_settings(self):
        """Verifies filterable audit log streams and governance policy updates."""
        self.client.force_authenticate(user=self.admin_user)

        # Audit logs
        logs_resp = self.client.get('/api/v1/pharmacy/admin/audit-logs/?pill=all')
        self.assertEqual(logs_resp.status_code, 200)
        self.assertTrue(len(logs_resp.data) >= 5)

        # Settings
        settings_resp = self.client.get('/api/v1/pharmacy/admin/settings/')
        self.assertEqual(settings_resp.status_code, 200)
        self.assertTrue(len(settings_resp.data) >= 5)

        # Toggle setting
        toggle_resp = self.client.post('/api/v1/pharmacy/admin/settings/', {
            'setting_key': 'fullPay',
            'value': True
        }, format='json')
        self.assertEqual(toggle_resp.status_code, 200)
        setting = PharmacyDepartmentSetting.objects.get(setting_key='fullPay')
        self.assertTrue(setting.boolean_val)

    def test_new_settings_name_nobody_and_say_which_are_in_use(self):
        PharmacyDepartmentSetting.objects.all().delete()
        self.client.force_authenticate(user=self.admin_user)
        resp = self.client.get('/api/v1/pharmacy/admin/settings/')
        self.assertEqual(resp.status_code, 200)
        rows = {s['setting_key']: s for s in resp.data}
        self.assertEqual({k: s['last_changed_by'] for k, s in rows.items()}, {k: '' for k in rows})   # nobody changed them yet
        self.assertTrue(rows['otcDisc']['in_use'])
        for key in ('ovReason', 'fullPay', 'cdWit', 'wardSig', 'expWin', 'priceSync'):
            self.assertFalse(rows[key]['in_use'], key)   # stored, but nothing acts on them yet

    def test_supplier_made_from_a_typed_name_gets_no_made_up_contact(self):
        from apps.pharmacy.serializers import PharmacyBatchSerializer
        PharmacyBatchSerializer(data={'supplier_name': 'Fresh Pharma Co', 'medicine': str(self.medicine.id)}).is_valid()
        sup = PharmacySupplier.objects.get(name='Fresh Pharma Co')
        self.assertEqual((sup.phone, sup.drug_license_number), ('', ''))

    def test_separation_of_concerns_enforcement(self):
        """
        CRITICAL GOVERNANCE INVARIANT:
        Department Admin accounts MUST be strictly blocked (HTTP 403 Forbidden)
        from executing physical dispensing, ward issuing, OTC sales, and stock adjustments.
        """
        self.client.force_authenticate(user=self.admin_user)

        # 1. Attempt OPD dispense as Department Admin -> HTTP 403
        disp_resp = self.client.post(
            f"/api/v1/pharmacy/dispense-orders/{self.dispense_order.id}/dispense/",
            {'counseling': {'completed': True}},
            format='json'
        )
        self.assertEqual(disp_resp.status_code, 403)
        self.assertIn('Separation of Concerns', disp_resp.data['detail'])

        # 2. Attempt IPD ward issue as Department Admin -> HTTP 403
        ipd_resp = self.client.post(
            '/api/v1/pharmacy/ipd/issue/',
            {'order_id': str(self.dispense_order.id)},
            format='json'
        )
        self.assertEqual(ipd_resp.status_code, 403)
        self.assertIn('Separation of Concerns', ipd_resp.data['detail'])

        # 3. Attempt Stock Adjustment as Department Admin -> HTTP 403
        adj_resp = self.client.post(
            '/api/v1/pharmacy/stock-adjustments/',
            {
                'medicine_id': str(self.medicine.id),
                'batch_id': str(self.batch.id),
                'quantity_delta': -2,
                'reason': 'Damaged'
            },
            format='json'
        )
        self.assertEqual(adj_resp.status_code, 403)
        self.assertIn('Separation of Concerns', adj_resp.data['detail'])

        # 4. Attempt OTC sale as Department Admin -> HTTP 403
        otc_resp = self.client.post(
            '/api/v1/pharmacy/otc-sales/',
            {
                'customer_name': 'Walk-in Customer',
                'customer_phone': '9876543210',
                'payment_mode': 'CASH',
                'tendered_amount': 50.0,
                'items': [{
                    'medicine_id': str(self.medicine.id),
                    'quantity': 1,
                    'unit_price': 12.50
                }]
            },
            format='json'
        )
        self.assertEqual(otc_resp.status_code, 403)
        self.assertIn('Separation of Concerns', otc_resp.data['detail'])

        # 5. Attempt Controlled Drug Dispense as Department Admin -> HTTP 403
        cd_resp = self.client.post(
            '/api/v1/pharmacy/controlled-drug/dispense/',
            {
                'medicine_id': str(self.medicine.id),
                'batch_id': str(self.batch.id),
                'quantity': 1,
                'witness_id': str(self.pharmacist.id),
                'witness_pin': '1234'
            },
            format='json'
        )
        self.assertEqual(cd_resp.status_code, 403)
        self.assertIn('Separation of Concerns', cd_resp.data['detail'])

    # the demo hospital's sample staff, shifts, counters and logs (North); a new hospital gets none (see test below)
    @override_settings(HMS_INSTANCE='demo', HMS_MULTI_HOSPITAL=False)
    def test_admin_staff_roster_and_creation(self):
        """Test staff roster retrieval and onboarding/assignment by Pharmacy Admin."""
        self.client.force_authenticate(user=self.admin_user)

        # GET staff roster: the real pharmacy logins (D3, 12 Dec 2026)
        get_resp = self.client.get('/api/v1/pharmacy/admin/staff/')
        self.assertEqual(get_resp.status_code, 200)
        self.assertIn('Arjun Varma', [x['name'] for x in get_resp.data])

        # D3: the old "add staff" body (no first name / email) is refused; new staff are a joining request
        # (test_admin_staff_request.py), never a row kept in memory
        payload = {
            'name': 'Rohan Sen',
            'role': 'Clinical Pharmacist',
            'area': 'Central IPD store',
            'shift': '08:00–16:00',
            'status': 'On duty',
            'contactNumber': '+91 98765 43210',
            'licenseNumber': 'PH-REG-2026-9901',
            'servicePoint': 'IPD-01',
            'dutyShift': 'Morning (08:00 - 16:00)',
            'counselingCertified': True
        }
        post_resp = self.client.post('/api/v1/pharmacy/admin/staff/', payload, format='json')
        self.assertEqual(post_resp.status_code, 400)
        self.assertNotIn('Rohan Sen', [x['name'] for x in self.client.get('/api/v1/pharmacy/admin/staff/').data])


class PharmacyApprovalMakerCheckerTests(APITestCase):
    """F3 and F7: pharmacy approvals need an admin approver who isn't the maker."""

    def setUp(self):
        from apps.organization.models import Department
        from apps.organization import access
        self.pharmacist = User.objects.create_user(username='mc_pharm', password='Password123!', role=RoleType.PHARMACIST)
        self.pharmacist2 = User.objects.create_user(username='mc_pharm2', password='Password123!', role=RoleType.PHARMACIST)
        self.hospital_admin = User.objects.create_user(username='mc_ha', password='Password123!', role=RoleType.HOSPITAL_ADMIN)
        self.pharm_admin = User.objects.create_user(username='mc_padmin', password='Password123!', role=RoleType.DEPARTMENT_ADMIN)
        self.other_admin = User.objects.create_user(username='mc_oadmin', password='Password123!', role=RoleType.DEPARTMENT_ADMIN)
        Department.objects.get_or_create(code='PHARMACY', defaults={'name': 'Pharmacy'})
        access.assign(self.pharm_admin, 'PHARMACY', self.hospital_admin)
        self.supplier = PharmacySupplier.objects.create(supplier_code='SUP-MC', name='MC Distributors', phone='1',
                                                        drug_license_number='DL-MC', lead_time_days=3)
        self.medicine = PharmacyMedicine.objects.create(item_code='MC100', name='MC tablet', generic_name='MC',
                                                        category=MedicineCategory.TABLET, schedule='OTC',
                                                        unit_price=100, cost_price=80, reorder_level=10,
                                                        reorder_quantity=50, default_supplier=self.supplier)
        self.batch = PharmacyBatch.objects.create(medicine=self.medicine, supplier=self.supplier, batch_number='MC1',
                                                  manufacturing_date=date.today() - timedelta(days=30),
                                                  expiry_date=date.today() + timedelta(days=300),
                                                  initial_quantity=200, available_quantity=200, cost_price=80,
                                                  mrp_price=100, received_by=self.pharmacist, status=BatchStatus.ACTIVE)

    def _adjustment(self):
        self.client.force_authenticate(user=self.pharmacist)
        r = self.client.post('/api/pharmacy/stock-adjustments/', {'medicine_id': str(self.medicine.id),
                             'batch_id': str(self.batch.id), 'quantity_delta': -60, 'reason': 'Damaged'})
        self.assertEqual(r.status_code, 201)
        self.assertEqual(r.data['status'], AdjustmentStatus.PENDING_APPROVAL)  # 60 x 100 = 6,000 needs approval
        return r.data['id']

    def _approve_adj(self, user, adj_id):
        self.client.force_authenticate(user=user)
        return self.client.post(f'/api/pharmacy/stock-adjustments/{adj_id}/approve/')

    def test_f3_maker_cannot_approve_own_adjustment(self):
        adj_id = self._adjustment()
        self.assertEqual(self._approve_adj(self.pharmacist, adj_id).status_code, 403)
        self.batch.refresh_from_db()
        self.assertEqual(self.batch.available_quantity, 200)

    def test_f3_other_pharmacist_and_unassigned_admin_refused(self):
        adj_id = self._adjustment()
        self.assertEqual(self._approve_adj(self.pharmacist2, adj_id).status_code, 403)
        self.assertEqual(self._approve_adj(self.other_admin, adj_id).status_code, 403)

    def test_f3_pharmacy_admin_approves_once(self):
        adj_id = self._adjustment()
        r = self._approve_adj(self.pharm_admin, adj_id)
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data['status'], AdjustmentStatus.POSTED)
        self.assertEqual(self._approve_adj(self.hospital_admin, adj_id).status_code, 200)
        self.batch.refresh_from_db()
        self.assertEqual(self.batch.available_quantity, 140)  # posted once

    def _pending_pr(self):
        pr = PharmacyPurchaseRequest.objects.create(pr_number='PR-MC-1', supplier=self.supplier,
                                                    requested_by=self.pharmacist, status=PRStatus.PENDING_APPROVAL,
                                                    priority=PRPriority.ROUTINE, workflow_stage=3)
        PharmacyPurchaseRequestItem.objects.create(purchase_request=pr, medicine=self.medicine,
                                                   requested_quantity=10, estimated_unit_cost=80)
        return pr

    def _transition(self, user, pr, action):
        self.client.force_authenticate(user=user)
        return self.client.post(f'/api/pharmacy/purchase-requests/{pr.id}/transition/', {'action': action})

    def test_f7_po_needs_approval_first(self):
        pr = self._pending_pr()
        self.assertEqual(self._transition(self.pharmacist, pr, 'issue_po').status_code, 409)
        self.assertFalse(PharmacyPurchaseOrder.objects.filter(purchase_request=pr).exists())

    def test_f7_requester_and_pharmacist_cannot_approve(self):
        pr = self._pending_pr()
        self.assertEqual(self._transition(self.pharmacist, pr, 'approve').status_code, 403)
        self.assertEqual(self._transition(self.pharmacist2, pr, 'approve').status_code, 403)
        self.client.force_authenticate(user=self.pharmacist)
        r = self.client.post(f'/api/v1/pharmacy/purchase-requests/{pr.id}/review/', {'action': 'approve'}, format='json')
        self.assertEqual(r.status_code, 403)
        pr.refresh_from_db()
        self.assertEqual(pr.status, PRStatus.PENDING_APPROVAL)

    def test_f7_admin_approves_then_po_issues_once(self):
        pr = self._pending_pr()
        self.assertEqual(self._transition(self.pharm_admin, pr, 'approve').status_code, 200)
        self.assertEqual(self._transition(self.pharm_admin, pr, 'approve').status_code, 409)
        self.assertEqual(self._transition(self.pharmacist, pr, 'issue_po').status_code, 403)  # phase 2b: central purchasing
        proc = procurement_officer()
        self.assertEqual(self._transition(proc, pr, 'issue_po').status_code, 200)
        self.assertEqual(self._transition(proc, pr, 'issue_po').status_code, 409)
        self.assertEqual(PharmacyPurchaseOrder.objects.filter(purchase_request=pr).count(), 1)










class PharmacyEndpointsNeedPharmacyRoleTests(APITestCase):
    """F27: pharmacy endpoints were open to anonymous callers and to any signed-in role."""

    def test_anonymous_and_wrong_roles_refused(self):
        nurse = User.objects.create_user(username='f27_nurse', password='x', role=RoleType.NURSE)
        cashier = User.objects.create_user(username='f27_cashier', password='x', role=RoleType.CASHIER)
        doctor = User.objects.create_user(username='f27_doc', password='x', role=RoleType.DOCTOR)
        pharmacist = User.objects.create_user(username='f27_ph', password='x', role=RoleType.PHARMACIST)
        for path in ('/api/v1/pharmacy/dispense-orders/', '/api/v1/pharmacy/otc-sales/', '/api/v1/pharmacy/returns/',
                     '/api/v1/pharmacy/medicines/', '/api/v1/pharmacy/controlled-drug/register/', '/api/v1/pharmacy/ipd/queue/',
                     '/api/v1/pharmacy/billing/shift-drawer/'):
            self.client.force_authenticate(None)
            self.assertEqual(self.client.get(path).status_code, 401, path)
        self.client.force_authenticate(nurse)
        self.assertEqual(self.client.get('/api/v1/pharmacy/dispense-orders/').status_code, 403)
        self.assertEqual(self.client.post('/api/v1/pharmacy/controlled-drug/dispense/', {}, format='json').status_code, 403)
        self.assertEqual(self.client.get('/api/v1/pharmacy/medicines/').status_code, 200)  # prescribers look medicines up
        self.client.force_authenticate(cashier)
        self.assertEqual(self.client.post('/api/v1/pharmacy/medicines/', {'name': 'x'}, format='json').status_code, 403)
        self.client.force_authenticate(doctor)
        self.assertNotIn(self.client.post('/api/v1/pharmacy/prescriptions/check-allergies/', {}, format='json').status_code, (401, 403))
        self.client.force_authenticate(pharmacist)
        self.assertEqual(self.client.get('/api/v1/pharmacy/dispense-orders/').status_code, 200)


class PharmacyL2FindingsTests(APITestCase):
    """Pharmacy L2 findings: pricing is the Pharmacy Admin's (PH12); a counter substitution must be the same generic
    and give a reason (F34)."""

    def setUp(self):
        self.pharmacist = User.objects.create_user(username='l2_ph', password='x', role=RoleType.PHARMACIST)
        self.admin = User.objects.create_user(username='l2_ha', password='x', role=RoleType.HOSPITAL_ADMIN)
        self.patient = Patient.objects.create(first_name='L2', last_name='Ph', gender='MALE', date_of_birth='1980-01-01',
                                              uhid='NH-L2-PH-1', phone_number='9000000001')
        mk = lambda code, generic: PharmacyMedicine.objects.create(item_code=code, name=f'{code} tab', generic_name=generic,
                                                                    category=MedicineCategory.TABLET, schedule='H', unit_price=10,
                                                                    cost_price=7, reorder_level=5, reorder_quantity=10)
        self.med, self.brand2, self.other = mk('L2A', 'Amoxicillin'), mk('L2B', 'Amoxicillin'), mk('L2C', 'Alprazolam')
        self.order = PharmacyDispenseOrder.objects.create(order_number='L2-DSP-1', patient=self.patient, total_amount=50)
        self.item = PharmacyDispenseOrderItem.objects.create(dispense_order=self.order, medicine=self.med, prescribed_quantity=5,
                                                             unit_price=10, line_total=50)

    def test_only_pharmacy_admin_sets_prices(self):
        url = f'/api/v1/pharmacy/medicines/{self.med.id}/pricing/'
        self.client.force_authenticate(self.pharmacist)
        self.assertEqual(self.client.patch(url, {'unit_price': '12.00'}, format='json').status_code, 403)
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.client.patch(url, {'unit_price': '12.00'}, format='json').status_code, 200)

    def test_substitution_same_generic_with_reason(self):
        self.client.force_authenticate(self.pharmacist)
        url = f'/api/v1/pharmacy/dispense-orders/{self.order.id}/substitute-item/'
        sub = lambda med, reason: self.client.post(url, {'item_id': str(self.item.id), 'new_medicine_id': str(med.id), 'reason': reason},
                                                    format='json').status_code
        self.assertEqual(sub(self.other, 'Out of stock'), 400)
        self.assertEqual(sub(self.brand2, ''), 400)
        # PH3: same generic but another strength, another form, or inactive is not a brand swap
        for code, change in (('L2S', {'strength': '1000mg'}), ('L2F', {'category': MedicineCategory.SYRUP}), ('L2I', {'is_active': False})):
            alt = PharmacyMedicine.objects.create(item_code=code, name=f'{code} alt', generic_name='Amoxicillin', schedule='H', unit_price=10,
                                                  cost_price=7, **{'strength': self.med.strength, 'category': MedicineCategory.TABLET, **change})
            self.assertEqual(sub(alt, 'Brand out of stock'), 400, code)
        self.assertEqual(sub(self.brand2, 'Brand out of stock'), 200)
        self.item.refresh_from_db()
        self.assertEqual(self.item.substituted_medicine_id, self.brand2.id)


class PharmacyTodayCountsTests(APITestCase):
    """F37: 'today' tiles count today only (they counted every dispense ever, or were hard-coded)."""

    def test_issued_and_dispensed_today_are_dated(self):
        from apps.pharmacy.ipd_services import PharmacyIPDOperationsService
        from apps.pharmacy.services import PharmacyOPDDispensingService
        pt = Patient.objects.create(first_name='T', last_name='D', gender='MALE', date_of_birth='1980-01-01', uhid='NH-F37-1', phone_number='9')
        old = timezone.now() - timedelta(days=5)
        for n, enc, when in (('F37-1', 'IPD', old), ('F37-2', 'IPD', timezone.now()), ('F37-3', 'OPD', old), ('F37-4', 'OPD', timezone.now())):
            PharmacyDispenseOrder.objects.create(order_number=n, patient=pt, encounter_type=enc, status=DispenseOrderStatus.DISPENSED,
                                                 dispensed_at=when, total_amount=1)
        self.assertEqual(PharmacyIPDOperationsService.get_ipd_kpis()['issued_today'], 1)
        self.assertEqual(PharmacyOPDDispensingService.calculate_opd_kpis()['dispensed_today'], 1)


class PharmacyAdminDashboardEmptyDayTests(APITestCase):
    """F37 follow-up: with real counts, a day with no prescriptions must not crash the admin dashboard."""

    def test_no_prescriptions_today(self):
        from apps.pharmacy.services import PharmacyAdminService
        m = PharmacyAdminService.get_admin_dashboard_metrics()
        self.assertIsInstance(m, dict)


class PharmacyStockTakeTests(APITestCase):
    """F50: a deduction only happens if the units are still there; a stale batch can't oversell."""

    def test_take_refuses_when_stock_moved(self):
        from apps.inventory import stock  # phase 1 (M2): the F50 rule now lives in the stock service
        med = PharmacyMedicine.objects.create(item_code='F50', name='F50 tab', generic_name='F50', category=MedicineCategory.TABLET,
                                              schedule='OTC', unit_price=1, cost_price=1, reorder_level=1, reorder_quantity=1)
        batch = PharmacyBatch.objects.create(medicine=med, batch_number='F50-1', manufacturing_date=date.today() - timedelta(days=1),
                                             expiry_date=date.today() + timedelta(days=90), initial_quantity=2, available_quantity=2,
                                             cost_price=1, mrp_price=1, status=BatchStatus.ACTIVE,
                                             received_by=User.objects.create_user(username='f50_rcv', password='x', role=RoleType.INVENTORY_MANAGER))
        rcv = batch.received_by
        stale = PharmacyBatch.objects.get(id=batch.id)          # read "2 left"
        stock.take(batch, 2, StockTransactionType.SALE_OTC, user=rcv, reference_type='TEST')  # another sale takes them
        with self.assertRaises(ValueError):
            stock.take(stale, 2, StockTransactionType.SALE_OTC, user=rcv, reference_type='TEST')  # must not sell them again
        batch.refresh_from_db()
        self.assertEqual(batch.available_quantity, 0)
        self.assertEqual(batch.balances.get().quantity, 0)
        self.assertEqual(stock.check_balances(), [])


class StockAdjustmentLimitTestCase(TestCase):
    """F8 / F9: the adjustment approval limit is a pharmacy setting; an adjustment exactly at it posts."""

    def test_adjustment_threshold_is_a_setting_and_inclusive(self):
        from apps.pharmacy.models import PharmacyDepartmentSetting
        from apps.pharmacy.services import PharmacyInventoryActionService as S
        user = User.objects.create_user(username='f8_inv', password='x', role=RoleType.INVENTORY_MANAGER)
        sup = PharmacySupplier.objects.create(supplier_code='SUP-F8', name='S', phone='1', drug_license_number='DL-F8')
        med = PharmacyMedicine.objects.create(item_code='F8-MED', name='F8 tab', generic_name='F8', category=MedicineCategory.TABLET,
                                              unit_price=Decimal('100.00'), cost_price=Decimal('60.00'), reorder_level=1, reorder_quantity=10)
        batch = PharmacyBatch.objects.create(medicine=med, supplier=sup, batch_number='F8-B', manufacturing_date=date.today() - timedelta(days=10),
                                             expiry_date=date.today() + timedelta(days=300), initial_quantity=500, available_quantity=500,
                                             cost_price=Decimal('60.00'), mrp_price=Decimal('100.00'), received_by=user)
        at = S.create_stock_adjustment(str(med.id), str(batch.id), -50, 'Physical count', user)   # 50 x 100 = 5000, the default limit
        self.assertEqual(at.status, 'Posted')
        above = S.create_stock_adjustment(str(med.id), str(batch.id), -51, 'Physical count', user)
        self.assertEqual(above.status, 'Pending approval')
        PharmacyDepartmentSetting.objects.filter(setting_key='adjApproval').update(string_val='₹10000')
        self.assertEqual(S.create_stock_adjustment(str(med.id), str(batch.id), -51, 'Physical count', user).status, 'Posted')


class ControlledDrugStockTakeTests(APITestCase):
    """Morphine register 44 vs stock 45: a controlled drug is corrected only by a witnessed count that the Pharmacy Admin
    approves; the register then records the counted balance, so register = stock again."""

    def setUp(self):
        from apps.pharmacy.models import PharmacyBatch, PharmacyControlledDrugRegister, PharmacyMedicine
        mk = lambda n, r: User.objects.create_user(username=n, password='x', role=r, first_name=n)
        self.ph, self.ph2, self.ha = mk('cd_ph', RoleType.PHARMACIST), mk('cd_ph2', RoleType.PHARMACIST), mk('cd_ha', RoleType.HOSPITAL_ADMIN)
        self.cashier = mk('cd_cash', RoleType.CASHIER)
        self.med = PharmacyMedicine.objects.create(item_code='CD-MOR', name='Morphine 10mg/ml', generic_name='Morphine', is_narcotic=True,
                                                   schedule='X', unit_price=50, cost_price=30)
        self.batch = PharmacyBatch.objects.create(medicine=self.med, batch_number='MOR2408', manufacturing_date=date.today() - timedelta(days=30),
                                                  expiry_date=date.today() + timedelta(days=300), initial_quantity=50, available_quantity=45,
                                                  cost_price=30, received_by=self.ph)
        PharmacyControlledDrugRegister.objects.create(entry_number='CDR-T1', medicine=self.med, batch=self.batch, prescribing_doctor_name='Dr',
                                                      doctor_license_number='L', quantity_dispensed=6, balance_stock_after=44,
                                                      primary_pharmacist=self.ph, witness_staff=self.ph2)

    def post(self, who, path, body):
        self.client.force_authenticate(who)
        return self.client.post(f'/api/v1/pharmacy/stock-adjustments/{path}', body, format='json')

    def test_witnessed_count_fixes_register_and_stock(self):
        from apps.pharmacy.services import PharmacyInventoryActionService as S
        base = {'medicine_id': str(self.med.id), 'batch_id': str(self.batch.id), 'note': 'Vault count with witness'}
        self.assertEqual(self.post(self.ph, '', {**base, 'quantity_delta': -1}).status_code, 400)  # no bare +/- on a controlled drug
        self.assertEqual(self.post(self.ph, '', {**base, 'physical_count': 45}).status_code, 400)  # no witness
        self.assertEqual(self.post(self.ph, '', {**base, 'physical_count': 45, 'witness_id': str(self.ph.id)}).status_code, 400)  # self
        self.assertEqual(self.post(self.ph, '', {**base, 'physical_count': 45, 'witness_id': str(self.cashier.id)}).status_code, 400)
        r = self.post(self.ph, '', {**base, 'physical_count': 45, 'witness_id': str(self.ph2.id)})  # stock right, register wrong
        self.assertEqual(r.status_code, 201, r.data)
        self.batch.refresh_from_db()
        self.assertEqual((self.batch.available_quantity, S.register_balance(self.batch)), (45, 44))  # nothing moves before approval
        self.assertEqual(self.post(self.ph, f"{r.data['id']}/approve/", {}).status_code, 403)  # the counter can't approve
        self.assertEqual(self.post(self.ha, f"{r.data['id']}/approve/", {}).status_code, 200)
        self.batch.refresh_from_db()
        self.assertEqual((self.batch.available_quantity, S.register_balance(self.batch)), (45, 45))
        e = self.batch.controlled_register_entries.order_by('-created_at').first()
        self.assertEqual((e.witness_staff_id, e.discrepancy_noted, e.quantity_dispensed), (self.ph2.id, True, 1))
        # a count that matches both is refused as nothing to correct
        self.assertEqual(self.post(self.ph, '', {**base, 'physical_count': 45, 'witness_id': str(self.ph2.id)}).status_code, 400)

    def test_shortage_sets_stock_to_the_count(self):
        from apps.pharmacy.services import PharmacyInventoryActionService as S
        r = self.post(self.ph, '', {'medicine_id': str(self.med.id), 'batch_id': str(self.batch.id), 'physical_count': 43,
                                    'witness_id': str(self.ph2.id), 'note': 'Two ampoules missing; incident raised'})
        self.assertEqual(self.post(self.ha, f"{r.data['id']}/approve/", {}).status_code, 200)
        self.batch.refresh_from_db()
        self.assertEqual((self.batch.available_quantity, S.register_balance(self.batch)), (43, 43))


class Phase1aControlledSafetyTests(APITestCase):
    """Central inventory plan, phase 1a: no controlled-drug change without a witness; real batches and real people only."""

    def setUp(self):
        from apps.pharmacy.models import PharmacyBatch, PharmacyMedicine
        mk = lambda n, r, **kw: User.objects.create_user(username=n, password='x', role=r, first_name=n, **kw)
        self.ph, self.ph2 = mk('p1a_ph', RoleType.PHARMACIST), mk('p1a_ph2', RoleType.PHARMACIST)
        self.im = mk('p1a_im', RoleType.INVENTORY_MANAGER)
        self.ha = mk('p1a_ha', RoleType.HOSPITAL_ADMIN)
        self.gone = mk('p1a_gone', RoleType.PHARMACIST, is_active=False)
        from apps.organization import access as org_access  # the Pharmacy Admin: write-off rights and vault rights
        self.pda = mk('p1a_pda', RoleType.DEPARTMENT_ADMIN)
        org_access.assign(self.pda, 'PHARMACY', self.ha, 'Pharmacy Admin')
        med = lambda code, narc: PharmacyMedicine.objects.create(item_code=code, name=f'{code} med', generic_name=code, is_narcotic=narc,
                                                                  schedule='X' if narc else 'H', unit_price=10, cost_price=5)
        self.morphine, self.para = med('P1A-MOR', True), med('P1A-PCM', False)
        bt = lambda m, n, q: PharmacyBatch.objects.create(medicine=m, batch_number=n, manufacturing_date=date.today() - timedelta(days=30),
                                                          expiry_date=date.today() + timedelta(days=300), initial_quantity=q,
                                                          available_quantity=q, cost_price=5, received_by=self.ph)
        self.mb, self.pb = bt(self.morphine, 'P1A-MB', 45), bt(self.para, 'P1A-PB', 100)

    def post(self, who, url, body):
        self.client.force_authenticate(who)
        return self.client.post(url, body, format='json')

    def test_old_count_path_refuses_controlled_and_needs_a_real_batch(self):
        from apps.pharmacy.models import PharmacyStockAdjustment
        url = '/api/v1/pharmacy/inventory/reconciliations/'
        r = self.post(self.ph, url, {'medicine_id': str(self.morphine.id), 'batch_id': str(self.mb.id), 'physical_count': 44})
        self.assertEqual(r.status_code, 400)
        self.assertIn('witnessed', r.data['detail'])
        self.assertEqual(self.post(self.ph, url, {'medicine_id': str(self.para.id), 'batch_id': 'GLOBAL', 'physical_count': 90}).status_code, 400)
        self.assertEqual(self.post(self.ph, url, {'medicine_id': str(self.para.id), 'physical_count': 90}).status_code, 400)
        self.assertEqual(PharmacyStockAdjustment.objects.count(), 0)
        self.mb.refresh_from_db()
        self.assertEqual(self.mb.available_quantity, 45)
        # ordinary items still work as before: small difference posts, a large one waits for approval
        self.assertEqual(self.post(self.ph, url, {'medicine_id': str(self.para.id), 'batch_id': str(self.pb.id), 'physical_count': 98}).data['status'], 'RECONCILED')
        big = self.post(self.ph, url, {'medicine_id': str(self.para.id), 'batch_id': str(self.pb.id), 'physical_count': 300})
        self.assertEqual(big.data['status'], 'PENDING_ADMIN_APPROVAL')

    def test_unwitnessed_controlled_adjustment_cannot_be_approved(self):
        from apps.pharmacy.models import PharmacyStockAdjustment
        adj = PharmacyStockAdjustment.objects.create(adjustment_number='P1A-ADJ', medicine=self.morphine, batch=self.mb, quantity_delta=-1,
                                                     reason='Physical count', status='PENDING_APPROVAL', adjusted_by=self.ph)
        r = self.post(self.ha, f'/api/v1/pharmacy/stock-adjustments/{adj.id}/approve/', {})
        self.assertEqual(r.status_code, 409)
        self.mb.refresh_from_db()
        self.assertEqual((self.mb.available_quantity, self.mb.controlled_register_entries.count()), (45, 0))

    def test_demand_queue_adds_no_sample_rows(self):
        from apps.pharmacy.inventory_services import PharmacyInventoryService
        self.assertEqual(PharmacyInventoryService.get_department_demand_queue(), [])

    def test_no_first_active_user_fallback(self):
        from apps.pharmacy.inventory_services import PharmacyInventoryService as S
        calls = [
            lambda: S.submit_stock_reconciliation(str(self.para.id), str(self.pb.id), 90, 'COUNT', None),
            lambda: S.quarantine_batch(str(self.pb.id), 'Recall notice', None),
            lambda: S.return_batch_to_vendor(str(self.pb.id), 'Vendor', 'DN-1', 1, 'Damaged box', None),
            lambda: S.destroy_batch(str(self.pb.id), 'CERT-1', '', 'Incineration', None, reason='Expired stock'),
            lambda: S.fulfill_demand_transfer('x', None, 1, None),
        ]
        for call in calls:
            with self.assertRaises(PermissionError):
                call()

    def test_controlled_destroy_needs_a_real_different_witness(self):
        from apps.audit.models import AuditLog
        url = f'/api/v1/pharmacy/batches/{self.mb.id}/destroy/'
        base = {'certificate_id': 'CERT-77', 'method': 'Incineration', 'reason': 'Expired ampoules'}
        self.assertEqual(self.post(self.pda, url, base).status_code, 400)  # no witness
        self.assertEqual(self.post(self.pda, url, {**base, 'witness_name': 'Dr. Pooja Shah (Pharmacy Admin)'}).status_code, 400)  # a typed name is not a witness
        self.assertEqual(self.post(self.pda, url, {**base, 'witness_id': str(self.pda.id)}).status_code, 400)  # yourself
        self.assertEqual(self.post(self.pda, url, {**base, 'witness_id': str(self.gone.id)}).status_code, 400)  # inactive
        # phase 2a review (decision 3): vault stock is moved only by Pharmacy staff, even with a proper witness
        self.assertEqual(self.post(self.im, url, {**base, 'witness_id': str(self.ph2.id)}).status_code, 403)
        self.mb.refresh_from_db()
        self.assertEqual(self.mb.available_quantity, 45)
        r = self.post(self.pda, url, {**base, 'witness_id': str(self.ph2.id)})
        self.assertEqual(r.status_code, 200)
        log = AuditLog.objects.get(action='BATCH_DESTROYED', entity_id=str(self.mb.id))
        self.assertEqual((log.performed_by_id, log.details['quantity'], log.details['witness']), (self.pda.id, 45, 'p1a_ph2'))
        cd = AuditLog.objects.get(action='CONTROLLED_STOCK_MOVED', details__batch='P1A-MB')  # the stock service's own audit
        self.assertEqual((cd.performed_by_id, cd.details['quantity'], cd.details['location'], cd.details['witness']),
                         (self.pda.id, -45, 'PH-VAULT', 'p1a_ph2'))

    def test_return_to_supplier_is_audited_and_controlled_needs_witness(self):
        from apps.audit.models import AuditLog
        body = {'supplier_name': 'Acme', 'debit_note': 'DN-9', 'quantity': 5, 'reason': 'Damaged in transit'}
        self.assertEqual(self.post(self.im, f'/api/v1/pharmacy/batches/{self.pb.id}/return-to-vendor/', {**body, 'reason': ''}).status_code, 400)
        self.assertEqual(self.post(self.im, f'/api/v1/pharmacy/batches/{self.pb.id}/return-to-vendor/', body).status_code, 200)
        self.assertTrue(AuditLog.objects.filter(action='BATCH_RETURNED_TO_SUPPLIER', entity_id=str(self.pb.id)).exists())
        self.assertEqual(self.post(self.pda, f'/api/v1/pharmacy/batches/{self.mb.id}/return-to-vendor/', body).status_code, 400)
        # phase 2a review (decision 3): the Inventory Manager can't move vault stock
        self.assertEqual(self.post(self.im, f'/api/v1/pharmacy/batches/{self.mb.id}/return-to-vendor/', {**body, 'witness_id': str(self.ph.id)}).status_code, 403)
        self.assertEqual(self.post(self.pda, f'/api/v1/pharmacy/batches/{self.mb.id}/return-to-vendor/', {**body, 'witness_id': str(self.ph2.id)}).status_code, 200)
