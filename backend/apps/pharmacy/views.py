from rest_framework import viewsets, status, permissions
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework.decorators import action
from django.db.models import Q
from django.utils import timezone
from django.contrib.auth import get_user_model
from datetime import timedelta
from decimal import Decimal

User = get_user_model()
from apps.accounts.models import RoleType

from apps.patients.models import Patient
from apps.clinical.models import Prescription, PrescriptionItem
from apps.ipd.models import InpatientAdmission
from apps.organization.numbering import next_doc

from apps.pharmacy.models import (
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
    PharmacyControlledDrugRegister,
    PharmacyDispenseOrder,
    PharmacyDispenseOrderItem,
    PharmacyOTCSale,
    PharmacyOTCSaleItem,
    PharmacyReturn,
    PharmacyReturnItem,
    PharmacyCounterShift,
    PharmacyDutySchedule,
    PharmacyGovernanceAuditLog,
    PharmacyDepartmentSetting,
    PRStatus,
    BatchStatus,
    StockTransactionType,  # F51
    GoodsReceiptStatus,
    AdjustmentStatus,
    TransferStatus,
    EncounterType,
    SettlementMode,
    DispensePaymentStatus,
    DispenseOrderStatus,
    PrescriptionOutcome,
    PurchasedOutsideReason,
    ShiftType,
)
from apps.pharmacy.serializers import (
    PharmacyMedicineSerializer,
    PharmacySupplierSerializer,
    PharmacyPurchaseRequestSerializer,
    PharmacyPurchaseOrderSerializer,
    PharmacyBatchSerializer,
    PharmacyStockTransactionSerializer,
    PharmacyGoodsReceiptSerializer,
    PharmacyStockAdjustmentSerializer,
    PharmacyTransferRequestSerializer,
    PharmacyControlledDrugRegisterSerializer,
    PharmacyVaultReconciliationSerializer,
    PharmacyDispenseOrderSerializer,
    PharmacyDispenseOrderItemSerializer,
    PharmacyOTCSaleSerializer,
    PharmacyReturnSerializer,
    PharmacyCounterShiftSerializer,
    PharmacyDutyScheduleSerializer,
    PharmacyGovernanceAuditLogSerializer,
    PharmacyDepartmentSettingSerializer,
)
from apps.pharmacy.services import (
    PharmacyStockService,
    PharmacyProcurementService,
    PharmacyInventoryActionService,
    PharmacyAllergyService,
    PharmacyClinicalHandoffService,
    PharmacyOPDDispensingService,
    PharmacyBillingSettlementService,
    PharmacyIPDService,
    PharmacyControlledDrugService,
    PharmacyAdminService,
    tender_label,
)


class IsPharmacyOrAdmin(permissions.BasePermission):
    """Allows access to Pharmacists, Inventory Managers, and Hospital/Super Admins."""
    def has_permission(self, request, view):
        if not request.user or not request.user.is_authenticated:
            return False
        from apps.organization.access import scoped_role
        allowed_roles = ['PHARMACIST', 'INVENTORY_MANAGER', 'HOSPITAL_ADMIN', 'SUPER_ADMIN', 'DEPARTMENT_ADMIN']
        # a Department Admin passes only when assigned to PHARMACY on the server
        return scoped_role(request.user, 'PHARMACY') in allowed_roles or request.user.is_superuser


class IsPharmacyAdmin(permissions.BasePermission):
    """Pharmacy Admin workspace and formulary pricing: the Pharmacy Admin (a Department Admin assigned to PHARMACY) or a
    Hospital Admin. Pharmacists and inventory managers work the counter and store, they don't set prices or policy."""
    message = 'Only the Pharmacy Admin can do this.'

    def has_permission(self, request, view):
        from apps.organization.access import scoped_role
        u = request.user
        if not u or not u.is_authenticated:
            return False
        return u.is_superuser or scoped_role(u, 'PHARMACY') in (RoleType.DEPARTMENT_ADMIN, RoleType.HOSPITAL_ADMIN, RoleType.SUPER_ADMIN)


class IsPrescriberOrPharmacy(permissions.BasePermission):
    """Prescription hand-off and allergy checks: prescribers send them, pharmacy staff work them."""
    PRESCRIBERS = {RoleType.DOCTOR, RoleType.DOCTOR_ASSISTANT, RoleType.SURGEON}

    def has_permission(self, request, view):
        u = request.user
        if not u or not u.is_authenticated:
            return False
        return getattr(u, 'role', None) in self.PRESCRIBERS or IsPharmacyOrAdmin().has_permission(request, view)


class IsSignedInReadPharmacyWrite(permissions.BasePermission):
    """Formulary: hospital staff may look medicines up (patients can't); only Pharmacy staff may change them."""
    def has_permission(self, request, view):
        from apps.accounts.permissions import is_hospital_staff
        if not is_hospital_staff(request.user):
            return False
        if request.method in permissions.SAFE_METHODS:
            return True
        return IsPharmacyOrAdmin().has_permission(request, view)


def _can_confirm_payment():
    """Pharmacy staff (to sync a payment Billing already recorded) and the money desks; nobody else (was any login)."""
    from apps.accounts.permissions import staff_read_roles_write
    return staff_read_roles_write(RoleType.PHARMACIST, RoleType.INVENTORY_MANAGER, RoleType.CASHIER, RoleType.BILLING_SUPERVISOR,
                                  RoleType.BILLING_ADMIN, RoleType.BILLING_MANAGER, RoleType.RECEPTIONIST,
                                  RoleType.RECEPTION_SUPERVISOR, name='CanConfirmPharmacyPayment')


class IsNotDepartmentAdminForDirectOperations(permissions.BasePermission):
    """
    Separation of Concerns:
    Strictly forbids DEPARTMENT_ADMIN (and Pharmacy Executive Admins) from executing
    direct dispensing, ward issuing, or inventory stock adjustments (returns HTTP 403).
    Administrative governance accounts are restricted to oversight, PR approvals,
    staff rosters, pricing, and compliance audits.
    """
    message = "Separation of Concerns: Department Administrators and Chief Pharmacists are restricted to governance and oversight, and cannot directly execute dispensing, ward issuing, or inventory adjustments."

    def has_permission(self, request, view):
        if not request.user or not request.user.is_authenticated:
            return True
        user_role = getattr(request.user, 'role', None)
        if user_role == RoleType.DEPARTMENT_ADMIN or user_role == 'DEPARTMENT_ADMIN':
            return False
        return True



class InventoryKPIsView(APIView):
    permission_classes = [IsPharmacyOrAdmin]

    def get(self, request):
        window = int(request.query_params.get('window_months', 3))
        data = PharmacyStockService.calculate_inventory_kpis(expiry_window_months=window)
        return Response(data)


class InventoryDashboardAlertsView(APIView):
    permission_classes = [IsPharmacyOrAdmin]

    def get(self, request):
        pill = request.query_params.get('pill', 'all')
        q = request.query_params.get('q', '').strip().lower()
        today = timezone.localdate()
        cutoff_90d = today + timedelta(days=90)

        medicines = PharmacyMedicine.objects.filter(is_active=True).prefetch_related('batches')
        results = []

        open_prs_by_med = {}
        open_items = PharmacyPurchaseRequestItem.objects.filter(
            purchase_request__status__in=['Draft', 'Pending approval', 'Approved', 'PO issued', 'Receiving', 'SUBMITTED', 'UNDER_REVIEW']
        ).select_related('purchase_request')
        for item in open_items:
            open_prs_by_med[item.medicine_id] = item.purchase_request

        for med in medicines:
            valid_batches = [
                b for b in med.batches.all()
                if not b.is_quarantined and b.status in ['ACTIVE', 'Active'] and b.expiry_date >= today
            ]
            stock = sum(b.available_quantity for b in valid_batches)
            counter_stock = sum(
                b.available_quantity for b in valid_batches
                if any(kw in (b.storage_location or '').lower() for kw in ['counter', 'opd', 'shelf', 'desk'])
            )
            central_stock = sum(
                b.available_quantity for b in valid_batches
                if not any(kw in (b.storage_location or '').lower() for kw in ['counter', 'opd', 'shelf', 'desk'])
            )
            has_expiring = any(
                b.available_quantity > 0 and b.expiry_date <= cutoff_90d
                for b in valid_batches
            )
            open_pr = open_prs_by_med.get(med.id)

            is_out = stock == 0
            is_low = stock > 0 and stock < med.reorder_level
            is_no_pr = stock < med.reorder_level and not open_pr

            # Filter logic
            include = False
            if pill == 'stock':   # counter stock lookup: every active medicine, not only the problem ones
                include = True
            elif pill == 'all':
                include = is_out or is_low or has_expiring or is_no_pr
            elif pill == 'out':
                include = is_out
            elif pill == 'low':
                include = is_low
            elif pill == 'exp':
                include = has_expiring
            elif pill == 'nopr':
                include = is_no_pr

            if include:
                if q and q not in med.name.lower() and q not in med.item_code.lower() and q not in (med.generic_name or '').lower():
                    continue

                batch_candidates = [b for b in valid_batches if b.available_quantity > 0]
                if not batch_candidates:
                    batch_candidates = valid_batches

                results.append({
                    'id': str(med.id),
                    'code': med.item_code,
                    'name': med.name,
                    'generic': med.generic_name or '',
                    'category': med.category,
                    'schedule': med.schedule,
                    'in_stock': stock,
                    'counter_stock': counter_stock,
                    'central_stock': central_stock,
                    'total_stock': stock,
                    'reorder_level': med.reorder_level,
                    'unit_price': float(med.unit_price),
                    'is_narcotic': med.is_narcotic,
                    'is_cold_chain': med.is_cold_chain,
                    'reorder_status': f"{open_pr.pr_number} · {open_pr.status}" if open_pr else ("Not raised" if stock < med.reorder_level else "—"),
                    'open_pr_id': str(open_pr.id) if open_pr else None,
                    'status': 'Out of stock' if is_out else ('Low stock' if is_low else ('Expiring soon' if has_expiring else 'In stock')),
                    'batches': [
                        {
                            'id': str(b.id),
                            'batch_number': b.batch_number,
                            'expiry_date': str(b.expiry_date),
                            'available_quantity': b.available_quantity,
                            'cost_price': float(b.cost_price),
                            'mrp_price': float(b.mrp_price or med.unit_price),
                            'status': b.status,
                            'storage_location': b.storage_location or 'Central Store - Main Rack',
                            'is_counter_stock': any(kw in (b.storage_location or '').lower() for kw in ['counter', 'opd', 'shelf', 'desk']),
                            'supplier_name': b.supplier.name if b.supplier else 'Direct Intake'
                        }
                        for b in batch_candidates
                    ]
                })

        # Sort: Out of stock first, then Low stock, then others
        def sort_priority(item):
            if item['in_stock'] == 0:
                return 0
            if item['in_stock'] < item['reorder_level']:
                return 1
            return 2

        results.sort(key=sort_priority)
        return Response(results)



class NoGenericWrites:
    """Phase 2a review: stock records and the controlled-drug register change only through their own actions (the
    stock service, with its checks, movement, register entry and audit), never by a plain create / edit / delete."""
    blocked = ('update', 'partial_update', 'destroy')

    def _refuse(self, *a, **kw):
        return Response({'error': 'Not allowed: use the screen\'s own action, which records the change properly.'},
                        status=status.HTTP_405_METHOD_NOT_ALLOWED)

    def create(self, request, *a, **kw):
        return self._refuse() if 'create' in self.blocked else super().create(request, *a, **kw)

    def update(self, request, *a, **kw):
        return self._refuse() if 'update' in self.blocked else super().update(request, *a, **kw)

    def partial_update(self, request, *a, **kw):
        return self._refuse() if 'partial_update' in self.blocked else super().partial_update(request, *a, **kw)

    def destroy(self, request, *a, **kw):
        return self._refuse() if 'destroy' in self.blocked else super().destroy(request, *a, **kw)


class PharmacyMedicineViewSet(viewsets.ModelViewSet):
    def perform_update(self, serializer):
        """Phase 2a review: a medicine's controlled-drug flag decides where its stock may be (the vault) and that every
        movement is in the register; it can't change while the medicine has stock anywhere."""
        from rest_framework.exceptions import ValidationError
        med = serializer.instance
        new = serializer.validated_data.get('is_narcotic', med.is_narcotic)
        if new != med.is_narcotic and med.batches.filter(available_quantity__gt=0).exists():
            raise ValidationError({'is_narcotic': 'This medicine has stock: move or use it up before changing whether it is controlled.'})
        serializer.save()

    queryset = PharmacyMedicine.objects.all().prefetch_related('batches')
    serializer_class = PharmacyMedicineSerializer
    permission_classes = [IsSignedInReadPharmacyWrite]  # F27: any user could edit the formulary

    def get_queryset(self):
        qs = PharmacyMedicine.objects.filter(is_active=True).prefetch_related('batches', 'default_supplier')
        pill = self.request.query_params.get('pill', 'all')
        q = self.request.query_params.get('q', '').strip().lower()
        today = timezone.localdate()

        if q:
            qs = qs.filter(
                Q(name__icontains=q) |
                Q(item_code__icontains=q) |
                Q(generic_name__icontains=q)
            )

        if pill == 'low':
            # Stock less than reorder
            med_ids = [m.id for m in qs if PharmacyStockService.get_medicine_stock(m.id) < m.reorder_level]
            qs = qs.filter(id__in=med_ids)
        elif pill == 'out':
            med_ids = [m.id for m in qs if PharmacyStockService.get_medicine_stock(m.id) == 0]
            qs = qs.filter(id__in=med_ids)
        elif pill == 'cd':
            qs = qs.filter(is_narcotic=True)
        elif pill == 'cold':
            qs = qs.filter(is_cold_chain=True)
        elif pill == 'otc':
            qs = qs.filter(schedule='OTC')

        return qs


class PharmacyBatchViewSet(NoGenericWrites, viewsets.ModelViewSet):
    queryset = PharmacyBatch.objects.all().select_related('medicine', 'supplier')
    serializer_class = PharmacyBatchSerializer
    permission_classes = [IsPharmacyOrAdmin]

    def get_queryset(self):
        qs = PharmacyBatch.objects.all().select_related('medicine', 'supplier')
        pill = self.request.query_params.get('pill', 'all')
        q = self.request.query_params.get('q', '').strip().lower()
        today = timezone.localdate()
        cutoff_90d = today + timedelta(days=90)

        if q:
            qs = qs.filter(
                Q(batch_number__icontains=q) |
                Q(medicine__name__icontains=q) |
                Q(medicine__item_code__icontains=q) |
                Q(supplier__name__icontains=q)
            )

        if pill == 'Active':
            qs = qs.filter(status__in=['ACTIVE', 'Active'], is_quarantined=False)
        elif pill == 'Quarantined':
            qs = qs.filter(Q(status='Quarantined') | Q(is_quarantined=True))
        elif pill == 'exp':
            qs = qs.filter(status__in=['ACTIVE', 'Active'], available_quantity__gt=0, expiry_date__lte=cutoff_90d)

        return qs.order_by('expiry_date', 'created_at')

    def perform_create(self, serializer):
        """Direct batch intake: the batch and its stock appear together through the stock service (phase 1, M2), and
        a controlled drug gets its register entry with the same balance."""
        from django.db import transaction
        from rest_framework.exceptions import NotAuthenticated, ValidationError
        from apps.inventory import stock
        user = self.request.user
        if not (user and user.is_authenticated):  # phase 1 (P3): never "the first user"
            raise NotAuthenticated('Sign in to receive stock.')
        qty = int(serializer.validated_data.get('available_quantity') or serializer.validated_data.get('initial_quantity') or 0)
        if qty <= 0:
            raise ValidationError({'available_quantity': 'The received quantity must be more than zero.'})
        with transaction.atomic():
            batch = serializer.save(received_by=user, available_quantity=0)
            stock.StockBalance.objects.create(batch=batch, location=stock.home_location(batch), quantity=0, opening_quantity=0)
            stock.put(batch, qty, StockTransactionType.RECEIVE_PO, user=user, reference_type='DIRECT_INTAKE', reference_id=batch.id,
                      notes=f"Direct batch intake {batch.batch_number} (GRN: {batch.grn_reference or 'Direct Intake'})",
                      register={'entry_prefix': 'CDR-', 'prescribing_doctor_name': 'Inbound Direct Intake',
                                'remarks': f'Direct batch intake for {batch.batch_number}'} if batch.medicine.is_narcotic else None)

    @action(detail=True, methods=['post'], url_path='action')
    def apply_action(self, request, pk=None):
        act = request.data.get('action')
        reason = request.data.get('reason', '')
        if act not in ['Quarantine', 'Release to stock', 'Return to supplier', 'Write off']:
            return Response({'error': f"Invalid batch action: {act}"}, status=status.HTTP_400_BAD_REQUEST)

        try:
            batch = PharmacyInventoryActionService.execute_batch_action(pk, act, request.user, reason)
        except PermissionError as e:
            return Response({'error': str(e)}, status=status.HTTP_403_FORBIDDEN)
        except ValueError as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(PharmacyBatchSerializer(batch).data)

    @action(detail=False, methods=['get'])
    def expiring(self, request):
        window_months = int(request.query_params.get('window_months', 6))
        pill = request.query_params.get('pill', 'all')
        q = request.query_params.get('q', '').strip().lower()

        today = timezone.localdate()
        cutoff = today + timedelta(days=window_months * 30)

        qs = PharmacyBatch.objects.filter(
            available_quantity__gt=0,
            expiry_date__lte=cutoff
        ).select_related('medicine', 'supplier')

        if q:
            qs = qs.filter(
                Q(batch_number__icontains=q) |
                Q(medicine__name__icontains=q)
            )

        if pill == '30':
            qs = qs.filter(expiry_date__lte=today + timedelta(days=30))
        elif pill == '90':
            qs = qs.filter(expiry_date__lte=today + timedelta(days=90))
        elif pill == 'act':
            qs = qs.filter(status__in=['Return', 'Write-off', 'Quarantined'])

        qs = qs.order_by('expiry_date')
        return Response(PharmacyBatchSerializer(qs, many=True).data)


class PharmacyPurchaseRequestViewSet(viewsets.ModelViewSet):
    queryset = PharmacyPurchaseRequest.objects.all().select_related('supplier', 'requested_by').prefetch_related('items__medicine')
    serializer_class = PharmacyPurchaseRequestSerializer
    permission_classes = [IsPharmacyOrAdmin]

    def get_queryset(self):
        qs = PharmacyPurchaseRequest.objects.all().select_related('supplier', 'requested_by').prefetch_related('items__medicine')
        pill = self.request.query_params.get('pill', 'all')
        q = self.request.query_params.get('q', '').strip().lower()

        if q:
            qs = qs.filter(
                Q(pr_number__icontains=q) |
                Q(items__medicine__name__icontains=q) |
                Q(supplier__name__icontains=q)
            ).distinct()

        if pill != 'all':
            qs = qs.filter(status=pill)

        return qs.order_by('-created_at')

    def create(self, request, *args, **kwargs):
        medicine_id = request.data.get('medicine_id')
        qty = int(request.data.get('quantity', 100))
        supplier_id = request.data.get('supplier_id')
        notes = request.data.get('notes', '')

        if not medicine_id:
            return Response({'error': 'medicine_id is required'}, status=status.HTTP_400_BAD_REQUEST)

        pr = PharmacyProcurementService.create_purchase_request(
            medicine_id=medicine_id,
            requested_quantity=qty,
            supplier_id=supplier_id,
            user=request.user,
            notes=notes
        )
        return Response(PharmacyPurchaseRequestSerializer(pr).data, status=status.HTTP_201_CREATED)

    @action(detail=False, methods=['post'], url_path='bulk-reorder')
    def bulk_reorder(self, request):
        created_prs = PharmacyProcurementService.bulk_reorder(request.user)
        return Response({
            'count': len(created_prs),
            'prs': PharmacyPurchaseRequestSerializer(created_prs, many=True).data,
            'message': f"{len(created_prs)} purchase request draft(s) created."
        })

    @action(detail=True, methods=['post'])
    def transition(self, request, pk=None):
        act = request.data.get('action')
        reason = request.data.get('reason', '')
        if act not in ['submit', 'approve', 'reject', 'withdraw', 'issue_po', 'record_delivery']:
            return Response({'error': f"Invalid PR action: {act}"}, status=status.HTTP_400_BAD_REQUEST)

        try:
            pr = PharmacyProcurementService.transition_pr(pk, act, request.user, reason)
        except PermissionError as e:
            return Response({'error': str(e)}, status=status.HTTP_403_FORBIDDEN)
        except ValueError as e:
            return Response({'error': str(e)}, status=status.HTTP_409_CONFLICT)
        return Response(PharmacyPurchaseRequestSerializer(pr).data)


class PharmacyGoodsReceiptViewSet(NoGenericWrites, viewsets.ModelViewSet):
    blocked = ('update', 'partial_update')

    def destroy(self, request, *a, **kw):  # a draft can be discarded; a posted receipt made batches
        if self.get_object().status == GoodsReceiptStatus.POSTED:
            return Response({'error': 'A posted goods receipt cannot be deleted.'}, status=status.HTTP_409_CONFLICT)
        return super().destroy(request, *a, **kw)

    queryset = PharmacyGoodsReceipt.objects.all().select_related('supplier', 'purchase_order', 'purchase_request').prefetch_related('lines__medicine')
    serializer_class = PharmacyGoodsReceiptSerializer
    permission_classes = [IsPharmacyOrAdmin]

    def get_queryset(self):
        qs = PharmacyGoodsReceipt.objects.all().select_related('supplier', 'purchase_order', 'purchase_request').prefetch_related('lines__medicine')
        pill = self.request.query_params.get('pill', 'all')
        q = self.request.query_params.get('q', '').strip().lower()

        if q:
            qs = qs.filter(
                Q(grn_number__icontains=q) |
                Q(supplier__name__icontains=q) |
                Q(invoice_number__icontains=q)
            )

        if pill == 'Pending verification' or pill == 'Pending QC':
            qs = qs.filter(status=GoodsReceiptStatus.PENDING_QC)
        elif pill == 'Posted':
            qs = qs.filter(status=GoodsReceiptStatus.POSTED)

        return qs.order_by('-received_at')

    @action(detail=True, methods=['post'])
    def post(self, request, pk=None):
        checks = request.data.get('checks', {})
        try:
            grn = PharmacyProcurementService.post_goods_receipt(pk, request.user, checks)
        except PermissionError as e:  # e.g. a controlled drug: only Pharmacy staff receive into the vault
            return Response({'error': str(e)}, status=status.HTTP_403_FORBIDDEN)
        except ValueError as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(PharmacyGoodsReceiptSerializer(grn).data)


class PharmacySupplierViewSet(viewsets.ModelViewSet):
    queryset = PharmacySupplier.objects.all()
    serializer_class = PharmacySupplierSerializer
    permission_classes = [IsPharmacyOrAdmin]

    def get_queryset(self):
        qs = PharmacySupplier.objects.all()
        pill = self.request.query_params.get('pill', 'all')
        q = self.request.query_params.get('q', '').strip().lower()

        if q:
            qs = qs.filter(
                Q(name__icontains=q) |
                Q(supplier_code__icontains=q) |
                Q(category__icontains=q)
            )

        if pill != 'all':
            qs = qs.filter(status=pill)

        return qs.order_by('name')


class PharmacyStockAdjustmentViewSet(NoGenericWrites, viewsets.ModelViewSet):
    queryset = PharmacyStockAdjustment.objects.all().select_related('medicine', 'batch', 'adjusted_by', 'approved_by')
    serializer_class = PharmacyStockAdjustmentSerializer
    permission_classes = [IsPharmacyOrAdmin]

    def get_queryset(self):
        qs = PharmacyStockAdjustment.objects.all().select_related('medicine', 'batch', 'adjusted_by', 'approved_by')
        pill = self.request.query_params.get('pill', 'all')
        q = self.request.query_params.get('q', '').strip().lower()

        if q:
            qs = qs.filter(
                Q(adjustment_number__icontains=q) |
                Q(medicine__name__icontains=q) |
                Q(batch__batch_number__icontains=q)
            )

        if pill != 'all':
            qs = qs.filter(status=pill)

        return qs.order_by('-created_at')

    def create(self, request, *args, **kwargs):
        if request.user and getattr(request.user, 'role', None) in [RoleType.DEPARTMENT_ADMIN, 'DEPARTMENT_ADMIN']:
            return Response({
                'detail': 'Separation of Concerns: Department Administrators and Chief Pharmacists are restricted to governance and oversight, and cannot directly execute dispensing, ward issuing, or inventory adjustments.'
            }, status=status.HTTP_403_FORBIDDEN)

        med_id = request.data.get('medicine_id')
        batch_id = request.data.get('batch_id')
        med = PharmacyMedicine.objects.filter(id=med_id).first()
        if med and med.is_narcotic:  # controlled drugs: a witnessed count, never a bare +/- adjustment
            if request.data.get('physical_count') in (None, ''):
                return Response({'error': f'{med.name} is a controlled drug: enter the physical count and a witness.'}, status=status.HTTP_400_BAD_REQUEST)
            try:
                adj = PharmacyInventoryActionService.create_cd_stock_take(med_id, batch_id, request.data.get('physical_count'),
                                                                          request.data.get('witness_id'), request.user, request.data.get('note', ''))
            except (ValueError, PharmacyBatch.DoesNotExist) as e:
                return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)
            return Response(PharmacyStockAdjustmentSerializer(adj).data, status=status.HTTP_201_CREATED)
        delta = int(request.data.get('quantity_delta', 0))
        reason = request.data.get('reason', 'Physical count')
        note = request.data.get('note', '')

        if not med_id or not batch_id or delta == 0:
            return Response({'error': 'medicine_id, batch_id and non-zero quantity_delta required'}, status=status.HTTP_400_BAD_REQUEST)

        from apps.inventory.stock import StockError
        try:
            adj = PharmacyInventoryActionService.create_stock_adjustment(
                medicine_id=med_id,
                batch_id=batch_id,
                quantity_delta=delta,
                reason=reason,
                user=request.user,
                note=note
            )
        except (StockError, ValueError) as e:   # e.g. removing more than the batch holds: a message, never a server error
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(PharmacyStockAdjustmentSerializer(adj).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['post'])
    def approve(self, request, pk=None):
        try:
            adj = PharmacyInventoryActionService.approve_stock_adjustment(pk, request.user)
        except PermissionError as e:
            return Response({'error': str(e)}, status=status.HTTP_403_FORBIDDEN)
        except ValueError as e:
            return Response({'error': str(e)}, status=status.HTTP_409_CONFLICT)
        return Response(PharmacyStockAdjustmentSerializer(adj).data)

    @action(detail=True, methods=['post'])
    def withdraw(self, request, pk=None):
        adj = PharmacyStockAdjustment.objects.get(id=pk)
        if adj.status == AdjustmentStatus.PENDING_APPROVAL:
            adj.delete()
            return Response({'message': 'Adjustment withdrawn and deleted'})
        return Response({'error': 'Cannot withdraw posted adjustment'}, status=status.HTTP_400_BAD_REQUEST)


class PharmacyTransferRequestViewSet(NoGenericWrites, viewsets.ModelViewSet):
    queryset = PharmacyTransferRequest.objects.all().select_related('medicine', 'dispatched_batch', 'requested_by')
    serializer_class = PharmacyTransferRequestSerializer
    permission_classes = [IsPharmacyOrAdmin]

    def get_queryset(self):
        qs = PharmacyTransferRequest.objects.all().select_related('medicine', 'dispatched_batch', 'requested_by')
        pill = self.request.query_params.get('pill', 'all')
        q = self.request.query_params.get('q', '').strip().lower()

        if q:
            qs = qs.filter(
                Q(transfer_number__icontains=q) |
                Q(medicine__name__icontains=q) |
                Q(destination__icontains=q)
            )

        if pill != 'all':
            qs = qs.filter(status=pill)

        return qs.order_by('-created_at')

    def create(self, request, *args, **kwargs):
        med_id = request.data.get('medicine_id')
        qty = int(request.data.get('quantity', 1))
        dest = request.data.get('destination', 'OPD Counter 1')

        try:
            tr = PharmacyInventoryActionService.create_transfer_request(med_id, qty, dest, request.user)
        except ValueError as e:  # phase 2 (P8): not a real stock location
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(PharmacyTransferRequestSerializer(tr).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['post'], url_path='dispatch')
    def execute_dispatch(self, request, pk=None):
        try:
            tr = PharmacyInventoryActionService.dispatch_transfer(pk, request.user)
            return Response(PharmacyTransferRequestSerializer(tr).data)
        except ValueError as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)

    @action(detail=True, methods=['post'])
    def receive(self, request, pk=None):
        try:
            tr = PharmacyInventoryActionService.receive_transfer(pk, request.user)
        except PermissionError as e:
            return Response({'error': str(e)}, status=status.HTTP_403_FORBIDDEN)
        except ValueError as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(PharmacyTransferRequestSerializer(tr).data)


class PharmacyControlledDrugRegisterViewSet(NoGenericWrites, viewsets.ModelViewSet):
    blocked = ('create', 'update', 'partial_update', 'destroy')  # entries come only with a stock change
    queryset = PharmacyControlledDrugRegister.objects.all().select_related('medicine', 'batch', 'patient', 'primary_pharmacist', 'witness_staff')
    serializer_class = PharmacyControlledDrugRegisterSerializer
    permission_classes = [IsPharmacyOrAdmin]

    def get_queryset(self):
        qs = PharmacyControlledDrugRegister.objects.all().select_related('medicine', 'batch', 'patient', 'primary_pharmacist', 'witness_staff')
        pill = self.request.query_params.get('pill', 'all')
        q = self.request.query_params.get('q', '').strip().lower()

        if q:
            qs = qs.filter(
                Q(entry_number__icontains=q) |
                Q(medicine__name__icontains=q) |
                Q(batch__batch_number__icontains=q) |
                Q(prescribing_doctor_name__icontains=q)
            )

        if pill != 'all':
            qs = qs.filter(medicine__item_code=pill)

        return qs.order_by('-created_at')

    @action(detail=False, methods=['post'], url_path='verify-count')
    def verify_count(self, request):
        batch_id = request.data.get('batch_id')
        count = int(request.data.get('physical_count', 0))

        batch = PharmacyBatch.objects.get(id=batch_id)
        current = batch.available_quantity
        diff = count - current

        matches = diff == 0
        return Response({
            'matches': matches,
            'physical_count': count,
            'current_balance': current,
            'difference': diff,
            'message': f"Count matches register ({count} units)" if matches else f"Discrepancy of {diff} units detected on shelf."
        })

    @action(detail=False, methods=['get'], url_path='vault-inventory')
    def vault_inventory(self, request):
        inventory = PharmacyControlledDrugService.get_vault_inventory()
        return Response(inventory)

    @action(detail=False, methods=['get'], url_path='summary')
    def summary(self, request):
        metrics = PharmacyControlledDrugService.get_summary_metrics()
        return Response(metrics)

    @action(detail=False, methods=['get'], url_path='eligible-witnesses')
    def eligible_witnesses(self, request):
        witnesses = PharmacyControlledDrugService.get_eligible_witnesses(current_user=request.user)
        return Response(witnesses)

    @action(detail=False, methods=['post'], url_path='verify-witness')
    def verify_witness(self, request):
        witness_id = request.data.get('witness_id')
        pin = request.data.get('pin') or request.data.get('password')
        res = PharmacyControlledDrugService.verify_witness_credentials(request.user, witness_id, pin)
        if not res['valid']:
            return Response({'valid': False, 'error': res['error']}, status=status.HTTP_400_BAD_REQUEST)
        return Response({
            'valid': True,
            'witness_name': res['witness_name'],
            'witness_role': res['witness_role'],
        })

    @action(detail=False, methods=['post'], url_path='dispense')
    def dispense_narcotic(self, request):
        user = request.user if request.user and request.user.is_authenticated else User.objects.first()
        try:
            entry = PharmacyControlledDrugService.dispense_controlled_substance(user, request.data)
            return Response(PharmacyControlledDrugRegisterSerializer(entry).data, status=status.HTTP_201_CREATED)
        except Exception as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)

    @action(detail=False, methods=['post'], url_path='reconcile')
    def reconcile(self, request):
        user = request.user if request.user and request.user.is_authenticated else User.objects.first()
        witness_id = request.data.get('witness_id')
        witness = User.objects.filter(id=witness_id).first() if witness_id else user
        try:
            rec = PharmacyControlledDrugService.reconcile_vault_count(user, witness, request.data)
            return Response(PharmacyVaultReconciliationSerializer(rec).data, status=status.HTTP_201_CREATED)
        except Exception as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)

    @action(detail=False, methods=['get'], url_path='export-report')
    def export_report(self, request):
        sched = request.query_params.get('schedule', 'all')
        report = PharmacyControlledDrugService.export_inspection_report(schedule=sched)
        return Response(report)


class OPDPharmacistKPIsView(APIView):
    """
    Returns the exact 5 KPI metrics required by OPD Pharmacist Workspace v2:
    1. Pending verification (with STAT count tag)
    2. OTC sales today (with revenue tag)
    3. Pending returns (awaiting inspection tag)
    4. Refund requests (inspected, awaiting refund tag)
    5. Controlled drug entries today (with overrides tag)
    """
    permission_classes = [IsPharmacyOrAdmin]  # F27: was AllowAny

    def get(self, request):
        kpis = PharmacyOPDDispensingService.calculate_opd_kpis()
        return Response(kpis)


class PharmacyDispenseOrderViewSet(NoGenericWrites, viewsets.ModelViewSet):
    """
    Pharmacy Dispense Queue ViewSet (OPD & IPD).
    Allows pharmacists to browse pending, under review, and fulfilled dispense orders.
    STRICT READ-ONLY INVARIANT: viewing and claiming orders does NOT alter batch inventory or billing ledgers.
    """
    queryset = PharmacyDispenseOrder.objects.all().select_related('patient', 'prescription', 'admission', 'dispensed_by').prefetch_related('items__medicine', 'items__batch')
    serializer_class = PharmacyDispenseOrderSerializer
    permission_classes = [IsPharmacyOrAdmin]  # F27: was open to anonymous reads / any signed-in user

    def get_queryset(self):
        qs = PharmacyDispenseOrder.objects.all().select_related('patient', 'prescription', 'admission', 'dispensed_by').prefetch_related('items__medicine', 'items__batch')
        encounter = self.request.query_params.get('type') or self.request.query_params.get('encounter_type')
        status_param = self.request.query_params.get('status')
        pill = self.request.query_params.get('pill', 'all').lower()
        q = self.request.query_params.get('q', '').strip().lower()

        if encounter and encounter.upper() in ['OPD', 'IPD', 'OTC']:
            qs = qs.filter(encounter_type=encounter.upper())

        # 12 Nov 2026: an OPD prescription never paid for or collected within OPD_RX_VALID_DAYS leaves the working queue
        # (it is not cancelled or changed: the "Expired" pill still lists it, and it opens as before)
        if self.action == 'list':
            from .serializers import stale_opd_orders_q
            qs = qs.filter(stale_opd_orders_q()) if pill == 'expired' else qs.exclude(stale_opd_orders_q())

        if status_param and status_param != 'all':
            qs = qs.filter(status=status_param.upper())
        elif pill != 'all':
            if pill == 'new':
                qs = qs.filter(status=DispenseOrderStatus.PENDING)
            elif pill == 'verify' or pill == 'verification':
                qs = qs.filter(status=DispenseOrderStatus.UNDER_REVIEW)
            elif pill == 'payment':
                qs = qs.filter(status__in=[DispenseOrderStatus.PENDING, DispenseOrderStatus.UNDER_REVIEW], payment_status__in=['UNPAID', 'PARTIALLY_PAID', 'INSURANCE_PENDING'])
            elif pill == 'dispensing':
                qs = qs.filter(status=DispenseOrderStatus.UNDER_REVIEW, payment_status='PAID')
            elif pill == 'hold':
                qs = qs.filter(status=DispenseOrderStatus.AWAITING_STOCK)
            elif pill in ['partially_dispensed', 'partial']:
                qs = qs.filter(status=DispenseOrderStatus.PARTIALLY_DISPENSED)
            elif pill == 'stat':
                qs = qs.filter(priority='STAT')
            elif pill == 'cd':
                qs = qs.filter(Q(items__medicine__is_narcotic=True) | Q(items__medicine__schedule__in=['H1', 'X'])).distinct()
            elif pill == 'dispensed':
                qs = qs.filter(status=DispenseOrderStatus.DISPENSED)
            elif pill == 'allergy':
                qs = qs.filter(has_allergy_warning=True)

        if q:
            qs = qs.filter(
                Q(order_number__icontains=q) |
                Q(patient__uhid__icontains=q) |
                Q(patient__first_name__icontains=q) |
                Q(patient__last_name__icontains=q) |
                Q(prescription__prescription_number__icontains=q) |
                Q(doctor_name__icontains=q) |
                Q(items__medicine__name__icontains=q)
            ).distinct()

        # Strict priority ordering: STAT (0) -> Urgent (1) -> Routine (2), then longest wait (created_at asc)
        from django.db.models import Case, When, Value, IntegerField
        prio_order = Case(
            When(priority='STAT', then=Value(0)),
            When(priority='URGENT', then=Value(1)),
            When(priority='ROUTINE', then=Value(2)),
            default=Value(3),
            output_field=IntegerField()
        )
        return qs.order_by(prio_order, 'created_at')

    @action(detail=False, methods=['post'], url_path='call-next')
    def call_next(self, request):
        pending_orders = PharmacyDispenseOrder.objects.filter(
            encounter_type=EncounterType.OPD,
            status__in=[DispenseOrderStatus.PENDING, DispenseOrderStatus.UNDER_REVIEW]
        )
        stat = pending_orders.filter(priority='STAT').order_by('created_at').first()
        urgent = pending_orders.filter(priority='URGENT').order_by('created_at').first()
        order = stat or urgent or pending_orders.order_by('created_at').first()

        if not order:
            return Response({'message': 'No prescriptions waiting in queue.'}, status=status.HTTP_404_NOT_FOUND)

        PharmacyOPDDispensingService.claim_order(order, request.user if request.user.is_authenticated else None)
        return Response(PharmacyDispenseOrderSerializer(order).data)

    @action(detail=True, methods=['post'], url_path='claim')
    def claim_order(self, request, pk=None):
        order = self.get_object()
        order = PharmacyOPDDispensingService.claim_order(order, request.user if request.user.is_authenticated else None)
        return Response(PharmacyDispenseOrderSerializer(order).data)

    @action(detail=True, methods=['post'], url_path='set-step')
    def set_step(self, request, pk=None):
        order = self.get_object()
        step = int(request.data.get('step', 1))
        order.step = step
        if 'identity_confirmed' in request.data:
            order.identity_confirmed = bool(request.data.get('identity_confirmed'))
        if 'interaction_acknowledged' in request.data:
            order.interaction_acknowledged = bool(request.data.get('interaction_acknowledged'))
        order.save()
        return Response(PharmacyDispenseOrderSerializer(order).data)

    @action(detail=True, methods=['post'], url_path='override-allergy')
    def override_allergy(self, request, pk=None):
        order = self.get_object()
        reason = request.data.get('reason', '').strip()
        remarks = request.data.get('audit_remarks', '').strip()
        full_reason = f"{reason} · {remarks}".strip(' ·')
        if not full_reason:
            return Response({'error': 'Clinical override justification is mandatory for allergy warnings.'}, status=status.HTTP_400_BAD_REQUEST)
        order.allergy_override_reason = full_reason
        order.allergy_overridden_by = request.user if request.user and request.user.is_authenticated else None
        order.save()
        return Response(PharmacyDispenseOrderSerializer(order).data)

    @action(detail=True, methods=['post'], url_path='set-payment-source')
    def set_payment_source(self, request, pk=None):
        order = self.get_object()
        mode = request.data.get('settlement_mode', SettlementMode.PAY_AT_PHARMACY)
        if mode == SettlementMode.CREDIT:
            return Response({'error': 'Hospital credit is not a payment route (F30).'}, status=status.HTTP_400_BAD_REQUEST)
        payer_info = request.data.get('payer_info', {})
        order = PharmacyOPDDispensingService.set_payment_source(order, mode, payer_info)
        return Response(PharmacyDispenseOrderSerializer(order).data)

    # Rule E: an order is paid only through Billing (dispense at the pharmacy counter, or the cashier for a token).
    # These used to mark it PAID on a typed amount, any receipt number or one click.
    _PAID_IN_BILLING = 'Payment is recorded in Billing: take it at dispense on your pharmacy counter shift, or at the cashier for a token.'

    @action(detail=True, methods=['post'], url_path='record-payment')
    def record_payment(self, request, pk=None):
        return Response({'error': self._PAID_IN_BILLING}, status=status.HTTP_410_GONE)

    @action(detail=True, methods=['post'], url_path='verify-receipt')
    def verify_receipt(self, request, pk=None):
        return Response({'error': self._PAID_IN_BILLING}, status=status.HTTP_410_GONE)

    @action(detail=True, methods=['post'], url_path='verify-payer')
    def verify_payer(self, request, pk=None):
        return Response({'error': 'Corporate and insurance cover is checked against the approved account when dispensing.'},
                        status=status.HTTP_410_GONE)

    @action(detail=True, methods=['post'], url_path='hold')
    def hold(self, request, pk=None):
        order = self.get_object()
        reason = request.data.get('reason', 'Awaiting stock from warehouse')
        order = PharmacyOPDDispensingService.hold_order(order, reason)
        return Response(PharmacyDispenseOrderSerializer(order).data)

    @action(detail=True, methods=['post'], url_path='resume')
    def resume(self, request, pk=None):
        order = self.get_object()
        order = PharmacyOPDDispensingService.resume_order(order)
        return Response(PharmacyDispenseOrderSerializer(order).data)

    @action(detail=True, methods=['get'], url_path='substitutes')
    def substitutes(self, request, pk=None):
        """Brands the counter may give instead of a prescribed one (client onboarding Phase 7, F34/PH3): the same generic,
        strength and form, active, with sellable stock at the Pharmacy. Anything else needs the prescriber."""
        from .services import PharmacyStockService
        order = self.get_object()
        item = order.items.filter(id=request.query_params.get('item_id')).select_related('medicine').first()
        if not item:
            return Response({'error': 'Item not found in this order.'}, status=status.HTTP_404_NOT_FOUND)
        med = item.medicine
        norm = lambda v: (v or '').replace(' ', '').lower()
        if not (med.generic_name or '').strip():
            return Response({'item': item.id, 'substitutes': [], 'note': f'{med.name} has no generic name in the medicine list, so no brand can be matched.'})
        same = PharmacyMedicine.objects.filter(is_active=True, generic_name__iexact=med.generic_name.strip(), category=med.category).exclude(id=med.id)
        out = []
        for m in same:
            if norm(m.strength) != norm(med.strength):
                continue
            have = PharmacyStockService.get_medicine_stock(m.id)
            if have > 0:
                out.append({'id': str(m.id), 'code': m.item_code, 'name': m.name, 'brand': m.brand, 'manufacturer': m.manufacturer,
                            'strength': m.strength, 'unitPrice': float(m.unit_price), 'stock': have})
        return Response({'item': str(item.id), 'prescribed': {'name': med.name, 'generic': med.generic_name, 'strength': med.strength,
                                                              'stock': PharmacyStockService.get_medicine_stock(med.id)},
                         'substitutes': sorted(out, key=lambda x: -x['stock'])})

    @action(detail=True, methods=['post'], url_path='substitute-item')
    def substitute_item(self, request, pk=None):
        order = self.get_object()
        item_id = request.data.get('item_id')
        new_med_id = request.data.get('new_medicine_id')
        reason = request.data.get('reason', '')
        item = order.items.filter(id=item_id).first()
        if not item:
            return Response({'error': 'Item not found in this order.'}, status=status.HTTP_404_NOT_FOUND)
        new_med = PharmacyMedicine.objects.filter(id=new_med_id).first()
        if not new_med:
            return Response({'error': 'Substitute medicine not found.'}, status=status.HTTP_404_NOT_FOUND)
        if len(str(reason).strip()) < 5:  # every substitution is audited with why it was made
            return Response({'error': 'Give the reason for the substitution.'}, status=status.HTTP_400_BAD_REQUEST)
        # F34: the counter may swap brands of the same generic only; a different drug needs the prescriber
        same = (new_med.generic_name or '').strip().lower() == (item.medicine.generic_name or '').strip().lower() != ''
        if not same:
            return Response({'error': f'{new_med.name} is not the same generic as {item.medicine.name}; ask the prescriber to change the prescription.'},
                            status=status.HTTP_400_BAD_REQUEST)
        # PH3: a brand swap keeps the dose and form; a different strength or form changes the prescription
        norm = lambda v: (v or '').replace(' ', '').lower()
        if norm(new_med.strength) != norm(item.medicine.strength) or new_med.category != item.medicine.category:
            return Response({'error': f'{new_med.name} ({new_med.strength or "no strength"}, {new_med.get_category_display()}) is not the same '
                                      f'strength and form as {item.medicine.name} ({item.medicine.strength or "no strength"}, '
                                      f'{item.medicine.get_category_display()}); ask the prescriber.'}, status=status.HTTP_400_BAD_REQUEST)
        if not new_med.is_active:
            return Response({'error': f'{new_med.name} is not active in the formulary.'}, status=status.HTTP_400_BAD_REQUEST)
        PharmacyOPDDispensingService.substitute_item(item, new_med, reason)
        return Response(PharmacyDispenseOrderSerializer(order).data)

    @action(detail=True, methods=['post'], url_path='dispense')
    def dispense(self, request, pk=None):
        if request.user and getattr(request.user, 'role', None) in [RoleType.DEPARTMENT_ADMIN, 'DEPARTMENT_ADMIN']:
            return Response({
                'detail': 'Separation of Concerns: Department Administrators and Chief Pharmacists are restricted to governance and oversight, and cannot directly execute dispensing, ward issuing, or inventory adjustments.'
            }, status=status.HTTP_403_FORBIDDEN)

        order = self.get_object()
        if not _has_open_shift(request.user):
            return Response({'error': 'Open your counter shift before dispensing.'}, status=status.HTTP_409_CONFLICT)  # F55
        counseling_data = request.data.get('counseling')
        picks = request.data.get('picks')
        cd_data = request.data.get('cd_data')
        settlement_data = request.data.get('settlement') or request.data.get('settlement_data')
        selected_item_ids = request.data.get('selected_item_ids')
        quantities = request.data.get('quantities')   # 12 Nov 2026: {item id: how many to give now}
        try:
            user = request.user if request.user and request.user.is_authenticated else User.objects.first()
            order = PharmacyOPDDispensingService.dispense_order(
                order, user, counseling_data, picks, cd_data, settlement_data=settlement_data, selected_item_ids=selected_item_ids,
                quantities=quantities
            )
            return Response(PharmacyDispenseOrderSerializer(order).data)
        except ValueError as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)

    @action(detail=True, methods=['post'], url_path='purchased-outside')
    def purchased_outside(self, request, pk=None):
        order = self.get_object()
        reason = request.data.get('reason', PurchasedOutsideReason.PATIENT_CHOICE)
        notes = request.data.get('notes', '')
        user = request.user if request.user and request.user.is_authenticated else User.objects.first()
        try:
            order = PharmacyOPDDispensingService.mark_purchased_outside(order, user, reason, notes)
            return Response(PharmacyDispenseOrderSerializer(order).data)
        except ValueError as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)

    @action(detail=True, methods=['post'], url_path='set-outcome')
    def set_outcome(self, request, pk=None):
        order = self.get_object()
        outcome = request.data.get('outcome')
        if outcome in [PrescriptionOutcome.FULL_PURCHASE, PrescriptionOutcome.PARTIAL_PURCHASE, PrescriptionOutcome.PURCHASED_OUTSIDE, PrescriptionOutcome.DECIDE_LATER]:
            order.prescription_outcome = outcome
            order.save()
        return Response(PharmacyDispenseOrderSerializer(order).data)


def _has_open_shift(user):
    """F55 / F31: the pharmacist has an open Billing counter shift at a pharmacy cash counter."""
    from .pay_first import NoPharmacyShift, pharmacy_shift
    try:
        pharmacy_shift(user)
        return True
    except NoPharmacyShift:
        return False


class OTCDiscountPolicyView(APIView):
    """F59: the counter's discount limits and who may approve above them."""
    permission_classes = [IsPharmacyOrAdmin]

    def get(self, request):
        from .discounts import policy_for_counter
        data = policy_for_counter()
        data['approvers'] = [a for a in data['approvers'] if a['id'] != str(request.user.id)]
        return Response(data)


class PharmacyOTCSaleViewSet(NoGenericWrites, viewsets.ModelViewSet):
    queryset = PharmacyOTCSale.objects.all().select_related('registered_patient', 'sold_by').prefetch_related('items__medicine', 'items__batch')
    serializer_class = PharmacyOTCSaleSerializer
    permission_classes = [IsPharmacyOrAdmin]  # F27: was open to anonymous reads / any signed-in user

    def get_queryset(self):
        qs = PharmacyOTCSale.objects.all().select_related('registered_patient', 'sold_by').prefetch_related('items__medicine', 'items__batch')
        q = self.request.query_params.get('q', '').strip().lower()
        if q:
            qs = qs.filter(
                Q(sale_number__icontains=q) |
                Q(customer_name__icontains=q) |
                Q(customer_phone__icontains=q) |
                Q(registered_patient__uhid__icontains=q) |
                Q(items__medicine__name__icontains=q)
            ).distinct()
        return qs.order_by('-created_at')

    def create(self, request, *args, **kwargs):
        if request.user and getattr(request.user, 'role', None) in [RoleType.DEPARTMENT_ADMIN, 'DEPARTMENT_ADMIN']:
            return Response({
                'detail': 'Separation of Concerns: Department Administrators and Chief Pharmacists are restricted to governance and oversight, and cannot directly execute dispensing, ward issuing, or inventory adjustments.'
            }, status=status.HTTP_403_FORBIDDEN)

        if not _has_open_shift(request.user):
            return Response({'error': 'Open your counter shift before selling.'}, status=status.HTTP_409_CONFLICT)  # F55
        try:
            user = request.user if request.user and request.user.is_authenticated else User.objects.first()
            sale = PharmacyOPDDispensingService.create_otc_sale(user, request.data)
            return Response(PharmacyOTCSaleSerializer(sale).data, status=status.HTTP_201_CREATED)
        except ValueError as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)

    @action(detail=True, methods=['post'], url_path='send-whatsapp')
    def send_whatsapp(self, request, pk=None):
        sale = self.get_object()
        phone = request.data.get('phone') or sale.customer_phone
        return Response({
            'success': True,
            'message': f"Invoice sent to {phone} via WhatsApp.",
            'sale_number': sale.sale_number
        })


class PharmacyReturnViewSet(NoGenericWrites, viewsets.ModelViewSet):
    queryset = PharmacyReturn.objects.all().select_related('original_dispense_order', 'original_otc_sale', 'patient', 'processed_by').prefetch_related('items__medicine', 'items__batch')
    serializer_class = PharmacyReturnSerializer
    permission_classes = [IsPharmacyOrAdmin]  # F27: was open to anonymous reads / any signed-in user

    def get_queryset(self):
        qs = PharmacyReturn.objects.all().select_related('original_dispense_order', 'original_otc_sale', 'patient', 'processed_by').prefetch_related('items__medicine', 'items__batch')
        pill = self.request.query_params.get('status') or self.request.query_params.get('pill', 'all')
        q = self.request.query_params.get('q', '').strip().lower()

        if pill and pill.lower() != 'all':
            qs = qs.filter(status__iexact=pill)

        if q:
            qs = qs.filter(
                Q(return_number__icontains=q) |
                Q(patient__uhid__icontains=q) |
                Q(customer_name__icontains=q) |
                Q(original_dispense_order__order_number__icontains=q) |
                Q(original_otc_sale__sale_number__icontains=q) |
                Q(items__medicine__name__icontains=q)
            ).distinct()
        return qs.order_by('-created_at')

    def create(self, request, *args, **kwargs):
        try:
            user = request.user if request.user and request.user.is_authenticated else User.objects.first()
            ret = PharmacyOPDDispensingService.create_return_request(user, request.data)
            return Response(PharmacyReturnSerializer(ret).data, status=status.HTTP_201_CREATED)
        except ValueError as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)

    @action(detail=True, methods=['post'], url_path='inspect')
    def inspect(self, request, pk=None):
        ret = self.get_object()
        checks = request.data.get('checks', {})
        disposition = request.data.get('disposition', 'restock')
        user = request.user if request.user and request.user.is_authenticated else User.objects.first()
        ret = PharmacyOPDDispensingService.inspect_return(ret, user, checks, disposition)
        return Response(PharmacyReturnSerializer(ret).data)

    @action(detail=True, methods=['post'], url_path='process-refund')
    def process_refund(self, request, pk=None):
        ret = self.get_object()
        user = request.user if request.user and request.user.is_authenticated else User.objects.first()
        ret = PharmacyOPDDispensingService.process_refund(ret, user)
        return Response(PharmacyReturnSerializer(ret).data)

    @action(detail=True, methods=['post'], url_path='reject')
    def reject(self, request, pk=None):
        ret = self.get_object()
        reason = request.data.get('reason', '')
        user = request.user if request.user and request.user.is_authenticated else User.objects.first()
        ret = PharmacyOPDDispensingService.reject_return(ret, user, reason)
        return Response(PharmacyReturnSerializer(ret).data)


class CompletedTodayView(APIView):
    """
    Returns dispenses and OTC sales completed today during the active shift.
    """
    permission_classes = [IsPharmacyOrAdmin]  # F27: was AllowAny

    def get(self, request):
        today = timezone.localdate()
        q = request.query_params.get('q', '').strip().lower()

        dispenses = PharmacyDispenseOrder.objects.filter(
            encounter_type=EncounterType.OPD,
            status=DispenseOrderStatus.DISPENSED,
            dispensed_at__date=today
        ).select_related('patient', 'dispensed_by', 'billing_invoice').prefetch_related('items__medicine', 'items__batch').order_by('-dispensed_at')

        results = []
        for d in dispenses:
            first_item = d.items.first()
            item_summary = f"{first_item.medicine.name} × {first_item.dispensed_quantity}" if first_item else "Medications"
            sub_summary = f"+ {d.items.count() - 1} other item" if d.items.count() > 1 else ""

            flags = []
            if any(item.medicine.is_narcotic for item in d.items.all()):
                flags.append({'text': 'CD register', 'bg': '#111827', 'fg': '#ffffff'})
            if d.allergy_override_reason:
                flags.append({'text': 'Allergy override', 'bg': '#fef2f2', 'fg': '#dc2626'})
            if any(item.medicine.is_cold_chain for item in d.items.all()):
                flags.append({'text': 'Cold chain', 'bg': '#f0f9ff', 'fg': '#0369a1'})

            matches_q = (
                not q or
                q in d.order_number.lower() or
                q in d.patient.uhid.lower() or
                q in f"{d.patient.first_name} {d.patient.last_name}".lower() or
                any(q in item.medicine.name.lower() for item in d.items.all())
            )

            if matches_q:
                results.append({
                    'id': d.order_number,
                    'time': d.dispensed_at.strftime('%H:%M') if d.dispensed_at else '',
                    'patient': f"{d.patient.first_name} {d.patient.last_name}".strip(),
                    'uhid': d.patient.uhid,
                    'doctor': d.doctor_name or "OPD Physician",
                    'items': item_summary,
                    'items_sub': sub_summary,
                    'mode': d.get_settlement_mode_display(),
                    # 13 Nov 2026: the slip shows the invoice and how it was paid (older orders: read from Billing)
                    'invoice': d.billing_invoice.invoice_number if d.billing_invoice_id else (d.payment_reference or ''),
                    'payment_method': d.payment_method or tender_label(d.billing_invoice),
                    'pay': {'text': d.get_payment_status_display(), 'bg': '#f0fdf4', 'fg': '#15803d', 'bd': '#bbf7d0'},
                    'flags': flags,
                    'total_amount': float(d.total_amount),
                    'lines': [
                        {
                            'id': str(l.id),
                            'name': l.medicine.name,
                            'batch': l.batch.batch_number if l.batch else 'FEFO Batch',
                            'qty': l.dispensed_quantity or l.prescribed_quantity,
                            'unit_price': float(l.unit_price),
                            'amt': float(l.line_total),
                            'is_cd': l.medicine.is_narcotic,
                            'is_cold': l.medicine.is_cold_chain
                        } for l in d.items.all()
                    ]
                })

        return Response(results)


class ClinicalPrescriptionHandoffView(APIView):
    """
    Doctor -> Pharmacy Integration Endpoint.
    Accepts e-Prescription orders from Doctor Consultation or Inpatient Rounds.
    Enqueues order in Pharmacy Queue.
    STRICT INVARIANT: Read-only! ZERO stock deduction, ZERO billing invoice created.
    """
    permission_classes = [IsPrescriberOrPharmacy]  # F27: was AllowAny; doctors hand off and check allergies

    def post(self, request):
        data = request.data
        encounter_type = data.get('encounter_type', 'OPD').upper()
        patient_id = data.get('patient_id')
        uhid = data.get('uhid')
        medications = data.get('medications') or data.get('items') or []
        priority = data.get('priority', 'ROUTINE')
        diagnosis = data.get('diagnosis', '')
        instructions = data.get('instructions', '')
        doctor_name = data.get('doctor_name', '')

        # Resolve patient
        patient = None
        if patient_id:
            patient = Patient.objects.filter(id=patient_id).first()
        if not patient and uhid:
            patient = Patient.objects.filter(uhid=uhid).first()

        if not patient:
            return Response({'error': 'Valid patient_id or uhid is required'}, status=status.HTTP_400_BAD_REQUEST)

        if not medications:
            return Response({'error': 'At least one medication is required'}, status=status.HTTP_400_BAD_REQUEST)

        if encounter_type == 'IPD':
            admission_id = data.get('admission_id')
            admission = None
            if admission_id:
                admission = InpatientAdmission.objects.filter(id=admission_id).first()
            if not admission:
                admission = InpatientAdmission.objects.filter(patient=patient, status='ADMITTED').first()

            if not admission:
                # If no active admission found in db, fallback to creating a mock/provisional or erroring gracefully
                admission = InpatientAdmission.objects.filter(patient=patient).first()

            if not admission:
                return Response({'error': 'Active inpatient admission not found for IPD prescription'}, status=status.HTTP_400_BAD_REQUEST)

            doctor_user = request.user if request.user and request.user.is_authenticated else None
            dispense_order = PharmacyClinicalHandoffService.create_dispense_order_from_inpatient(
                admission=admission,
                doctor_user=doctor_user,
                medications_data=medications,
                ward_name=data.get('ward_name'),
                priority=priority
            )
        else:
            # OPD Prescription flow
            today_str = timezone.localtime().strftime('%Y%m%d')
            rx_number = next_doc(Prescription, 'prescription_number', f"RX-{today_str}-", 4)  # F49

            doctor_profile = None
            if request.user and request.user.is_authenticated and hasattr(request.user, 'doctor_profile'):
                doctor_profile = request.user.doctor_profile

            prescription = Prescription.objects.create(
                patient=patient,
                doctor=doctor_profile,
                prescription_number=rx_number,
                instructions=instructions or "Take medications as prescribed.",
                status='ACTIVE'
            )

            for med in medications:
                med_name = (med.get('medicationName') or med.get('name')) if isinstance(med, dict) else str(med)
                generic = med.get('genericName', '') if isinstance(med, dict) else ''
                dosage = med.get('dosage', '1 unit') if isinstance(med, dict) else '1 unit'
                freq = med.get('frequency', 'Daily') if isinstance(med, dict) else 'Daily'
                days = int(med.get('durationDays') or med.get('days') or 5) if isinstance(med, dict) else 5
                route = med.get('route', 'ORAL') if isinstance(med, dict) else 'ORAL'
                instr = med.get('instructions', '') if isinstance(med, dict) else ''

                PrescriptionItem.objects.create(
                    prescription=prescription,
                    medication_name=med_name or 'Medicine',
                    generic_name=generic,
                    dosage=dosage,
                    frequency=freq,
                    duration_days=days,
                    route=route,
                    instructions=instr
                )

            dispense_order = PharmacyClinicalHandoffService.create_dispense_order_from_prescription(
                prescription=prescription,
                priority=priority
            )
            if doctor_name and not dispense_order.doctor_name:
                dispense_order.doctor_name = doctor_name
                dispense_order.save()

        serializer = PharmacyDispenseOrderSerializer(dispense_order)
        return Response({
            'success': True,
            'message': 'Prescription successfully enqueued in Pharmacy Queue.',
            'read_only_verified': True,
            'inventory_mutated': False,
            'billing_mutated': False,
            'dispense_order': serializer.data
        }, status=status.HTTP_201_CREATED)


class AllergyCheckView(APIView):
    """
    Real-time allergy and cross-reactivity checker for doctor prescribing pad.
    """
    permission_classes = [IsPrescriberOrPharmacy]  # F27: was AllowAny; doctors hand off and check allergies

    def post(self, request):
        patient_id = request.data.get('patient_id')
        uhid = request.data.get('uhid')
        medications = request.data.get('medications', [])

        patient = None
        if patient_id:
            patient = Patient.objects.filter(id=patient_id).first()
        if not patient and uhid:
            patient = Patient.objects.filter(uhid=uhid).first()

        results = []
        has_any_conflict = False

        for med_query in medications:
            med_name = (med_query.get('name') or med_query.get('medicationName')) if isinstance(med_query, dict) else str(med_query)
            generic = med_query.get('genericName', '') if isinstance(med_query, dict) else ''
            med = PharmacyClinicalHandoffService.match_formulary_medicine(med_name, generic)
            
            stock_qty = PharmacyStockService.get_medicine_stock(med.id) if med else 0
            allergy_res = PharmacyAllergyService.check_allergy(patient, med) if med else {'has_conflict': False}

            if allergy_res['has_conflict']:
                has_any_conflict = True

            results.append({
                'medicine_id': str(med.id) if med else None,
                'medicine_name': med.name if med else med_name,
                'generic_name': med.generic_name if med else generic,
                'schedule': med.schedule if med else 'H',
                'is_narcotic': med.is_narcotic if med else False,
                'is_cold_chain': med.is_cold_chain if med else False,
                'unit_price': float(med.unit_price) if med else 0.0,
                'in_stock': stock_qty > 0,
                'stock_quantity': stock_qty,
                'has_allergy_conflict': allergy_res['has_conflict'],
                'matched_allergen': allergy_res.get('matched_allergen'),
                'severity': allergy_res.get('severity', 'NONE'),
                'clinical_warning': allergy_res.get('clinical_warning'),
            })

        return Response({
            'patient_uhid': patient.uhid if patient else None,
            'patient_allergies': patient.allergies if patient else [],
            'has_allergy_conflict': has_any_conflict,
            'medications': results
        })


class BillingTPADirectoryView(APIView):
    """
    Returns directory of empanelled TPAs and Insurers with their standard cashless coverage rates.
    """
    permission_classes = [IsPharmacyOrAdmin]  # F27: was AllowAny

    def get(self, request):
        data = PharmacyBillingSettlementService.get_tpa_directory()
        return Response(data)


class BillingCorporateDirectoryView(APIView):
    """
    Returns directory of empanelled corporate accounts with negotiated schedules and discount percentages.
    """
    permission_classes = [IsPharmacyOrAdmin]  # F27: was AllowAny

    def get(self, request):
        data = PharmacyBillingSettlementService.get_corporate_directory()
        return Response(data)


class BillingCreditAccountsView(APIView):
    """
    Returns authorized hospital credit lines (Staff allowances, VIP lines, ER Indigent Relief).
    """
    permission_classes = [IsPharmacyOrAdmin]  # F27: was AllowAny

    def get(self, request):
        data = PharmacyBillingSettlementService.get_credit_accounts()
        return Response(data)


class BillingIPDAdmissionStatusView(APIView):
    """
    Real-time lookup for IPD running bill check, deposit gauge, and MAR sync status.
    """
    permission_classes = [IsPharmacyOrAdmin]  # F27: was AllowAny

    def get(self, request):
        uhid_or_admission = request.query_params.get('uhid') or request.query_params.get('admission_id') or request.query_params.get('q')
        if not uhid_or_admission:
            return Response({'error': 'UHID or Admission ID is required.'}, status=status.HTTP_400_BAD_REQUEST)
        data = PharmacyBillingSettlementService.get_ipd_admission_status(uhid_or_admission)
        return Response(data)


class BillingShiftDrawerView(APIView):
    """The pharmacy cash drawer is a Billing counter shift at a pharmacy cash counter (F31): opened with a declared
    float, closed with a cash count, card / UPI totals and a variance reason, and signed off by the Billing supervisor."""
    permission_classes = [IsPharmacyOrAdmin]  # F27: was AllowAny

    @staticmethod
    def _counters():
        from apps.billing.models import BillingCounter, CounterStationLocation
        return BillingCounter.objects.filter(station_location=CounterStationLocation.PHARMACY, is_active=True).order_by('code')

    def get(self, request):
        from apps.billing.services import CounterShiftControlService
        from .pay_first import NoPharmacyShift, pharmacy_shift
        try:
            shift = pharmacy_shift(request.user)
        except NoPharmacyShift:
            shift = None
        data = CounterShiftControlService.shift_summary(shift)
        data['pharmacy_counters'] = [{'code': c.code, 'name': c.name} for c in self._counters()]
        return Response(data)

    def post(self, request):
        from apps.billing.services import CounterShiftControlService
        from .pay_first import NoPharmacyShift, pharmacy_shift
        action_type = request.data.get('action')
        try:
            if action_type == 'open':
                code = request.data.get('counter_code') or (self._counters().values_list('code', flat=True).first())
                if not code or not self._counters().filter(code=code).exists():
                    return Response({'error': 'Choose a pharmacy cash counter.'}, status=status.HTTP_400_BAD_REQUEST)
                if request.data.get('opening_float') in (None, ''):
                    return Response({'error': 'Declare the opening float.'}, status=status.HTTP_400_BAD_REQUEST)
                shift = CounterShiftControlService.open_shift(request.user, code, request.data.get('opening_float'),
                                                              request.data.get('denominations') or None)
                return Response({'success': True, 'message': f'Shift opened at {shift.counter.name}.',
                                 'shift': CounterShiftControlService.shift_summary(shift)})
            if action_type == 'pickup':
                # the pharmacist asks the Billing supervisor to collect cash, as the main desk does (18 Nov 2026)
                pharmacy_shift(request.user)
                v = CounterShiftControlService.request_pickup(request.user, notes=request.data.get('notes') or '')
                return Response({'success': True, 'message': f'Cash pickup {v.voucher_number} requested for Rs. {v.amount}.',
                                 'voucher_number': v.voucher_number, 'amount': float(v.amount)})
            if action_type == 'close':
                shift = pharmacy_shift(request.user)
                if request.data.get('physical_cash_count') in (None, '') and not request.data.get('denominations'):
                    return Response({'error': 'Count the drawer: enter the cash counted.'}, status=status.HTTP_400_BAD_REQUEST)
                shift = CounterShiftControlService.submit_closing(
                    request.user, shift_id=str(shift.id), denominations=request.data.get('denominations') or None,
                    physical_cash=request.data.get('physical_cash_count'), card_total=request.data.get('card_total'),
                    upi_total=request.data.get('upi_total'), note=request.data.get('notes') or request.data.get('variance_note') or '')
                return Response({'success': True, 'message': 'Closing submitted for Billing supervisor sign-off.',
                                 'shift': CounterShiftControlService.shift_summary(shift)})
        except NoPharmacyShift as exc:
            return Response({'error': str(exc)}, status=status.HTTP_409_CONFLICT)
        except PermissionError as exc:
            return Response({'error': str(exc)}, status=status.HTTP_403_FORBIDDEN)
        except ValueError as exc:
            return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response({'error': "action must be 'open' or 'close'."}, status=status.HTTP_400_BAD_REQUEST)


class ReceptionClearanceWebhookView(APIView):
    """
    Cashier clearance webhook: Central Cashier / Receptionist clears a token-slip invoice.
    Automatically marks the Pharmacy Dispense Order as PAID and syncs the Billing Invoice.
    Pharmacy staff and the money desks may call it (L4: was any login). It only links a payment Billing already holds
    (F47: the legacy branch used to mark PAID and create a Payment on any receipt number).
    """
    permission_classes = [_can_confirm_payment()]

    def post(self, request):
        token_slip = request.data.get('token_slip_number') or request.data.get('token')
        receipt_no = request.data.get('receipt_number') or request.data.get('receipt_no')
        amount_paid = request.data.get('amount_paid') or request.data.get('amount')

        if not token_slip or not receipt_no:
            return Response({'error': 'Both token_slip_number and receipt_number are required.'}, status=status.HTTP_400_BAD_REQUEST)

        try:
            order = PharmacyBillingSettlementService.clear_reception_payment(token_slip, request.user, receipt_no, amount_paid)
            return Response({
                'success': True,
                'message': f"Reception payment cleared for token {token_slip}.",
                'order': PharmacyDispenseOrderSerializer(order).data
            })
        except ValueError as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


# ==========================================
# PHASE 6: IPD PHARMACIST & INPATIENT VIEWS
# ==========================================

class IPDPharmacistKPIsView(APIView):
    """Returns the 5 KPI metric cards for IPD Pharmacist workspace."""
    permission_classes = [IsPharmacyOrAdmin]  # F27: was AllowAny

    def get(self, request):
        kpis = PharmacyIPDService.get_ipd_kpis()
        return Response(kpis)


class IPDPharmacistQueueView(APIView):
    """
    Returns filtered, categorized Inpatient Ward Medication Requisitions.
    Supports tab query param ('requests', 'pending', 'issued', 'emergency'),
    ward filter ('All', 'ICU', 'HDU', etc.), and text search.
    """
    permission_classes = [IsPharmacyOrAdmin]  # F27: was AllowAny

    def get(self, request):
        tab = request.query_params.get('tab', 'requests').lower()
        ward = request.query_params.get('ward', 'All')
        q = request.query_params.get('q', '').strip()

        queue = PharmacyIPDService.get_ipd_queue(tab=tab, ward=ward, search=q)
        return Response(queue)


class IPDPharmacistIssueView(APIView):
    """
    Atomic Inpatient Ward Medication Issue:
    Decrements FEFO stock, posts to admission running bill, flips MAR state to ISSUED,
    and updates CD register if applicable.
    """
    permission_classes = [IsPharmacyOrAdmin]  # F27: was AllowAny

    def post(self, request, pk=None):
        if request.user and getattr(request.user, 'role', None) in [RoleType.DEPARTMENT_ADMIN, 'DEPARTMENT_ADMIN']:
            return Response({
                'detail': 'Separation of Concerns: Department Administrators and Chief Pharmacists are restricted to governance and oversight, and cannot directly execute dispensing, ward issuing, or inventory adjustments.'
            }, status=status.HTTP_403_FORBIDDEN)

        order_id = pk or request.data.get('order_id')
        if not order_id:
            return Response({'error': 'Order ID is required.'}, status=status.HTTP_400_BAD_REQUEST)

        user = request.user if request.user and request.user.is_authenticated else User.objects.filter(role='PHARMACIST').first() or User.objects.first()
        try:
            order = PharmacyIPDService.issue_to_ward(order_id, user, request.data)
            return Response({
                'success': True,
                'message': f"Order {order.order_number} successfully issued to {order.ward_name} {order.bed_number}.",
                'order': PharmacyDispenseOrderSerializer(order).data,
                'receipt_data': order.receipt_data,
            })
        except Exception as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


class IPDPharmacistEmergencyReleaseView(APIView):
    """STAT Emergency immediate release with retrospective MAR review audit."""
    permission_classes = [IsPharmacyOrAdmin]  # F27: was AllowAny

    def post(self, request, pk=None):
        if request.user and getattr(request.user, 'role', None) in [RoleType.DEPARTMENT_ADMIN, 'DEPARTMENT_ADMIN']:
            return Response({
                'detail': 'Separation of Concerns: Department Administrators and Chief Pharmacists are restricted to governance and oversight, and cannot directly execute dispensing, ward issuing, or inventory adjustments.'
            }, status=status.HTTP_403_FORBIDDEN)

        order_id = pk or request.data.get('order_id')
        if not order_id:
            return Response({'error': 'Order ID is required.'}, status=status.HTTP_400_BAD_REQUEST)

        user = request.user if request.user and request.user.is_authenticated else User.objects.filter(role='PHARMACIST').first() or User.objects.first()
        try:
            order = PharmacyIPDService.emergency_release(order_id, user, request.data)
            return Response({
                'success': True,
                'message': f"Emergency STAT release executed for order {order.order_number}.",
                'order': PharmacyDispenseOrderSerializer(order).data,
                'receipt_data': order.receipt_data,
            })
        except Exception as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


class IPDPharmacistQueryPrescriberView(APIView):
    """Flags request as queried with prescriber, pausing fulfillment."""
    permission_classes = [IsPharmacyOrAdmin]  # F27: was AllowAny

    def post(self, request, pk=None):
        order_id = pk or request.data.get('order_id')
        reason = request.data.get('reason', 'Allergy conflict or clinical question')
        user = request.user if request.user and request.user.is_authenticated else User.objects.first()

        try:
            order = PharmacyIPDService.query_prescriber(order_id, user, reason)
            return Response({
                'success': True,
                'message': f"Query sent to prescriber for order {order.order_number}.",
                'order': PharmacyDispenseOrderSerializer(order).data,
            })
        except Exception as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


class IPDPharmacistCancelView(APIView):
    """Cancels ward request (e.g. Patient Discharged or MAR validation failure)."""
    permission_classes = [IsPharmacyOrAdmin]  # F27: was AllowAny

    def post(self, request, pk=None):
        order_id = pk or request.data.get('order_id')
        reason = request.data.get('reason', 'MAR validation failed')
        user = request.user if request.user and request.user.is_authenticated else User.objects.first()

        try:
            order = PharmacyIPDService.cancel_request(order_id, user, reason)
            return Response({
                'success': True,
                'message': f"Order {order.order_number} cancelled: {reason}.",
                'order': PharmacyDispenseOrderSerializer(order).data,
                'receipt_data': order.receipt_data,
            })
        except Exception as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


class IPDPharmacistSubstituteView(APIView):
    """Substitutes an out-of-stock item with a doctor-approved alternative."""
    permission_classes = [IsPharmacyOrAdmin]  # F27: was AllowAny

    def post(self, request, pk=None):
        order_id = pk or request.data.get('order_id')
        item_id = request.data.get('item_id')
        substitute_code = request.data.get('substitute_code')
        user = request.user if request.user and request.user.is_authenticated else User.objects.first()

        try:
            order = PharmacyIPDService.substitute_medicine(order_id, user, item_id, substitute_code)
            return Response({
                'success': True,
                'message': f"Medicine substituted for order {order.order_number}.",
                'order': PharmacyDispenseOrderSerializer(order).data,
            })
        except Exception as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


class IPDWardReturnsView(APIView):
    """Lists ward returns."""
    permission_classes = [IsPharmacyOrAdmin]  # F27: was AllowAny

    def get(self, request):
        ward = request.query_params.get('ward', 'All')
        q = request.query_params.get('q', '').strip()
        returns = PharmacyIPDService.get_ward_returns(ward=ward, search=q)
        return Response(PharmacyReturnSerializer(returns, many=True).data)


class IPDWardReturnProcessView(APIView):
    """Processes ward return through 3 steps: receive, inspect, complete."""
    permission_classes = [IsPharmacyOrAdmin]  # F27: was AllowAny

    def post(self, request, pk=None):
        return_id = pk or request.data.get('return_id')
        user = request.user if request.user and request.user.is_authenticated else User.objects.first()

        try:
            ret = PharmacyIPDService.process_ward_return(return_id, user, request.data)
            return Response({
                'success': True,
                'message': f"Ward return {ret.return_number} processed ({ret.status}).",
                'return': PharmacyReturnSerializer(ret).data,
            })
        except Exception as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


# ========================================================
# PHASE 7: CONTROLLED DRUGS & NARCOTIC SYSTEM APIVIEWS
# ========================================================

class ControlledDrugVaultInventoryView(APIView):
    """Returns current Schedule X/H1 narcotic stock and batch status in secure vault."""
    permission_classes = [IsPharmacyOrAdmin]  # F27: was AllowAny

    def get(self, request):
        inventory = PharmacyControlledDrugService.get_vault_inventory()
        return Response(inventory)


class ControlledDrugRegisterReportView(APIView):
    """Filterable statutory Controlled Drug Register entries."""
    permission_classes = [IsPharmacyOrAdmin]  # F27: was AllowAny

    def get(self, request):
        search = request.query_params.get('q', '').strip()
        sched = request.query_params.get('schedule', 'all')
        pill = request.query_params.get('pill', 'all')
        entries = PharmacyControlledDrugService.get_statutory_register(search=search, schedule=sched, pill=pill)
        return Response(PharmacyControlledDrugRegisterSerializer(entries, many=True).data)


class ControlledDrugSummaryMetricsView(APIView):
    """4-card KPI summary for controlled drugs."""
    permission_classes = [IsPharmacyOrAdmin]  # F27: was AllowAny

    def get(self, request):
        metrics = PharmacyControlledDrugService.get_summary_metrics()
        return Response(metrics)


class ControlledDrugEligibleWitnessesView(APIView):
    """Returns list of staff authorized to witness Schedule X dispenses."""
    permission_classes = [IsPharmacyOrAdmin]  # F27: was AllowAny

    def get(self, request):
        witnesses = PharmacyControlledDrugService.get_eligible_witnesses(current_user=request.user)
        return Response(witnesses)


class ControlledDrugVerifyWitnessView(APIView):
    """Validates secondary witness PIN / credential."""
    permission_classes = [IsPharmacyOrAdmin]  # F27: was AllowAny

    def post(self, request):
        witness_id = request.data.get('witness_id')
        pin = request.data.get('pin') or request.data.get('password')
        res = PharmacyControlledDrugService.verify_witness_credentials(request.user, witness_id, pin)
        if not res['valid']:
            return Response({'valid': False, 'error': res['error']}, status=status.HTTP_400_BAD_REQUEST)
        return Response({
            'valid': True,
            'witness_name': res['witness_name'],
            'witness_role': res['witness_role'],
        })


class ControlledDrugDispenseView(APIView):
    """Executes dual-signed Schedule X controlled substance dispense."""
    permission_classes = [IsPharmacyOrAdmin]  # F27: was AllowAny

    def post(self, request):
        if request.user and getattr(request.user, 'role', None) in [RoleType.DEPARTMENT_ADMIN, 'DEPARTMENT_ADMIN']:
            return Response({
                'detail': 'Separation of Concerns: Department Administrators and Chief Pharmacists are restricted to governance and oversight, and cannot directly execute dispensing, ward issuing, or inventory adjustments.'
            }, status=status.HTTP_403_FORBIDDEN)

        user = request.user if request.user and request.user.is_authenticated else User.objects.first()
        try:
            entry = PharmacyControlledDrugService.dispense_controlled_substance(user, request.data)
            return Response(PharmacyControlledDrugRegisterSerializer(entry).data, status=status.HTTP_201_CREATED)
        except Exception as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


class ControlledDrugReconcileView(APIView):
    """Records daily vault shelf count reconciliation vs register balance."""
    permission_classes = [IsPharmacyOrAdmin]  # F27: was AllowAny

    def post(self, request):
        user = request.user if request.user and request.user.is_authenticated else User.objects.first()
        witness_id = request.data.get('witness_id')
        witness = User.objects.filter(id=witness_id).first() if witness_id else user
        try:
            rec = PharmacyControlledDrugService.reconcile_vault_count(user, witness, request.data)
            return Response(PharmacyVaultReconciliationSerializer(rec).data, status=status.HTTP_201_CREATED)
        except Exception as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


class ControlledDrugExportReportView(APIView):
    """Exports regulatory inspection report compliant with NDPS and Schedule X rules."""
    permission_classes = [IsPharmacyOrAdmin]  # F27: was AllowAny

    def get(self, request):
        sched = request.query_params.get('schedule', 'all')
        report = PharmacyControlledDrugService.export_inspection_report(schedule=sched)
        return Response(report)


# ==========================================
# 13. PHARMACY ADMIN & GOVERNANCE WORKSPACE VIEWS (PHASE 8)
# ==========================================

class PharmacyAdminAnalyticsView(APIView):
    """Executive oversight metrics across OPD, IPD, and Central Store."""
    permission_classes = [IsPharmacyAdmin]  # pharmacists could change prices and policy

    def get(self, request):
        scope = request.query_params.get('activity_scope', 'All')
        metrics = PharmacyAdminService.get_admin_dashboard_metrics(activity_scope=scope)
        return Response(metrics)


class PharmacyAdminStaffView(APIView):
    """Pharmacy personnel roster, turnaround times, and shift targets."""
    permission_classes = [IsPharmacyAdmin]  # pharmacists could change prices and policy

    def get(self, request):
        pill = request.query_params.get('pill', 'all')
        q = request.query_params.get('q', '').strip()
        staff = PharmacyAdminService.get_staff_roster(pill=pill, query=q)
        return Response(staff)

    def post(self, request):
        # D3: a new pharmacist is asked for from the Hospital Admin (joining request); no login until approved
        from apps.organization import roster
        try:
            j = roster.raise_joining(request.user, 'PHARMACY', request.data)
        except PermissionError as exc:
            return Response({'detail': str(exc)}, status=status.HTTP_403_FORBIDDEN)
        except ValueError as exc:
            return Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response({'requested': True, 'id': str(j.id)}, status=status.HTTP_201_CREATED)


class PharmacyAdminShiftsView(APIView):
    """Duty scheduling shifts and shift assignments."""
    permission_classes = [IsPharmacyAdmin]  # pharmacists could change prices and policy

    def get(self, request):
        pill = request.query_params.get('pill', 'all')
        q = request.query_params.get('q', '').strip()
        shifts = PharmacyAdminService.get_duty_schedules(pill=pill, query=q)
        return Response(shifts)

    def post(self, request):
        sched_id = request.data.get('schedule_id')
        staff = request.data.get('staff') or request.data.get('staff_names') or request.data.get('staff_ids', [])
        sched_status = request.data.get('status')
        notes = request.data.get('notes')
        sched = PharmacyAdminService.update_duty_shift(
            sched_id, staff, status=sched_status, notes=notes, user=request.user
        )
        return Response(PharmacyDutyScheduleSerializer(sched).data)


class PharmacyAdminOperationsView(APIView):
    """Throughput points, queue loads, and turnaround SLAs."""
    permission_classes = [IsPharmacyAdmin]  # pharmacists could change prices and policy

    def get(self, request):
        pill = request.query_params.get('pill', 'all')
        q = request.query_params.get('q', '').strip()
        points = PharmacyAdminService.get_operations_throughput(pill=pill, query=q)
        return Response(points)


class PharmacyAdminInventoryHealthView(APIView):
    """Inventory health exceptions, stockouts with clinical impact, near-expiry."""
    permission_classes = [IsPharmacyAdmin]  # pharmacists could change prices and policy

    def get(self, request):
        pill = request.query_params.get('pill', 'all')
        q = request.query_params.get('q', '').strip()
        items = PharmacyAdminService.get_inventory_health_exceptions(pill=pill, query=q)
        return Response(items)


class PharmacyAdminSuppliersView(APIView):
    """Wholesale suppliers, open POs, and on-time performance."""
    permission_classes = [IsPharmacyAdmin]  # pharmacists could change prices and policy

    def get(self, request):
        pill = request.query_params.get('pill', 'all')
        q = request.query_params.get('q', '').strip()
        sups = PharmacyAdminService.get_suppliers_procurement(pill=pill, query=q)
        return Response(sups)


class PharmacyAdminAuditLogsView(APIView):
    """Immutable compliance audit logs for pharmacy actions."""
    permission_classes = [IsPharmacyAdmin]  # pharmacists could change prices and policy

    def get(self, request):
        pill = request.query_params.get('pill', 'all')
        q = request.query_params.get('q', '').strip()
        logs = PharmacyAdminService.get_governance_audit_logs(pill=pill, query=q)
        return Response(PharmacyGovernanceAuditLogSerializer(logs, many=True).data)


class PharmacyAdminSettingsView(APIView):
    """Department governance policy settings."""
    permission_classes = [IsPharmacyAdmin]  # pharmacists could change prices and policy

    def get(self, request):
        pill = request.query_params.get('pill', 'all')
        q = request.query_params.get('q', '').strip()
        settings = PharmacyAdminService.get_department_settings(pill=pill, query=q)
        return Response(PharmacyDepartmentSettingSerializer(settings, many=True).data)

    def post(self, request):
        key = request.data.get('setting_key')
        val = request.data.get('value')
        try:
            setting = PharmacyAdminService.update_department_setting(key, val, user=request.user)
        except ValueError as exc:  # F59: discount limits must be sensible
            return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(PharmacyDepartmentSettingSerializer(setting).data)


class PharmacyPurchaseRequestReviewView(APIView):
    """Pharmacy Admin budget review and approval/rejection of Purchase Requisitions."""
    permission_classes = [IsPharmacyOrAdmin]

    def post(self, request, pk=None):
        action_name = request.data.get('action', 'approve').lower()
        reason = request.data.get('reason', '')
        try:
            pr = PharmacyAdminService.review_purchase_request(pk, request.user, action_name, reason)
            return Response(PharmacyPurchaseRequestSerializer(pr).data)
        except PermissionError as e:
            return Response({'error': str(e)}, status=status.HTTP_403_FORBIDDEN)
        except Exception as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


class PharmacyPurchaseOrderIssueView(APIView):
    """Dispatches approved purchase order to vendor."""
    permission_classes = [IsPharmacyOrAdmin]

    def post(self, request, pk=None):
        try:
            po = PharmacyAdminService.issue_purchase_order(pk, request.user)
            return Response(PharmacyPurchaseOrderSerializer(po).data)
        except PermissionError as e:  # phase 2b: only a Procurement Officer issues orders
            return Response({'error': str(e)}, status=status.HTTP_403_FORBIDDEN)
        except Exception as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


class PharmacyPurchaseOrderViewSet(NoGenericWrites, viewsets.ModelViewSet):
    blocked = ('create', 'update', 'partial_update', 'destroy')  # phase 2b: orders come only from Procurement
    """Purchase Orders listing and official dispatch."""
    queryset = PharmacyPurchaseOrder.objects.all().select_related('supplier', 'purchase_request', 'approved_by').prefetch_related('items__medicine')
    serializer_class = PharmacyPurchaseOrderSerializer
    permission_classes = [IsPharmacyOrAdmin]

    def get_queryset(self):
        qs = PharmacyPurchaseOrder.objects.all().select_related('supplier', 'purchase_request', 'approved_by').prefetch_related('items__medicine')
        q = self.request.query_params.get('q', '').strip().lower()
        status_param = self.request.query_params.get('status')
        if q:
            qs = qs.filter(
                Q(po_number__icontains=q) |
                Q(supplier__name__icontains=q) |
                Q(items__medicine__name__icontains=q)
            ).distinct()
        if status_param and status_param != 'all':
            qs = qs.filter(status=status_param)
        return qs.order_by('-issued_at')

    @action(detail=True, methods=['post'], url_path='issue')
    def issue(self, request, pk=None):
        try:
            po = PharmacyAdminService.issue_purchase_order(pk, request.user)
        except PermissionError as e:
            return Response({'error': str(e)}, status=status.HTTP_403_FORBIDDEN)
        except ValueError as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(PharmacyPurchaseOrderSerializer(po).data)


class PharmacyMedicinePricingView(APIView):
    """Formulary retail price and cost price administration."""
    permission_classes = [IsPharmacyAdmin]  # pharmacists could change prices and policy

    def patch(self, request, pk=None):
        unit_price = request.data.get('unit_price')
        cost_price = request.data.get('cost_price')
        tpa_rates = request.data.get('tpa_rates')
        if unit_price is None:
            return Response({'error': 'unit_price is required'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            med = PharmacyAdminService.update_medicine_pricing(
                pk, unit_price=unit_price, cost_price=cost_price, tpa_rates=tpa_rates, user=request.user
            )
            return Response(PharmacyMedicineSerializer(med).data)
        except Exception as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)





