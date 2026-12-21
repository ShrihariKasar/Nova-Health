"""The hospital stock ledger (central inventory plan, phase 1).

Moved here unchanged from the Pharmacy app (M1): the tables keep their names, so no data moved. Class names keep their
"Pharmacy" prefix; renaming is not part of the move."""
import uuid

from django.db import models
from django.db.models import Q, F, CheckConstraint

from apps.accounts.models import User


class MedicineCategory(models.TextChoices):
    TABLET = 'TABLET', 'Tablet'
    CAPSULE = 'CAPSULE', 'Capsule'
    SYRUP = 'SYRUP', 'Syrup'
    INJECTION = 'INJECTION', 'Injection'
    IV_FLUID = 'IV_FLUID', 'IV Fluid'
    OINTMENT = 'OINTMENT', 'Ointment'
    INHALER = 'INHALER', 'Inhaler'
    DROPS = 'DROPS', 'Drops'
    OTHER = 'OTHER', 'Other'


class PRPriority(models.TextChoices):
    ROUTINE = 'ROUTINE', 'Routine'
    URGENT = 'URGENT', 'Urgent'
    EMERGENCY_STAT = 'EMERGENCY_STAT', 'Emergency / STAT'


class PRStatus(models.TextChoices):
    DRAFT = 'Draft', 'Draft'
    PENDING_APPROVAL = 'Pending approval', 'Pending approval'
    APPROVED = 'Approved', 'Approved'
    PO_ISSUED = 'PO issued', 'PO issued'
    RECEIVING = 'Receiving', 'Receiving'
    CLOSED = 'Closed', 'Closed'
    REJECTED = 'Rejected', 'Rejected'
    # Legacy aliases
    SUBMITTED = 'SUBMITTED', 'Submitted'
    UNDER_REVIEW = 'UNDER_REVIEW', 'Under Review'
    CONVERTED_TO_PO = 'CONVERTED_TO_PO', 'Converted to PO'


class POStatus(models.TextChoices):
    DRAFT = 'DRAFT', 'Draft'
    ISSUED = 'ISSUED', 'Issued to Supplier'
    PARTIALLY_RECEIVED = 'PARTIALLY_RECEIVED', 'Partially Received'
    COMPLETED = 'COMPLETED', 'Completed'
    CANCELLED = 'CANCELLED', 'Cancelled'


class BatchStatus(models.TextChoices):
    ACTIVE = 'Active', 'Active'
    DEPLETED = 'Depleted', 'Depleted'
    EXPIRED = 'Expired', 'Expired'
    QUARANTINED = 'Quarantined', 'Quarantined'
    RETURNED = 'Return', 'Return to Supplier'
    WRITE_OFF = 'Write-off', 'Marked Write-off'
    RECALLED = 'Recalled', 'Recalled'


class StockTransactionType(models.TextChoices):
    RECEIVE_PO = 'RECEIVE_PO', 'Receive Purchase Order'
    DISPENSE_OPD = 'DISPENSE_OPD', 'Dispense OPD Prescription'
    ISSUE_IPD = 'ISSUE_IPD', 'Issue Inpatient Ward Request'
    SALE_OTC = 'SALE_OTC', 'Over-The-Counter Sale'
    RETURN_RESTOCK = 'RETURN_RESTOCK', 'Return & Restock'
    RETURN_QUARANTINE = 'RETURN_QUARANTINE', 'Return & Quarantine'
    AUDIT_ADJUSTMENT = 'AUDIT_ADJUSTMENT', 'Audit Count Adjustment'
    EXPIRED_DISPOSAL = 'EXPIRED_DISPOSAL', 'Expired Disposal'
    TRANSFER_OUT = 'TRANSFER_OUT', 'Internal Transfer Out'
    TRANSFER_IN = 'TRANSFER_IN', 'Internal Transfer In'
    CONSUMPTION = 'CONSUMPTION', 'Used by a department'          # phase 3: e.g. lab reagents
    OPENING_STOCK = 'OPENING_STOCK', 'Opening stock (approved count)'  # phase 3: M5


class GoodsReceiptStatus(models.TextChoices):
    PENDING_QC = 'Pending QC', 'Pending QC'
    POSTED = 'Posted', 'Posted'
    REJECTED = 'Rejected', 'Rejected'


class AdjustmentStatus(models.TextChoices):
    PENDING_APPROVAL = 'Pending approval', 'Pending approval'
    POSTED = 'Posted', 'Posted'
    REJECTED = 'Rejected', 'Rejected'


class TransferStatus(models.TextChoices):
    REQUESTED = 'Requested', 'Requested'
    DISPATCHED = 'Dispatched', 'Dispatched'
    RECEIVED = 'Received', 'Received'
    CANCELLED = 'Cancelled', 'Cancelled'


# ==========================================
# PHASE 3: one item list (plan §7.1). Lab reagents, consumables and calibrators are items too. Pharmacy code keeps
# using `.objects`, which shows medicines only, so Pharmacy screens, searches, reorders and KPIs are unchanged; the
# stock service and Inventory use `.all_items` / `.all_batches` / `.all_movements` (the default managers).
# ==========================================

class ItemType(models.TextChoices):
    MEDICINE = 'MEDICINE', 'Medicine'
    REAGENT = 'REAGENT', 'Reagent'
    CONSUMABLE = 'CONSUMABLE', 'Consumable'
    CALIBRATOR = 'CALIBRATOR', 'Calibrator'
    IMPLANT = 'IMPLANT', 'Implant'
    EQUIPMENT_SPARE = 'EQUIPMENT_SPARE', 'Equipment spare'


class MedicinesOnly(models.Manager):
    def get_queryset(self):
        return super().get_queryset().filter(item_type=ItemType.MEDICINE)


class MedicineBatchesOnly(models.Manager):
    def get_queryset(self):
        return super().get_queryset().filter(medicine__item_type=ItemType.MEDICINE)


class MedicineMovementsOnly(models.Manager):
    def get_queryset(self):
        return super().get_queryset().filter(medicine__item_type=ItemType.MEDICINE)



class PharmacyMedicine(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    item_code = models.CharField(max_length=50, unique=True, db_index=True)
    name = models.CharField(max_length=200, db_index=True)
    generic_name = models.CharField(max_length=200, db_index=True, blank=True, null=True)
    category = models.CharField(max_length=50, choices=MedicineCategory.choices, default=MedicineCategory.TABLET, db_index=True)
    therapeutic_class = models.CharField(max_length=100, db_index=True, blank=True, null=True)
    strength = models.CharField(max_length=50, blank=True, null=True)
    unit_of_measure = models.CharField(max_length=20, default='TABLET')
    unit_price = models.DecimalField(max_digits=10, decimal_places=2, default=0.00)
    cost_price = models.DecimalField(max_digits=10, decimal_places=2, default=0.00)
    reorder_level = models.IntegerField(default=50)
    reorder_quantity = models.IntegerField(default=200)
    requires_prescription = models.BooleanField(default=True)
    is_high_risk = models.BooleanField(default=False)
    is_narcotic = models.BooleanField(default=False, db_index=True)
    schedule = models.CharField(max_length=20, default='H', db_index=True)
    is_cold_chain = models.BooleanField(default=False)
    default_supplier = models.ForeignKey('PharmacySupplier', on_delete=models.SET_NULL, null=True, blank=True, related_name='supplied_medicines')
    known_allergens = models.JSONField(default=list, blank=True)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    # phase 3 (plan §7.1): what kind of item, and whether it is ever charged to a patient (the price stays in Billing)
    item_type = models.CharField(max_length=20, choices=ItemType.choices, default=ItemType.MEDICINE, db_index=True)
    is_billable = models.BooleanField(default=True)
    # 12 Nov 2026: the brand and its maker (the doctor sees them), and the item a duplicate was merged into (items.py)
    brand = models.CharField(max_length=120, blank=True, null=True)
    manufacturer = models.CharField(max_length=120, blank=True, null=True)
    merged_into = models.ForeignKey('self', on_delete=models.PROTECT, null=True, blank=True, related_name='merged_items')

    all_items = models.Manager()   # default: every item (stock service, Inventory)
    objects = MedicinesOnly()      # Pharmacy: medicines only

    class Meta:
        db_table = 'pharmacy_medicines'
        ordering = ['name']
        constraints = [
            CheckConstraint(check=Q(unit_price__gte=0), name='chk_ph_med_unit_price_gte_0'),
            CheckConstraint(check=Q(cost_price__gte=0), name='chk_ph_med_cost_price_gte_0'),
            CheckConstraint(check=Q(reorder_level__gte=0), name='chk_ph_med_reorder_level_gte_0'),
            CheckConstraint(check=Q(reorder_quantity__gt=0), name='chk_ph_med_reorder_qty_gt_0'),
        ]

    def __str__(self):
        return f"{self.name} ({self.item_code}) - ${self.unit_price}"


class PharmacySupplier(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    supplier_code = models.CharField(max_length=50, unique=True, db_index=True)
    name = models.CharField(max_length=200, db_index=True)
    category = models.CharField(max_length=150, default='General formulary')
    contact_person = models.CharField(max_length=150, blank=True, null=True)
    phone = models.CharField(max_length=50)
    email = models.CharField(max_length=100, blank=True, null=True, db_index=True)
    drug_license_number = models.CharField(max_length=100)
    tax_number = models.CharField(max_length=100, blank=True, null=True)
    payment_terms_days = models.IntegerField(default=30)
    lead_time_days = models.IntegerField(default=3)
    on_time_delivery_rate = models.DecimalField(max_digits=5, decimal_places=2, default=95.00)
    status = models.CharField(max_length=30, default='Active')
    address = models.TextField(blank=True, null=True)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    # phase 3 (M4): the one supplier list; its Accounts vendor record (matched by name, or linked by a person)
    accounts_vendor = models.ForeignKey('accounting.VendorMirror', on_delete=models.SET_NULL, null=True, blank=True,
                                        related_name='suppliers')

    class Meta:
        db_table = 'pharmacy_suppliers'
        ordering = ['name']
        constraints = [
            CheckConstraint(check=Q(payment_terms_days__gte=0), name='chk_ph_supp_pay_terms_gte_0'),
        ]

    def __str__(self):
        return f"{self.name} ({self.supplier_code})"


class PharmacyPurchaseRequest(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    pr_number = models.CharField(max_length=50, unique=True, db_index=True)
    requested_by = models.ForeignKey(User, on_delete=models.RESTRICT, related_name='pharmacy_purchase_requests')
    supplier = models.ForeignKey(PharmacySupplier, on_delete=models.SET_NULL, null=True, blank=True, related_name='purchase_requests')
    priority = models.CharField(max_length=30, choices=PRPriority.choices, default=PRPriority.ROUTINE)
    status = models.CharField(max_length=30, choices=PRStatus.choices, default=PRStatus.DRAFT, db_index=True)
    purchase_order_number = models.CharField(max_length=50, blank=True, null=True)
    goods_receipt_number = models.CharField(max_length=50, blank=True, null=True)
    workflow_stage = models.IntegerField(default=1)
    history_timestamps = models.JSONField(default=dict, blank=True)
    notes = models.TextField(blank=True, null=True)
    approved_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='approved_purchase_requests')
    approved_at = models.DateTimeField(null=True, blank=True)
    rejection_reason = models.TextField(blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    # phase 3: the department buying (empty = Pharmacy, as before); its goods are received at that department's store
    department = models.ForeignKey('organization.Department', on_delete=models.PROTECT, null=True, blank=True, related_name='+')

    class Meta:
        db_table = 'pharmacy_purchase_requests'
        ordering = ['-created_at']

    def __str__(self):
        return f"PR {self.pr_number} ({self.status}) - Priority: {self.priority}"


class PharmacyPurchaseRequestItem(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    purchase_request = models.ForeignKey(PharmacyPurchaseRequest, on_delete=models.CASCADE, related_name='items')
    medicine = models.ForeignKey(PharmacyMedicine, on_delete=models.RESTRICT, related_name='pr_items')
    requested_quantity = models.IntegerField()
    estimated_unit_cost = models.DecimalField(max_digits=10, decimal_places=2, default=0.00)

    class Meta:
        db_table = 'pharmacy_purchase_request_items'
        constraints = [
            CheckConstraint(check=Q(requested_quantity__gt=0), name='chk_ph_pr_item_qty_gt_0'),
            CheckConstraint(check=Q(estimated_unit_cost__gte=0), name='chk_ph_pr_item_est_cost_gte_0'),
        ]

    def __str__(self):
        return f"{self.medicine.name}: {self.requested_quantity} units"


class PharmacyPurchaseOrder(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    po_number = models.CharField(max_length=50, unique=True, db_index=True)
    purchase_request = models.ForeignKey(PharmacyPurchaseRequest, on_delete=models.SET_NULL, null=True, blank=True, related_name='purchase_orders')
    supplier = models.ForeignKey(PharmacySupplier, on_delete=models.RESTRICT, related_name='purchase_orders')
    approved_by = models.ForeignKey(User, on_delete=models.RESTRICT, related_name='dispatched_purchase_orders')
    status = models.CharField(max_length=30, choices=POStatus.choices, default=POStatus.ISSUED, db_index=True)
    total_order_amount = models.DecimalField(max_digits=12, decimal_places=2, default=0.00)
    expected_delivery_date = models.DateField(null=True, blank=True)
    notes = models.TextField(blank=True, null=True)
    issued_at = models.DateTimeField(auto_now_add=True)
    completed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = 'pharmacy_purchase_orders'
        ordering = ['-issued_at']

    def __str__(self):
        return f"PO {self.po_number} -> {self.supplier.name} (${self.total_order_amount})"


class PharmacyPurchaseOrderItem(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    purchase_order = models.ForeignKey(PharmacyPurchaseOrder, on_delete=models.CASCADE, related_name='items')
    medicine = models.ForeignKey(PharmacyMedicine, on_delete=models.RESTRICT, related_name='po_items')
    ordered_quantity = models.IntegerField()
    received_quantity = models.IntegerField(default=0)
    agreed_unit_price = models.DecimalField(max_digits=10, decimal_places=2)
    subtotal_amount = models.DecimalField(max_digits=12, decimal_places=2, default=0.00)

    class Meta:
        db_table = 'pharmacy_purchase_order_items'
        constraints = [
            CheckConstraint(check=Q(ordered_quantity__gt=0), name='chk_ph_po_item_ord_qty_gt_0'),
            CheckConstraint(check=Q(received_quantity__gte=0), name='chk_ph_po_item_rec_qty_gte_0'),
            CheckConstraint(check=Q(agreed_unit_price__gte=0), name='chk_ph_po_item_price_gte_0'),
        ]

    def __str__(self):
        return f"{self.medicine.name} (Ordered: {self.ordered_quantity}, Recv: {self.received_quantity})"


class PharmacyBatch(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    medicine = models.ForeignKey(PharmacyMedicine, on_delete=models.RESTRICT, related_name='batches')
    purchase_order = models.ForeignKey(PharmacyPurchaseOrder, on_delete=models.SET_NULL, null=True, blank=True, related_name='batches')
    supplier = models.ForeignKey(PharmacySupplier, on_delete=models.SET_NULL, null=True, blank=True, related_name='batches')
    batch_number = models.CharField(max_length=100, db_index=True)
    manufacturing_date = models.DateField()
    expiry_date = models.DateField(db_index=True)
    initial_quantity = models.IntegerField()
    available_quantity = models.IntegerField()
    reserved_quantity = models.IntegerField(default=0)
    cost_price = models.DecimalField(max_digits=10, decimal_places=2)
    mrp_price = models.DecimalField(max_digits=10, decimal_places=2, default=0.00)
    storage_location = models.CharField(max_length=100, default='Central Store - Main Rack')
    grn_reference = models.CharField(max_length=50, blank=True, null=True, db_index=True)
    is_quarantined = models.BooleanField(default=False)
    status = models.CharField(max_length=30, choices=BatchStatus.choices, default=BatchStatus.ACTIVE, db_index=True)
    received_by = models.ForeignKey(User, on_delete=models.RESTRICT, related_name='received_batches')
    created_at = models.DateTimeField(auto_now_add=True)

    all_batches = models.Manager()   # default: every item's batches
    objects = MedicineBatchesOnly()  # Pharmacy: medicine batches only

    class Meta:
        db_table = 'pharmacy_batches'
        ordering = ['expiry_date', 'created_at']
        indexes = [
            models.Index(fields=['medicine', 'expiry_date', 'available_quantity'], name='idx_ph_batch_fefo'),
        ]
        constraints = [
            CheckConstraint(check=Q(initial_quantity__gt=0), name='chk_ph_batch_init_qty_gt_0'),
            CheckConstraint(check=Q(available_quantity__gte=0), name='chk_ph_batch_avail_qty_gte_0'),
            CheckConstraint(check=Q(reserved_quantity__gte=0), name='chk_ph_batch_res_qty_gte_0'),
            CheckConstraint(check=Q(cost_price__gte=0), name='chk_ph_batch_cost_price_gte_0'),
            CheckConstraint(check=Q(expiry_date__gte=F('manufacturing_date')), name='chk_ph_batch_exp_gte_mfg'),
        ]

    def __str__(self):
        return f"{self.medicine.name} (Batch: {self.batch_number}, Exp: {self.expiry_date}, Avail: {self.available_quantity})"


class PharmacyStockTransaction(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    medicine = models.ForeignKey(PharmacyMedicine, on_delete=models.RESTRICT, related_name='stock_transactions')
    batch = models.ForeignKey(PharmacyBatch, on_delete=models.RESTRICT, null=True, blank=True, related_name='stock_transactions')
    transaction_type = models.CharField(max_length=30, choices=StockTransactionType.choices, db_index=True)
    quantity_delta = models.IntegerField()  # Positive for additions, negative for deductions
    balance_after = models.IntegerField()
    reference_type = models.CharField(max_length=50)  # e.g., 'PURCHASE_ORDER', 'DISPENSE_ORDER', 'OTC_SALE', 'RETURN'
    reference_id = models.UUIDField(null=True, blank=True)
    reason_or_notes = models.TextField(blank=True, null=True)
    performed_by = models.ForeignKey(User, on_delete=models.RESTRICT, related_name='pharmacy_stock_transactions')
    # phase 1 (M2): written by the stock service. The location whose balance this movement changed, and that balance
    # afterwards. Empty on movements recorded before the stock service (they precede the balance's opening figure).
    location = models.ForeignKey('InventoryLocation', on_delete=models.RESTRICT, null=True, blank=True, related_name='movements')
    location_balance_after = models.IntegerField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    all_movements = models.Manager()   # default: every item's movements
    objects = MedicineMovementsOnly()  # Pharmacy: medicine movements only

    class Meta:
        db_table = 'pharmacy_stock_transactions'
        ordering = ['-created_at']

    def __str__(self):
        return f"StockTx {self.transaction_type}: {self.medicine.name} ({self.quantity_delta:+d} -> Balance: {self.balance_after})"


class PharmacyGoodsReceipt(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    grn_number = models.CharField(max_length=50, unique=True, db_index=True)
    supplier = models.ForeignKey(PharmacySupplier, on_delete=models.RESTRICT, related_name='goods_receipts')
    purchase_order = models.ForeignKey(PharmacyPurchaseOrder, on_delete=models.SET_NULL, null=True, blank=True, related_name='goods_receipts')
    purchase_request = models.ForeignKey(PharmacyPurchaseRequest, on_delete=models.SET_NULL, null=True, blank=True, related_name='goods_receipts')
    invoice_number = models.CharField(max_length=100, db_index=True)
    is_cold_chain = models.BooleanField(default=False)
    status = models.CharField(max_length=30, choices=GoodsReceiptStatus.choices, default=GoodsReceiptStatus.PENDING_QC, db_index=True)
    qc_checks = models.JSONField(default=dict, blank=True)
    received_by = models.ForeignKey(User, on_delete=models.RESTRICT, related_name='received_goods_receipts')
    notes = models.TextField(blank=True, null=True)
    received_at = models.DateTimeField(auto_now_add=True)
    posted_at = models.DateTimeField(null=True, blank=True)
    # phase 2b: the store that receives it (direct delivery to a department; default the Pharmacy Store; a controlled
    # drug always goes to the vault), and the emergency purchase it records (no purchase order)
    receive_location = models.ForeignKey('InventoryLocation', on_delete=models.RESTRICT, null=True, blank=True, related_name='+')
    exception_purchase = models.OneToOneField('ExceptionPurchase', on_delete=models.RESTRICT, null=True, blank=True,
                                              related_name='goods_receipt')

    class Meta:
        db_table = 'pharmacy_goods_receipts'
        ordering = ['-received_at']

    def __str__(self):
        return f"{self.grn_number} ({self.status}) - {self.supplier.name}"


class PharmacyGoodsReceiptItem(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    goods_receipt = models.ForeignKey(PharmacyGoodsReceipt, on_delete=models.CASCADE, related_name='lines')
    medicine = models.ForeignKey(PharmacyMedicine, on_delete=models.RESTRICT, related_name='grn_items')
    batch_number = models.CharField(max_length=100)
    expiry_date = models.DateField()
    received_quantity = models.IntegerField()
    unit_cost = models.DecimalField(max_digits=10, decimal_places=2)

    class Meta:
        db_table = 'pharmacy_goods_receipt_items'
        constraints = [
            CheckConstraint(check=Q(received_quantity__gt=0), name='chk_ph_grn_item_qty_gt_0'),
            CheckConstraint(check=Q(unit_cost__gte=0), name='chk_ph_grn_item_cost_gte_0'),
        ]

    def __str__(self):
        return f"{self.medicine.name} (Batch: {self.batch_number}, Qty: {self.received_quantity})"


class PharmacyStockAdjustment(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    adjustment_number = models.CharField(max_length=50, unique=True, db_index=True)
    medicine = models.ForeignKey(PharmacyMedicine, on_delete=models.RESTRICT, related_name='stock_adjustments')
    batch = models.ForeignKey(PharmacyBatch, on_delete=models.RESTRICT, related_name='stock_adjustments')
    quantity_delta = models.IntegerField()  # Negative for deductions (damage/loss), positive for surplus
    reason = models.CharField(max_length=100)  # 'Physical count', 'Damage', 'Expired'
    status = models.CharField(max_length=30, choices=AdjustmentStatus.choices, default=AdjustmentStatus.POSTED, db_index=True)
    note = models.TextField(blank=True, null=True)
    adjusted_by = models.ForeignKey(User, on_delete=models.RESTRICT, related_name='initiated_adjustments')
    approved_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='approved_stock_adjustments')
    # controlled-drug stock-take: the counted quantity, the witness to the count, and the register balance it corrects
    physical_count = models.IntegerField(null=True, blank=True)
    register_balance = models.IntegerField(null=True, blank=True)
    witness = models.ForeignKey(User, on_delete=models.RESTRICT, null=True, blank=True, related_name='witnessed_stock_adjustments')
    # count at any location (phase 6 gap L3.3): where the batch was counted; empty = its home location in the Pharmacy
    location = models.ForeignKey('InventoryLocation', on_delete=models.RESTRICT, null=True, blank=True, related_name='counts')
    required_level = models.CharField(max_length=30, blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)
    posted_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = 'pharmacy_stock_adjustments'
        ordering = ['-created_at']

    def __str__(self):
        return f"{self.adjustment_number} ({self.status}): {self.medicine.name} {self.quantity_delta:+d} ({self.reason})"


class PharmacyTransferRequest(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    transfer_number = models.CharField(max_length=50, unique=True, db_index=True)
    medicine = models.ForeignKey(PharmacyMedicine, on_delete=models.RESTRICT, related_name='transfers')
    quantity = models.IntegerField()
    destination = models.CharField(max_length=100)  # 'OPD Counter 1', 'OPD Counter 2', 'IPD store', 'ICU satellite'
    # phase 2 (P8): the real place it goes; its stock arrives there through an in-transit stock transfer
    destination_location = models.ForeignKey('InventoryLocation', on_delete=models.RESTRICT, null=True, blank=True, related_name='+')
    stock_transfer = models.OneToOneField('StockTransfer', on_delete=models.SET_NULL, null=True, blank=True, related_name='legacy_request')
    requested_by = models.ForeignKey(User, on_delete=models.RESTRICT, related_name='requested_transfers')
    status = models.CharField(max_length=30, choices=TransferStatus.choices, default=TransferStatus.REQUESTED, db_index=True)
    dispatched_batch = models.ForeignKey(PharmacyBatch, on_delete=models.SET_NULL, null=True, blank=True, related_name='dispatched_transfers')
    dispatched_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='dispatched_transfers')
    dispatched_at = models.DateTimeField(null=True, blank=True)
    received_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='received_transfers')
    received_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'pharmacy_transfer_requests'
        ordering = ['-created_at']
        constraints = [
            CheckConstraint(check=Q(quantity__gt=0), name='chk_ph_tr_qty_gt_0'),
        ]

    def __str__(self):
        return f"{self.transfer_number} ({self.status}): {self.medicine.name} × {self.quantity} -> {self.destination}"


# ==========================================
# PHASE 1: department set-up, locations, stock balances (central inventory plan §6, §7.2, §7.4)
# ==========================================

class LocationType(models.TextChoices):
    CENTRAL_STORE = 'CENTRAL_STORE', 'Central store'
    DEPARTMENT_STORE = 'DEPARTMENT_STORE', 'Department store'
    COUNTER = 'COUNTER', 'Counter'
    WARD = 'WARD', 'Ward'
    VAULT = 'VAULT', 'Vault'
    TRANSIT = 'TRANSIT', 'In transit'


class InventoryLocation(models.Model):
    """A real place where stock is kept. Closed (inactive), never deleted. Who may move stock in or out is decided in
    apps/inventory/access.py; a restricted location (the vault) admits only named roles and profiles."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    code = models.CharField(max_length=30, unique=True)
    name = models.CharField(max_length=100)
    department = models.ForeignKey('organization.Department', on_delete=models.PROTECT, related_name='stock_locations')
    location_type = models.CharField(max_length=30, choices=LocationType.choices)
    is_restricted = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True)
    provisional = models.BooleanField(default=False)  # proposed, waiting for the hospital to confirm it (plan §19.2)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'inventory_locations'
        ordering = ['code']

    def __str__(self):
        return f'{self.code} {self.name}'


class StockBalance(models.Model):
    """Quantity of one batch at one location. NOT LIVE YET: until the shared stock service is built (and the setting
    `stock_service_live` is switched on), PharmacyBatch.available_quantity stays the authoritative stock figure and
    nothing may read these rows as stock. `opening_quantity` is the balance taken over when the row was opened; from
    then on quantity = opening_quantity + the movements recorded at this location."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    batch = models.ForeignKey(PharmacyBatch, on_delete=models.RESTRICT, related_name='balances')
    location = models.ForeignKey(InventoryLocation, on_delete=models.RESTRICT, related_name='balances')
    quantity = models.IntegerField(default=0)
    reserved_quantity = models.IntegerField(default=0)
    opening_quantity = models.IntegerField(default=0)
    opened_at = models.DateTimeField(auto_now_add=True)
    # phase 5 (prepared, switched off): the daily summary that carried this opening figure to the accounts
    opening_posted_on = models.DateField(null=True, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'inventory_stock_balances'
        constraints = [
            models.UniqueConstraint(fields=['batch', 'location'], name='uq_inv_balance_batch_location'),
            CheckConstraint(check=Q(quantity__gte=0), name='chk_inv_balance_qty_gte_0'),
            CheckConstraint(check=Q(reserved_quantity__gte=0), name='chk_inv_balance_res_gte_0'),
        ]


class InventorySetting(models.Model):
    """Inventory department settings. `provisional` marks a default still waiting for the hospital's confirmation
    (plan §19.2)."""
    key = models.CharField(max_length=60, primary_key=True)
    value = models.JSONField()
    description = models.CharField(max_length=255)
    provisional = models.BooleanField(default=True)
    updated_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'inventory_settings'
        ordering = ['key']


class InventoryProfile(models.TextChoices):
    DEPARTMENT_ADMIN = 'DEPARTMENT_ADMIN', 'Inventory Department Admin'
    MANAGER = 'MANAGER', 'Inventory Manager'
    STOREKEEPER = 'STOREKEEPER', 'Storekeeper'
    PROCUREMENT = 'PROCUREMENT', 'Procurement Officer'
    STOCK_CONTROLLER = 'STOCK_CONTROLLER', 'Stock Controller'
    REQUESTER = 'REQUESTER', 'Department Requester'
    APPROVER = 'APPROVER', 'Department Approver'


class InventoryProfileAssignment(models.Model):
    """A permission profile given to a person (plan §6.2) by a Hospital Admin, with a reason; audited. People keep
    their staff record and login. Requester and Approver name the department they act for. Ended, never deleted."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(User, on_delete=models.PROTECT, related_name='inventory_profiles')
    profile = models.CharField(max_length=30, choices=InventoryProfile.choices)
    department = models.ForeignKey('organization.Department', on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    is_active = models.BooleanField(default=True)
    assigned_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name='+')
    assigned_at = models.DateTimeField(auto_now_add=True)
    ended_by = models.ForeignKey(User, on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    ended_at = models.DateTimeField(null=True, blank=True)
    reason = models.CharField(max_length=255)

    class Meta:
        db_table = 'inventory_profile_assignments'
        ordering = ['-assigned_at']


# ==========================================
# PHASE 2: reorder rules, requisitions, transfers (central inventory plan §6.3, §7.6, §11)
# ==========================================

class ReorderRule(models.Model):
    """Minimum / maximum for one item at one location. Below the minimum, the store tops it up to the maximum."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    item = models.ForeignKey(PharmacyMedicine, on_delete=models.RESTRICT, related_name='reorder_rules')
    location = models.ForeignKey(InventoryLocation, on_delete=models.RESTRICT, related_name='reorder_rules')
    min_quantity = models.PositiveIntegerField()
    max_quantity = models.PositiveIntegerField()
    is_active = models.BooleanField(default=True)
    updated_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name='+')
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'inventory_reorder_rules'
        constraints = [models.UniqueConstraint(fields=['item', 'location'], name='uq_inv_reorder_item_location'),
                       CheckConstraint(check=Q(max_quantity__gte=F('min_quantity')), name='chk_inv_reorder_max_gte_min')]


class RequisitionStatus(models.TextChoices):
    SUBMITTED = 'SUBMITTED', 'Waiting for approval'
    APPROVED = 'APPROVED', 'Approved'
    REJECTED = 'REJECTED', 'Rejected'
    SENT = 'SENT', 'Sent (in transit)'
    RECEIVED = 'RECEIVED', 'Received'
    RECEIVED_SHORT = 'RECEIVED_SHORT', 'Received short'
    CANCELLED = 'CANCELLED', 'Cancelled'


class Requisition(models.Model):
    """A department asks a store for stock (plan §6.3): raise -> approve (level by value, maker is never the approver,
    split check) -> pick FEFO and send (in transit) -> the department confirms what arrived."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    requisition_number = models.CharField(max_length=50, unique=True)
    from_location = models.ForeignKey(InventoryLocation, on_delete=models.RESTRICT, related_name='requisitions_out')
    to_location = models.ForeignKey(InventoryLocation, on_delete=models.RESTRICT, related_name='requisitions_in')
    status = models.CharField(max_length=20, choices=RequisitionStatus.choices, default=RequisitionStatus.SUBMITTED, db_index=True)
    reason = models.CharField(max_length=255)
    estimated_value = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    # the approval level, chosen from this value added to the split-check window's other requests (plan §11)
    required_level = models.CharField(max_length=30)
    level_value = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    split_suspected = models.BooleanField(default=False)
    split_with = models.JSONField(default=list, blank=True)
    requested_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name='inventory_requisitions')
    requested_at = models.DateTimeField(auto_now_add=True)
    decided_by = models.ForeignKey(User, on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    decided_at = models.DateTimeField(null=True, blank=True)
    decision_note = models.CharField(max_length=255, blank=True, default='')
    # phase 2b: escalation timer for the current level, and the budget note that raised the level (if any)
    due_at = models.DateTimeField(null=True, blank=True)
    escalations = models.PositiveSmallIntegerField(default=0)
    level_note = models.CharField(max_length=255, blank=True, default='')

    class Meta:
        db_table = 'inventory_requisitions'
        ordering = ['-requested_at']


class RequisitionLine(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    requisition = models.ForeignKey(Requisition, on_delete=models.CASCADE, related_name='lines')
    item = models.ForeignKey(PharmacyMedicine, on_delete=models.RESTRICT, related_name='requisition_lines')
    quantity = models.PositiveIntegerField()
    unit_cost = models.DecimalField(max_digits=10, decimal_places=2, default=0)  # estimate, for the approval level

    class Meta:
        db_table = 'inventory_requisition_lines'
        constraints = [CheckConstraint(check=Q(quantity__gt=0), name='chk_inv_req_line_qty_gt_0')]


class StockTransferStatus(models.TextChoices):
    IN_TRANSIT = 'IN_TRANSIT', 'In transit'
    RECEIVED = 'RECEIVED', 'Received'
    RECEIVED_SHORT = 'RECEIVED_SHORT', 'Received short (difference open)'
    CLOSED = 'CLOSED', 'Difference resolved'


class StockTransfer(models.Model):
    """Stock moving from one location to another (plan §7.6, M3): out of A into "in transit" when sent, into B when
    received. Hospital-wide totals never change. A short receipt leaves the difference in transit until the Inventory
    Manager resolves it."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    transfer_number = models.CharField(max_length=50, unique=True)
    from_location = models.ForeignKey(InventoryLocation, on_delete=models.RESTRICT, related_name='transfers_out')
    to_location = models.ForeignKey(InventoryLocation, on_delete=models.RESTRICT, related_name='transfers_in')
    requisition = models.ForeignKey(Requisition, on_delete=models.RESTRICT, null=True, blank=True, related_name='transfers')
    status = models.CharField(max_length=20, choices=StockTransferStatus.choices, default=StockTransferStatus.IN_TRANSIT, db_index=True)
    sent_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name='+')
    sent_at = models.DateTimeField(auto_now_add=True)
    received_by = models.ForeignKey(User, on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    received_at = models.DateTimeField(null=True, blank=True)
    notes = models.CharField(max_length=255, blank=True, default='')

    class Meta:
        db_table = 'inventory_stock_transfers'
        ordering = ['-sent_at']


class DifferenceResolution(models.TextChoices):
    NONE = '', 'None'
    RETURNED = 'RETURNED', 'Found / returned to the sending store'
    WRITTEN_OFF = 'WRITTEN_OFF', 'Written off (lost in transit)'


class StockTransferLine(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    transfer = models.ForeignKey(StockTransfer, on_delete=models.CASCADE, related_name='lines')
    batch = models.ForeignKey(PharmacyBatch, on_delete=models.RESTRICT, related_name='transfer_lines')
    quantity_sent = models.PositiveIntegerField()
    quantity_received = models.PositiveIntegerField(null=True, blank=True)
    resolution = models.CharField(max_length=20, choices=DifferenceResolution.choices, blank=True, default='')
    resolved_by = models.ForeignKey(User, on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    resolved_at = models.DateTimeField(null=True, blank=True)
    resolution_reason = models.CharField(max_length=255, blank=True, default='')

    class Meta:
        db_table = 'inventory_stock_transfer_lines'
        constraints = [CheckConstraint(check=Q(quantity_sent__gt=0), name='chk_inv_tr_line_sent_gt_0'),
                       CheckConstraint(check=Q(quantity_received__isnull=True) | Q(quantity_received__lte=F('quantity_sent')),
                                       name='chk_inv_tr_line_recv_lte_sent')]

    @property
    def difference(self):
        return 0 if self.quantity_received is None else self.quantity_sent - self.quantity_received


# ==========================================
# PHASE 2b: budgets, emergency (exception) purchases (central inventory plan §6.3, §11)
# ==========================================

class DepartmentBudget(models.Model):
    """What a department may commit in one month (plan §11, budget control). Where one is set, a request over what is
    left needs the next approval level. Set by a Hospital Admin or the Inventory Department Admin; audited."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    department = models.ForeignKey('organization.Department', on_delete=models.PROTECT, related_name='inventory_budgets')
    period = models.CharField(max_length=7)  # 'YYYY-MM'
    amount = models.DecimalField(max_digits=14, decimal_places=2)
    set_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name='+')
    set_at = models.DateTimeField(auto_now=True)
    reason = models.CharField(max_length=255)

    class Meta:
        db_table = 'inventory_department_budgets'
        constraints = [models.UniqueConstraint(fields=['department', 'period'], name='uq_inv_budget_dept_period'),
                       CheckConstraint(check=Q(amount__gte=0), name='chk_inv_budget_amount_gte_0')]


class ExceptionStatus(models.TextChoices):
    AWAITING_APPROVAL = 'AWAITING_APPROVAL', 'Waiting for approval (after the event)'
    APPROVED = 'APPROVED', 'Approved'
    REJECTED = 'REJECTED', 'Rejected'


class ExceptionPurchase(models.Model):
    """An emergency or local purchase made without a purchase order (plan §6.3): a reason, a goods receipt with
    inspection at the receiving store as usual, then approval after the event within the time limit. Listed for
    review until approved; a late approval is still recorded as late."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    number = models.CharField(max_length=50, unique=True)
    location = models.ForeignKey(InventoryLocation, on_delete=models.RESTRICT, related_name='exception_purchases')
    supplier = models.ForeignKey(PharmacySupplier, on_delete=models.RESTRICT, related_name='exception_purchases')
    invoice_number = models.CharField(max_length=100)
    reason = models.CharField(max_length=255)
    value = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    required_level = models.CharField(max_length=30)
    level_note = models.CharField(max_length=255, blank=True, default='')
    status = models.CharField(max_length=20, choices=ExceptionStatus.choices, default=ExceptionStatus.AWAITING_APPROVAL, db_index=True)
    raised_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name='inventory_exception_purchases')
    raised_at = models.DateTimeField(auto_now_add=True)
    approve_by = models.DateTimeField()  # the time limit for approval after the event
    due_at = models.DateTimeField(null=True, blank=True)  # escalation timer for the current level
    escalations = models.PositiveSmallIntegerField(default=0)
    decided_by = models.ForeignKey(User, on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    decided_at = models.DateTimeField(null=True, blank=True)
    decision_note = models.CharField(max_length=255, blank=True, default='')
    approved_late = models.BooleanField(default=False)

    class Meta:
        db_table = 'inventory_exception_purchases'
        ordering = ['-raised_at']


class ExceptionPurchaseLine(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    exception = models.ForeignKey(ExceptionPurchase, on_delete=models.CASCADE, related_name='lines')
    item = models.ForeignKey(PharmacyMedicine, on_delete=models.RESTRICT, related_name='+')
    quantity = models.PositiveIntegerField()
    unit_cost = models.DecimalField(max_digits=10, decimal_places=2)
    batch_number = models.CharField(max_length=100)
    expiry_date = models.DateField()

    class Meta:
        db_table = 'inventory_exception_purchase_lines'
        constraints = [CheckConstraint(check=Q(quantity__gt=0), name='chk_inv_exc_line_qty_gt_0'),
                       CheckConstraint(check=Q(unit_cost__gte=0), name='chk_inv_exc_line_cost_gte_0')]


# ==========================================
# PHASE 3 (M5): opening-stock counts. A department's stock that was only a number becomes ledger stock only when
# its admin approves a physical count (not silently copied).
# ==========================================

class OpeningCountStatus(models.TextChoices):
    PENDING = 'PENDING', 'Waiting for the department admin'
    APPROVED = 'APPROVED', 'Approved (stock opened)'
    REJECTED = 'REJECTED', 'Rejected'


class OpeningCount(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    item = models.ForeignKey(PharmacyMedicine, on_delete=models.RESTRICT, related_name='opening_counts')
    location = models.ForeignKey(InventoryLocation, on_delete=models.RESTRICT, related_name='opening_counts')
    proposed_quantity = models.PositiveIntegerField()   # what the old record said
    counted_quantity = models.PositiveIntegerField(null=True, blank=True)  # what the admin approved after counting
    lot = models.CharField(max_length=100, blank=True, default='')
    expiry_date = models.DateField(null=True, blank=True)
    unit_cost = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    source = models.CharField(max_length=100)  # e.g. 'Lab stock list (LabStockItem <id>)'
    status = models.CharField(max_length=20, choices=OpeningCountStatus.choices, default=OpeningCountStatus.PENDING, db_index=True)
    raised_by = models.ForeignKey(User, on_delete=models.PROTECT, null=True, blank=True, related_name='+')  # empty = the M5 move
    raised_at = models.DateTimeField(auto_now_add=True)
    decided_by = models.ForeignKey(User, on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    decided_at = models.DateTimeField(null=True, blank=True)
    note = models.CharField(max_length=255, blank=True, default='')
    batch = models.ForeignKey(PharmacyBatch, on_delete=models.RESTRICT, null=True, blank=True, related_name='+')

    class Meta:
        db_table = 'inventory_opening_counts'
        ordering = ['-raised_at']


# ==========================================
# PHASE 5 (PREPARED, SWITCHED OFF): link to the accounts ledger (central inventory plan §10)
# ==========================================

class PostingRole(models.TextChoices):
    STOCK = 'STOCK', 'Stock (inventory asset)'
    GRNI = 'GRNI', 'Goods received, not billed'
    COST_OF_ISSUES = 'COST_OF_ISSUES', 'Cost of medicines issued to patients'
    CONSUMPTION_EXPENSE = 'CONSUMPTION_EXPENSE', 'Department consumption expense'
    WRITE_OFF_EXPENSE = 'WRITE_OFF_EXPENSE', 'Expiry / damage write-off expense'
    STOCK_ADJUSTMENT = 'STOCK_ADJUSTMENT', 'Count differences (gain / loss)'
    PURCHASE_RETURNS = 'PURCHASE_RETURNS', 'Returns to suppliers'
    OPENING_BALANCE = 'OPENING_BALANCE', 'Opening stock (taken over at go-live)'
    TAX_INPUT = 'TAX_INPUT', 'GST input tax credit (not posted yet: Accounts decision A2)'


class MappingApproval(models.TextChoices):
    PENDING = 'PENDING_APPROVAL', 'Pending approval'
    APPROVED = 'APPROVED', 'Approved'


class InventoryPostingMap(models.Model):
    """Which account each posting role uses. Empty until Accounts answers Q2–Q5: nothing is guessed. Until production
    postings are approved, only accounts whose code starts with TEST-INV- (local test accounts) may be mapped and posted."""
    role = models.CharField(max_length=30, choices=PostingRole.choices, primary_key=True)
    account = models.ForeignKey('accounting.ChartOfAccount', on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    cost_center = models.ForeignKey('accounting.CostCenter', on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    set_by = models.ForeignKey(User, on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    set_at = models.DateTimeField(auto_now=True)
    note = models.CharField(max_length=255, blank=True, default='')
    # phase 5: a mapping is a maker-checker decision; production postings need it APPROVED (by someone other than the setter)
    approval_status = models.CharField(max_length=20, choices=MappingApproval.choices, default=MappingApproval.PENDING)
    approved_by = models.ForeignKey(User, on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    approved_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = 'inventory_posting_map'


class DepartmentCostCenterMap(models.Model):
    """The cost centre a department's consumption is charged to (Accounts decision B4). Empty until Accounts chooses."""
    department = models.OneToOneField('organization.Department', on_delete=models.PROTECT, primary_key=True, related_name='+')
    cost_center = models.ForeignKey('accounting.CostCenter', on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    approval_status = models.CharField(max_length=20, choices=MappingApproval.choices, default=MappingApproval.PENDING)
    set_by = models.ForeignKey(User, on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    set_at = models.DateTimeField(auto_now=True)
    approved_by = models.ForeignKey(User, on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    approved_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = 'inventory_department_cost_centers'


class PostingConfigChange(models.Model):
    """Every change to the stock-posting configuration: who, when, what it was, what it became, and why. Append-only."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    kind = models.CharField(max_length=20)            # ROLE_MAP / DEPT_COST_CENTER
    key = models.CharField(max_length=60)             # the role, or the department code
    action = models.CharField(max_length=20)          # SET / APPROVE / CLEAR
    previous = models.JSONField(default=dict)
    new = models.JSONField(default=dict)
    reason = models.CharField(max_length=255, blank=True, default='')
    changed_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name='+')
    changed_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        db_table = 'inventory_posting_config_changes'
        ordering = ['-changed_at']


class DailyPostingStatus(models.TextChoices):
    BLOCKED = 'BLOCKED', 'Blocked (nothing posted)'
    POSTED = 'POSTED', 'Posted'
    REVERSED = 'REVERSED', 'Reversed'
    EMPTY = 'EMPTY', 'No stock value moved'


class DailyStockPosting(models.Model):
    """One day's stock summary sent to the accounts ledger (plan §10.4). A day is posted at most once; a correction is
    a reversing journal, after which the day may be posted again. Blocked attempts are kept with their reason."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    day = models.DateField(db_index=True)
    status = models.CharField(max_length=20, choices=DailyPostingStatus.choices)
    lines = models.JSONField(default=list)
    total_debit = models.DecimalField(max_digits=18, decimal_places=2, default=0)
    total_credit = models.DecimalField(max_digits=18, decimal_places=2, default=0)
    journal = models.ForeignKey('accounting.Journal', on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    reversal_journal = models.ForeignKey('accounting.Journal', on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    error = models.TextField(blank=True, default='')
    is_test = models.BooleanField(default=True)
    run_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name='+')
    run_at = models.DateTimeField(auto_now_add=True)
    reversed_by = models.ForeignKey(User, on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    reversed_at = models.DateTimeField(null=True, blank=True)
    reversal_reason = models.CharField(max_length=255, blank=True, default='')

    class Meta:
        db_table = 'inventory_daily_postings'
        ordering = ['-day', '-run_at']
        constraints = [models.UniqueConstraint(fields=['day'], condition=Q(status='POSTED'), name='uq_inv_one_posted_summary_per_day')]
