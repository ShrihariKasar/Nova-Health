import uuid
from django.utils import timezone
from django.db import models
from django.db.models import Q, F, CheckConstraint
from apps.accounts.models import User
from apps.patients.models import Patient
from apps.clinical.models import Prescription
from apps.ipd.models import InpatientAdmission
from apps.billing.models import Invoice
# Phase 1 (M1): the stock ledger moved to the Inventory app, unchanged (same tables). Imported here so
# existing code that imports these from apps.pharmacy.models keeps working.
from apps.inventory.models import (  # noqa: E402,F401
    MedicineCategory,
    PRPriority,
    PRStatus,
    POStatus,
    BatchStatus,
    StockTransactionType,
    GoodsReceiptStatus,
    AdjustmentStatus,
    TransferStatus,
    PharmacyMedicine,
    PharmacySupplier,
    PharmacyPurchaseRequest,
    PharmacyPurchaseRequestItem,
    PharmacyPurchaseOrder,
    PharmacyPurchaseOrderItem,
    PharmacyBatch,
    PharmacyStockTransaction,
    PharmacyGoodsReceipt,
    PharmacyGoodsReceiptItem,
    PharmacyStockAdjustment,
    PharmacyTransferRequest,
)

# ==========================================
# CHOICE ENUMS
# ==========================================

class EncounterType(models.TextChoices):
    OPD = 'OPD', 'Outpatient'
    IPD = 'IPD', 'Inpatient'
    OTC = 'OTC', 'Over-The-Counter'
    EMERGENCY = 'EMERGENCY', 'Emergency Department'   # issued without payment, charged to the ED visit (emergency plan §8)

class SettlementMode(models.TextChoices):
    PAY_AT_PHARMACY = 'PAY_AT_PHARMACY', 'Pay At Pharmacy'
    PAY_AT_RECEPTION = 'PAY_AT_RECEPTION', 'Pay At Reception'
    INSURANCE = 'INSURANCE', 'Insurance / TPA'
    CORPORATE = 'CORPORATE', 'Corporate / Institutional'
    CREDIT = 'CREDIT', 'Hospital Credit Facility'
    IPD_RUNNING_BILL = 'IPD_RUNNING_BILL', 'IPD Running Bill'
    ED_ENCOUNTER_BILL = 'ED_ENCOUNTER_BILL', 'ED Encounter Bill'

class DispensePaymentStatus(models.TextChoices):
    PAID = 'PAID', 'Paid'
    UNPAID = 'UNPAID', 'Unpaid'
    PARTIALLY_PAID = 'PARTIALLY_PAID', 'Partially Paid'
    INSURANCE_PENDING = 'INSURANCE_PENDING', 'Insurance Claim Pending'
    CORPORATE_PENDING = 'CORPORATE_PENDING', 'Corporate Ledger Pending'
    CREDIT_AUTHORIZED = 'CREDIT_AUTHORIZED', 'Credit Authorized'
    DISCHARGE_SETTLED = 'DISCHARGE_SETTLED', 'Discharge Settled'

class DispenseOrderStatus(models.TextChoices):
    PENDING = 'PENDING', 'Pending Verification'
    UNDER_REVIEW = 'UNDER_REVIEW', 'Under Review'
    AWAITING_STOCK = 'AWAITING_STOCK', 'Awaiting Stock'
    VERIFIED = 'VERIFIED', 'Verified'
    DISPENSED = 'DISPENSED', 'Dispensed / Fulfilled'
    PARTIALLY_DISPENSED = 'PARTIALLY_DISPENSED', 'Partially Dispensed'
    PURCHASED_OUTSIDE = 'PURCHASED_OUTSIDE', 'Purchased Outside'
    CANCELLED = 'CANCELLED', 'Cancelled'

class PrescriptionOutcome(models.TextChoices):
    FULL_PURCHASE = 'FULL_PURCHASE', 'Full Purchase'
    PARTIAL_PURCHASE = 'PARTIAL_PURCHASE', 'Partial Purchase'
    PURCHASED_OUTSIDE = 'PURCHASED_OUTSIDE', 'Purchased Outside'
    DECIDE_LATER = 'DECIDE_LATER', 'Decide Later'

class PurchasedOutsideReason(models.TextChoices):
    PATIENT_CHOICE = 'PATIENT_CHOICE', 'Patient Choice'
    PRICE_CONCERN = 'PRICE_CONCERN', 'Price Concern'
    OUT_OF_STOCK = 'OUT_OF_STOCK', 'Out Of Stock'
    INSURANCE_RESTRICTION = 'INSURANCE_RESTRICTION', 'Insurance Restriction'

class ReturnType(models.TextChoices):
    PATIENT_OPD = 'PATIENT_OPD', 'Patient OPD Return'
    WARD_IPD = 'WARD_IPD', 'Ward IPD Return'

class ReturnAction(models.TextChoices):
    RESTOCK = 'RESTOCK', 'Restock to Inventory'
    QUARANTINE = 'QUARANTINE', 'Quarantine / Write-Off'


# ==========================================
# 1. PHARMACY MEDICINES (FORMULARY MASTER)
# ==========================================

# ==========================================
# 2. PHARMACY SUPPLIERS (VENDOR MASTER)
# ==========================================

# ==========================================
# 3. PURCHASE REQUESTS & ITEMS (REQUISITIONS)
# ==========================================

# ==========================================
# 4. PURCHASE ORDERS & ITEMS (OFFICIAL POS)
# ==========================================

# ==========================================
# 5. PHARMACY BATCHES (FEFO INVENTORY)
# ==========================================

# ==========================================
# 6. STOCK TRANSACTIONS (IMMUTABLE AUDIT LOG)
# ==========================================

# ==========================================
# 7. DISPENSE ORDERS & ITEMS (FULFILLMENT)
# ==========================================

class PharmacyDispenseOrder(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    order_number = models.CharField(max_length=50, unique=True, db_index=True)
    prescription = models.ForeignKey(Prescription, on_delete=models.SET_NULL, null=True, blank=True, related_name='dispense_orders')
    patient = models.ForeignKey(Patient, on_delete=models.RESTRICT, related_name='pharmacy_dispense_orders')
    encounter_type = models.CharField(max_length=20, choices=EncounterType.choices, default=EncounterType.OPD, db_index=True)
    admission = models.ForeignKey(InpatientAdmission, on_delete=models.SET_NULL, null=True, blank=True, related_name='pharmacy_dispenses')
    ward_name = models.CharField(max_length=100, blank=True, null=True)
    bed_number = models.CharField(max_length=50, blank=True, null=True)
    nurse_name = models.CharField(max_length=150, blank=True, null=True)
    is_emergency = models.BooleanField(default=False)
    emergency_reason = models.TextField(blank=True, null=True)
    is_cancelled = models.BooleanField(default=False)
    cancellation_reason = models.TextField(blank=True, null=True)
    received_by_nurse = models.CharField(max_length=150, blank=True, null=True)
    received_at = models.DateTimeField(null=True, blank=True)
    settlement_mode = models.CharField(max_length=30, choices=SettlementMode.choices, default=SettlementMode.PAY_AT_PHARMACY, db_index=True)
    payment_status = models.CharField(max_length=30, choices=DispensePaymentStatus.choices, default=DispensePaymentStatus.UNPAID, db_index=True)
    payment_method = models.CharField(max_length=50, blank=True, null=True)
    total_amount = models.DecimalField(max_digits=10, decimal_places=2, default=0.00)
    co_pay_amount = models.DecimalField(max_digits=10, decimal_places=2, default=0.00)
    payer_covered_amount = models.DecimalField(max_digits=10, decimal_places=2, default=0.00)
    insurance_policy_number = models.CharField(max_length=100, blank=True, null=True)
    tpa_preauth_code = models.CharField(max_length=100, blank=True, null=True)
    corporate_client_id = models.CharField(max_length=100, blank=True, null=True)
    corporate_employee_id = models.CharField(max_length=100, blank=True, null=True)
    credit_facility_account = models.CharField(max_length=100, blank=True, null=True)
    credit_authorized_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='authorized_pharmacy_credits')
    status = models.CharField(max_length=30, choices=DispenseOrderStatus.choices, default=DispenseOrderStatus.PENDING, db_index=True)
    billing_invoice = models.ForeignKey(Invoice, on_delete=models.SET_NULL, null=True, blank=True, related_name='pharmacy_dispenses')
    dispensed_by = models.ForeignKey(User, on_delete=models.RESTRICT, null=True, blank=True, related_name='dispensed_orders')
    dispensed_at = models.DateTimeField(null=True, blank=True)
    priority = models.CharField(max_length=20, default='ROUTINE', db_index=True)  # 'ROUTINE', 'URGENT', 'STAT'
    doctor_name = models.CharField(max_length=150, blank=True, null=True)
    diagnosis = models.TextField(blank=True, null=True)
    has_allergy_warning = models.BooleanField(default=False)
    allergy_warning_details = models.JSONField(default=list, blank=True)
    allergy_override_reason = models.TextField(blank=True, null=True)
    allergy_overridden_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='allergy_overridden_dispenses')
    step = models.IntegerField(default=1)
    identity_confirmed = models.BooleanField(default=False)
    interaction_acknowledged = models.BooleanField(default=False)
    controlled_drug_data = models.JSONField(default=dict, blank=True)
    counseling_data = models.JSONField(default=dict, blank=True)
    payment_reference = models.CharField(max_length=100, blank=True, null=True)
    handover_policy = models.CharField(max_length=20, default='PRE_PAID')  # 'PRE_PAID' (hold in bin) or 'POST_PAID'
    token_slip_number = models.CharField(max_length=50, blank=True, null=True, db_index=True)
    insurance_data = models.JSONField(default=dict, blank=True)
    corporate_data = models.JSONField(default=dict, blank=True)
    credit_data = models.JSONField(default=dict, blank=True)
    ipd_data = models.JSONField(default=dict, blank=True)
    receipt_data = models.JSONField(default=dict, blank=True)
    hold_reason = models.TextField(blank=True, null=True)
    prescription_outcome = models.CharField(max_length=30, choices=PrescriptionOutcome.choices, default=PrescriptionOutcome.FULL_PURCHASE, blank=True)
    purchased_outside_reason = models.CharField(max_length=50, choices=PurchasedOutsideReason.choices, blank=True, null=True)
    purchased_outside_notes = models.TextField(blank=True, null=True)
    purchased_outside_at = models.DateTimeField(blank=True, null=True)
    purchased_outside_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='outside_dispenses')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'pharmacy_dispense_orders'
        ordering = ['-created_at']

    def __str__(self):
        return f"Dispense {self.order_number} ({self.settlement_mode}) - ${self.total_amount} [{self.status}]"


class PharmacyDispenseOrderItem(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    dispense_order = models.ForeignKey(PharmacyDispenseOrder, on_delete=models.CASCADE, related_name='items')
    medicine = models.ForeignKey(PharmacyMedicine, on_delete=models.RESTRICT, related_name='dispense_items')
    batch = models.ForeignKey(PharmacyBatch, on_delete=models.SET_NULL, null=True, blank=True, related_name='dispense_items')
    prescribed_quantity = models.IntegerField()
    dispensed_quantity = models.IntegerField(default=0)
    is_dispensed = models.BooleanField(default=False)
    unit_price = models.DecimalField(max_digits=10, decimal_places=2)
    line_total = models.DecimalField(max_digits=10, decimal_places=2)
    dosage_instruction = models.CharField(max_length=255, blank=True, null=True)
    has_allergy_conflict = models.BooleanField(default=False)
    allergy_conflict_note = models.CharField(max_length=255, blank=True, null=True)
    is_picked = models.BooleanField(default=False)
    substituted_medicine = models.ForeignKey(PharmacyMedicine, on_delete=models.SET_NULL, null=True, blank=True, related_name='substitutions')
    substitution_note = models.CharField(max_length=255, blank=True, null=True)

    class Meta:
        db_table = 'pharmacy_dispense_order_items'
        constraints = [
            CheckConstraint(check=Q(prescribed_quantity__gt=0), name='chk_ph_disp_item_rx_qty_gt_0'),
            CheckConstraint(check=Q(dispensed_quantity__gte=0), name='chk_ph_disp_item_dsp_qty_gte_0'),
            CheckConstraint(check=Q(unit_price__gte=0), name='chk_ph_disp_item_price_gte_0'),
        ]

    def __str__(self):
        return f"{self.medicine.name}: {self.dispensed_quantity} units (Batch: {self.batch.batch_number})"


# ==========================================
# 8. OVER-THE-COUNTER (OTC) SALES
# ==========================================

class PharmacyOTCSale(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    sale_number = models.CharField(max_length=50, unique=True, db_index=True)
    customer_name = models.CharField(max_length=150, default='Walk-in Customer')
    customer_phone = models.CharField(max_length=50, blank=True, null=True)
    registered_patient = models.ForeignKey(Patient, on_delete=models.SET_NULL, null=True, blank=True, related_name='otc_sales')
    subtotal_amount = models.DecimalField(max_digits=10, decimal_places=2, default=0.00)
    tax_amount = models.DecimalField(max_digits=10, decimal_places=2, default=0.00)
    total_amount = models.DecimalField(max_digits=10, decimal_places=2, default=0.00)
    payment_mode = models.CharField(max_length=50, default='CASH')
    payment_reference = models.CharField(max_length=100, blank=True, null=True)
    cashier_settled = models.BooleanField(default=True)
    rx_number = models.CharField(max_length=80, blank=True, default='')  # F57: paper prescription the sale was made against
    # F59: discount given, why, and who authorised it (PHARMACIST / PHARMACY_ADMIN / HOSPITAL_ADMIN tier)
    discount_total = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    discount_reason = models.CharField(max_length=255, blank=True, default='')
    discount_tier = models.CharField(max_length=20, blank=True, default='')
    discount_approved_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='approved_otc_discounts')
    prescriber_name = models.CharField(max_length=150, blank=True, default='')
    billing_invoice = models.ForeignKey(Invoice, on_delete=models.SET_NULL, null=True, blank=True, related_name='otc_sales')
    sold_by = models.ForeignKey(User, on_delete=models.RESTRICT, related_name='sold_otc_sales')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'pharmacy_otc_sales'
        ordering = ['-created_at']

    def __str__(self):
        return f"OTC {self.sale_number} - {self.customer_name} (${self.total_amount})"


class PharmacyOTCSaleItem(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    otc_sale = models.ForeignKey(PharmacyOTCSale, on_delete=models.CASCADE, related_name='items')
    medicine = models.ForeignKey(PharmacyMedicine, on_delete=models.RESTRICT)
    batch = models.ForeignKey(PharmacyBatch, on_delete=models.RESTRICT)
    quantity = models.IntegerField()
    unit_price = models.DecimalField(max_digits=10, decimal_places=2)
    tax_rate = models.DecimalField(max_digits=5, decimal_places=2, default=5.00)
    line_total = models.DecimalField(max_digits=10, decimal_places=2)
    discount_percent = models.DecimalField(max_digits=5, decimal_places=2, default=0)  # F59; unit_price is the authorised price

    class Meta:
        db_table = 'pharmacy_otc_sale_items'
        constraints = [
            CheckConstraint(check=Q(quantity__gt=0), name='chk_ph_otc_item_qty_gt_0'),
            CheckConstraint(check=Q(unit_price__gte=0), name='chk_ph_otc_item_price_gte_0'),
        ]

    def __str__(self):
        return f"{self.medicine.name}: {self.quantity} units (${self.line_total})"


# ==========================================
# 9. PHARMACY RETURNS & CREDIT NOTES
# ==========================================

class PharmacyReturn(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    return_number = models.CharField(max_length=50, unique=True, db_index=True)
    original_dispense_order = models.ForeignKey(PharmacyDispenseOrder, on_delete=models.SET_NULL, null=True, blank=True, related_name='returns')
    original_otc_sale = models.ForeignKey('PharmacyOTCSale', on_delete=models.SET_NULL, null=True, blank=True, related_name='returns')
    patient = models.ForeignKey(Patient, on_delete=models.SET_NULL, null=True, blank=True, related_name='pharmacy_returns')
    admission = models.ForeignKey(InpatientAdmission, on_delete=models.SET_NULL, null=True, blank=True, related_name='pharmacy_returns')
    customer_name = models.CharField(max_length=150, blank=True, null=True)
    ward_name = models.CharField(max_length=100, blank=True, null=True)
    bed_number = models.CharField(max_length=50, blank=True, null=True)
    nurse_name = models.CharField(max_length=150, blank=True, null=True)
    item_type = models.CharField(max_length=50, default='Unused')  # 'Damaged', 'Expired', 'Medication changed', 'Unused', 'Discharged', 'CD'
    return_type = models.CharField(max_length=20, choices=ReturnType.choices, default=ReturnType.PATIENT_OPD)
    status = models.CharField(max_length=30, default='Requested', db_index=True)  # Requested, Received, Credited, Quarantined, Destroyed
    billing_refund_number = models.CharField(max_length=50, blank=True, default='')  # F32: Billing refund request raised for it
    total_refund_amount = models.DecimalField(max_digits=10, decimal_places=2, default=0.00)
    credit_note_invoice = models.ForeignKey(Invoice, on_delete=models.SET_NULL, null=True, blank=True, related_name='pharmacy_returns')
    reason = models.TextField()
    notes = models.TextField(blank=True, null=True)
    condition_verified = models.BooleanField(default=True)
    inspection_checks = models.JSONField(default=dict, blank=True)
    disposition = models.CharField(max_length=30, blank=True, null=True)  # 'restock', 'quarantine'
    refund_route = models.CharField(max_length=100, blank=True, null=True)
    rejection_reason = models.TextField(blank=True, null=True)
    non_returnable_note = models.TextField(blank=True, null=True)
    processed_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='processed_returns')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'pharmacy_returns'
        ordering = ['-created_at']

    def __str__(self):
        return f"Return {self.return_number} (${self.total_refund_amount}) - {self.status}"


class PharmacyReturnItem(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    pharmacy_return = models.ForeignKey(PharmacyReturn, on_delete=models.CASCADE, related_name='items')
    dispense_order_item = models.ForeignKey(PharmacyDispenseOrderItem, on_delete=models.SET_NULL, null=True, blank=True, related_name='return_items')
    otc_sale_item = models.ForeignKey('PharmacyOTCSaleItem', on_delete=models.SET_NULL, null=True, blank=True, related_name='return_items')
    medicine = models.ForeignKey(PharmacyMedicine, on_delete=models.RESTRICT)
    batch = models.ForeignKey(PharmacyBatch, on_delete=models.RESTRICT)
    quantity_returned = models.IntegerField()
    refund_unit_price = models.DecimalField(max_digits=10, decimal_places=2)
    line_refund_total = models.DecimalField(max_digits=10, decimal_places=2)
    action = models.CharField(max_length=20, choices=ReturnAction.choices, default=ReturnAction.RESTOCK)
    action_notes = models.TextField(blank=True, null=True)

    class Meta:
        db_table = 'pharmacy_return_items'
        constraints = [
            CheckConstraint(check=Q(quantity_returned__gt=0), name='chk_ph_ret_item_qty_gt_0'),
            CheckConstraint(check=Q(refund_unit_price__gte=0), name='chk_ph_ret_item_price_gte_0'),
        ]

    def __str__(self):
        return f"{self.medicine.name}: {self.quantity_returned} units ({self.action})"


# ==========================================
# 10. CONTROLLED DRUG REGISTER (STATUTORY LOG)
# ==========================================

class PharmacyControlledDrugRegister(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    entry_number = models.CharField(max_length=50, unique=True, db_index=True)
    medicine = models.ForeignKey(PharmacyMedicine, on_delete=models.RESTRICT, related_name='controlled_register_entries')
    batch = models.ForeignKey(PharmacyBatch, on_delete=models.RESTRICT, related_name='controlled_register_entries')
    patient = models.ForeignKey(Patient, on_delete=models.SET_NULL, null=True, blank=True, related_name='controlled_drug_entries')
    prescribing_doctor_name = models.CharField(max_length=150)
    doctor_license_number = models.CharField(max_length=100)
    quantity_dispensed = models.IntegerField()
    balance_stock_after = models.IntegerField()
    primary_pharmacist = models.ForeignKey(User, on_delete=models.RESTRICT, related_name='primary_controlled_dispenses')
    witness_staff = models.ForeignKey(User, on_delete=models.RESTRICT, related_name='witnessed_controlled_dispenses')
    witness_role = models.CharField(max_length=50, default='Head Nurse / Pharmacist')
    dispense_order = models.ForeignKey(PharmacyDispenseOrder, on_delete=models.SET_NULL, null=True, blank=True, related_name='controlled_register_entries')
    rx_number = models.CharField(max_length=50, blank=True, null=True, db_index=True)
    remarks = models.TextField(blank=True, null=True)
    vault_location = models.CharField(max_length=100, blank=True, null=True, default='Vault Safe A (Dual Key)')
    discrepancy_noted = models.BooleanField(default=False)
    discrepancy_notes = models.TextField(blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        db_table = 'pharmacy_controlled_drug_register'
        ordering = ['-created_at']
        constraints = [
            CheckConstraint(check=Q(quantity_dispensed__gt=0), name='chk_ph_ctrl_disp_qty_gt_0'),
            CheckConstraint(check=Q(balance_stock_after__gte=0), name='chk_ph_ctrl_bal_after_gte_0'),
        ]

    def __str__(self):
        return f"Narcotic Log {self.entry_number}: {self.medicine.name} ({self.quantity_dispensed} dispensed, Balance: {self.balance_stock_after})"


class PharmacyVaultReconciliation(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    reconciliation_number = models.CharField(max_length=50, unique=True, db_index=True)
    medicine = models.ForeignKey(PharmacyMedicine, on_delete=models.RESTRICT, related_name='vault_reconciliations')
    batch = models.ForeignKey(PharmacyBatch, on_delete=models.RESTRICT, related_name='vault_reconciliations')
    register_balance = models.IntegerField()
    physical_count = models.IntegerField()
    variance = models.IntegerField()  # physical_count - register_balance
    status = models.CharField(max_length=30, default='Reconciled', db_index=True)  # 'Reconciled', 'Discrepancy'
    discrepancy_reason = models.TextField(blank=True, null=True)
    vault_location = models.CharField(max_length=100, default='Vault Safe A (Dual Key)')
    performed_by = models.ForeignKey(User, on_delete=models.RESTRICT, related_name='performed_reconciliations')
    witness_staff = models.ForeignKey(User, on_delete=models.RESTRICT, related_name='witnessed_reconciliations')
    witness_role = models.CharField(max_length=100, default='Head Nurse / Shift Incharge')
    reconciled_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        db_table = 'pharmacy_vault_reconciliations'
        ordering = ['-reconciled_at']

    def __str__(self):
        return f"Vault Rec {self.reconciliation_number}: {self.medicine.name} ({self.status}, Var: {self.variance})"


# ==========================================
# 11. GOODS RECEIPTS & ITEMS (GRN VERIFICATION)
# ==========================================

# ==========================================
# 12. STOCK ADJUSTMENTS (RECONCILIATION & DAMAGE)
# ==========================================

# ==========================================
# 13. TRANSFER REQUESTS (INTERNAL MOVEMENTS)
# ==========================================

# ==========================================
# 14. PHARMACY COUNTER SHIFT & CASH DRAWER
# ==========================================

class ShiftType(models.TextChoices):
    MORNING = 'MORNING', 'Morning (07:00 - 15:00)'
    EVENING = 'EVENING', 'Evening (15:00 - 23:00)'
    NIGHT = 'NIGHT', 'Night (23:00 - 07:00)'

class PharmacyCounterShift(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    counter_name = models.CharField(max_length=50, default='Counter 2 · Main OPD')
    pharmacist = models.ForeignKey(User, on_delete=models.RESTRICT, related_name='pharmacy_shifts')
    shift_date = models.DateField(default=timezone.now)
    shift_type = models.CharField(max_length=20, choices=ShiftType.choices, default=ShiftType.MORNING)
    opening_float = models.DecimalField(max_digits=10, decimal_places=2, default=2000.00)
    cash_collected = models.DecimalField(max_digits=10, decimal_places=2, default=0.00)
    card_collected = models.DecimalField(max_digits=10, decimal_places=2, default=0.00)
    upi_collected = models.DecimalField(max_digits=10, decimal_places=2, default=0.00)
    refunds_paid = models.DecimalField(max_digits=10, decimal_places=2, default=0.00)
    is_closed = models.BooleanField(default=False)
    opened_at = models.DateTimeField(auto_now_add=True)
    closed_at = models.DateTimeField(null=True, blank=True)
    closing_notes = models.TextField(blank=True, null=True)

    class Meta:
        db_table = 'pharmacy_counter_shifts'
        ordering = ['-opened_at']

    def __str__(self):
        return f"{self.counter_name} - {self.shift_type} ({self.shift_date}) [{self.pharmacist.username}]"


# ==========================================
# 15. PHARMACY DUTY SCHEDULING (PHASE 8)
# ==========================================

class PharmacyDutySchedule(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    schedule_code = models.CharField(max_length=50, unique=True, db_index=True)
    day_label = models.CharField(max_length=50, default='Today')
    shift_slot = models.CharField(max_length=100, default='Morning · 07:00–15:00')
    shift_date = models.DateField(default=timezone.now, db_index=True)
    shift_type = models.CharField(max_length=20, choices=ShiftType.choices, default=ShiftType.MORNING)
    area = models.CharField(max_length=100)
    required_staff_count = models.IntegerField(default=2)
    assigned_staff = models.ManyToManyField(User, blank=True, related_name='pharmacy_duty_assignments')
    status = models.CharField(max_length=30, default='Covered')
    notes = models.TextField(blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'pharmacy_duty_schedules'
        ordering = ['shift_date', 'shift_type']

    def __str__(self):
        return f"{self.schedule_code}: {self.area} ({self.shift_slot}) - {self.status}"


# ==========================================
# 16. GOVERNANCE AUDIT LOGS (PHASE 8)
# ==========================================

class PharmacyGovernanceAuditLog(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    timestamp = models.DateTimeField(default=timezone.now, db_index=True)
    user = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='pharmacy_governance_logs')
    user_name = models.CharField(max_length=150)
    terminal = models.CharField(max_length=50, default='OPD-C2')
    action = models.CharField(max_length=200)
    entity_reference = models.CharField(max_length=200)
    severity = models.CharField(max_length=30, default='Info', db_index=True)
    details = models.TextField()
    metadata = models.JSONField(default=dict, blank=True)

    class Meta:
        db_table = 'pharmacy_governance_audit_logs'
        ordering = ['-timestamp']

    def __str__(self):
        return f"[{self.severity}] {self.action} by {self.user_name} ({self.entity_reference})"


# ==========================================
# 17. DEPARTMENT SETTINGS (PHASE 8)
# ==========================================

class PharmacyDepartmentSetting(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    setting_key = models.CharField(max_length=50, unique=True, db_index=True)
    name = models.CharField(max_length=200)
    scope = models.CharField(max_length=100)
    value_type = models.CharField(max_length=20, default='BOOLEAN')
    boolean_val = models.BooleanField(null=True, blank=True)
    string_val = models.CharField(max_length=200, blank=True, null=True)
    description = models.TextField(blank=True, null=True)
    last_changed_by = models.CharField(max_length=150, default='Dr. Pooja Shah · Chief Pharmacist')
    last_changed_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = 'pharmacy_department_settings'
        ordering = ['name']

    def __str__(self):
        return f"{self.name} ({self.scope}) = {self.boolean_val if self.value_type == 'BOOLEAN' else self.string_val}"


