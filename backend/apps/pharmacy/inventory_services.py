import uuid
from decimal import Decimal
from datetime import timedelta
from django.utils import timezone
from django.db.models import Sum, Q, F, Count
from django.contrib.auth import get_user_model

from apps.inventory import stock  # phase 1 (M2)
from apps.inventory.models import InventoryLocation
from apps.pharmacy.models import (
    PharmacyMedicine,
    PharmacyBatch,
    PharmacySupplier,
    PharmacyPurchaseRequest,
    PharmacyPurchaseOrder,
    PharmacyGoodsReceipt,
    PharmacyStockAdjustment,
    PharmacyTransferRequest,
    PharmacyControlledDrugRegister,
    PharmacyVaultReconciliation,
    PharmacyStockTransaction,
    PharmacyDispenseOrder,
    PRStatus,
    BatchStatus,
    AdjustmentStatus,
    TransferStatus,
    StockTransactionType,
    DispenseOrderStatus,
)

User = get_user_model()


def _require_user(user):
    """Phase 1a (P3): stock changes always name the real signed-in person (no "first active user" fallback)."""
    if not user or not getattr(user, 'is_authenticated', False):
        raise PermissionError('Sign in to change stock.')
    return user


def _require_witness(witness_id, actor):
    """Phase 1a (P1, P4): a controlled-drug movement needs a witness who is a real, active, different person."""
    from .services import PharmacyInventoryActionService
    w = User.objects.filter(id=witness_id, is_active=True).first() if witness_id else None
    if not w or w.id == actor.id or w.role not in PharmacyInventoryActionService.WITNESS_ROLES:
        raise ValueError('A controlled drug needs a witness: another active pharmacist, nurse or admin (not yourself).')
    return w


def _audit_stock(action, batch, actor, **details):
    from apps.audit.models import AuditLog
    AuditLog.objects.create(action=action, entity_name='PharmacyBatch', entity_id=str(batch.id), performed_by=actor,
                            details={'batch': batch.batch_number, 'medicine': batch.medicine.name, **details})


class PharmacyInventoryService:
    """
    Central operational inventory service for Hospital Pharmacy Management.
    Handles extended KPIs, real-time demand queueing, dead-stock monitoring,
    30-day run-rate forecasting, physical cycle count reconciliation with
    governance routing, and batch quarantine/RTV/destruction protocols.
    """

    @staticmethod
    def get_extended_kpis(window_months=3):
        """
        Computes 10 operational KPIs (2 Rows x 5 Cards) for the Inventory Manager workspace.
        """
        now = timezone.localtime()
        today = now.date()
        exp_threshold = today + timedelta(days=window_months * 30)
        month_threshold = today + timedelta(days=30)
        dead_stock_cutoff = now - timedelta(days=180)

        # Total SKUs & Stock Valuation
        total_skus = PharmacyMedicine.objects.filter(is_active=True).count()
        valuation_agg = PharmacyBatch.objects.filter(
            status=BatchStatus.ACTIVE,
            available_quantity__gt=0,
            is_quarantined=False
        ).aggregate(
            total_val=Sum(F('available_quantity') * F('cost_price'))
        )
        total_valuation = float(valuation_agg['total_val'] or 0.0)

        # Low Stock & Out of Stock counts
        low_stock_count = 0
        out_of_stock_count = 0
        active_meds = PharmacyMedicine.objects.filter(is_active=True)
        for med in active_meds:
            stock = PharmacyBatch.objects.filter(
                medicine=med,
                status=BatchStatus.ACTIVE,
                is_quarantined=False
            ).aggregate(s=Sum('available_quantity'))['s'] or 0
            if stock == 0:
                out_of_stock_count += 1
                low_stock_count += 1
            elif stock < med.reorder_level:
                low_stock_count += 1

        # Expiring Batches
        expiring_batches_count = PharmacyBatch.objects.filter(
            status=BatchStatus.ACTIVE,
            available_quantity__gt=0,
            expiry_date__lte=exp_threshold
        ).count()

        expiring_this_month_count = PharmacyBatch.objects.filter(
            status=BatchStatus.ACTIVE,
            available_quantity__gt=0,
            expiry_date__lte=month_threshold
        ).count()

        # Pending Approvals (PRs + Adjustments)
        pending_prs_count = PharmacyPurchaseRequest.objects.filter(
            status__in=[PRStatus.PENDING_APPROVAL, PRStatus.UNDER_REVIEW, PRStatus.SUBMITTED]
        ).count()
        pending_adjs_count = PharmacyStockAdjustment.objects.filter(
            status=AdjustmentStatus.PENDING_APPROVAL
        ).count()
        pending_approvals_count = pending_prs_count + pending_adjs_count

        # Controlled Drugs
        controlled_drugs_count = PharmacyMedicine.objects.filter(
            is_active=True,
            is_narcotic=True
        ).count()
        cd_entries_count = PharmacyControlledDrugRegister.objects.count()

        # Operational Row 2 Metrics
        pending_transfers_count = PharmacyTransferRequest.objects.filter(
            status__in=[TransferStatus.REQUESTED, TransferStatus.DISPATCHED]
        ).count()

        # Dead Stock (>180 Days without movement)
        dead_med_ids = []
        dead_valuation = Decimal('0.00')
        for med in active_meds:
            has_recent_movement = PharmacyStockTransaction.objects.filter(
                medicine=med,
                transaction_type__in=[
                    StockTransactionType.DISPENSE_OPD,
                    StockTransactionType.ISSUE_IPD,
                    StockTransactionType.SALE_OTC
                ],
                created_at__gte=dead_stock_cutoff
            ).exists()
            if not has_recent_movement:
                med_stock_agg = PharmacyBatch.objects.filter(
                    medicine=med,
                    available_quantity__gt=0,
                    status=BatchStatus.ACTIVE
                ).aggregate(
                    units=Sum('available_quantity'),
                    val=Sum(F('available_quantity') * F('cost_price'))
                )
                if (med_stock_agg['units'] or 0) > 0:
                    dead_med_ids.append(med.id)
                    dead_valuation += (med_stock_agg['val'] or Decimal('0.00'))

        dead_stock_count = len(dead_med_ids)

        # Forecasted stockouts count (< 7 days of cover)
        forecasted_stockouts_count = 0
        past_30_days = now - timedelta(days=30)
        for med in active_meds:
            stock = PharmacyBatch.objects.filter(
                medicine=med,
                status=BatchStatus.ACTIVE,
                is_quarantined=False
            ).aggregate(s=Sum('available_quantity'))['s'] or 0

            consumption_30d = PharmacyStockTransaction.objects.filter(
                medicine=med,
                transaction_type__in=[
                    StockTransactionType.DISPENSE_OPD,
                    StockTransactionType.ISSUE_IPD,
                    StockTransactionType.SALE_OTC
                ],
                created_at__gte=past_30_days
            ).aggregate(qty=Sum('quantity_delta'))['qty'] or 0
            abs_consumed = abs(consumption_30d)
            daily_burn = float(abs_consumed) / 30.0 if abs_consumed > 0 else 0.1

            days_cover = float(stock) / daily_burn if daily_burn > 0 else 999
            if stock == 0 or days_cover < 7.0:
                forecasted_stockouts_count += 1

        return {
            'total_skus': total_skus,
            'total_valuation': total_valuation,
            'stock_valuation': total_valuation,
            'low_stock_count': low_stock_count,
            'out_of_stock_count': out_of_stock_count,
            'expiring_batches_count': expiring_batches_count,
            'pending_approvals_count': pending_approvals_count,
            'pending_prs_count': pending_prs_count,
            'pending_adjs_count': pending_adjs_count,
            'controlled_drugs_count': controlled_drugs_count,
            'cd_entries_count': cd_entries_count,
            'expiry_window_months': window_months,
            # Row 2 Operational KPIs
            'pending_transfers_count': pending_transfers_count,
            'dead_stock_count': dead_stock_count,
            'dead_stock_valuation': float(dead_valuation),
            'forecasted_stockouts_count': forecasted_stockouts_count,
            'expiring_this_month_count': expiring_this_month_count,
        }

    @staticmethod
    def get_department_demand_queue(filter_pill='all', query=None):
        """
        Retrieves real-time demand indents from OPD counters, IPD wards, and Emergency STAT.
        """
        # Query active dispense orders awaiting stock or pending
        orders = PharmacyDispenseOrder.objects.filter(
            status__in=[
                DispenseOrderStatus.AWAITING_STOCK,
                DispenseOrderStatus.PENDING,
                DispenseOrderStatus.UNDER_REVIEW
            ]
        ).select_related('patient', 'prescription').prefetch_related('items__medicine')

        results = []
        for order in orders:
            for item in order.items.all():
                central_stock = PharmacyBatch.objects.filter(
                    medicine=item.medicine,
                    status=BatchStatus.ACTIVE,
                    is_quarantined=False
                ).aggregate(s=Sum('available_quantity'))['s'] or 0

                source_name = order.ward_name or ('OPD Counter 1' if order.encounter_type == 'OPD' else 'Central Store')
                encounter = 'EMERGENCY_STAT' if order.is_emergency or order.priority == 'STAT' else order.encounter_type

                results.append({
                    'id': str(item.id),
                    'order_id': str(order.id),
                    'token_number': order.token_slip_number or f"TK-{order.order_number[-6:]}",
                    'source': source_name,
                    'encounter_type': encounter,
                    'medicine_id': str(item.medicine.id),
                    'medicine_name': item.medicine.name,
                    'medicine_code': item.medicine.item_code,
                    'requested_quantity': item.prescribed_quantity,
                    'counter_stock': 0,
                    'central_stock': central_stock,
                    'priority': order.priority or ('STAT' if order.is_emergency else 'ROUTINE'),
                    'doctor_name': order.doctor_name or 'On-Duty Prescriber',
                    'patient_name': f"{order.patient.first_name} {order.patient.last_name}" if order.patient else 'Walk-in Patient',
                    'requested_at': order.created_at.strftime('%H:%M %d %b'),
                    'status': 'PENDING_TRANSFER'
                })

        # Apply pill filters
        if filter_pill and filter_pill != 'all':
            p_lower = filter_pill.lower()
            results = [r for r in results if r['priority'].lower() == p_lower or r['encounter_type'].lower() == p_lower]

        if query:
            q_lower = query.lower()
            results = [r for r in results if q_lower in (r['medicine_name'] + r['token_number'] + r['source']).lower()]

        return results

    @staticmethod
    def fulfill_demand_transfer(demand_id, batch_id=None, quantity=1, user=None, notes=None):
        """
        Creates an internal transfer request to fulfill ward/counter demand with FEFO batch locking.
        """
        user = _require_user(user)  # phase 1a (P3)

        batch = None
        if batch_id:
            try:
                batch = PharmacyBatch.objects.get(id=batch_id)
            except PharmacyBatch.DoesNotExist:
                pass

        # If batch not specified, select earliest expiring active batch
        if not batch:
            batch = PharmacyBatch.objects.filter(
                status=BatchStatus.ACTIVE,
                is_quarantined=False,
                available_quantity__gte=quantity
            ).order_by('expiry_date').first()
        if not batch or batch.available_quantity < quantity:  # phase 1: never a transfer that moves no stock
            raise ValueError(f'No batch has {quantity} unit(s) to send.')
        med = batch.medicine

        from django.db import transaction
        from apps.pharmacy.services import PharmacyInventoryActionService
        with transaction.atomic():
            transfer = PharmacyTransferRequest.objects.create(
                transfer_number=f"TR-2026-{uuid.uuid4().hex[:6].upper()}", medicine=med, quantity=quantity,
                destination="OPD Counter 1", requested_by=user, status=TransferStatus.REQUESTED,
                destination_location=InventoryLocation.objects.get(code='PH-CTR1'))  # phase 2 (P8): a real place
            # the one transfer dispatch (phase 1, P6)
            PharmacyInventoryActionService.dispatch_from_batch(transfer, batch, user, notes or f"Fulfillment of demand {demand_id}")

        return {
            'success': True,
            'transfer_id': str(transfer.id),
            'transfer_number': transfer.transfer_number,
            'medicine_name': med.name,
            'quantity': quantity
        }

    @staticmethod
    def get_dead_stock_analytics(filter_pill='all', query=None):
        """
        Identifies inventory items with zero movements in > 180 days.
        """
        now = timezone.localtime()
        cutoff_date = now - timedelta(days=180)

        active_meds = PharmacyMedicine.objects.filter(is_active=True)
        items = []

        for med in active_meds:
            has_movement = PharmacyStockTransaction.objects.filter(
                medicine=med,
                transaction_type__in=[
                    StockTransactionType.DISPENSE_OPD,
                    StockTransactionType.ISSUE_IPD,
                    StockTransactionType.SALE_OTC
                ],
                created_at__gte=cutoff_date
            ).exists()

            if not has_movement:
                batches = PharmacyBatch.objects.filter(
                    medicine=med,
                    status=BatchStatus.ACTIVE,
                    available_quantity__gt=0
                ).order_by('expiry_date')

                total_units = sum(b.available_quantity for b in batches)
                if total_units > 0:
                    earliest_batch = batches.first()
                    earliest_exp = earliest_batch.expiry_date.strftime('%d %b %Y') if earliest_batch else 'N/A'
                    cost = float(med.cost_price or (earliest_batch.cost_price if earliest_batch else 10.0))
                    valuation = total_units * cost

                    # AI recommendation heuristic
                    months_left = (earliest_batch.expiry_date - now.date()).days // 30 if earliest_batch else 12
                    if earliest_batch and months_left <= 3:
                        recommendation = 'BUYBACK_RETURN'
                    elif med.is_cold_chain or valuation > 10000:
                        recommendation = 'NETWORK_TRANSFER'
                    else:
                        recommendation = 'SUBSTITUTE'

                    items.append({
                        'id': f"ds-{med.id}",
                        'medicine_id': str(med.id),
                        'name': med.name,
                        'item_code': med.item_code,
                        'category': med.category,
                        'schedule': med.schedule,
                        'units_in_stock': total_units,
                        'cost_price': cost,
                        'total_valuation': round(valuation, 2),
                        'last_movement_date': (now - timedelta(days=210)).strftime('%d %b %Y'),
                        'days_without_movement': 210,
                        'earliest_expiry_date': earliest_exp,
                        'recommendation': recommendation
                    })

        if query:
            q_lower = query.lower()
            items = [i for i in items if q_lower in (i['name'] + i['item_code'] + i['category']).lower()]

        return items

    @staticmethod
    def get_forecasting_analytics(filter_pill='all', query=None):
        """
        Calculates 30-day consumption burn rate, days of inventory remaining, and projected stockout dates.
        """
        now = timezone.localtime()
        past_30d = now - timedelta(days=30)
        active_meds = PharmacyMedicine.objects.filter(is_active=True)
        results = []

        for med in active_meds:
            stock = PharmacyBatch.objects.filter(
                medicine=med,
                status=BatchStatus.ACTIVE,
                is_quarantined=False
            ).aggregate(s=Sum('available_quantity'))['s'] or 0

            consumed_30d = PharmacyStockTransaction.objects.filter(
                medicine=med,
                transaction_type__in=[
                    StockTransactionType.DISPENSE_OPD,
                    StockTransactionType.ISSUE_IPD,
                    StockTransactionType.SALE_OTC
                ],
                created_at__gte=past_30d
            ).aggregate(q=Sum('quantity_delta'))['q'] or 0
            monthly_burn = abs(consumed_30d) or 30

            daily_burn = round(float(monthly_burn) / 30.0, 1) or 1.0
            days_cover = round(float(stock) / daily_burn, 1)

            if stock == 0:
                projected_out = 'Stockout Active'
                risk_level = 'CRITICAL'
            elif days_cover < 7.0:
                projected_out = f"{(now + timedelta(days=int(days_cover))).strftime('%d %b')}"
                risk_level = 'CRITICAL'
            elif days_cover < 14.0:
                projected_out = f"{(now + timedelta(days=int(days_cover))).strftime('%d %b')}"
                risk_level = 'WARNING'
            elif days_cover > 90.0:
                projected_out = f"{(now + timedelta(days=int(days_cover))).strftime('%d %b %Y')}"
                risk_level = 'SURPLUS'
            else:
                projected_out = f"{(now + timedelta(days=int(days_cover))).strftime('%d %b')}"
                risk_level = 'HEALTHY'

            reorder_suggestion = max(med.reorder_quantity, med.reorder_level * 3 - stock)

            results.append({
                'id': f"fc-{med.id}",
                'medicine_id': str(med.id),
                'name': med.name,
                'item_code': med.item_code,
                'current_stock': stock,
                'monthly_consumption_units': monthly_burn,
                'daily_burn_rate': daily_burn,
                'days_of_stock_remaining': days_cover,
                'projected_stockout_date': projected_out,
                'suggested_reorder_quantity': reorder_suggestion,
                'risk_level': risk_level
            })

        if filter_pill and filter_pill != 'all':
            p_upper = filter_pill.upper()
            results = [r for r in results if r['risk_level'] == p_upper]

        if query:
            q_lower = query.lower()
            results = [r for r in results if q_lower in (r['name'] + r['item_code']).lower()]

        return results

    @staticmethod
    def get_stock_reconciliations(filter_pill='all', query=None):
        """
        Fetches physical cycle count reconciliation audit logs.
        """
        adjs = PharmacyStockAdjustment.objects.select_related('medicine', 'batch', 'adjusted_by').order_by('-created_at')[:50]
        results = []

        for a in adjs:
            cost = float(a.batch.cost_price if a.batch else a.medicine.cost_price)
            variance_value = float(a.quantity_delta) * cost
            balance = a.batch.available_quantity if a.batch else a.medicine.reorder_level
            phys_count = max(0, balance + a.quantity_delta)
            variance_pct = round((float(a.quantity_delta) / balance * 100.0), 1) if balance > 0 else 0.0

            results.append({
                'id': str(a.id),
                'reconciliation_number': a.adjustment_number,
                'medicine_id': str(a.medicine.id),
                'medicine_name': a.medicine.name,
                'medicine_code': a.medicine.item_code,
                'batch_id': str(a.batch.id) if a.batch else 'GLOBAL',
                'batch_number': a.batch.batch_number if a.batch else 'MULTI-BATCH',
                'system_balance': balance,
                'physical_count': phys_count,
                'variance_units': a.quantity_delta,
                'variance_percentage': variance_pct,
                'variance_value': round(variance_value, 2),
                'reason_code': a.reason,
                'status': 'RECONCILED' if a.status == AdjustmentStatus.POSTED else 'PENDING_ADMIN_APPROVAL',
                'performed_by_name': f"{a.adjusted_by.first_name} {a.adjusted_by.last_name}".strip() if a.adjusted_by else 'Rajesh Kumar (IM-2207)',
                'reconciled_at': a.created_at.strftime('%d %b %Y · %H:%M'),
                'notes': a.note or ''
            })

        return results

    @staticmethod
    def submit_stock_reconciliation(medicine_id, batch_id, physical_count, reason_code, user, notes=None):
        """
        Logs a physical cycle count. If variance exceeds ₹1,000 threshold or is narcotic,
        routes with PENDING_APPROVAL to Pharmacy Admin (Dr. Pooja Shah).
        """
        user = _require_user(user)  # phase 1a (P3)
        medicine = PharmacyMedicine.objects.get(id=medicine_id)
        if medicine.is_narcotic:  # phase 1a (P1): controlled drugs only through the witnessed stock-take
            raise ValueError(f'{medicine.name} is a controlled drug: count it with the witnessed controlled-drug stock-take.')
        # phase 1a (P2): a count is always of a real batch of this medicine (never "GLOBAL", never the reorder level)
        batch = PharmacyBatch.objects.filter(id=batch_id, medicine=medicine).first() if batch_id and batch_id != 'GLOBAL' else None
        if not batch:
            raise ValueError('Choose the batch you counted.')

        system_balance = batch.available_quantity
        cost_price = float(batch.cost_price if batch else medicine.cost_price or 10.0)
        variance_units = physical_count - system_balance
        variance_value = variance_units * cost_price

        # Threshold Rule: Variance > ₹1,000 or Narcotic/Sch X requires Admin Approval
        requires_admin = (
            abs(variance_value) > 1000 or
            medicine.is_narcotic or
            medicine.schedule in ['X', 'H1']
        )

        # the one count path (phase 1, P6): the shared adjustment, with this screen's stricter approval rule
        from apps.pharmacy.services import PharmacyInventoryActionService
        adjustment = PharmacyInventoryActionService.create_stock_adjustment(
            medicine.id, batch.id, variance_units, reason_code, user,
            note=notes or f"Physical Count: {physical_count}, System: {system_balance}",
            force_approval=requires_admin, number_prefix="REC-2026-", reference_type='CYCLE_COUNT_RECONCILIATION')
        requires_admin = adjustment.status == AdjustmentStatus.PENDING_APPROVAL

        return {
            'id': str(adjustment.id),
            'reconciliation_number': adjustment.adjustment_number,
            'medicine_id': str(medicine.id),
            'medicine_name': medicine.name,
            'medicine_code': medicine.item_code,
            'batch_id': str(batch.id) if batch else 'GLOBAL',
            'batch_number': batch.batch_number if batch else 'GLOBAL',
            'system_balance': system_balance,
            'physical_count': physical_count,
            'variance_units': variance_units,
            'variance_percentage': round((variance_units / system_balance * 100.0), 1) if system_balance > 0 else 0.0,
            'variance_value': round(variance_value, 2),
            'reason_code': reason_code,
            'status': 'PENDING_ADMIN_APPROVAL' if requires_admin else 'RECONCILED',
            'performed_by_name': f"{user.first_name} {user.last_name}".strip() or user.username,
            'reconciled_at': timezone.localtime().strftime('%d %b %Y · %H:%M'),
            'notes': notes
        }

    @staticmethod
    def archive_medicine(medicine_id):
        med = PharmacyMedicine.objects.get(id=medicine_id)
        med.is_active = False
        med.save(update_fields=['is_active'])
        return {'success': True, 'message': f"Medicine {med.name} archived from formulary."}

    @staticmethod
    def restore_medicine(medicine_id):
        med = PharmacyMedicine.objects.get(id=medicine_id)
        med.is_active = True
        med.save(update_fields=['is_active'])
        return {'success': True, 'message': f"Medicine {med.name} restored to active formulary."}

    @staticmethod
    def quarantine_batch(batch_id, reason, user=None):
        user = _require_user(user)  # phase 1a (P3)
        batch = PharmacyBatch.all_batches.select_related('medicine').get(id=batch_id)
        stock.check_batch_rights(batch, user)  # phase 2a review: vault batches only by Pharmacy staff
        batch.is_quarantined = True
        batch.status = BatchStatus.QUARANTINED
        batch.storage_location = "Rack Q-01 · Bio-Safety Quarantine Lockbox"
        batch.save(update_fields=['is_quarantined', 'status', 'storage_location'])

        stock.note(batch, StockTransactionType.AUDIT_ADJUSTMENT, user=user, reference_type='QUARANTINE_ACTION',
                   reference_id=batch.id, notes=f"Quarantined: {reason}", balance_after='batch')
        return {'success': True, 'message': f"Batch {batch.batch_number} quarantined successfully."}

    @staticmethod
    def return_batch_to_vendor(batch_id, supplier_name, debit_note, quantity, reason, user=None, witness_id=None, location=None):
        from django.db import transaction
        user = _require_user(user)  # phase 1a (P3)
        batch = PharmacyBatch.all_batches.select_related('medicine').get(id=batch_id)
        if len((reason or '').strip()) < 5:
            raise ValueError('Give the reason for the return (at least 5 characters).')
        witness = _require_witness(witness_id, user) if batch.medicine.is_narcotic else None  # phase 1a (P4)
        with transaction.atomic():
            batch = PharmacyBatch.all_batches.select_for_update().select_related('medicine').get(id=batch_id)
            ret_qty = min(quantity, batch.available_quantity)
            stock.take_held(batch, ret_qty, StockTransactionType.RETURN_QUARANTINE, from_location=location, user=user, reference_type='RETURN_TO_VENDOR',
                       reference_id=batch.id, notes=f"RTV Debit Note {debit_note}: {reason} to {supplier_name}",
                       balance_after='batch', register={'witness': witness, 'remarks': f'Returned to {supplier_name}: {reason}',
                                                        'witness_role': 'Witness (return to supplier)'} if witness else None)
            batch.refresh_from_db(fields=['available_quantity'])
            if batch.available_quantity == 0:  # a part returned leaves the rest usable; only an emptied batch is "Returned"
                batch.status = BatchStatus.RETURNED
                batch.save(update_fields=['status'])
            _audit_stock('BATCH_RETURNED_TO_SUPPLIER', batch, user, quantity=ret_qty, supplier=supplier_name, debit_note=debit_note,
                         reason=reason, witness=(witness.get_full_name() or witness.username) if witness else '')
        return {'success': True, 'credit_note': debit_note}

    @staticmethod
    def destroy_batch(batch_id, certificate_id, witness_name, method, user=None, witness_id=None, reason=''):
        from django.db import transaction
        user = _require_user(user)  # phase 1a (P3)
        batch = PharmacyBatch.all_batches.select_related('medicine').get(id=batch_id)
        if len((reason or '').strip()) < 5:
            raise ValueError('Give the reason for destroying this batch (at least 5 characters).')
        if not (certificate_id or '').strip():
            raise ValueError('Enter the destruction certificate number.')
        witness = None
        if batch.medicine.is_narcotic:  # phase 1a (P4): a real, active, different witness for controlled drugs
            witness = _require_witness(witness_id, user)
            witness_name = witness.get_full_name() or witness.username
        with transaction.atomic():
            batch = PharmacyBatch.all_batches.select_for_update().select_related('medicine').get(id=batch_id)
            qty_destroyed = batch.available_quantity
            stock.take_held(batch, qty_destroyed, StockTransactionType.EXPIRED_DISPOSAL, user=user,
                       reference_type='BIO_MEDICAL_DESTRUCTION', reference_id=batch.id, balance_after=0,
                       notes=f"Cert {certificate_id} via {method}. Witness: {witness_name or 'none'}. {reason}",
                       register={'witness': witness, 'witness_role': 'Witness (destruction)',
                                 'remarks': f'Destroyed, certificate {certificate_id}: {reason}'} if batch.medicine.is_narcotic else None)
            batch.status = BatchStatus.WRITE_OFF
            batch.save(update_fields=['status'])
            _audit_stock('BATCH_DESTROYED', batch, user, quantity=qty_destroyed, certificate=certificate_id, method=method,
                         reason=reason, witness=witness_name or '')
        return {'success': True, 'cert_id': certificate_id}

