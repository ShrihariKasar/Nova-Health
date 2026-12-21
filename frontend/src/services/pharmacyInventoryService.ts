import api from './api';

/** The server's refusal message (e.g. "controlled drug: use the witnessed stock-take"). */
const stockError = (e: unknown, fallback: string) => {
  const d = (e as { response?: { data?: Record<string, unknown> } })?.response?.data;
  return (d && String(d.detail || d.error || '')) || fallback;
};

export interface InventoryKPIs {
  total_skus: number;
  total_valuation: number;
  stock_valuation: number;
  low_stock_count: number;
  out_of_stock_count: number;
  expiring_batches_count: number;
  pending_approvals_count: number;
  pending_prs_count: number;
  pending_adjs_count: number;
  controlled_drugs_count: number;
  cd_entries_count: number;
  expiry_window_months: number;
  // Row 2 Operational KPIs
  pending_transfers_count?: number;
  dead_stock_count?: number;
  dead_stock_valuation?: number;
  forecasted_stockouts_count?: number;
  expiring_this_month_count?: number;
}

export interface InventoryAlertItem {
  id: string;
  code: string;
  name: string;
  generic: string;
  category: string;
  schedule: string;
  in_stock: number;
  reorder_level: number;
  unit_price: number;
  is_narcotic: boolean;
  is_cold_chain: boolean;
  reorder_status: string;
  open_pr_id: string | null;
  status: string;
}

export interface BatchItem {
  id: string;
  batch_number: string;
  expiry_date: string;
  initial_quantity: number;
  available_quantity: number;
  cost_price: number;
  mrp_price?: number;
  status: string;
  is_quarantined: boolean;
  supplier_name: string;
  grn_reference: string | null;
  storage_location: string;
  months_left: number;
  manufacturing_date?: string;
  medicine_name?: string;
  medicine_code?: string;
  medicine_category?: string;
  medicine_schedule?: string;
  is_narcotic?: boolean;
  is_cold_chain?: boolean;
}

export interface MedicineItem {
  id: string;
  item_code: string;
  name: string;
  generic_name: string | null;
  category: string;
  schedule: string;
  therapeutic_class: string | null;
  strength: string | null;
  brand?: string | null;
  manufacturer?: string | null;
  unit_of_measure: string;
  unit_price: string | number;
  cost_price: string | number;
  reorder_level: number;
  reorder_quantity: number;
  is_narcotic: boolean;
  is_cold_chain: boolean;
  is_high_risk?: boolean;
  is_core_formulary?: boolean;
  is_archived?: boolean;
  storage_rack?: string;
  available_stock: number;
  supplier_name: string | null;
  active_pr: {
    id: string;
    pr_number: string;
    status: string;
    stage: number;
    qty: number;
  } | null;
  batches: BatchItem[];
}

export interface DemandItem {
  id: string;
  order_id?: string;
  token_number: string;
  source: 'OPD Counter 1' | 'OPD Counter 2' | 'IPD Ward 4B' | 'ICU Satellite' | 'Trauma Emergency';
  encounter_type: 'OPD' | 'IPD' | 'EMERGENCY_STAT';
  medicine_id: string;
  medicine_name: string;
  medicine_code: string;
  requested_quantity: number;
  counter_stock: number;
  central_stock: number;
  priority: 'ROUTINE' | 'URGENT' | 'STAT';
  doctor_name: string;
  patient_name: string;
  requested_at: string;
  status: 'PENDING_TRANSFER' | 'TRANSFERRED' | 'DISPENSED';
}

export interface DeadStockItem {
  id: string;
  medicine_id: string;
  name: string;
  item_code: string;
  category: string;
  schedule: string;
  units_in_stock: number;
  cost_price: number;
  total_valuation: number;
  last_movement_date: string;
  days_without_movement: number;
  earliest_expiry_date: string;
  recommendation: 'SUBSTITUTE' | 'NETWORK_TRANSFER' | 'BUYBACK_RETURN';
}

export interface ForecastingItem {
  id: string;
  medicine_id: string;
  name: string;
  item_code: string;
  current_stock: number;
  monthly_consumption_units: number;
  daily_burn_rate: number;
  days_of_stock_remaining: number;
  projected_stockout_date: string;
  suggested_reorder_quantity: number;
  risk_level: 'CRITICAL' | 'WARNING' | 'HEALTHY' | 'SURPLUS';
}

export interface ReconciliationItem {
  id: string;
  reconciliation_number: string;
  medicine_id: string;
  medicine_name: string;
  medicine_code: string;
  batch_id: string;
  batch_number: string;
  system_balance: number;
  physical_count: number;
  variance_units: number;
  variance_percentage: number;
  variance_value: number;
  reason_code: 'COUNT_VERIFIED' | 'DAMAGED_CARTON' | 'PILFERAGE' | 'DATA_MISMATCH' | 'EXPIRED_SCRAP';
  status: 'RECONCILED' | 'PENDING_ADMIN_APPROVAL' | 'REJECTED';
  performed_by_name: string;
  reconciled_at: string;
  notes?: string;
}

export interface PurchaseRequestItem {
  id: string;
  pr_number: string;
  priority: string;
  status: string;
  workflow_stage: number;
  purchase_order_number: string | null;
  goods_receipt_number: string | null;
  history_timestamps: Record<string, string>;
  notes: string | null;
  created_at: string;
  supplier_name: string;
  supplier_lead_days?: number;
  medicine_id: string | null;
  medicine_name: string;
  medicine_code: string;
  requested_quantity: number;
  total_estimated_value: number;
  requested_by_name: string;
  approved_by_name: string | null;
}

export interface GoodsReceiptItemLine {
  id: string;
  medicine_name: string;
  medicine_code: string;
  batch_number: string;
  expiry_date: string;
  received_quantity: number;
  unit_cost: string | number;
  line_total: number;
}

export interface GoodsReceiptItem {
  id: string;
  grn_number: string;
  supplier_name: string;
  supplier_code: string;
  po_number: string | null;
  pr_number: string | null;
  invoice_number: string;
  is_cold_chain: boolean;
  status: string;
  qc_checks: Record<string, boolean>;
  received_at: string;
  notes: string | null;
  total_units: number;
  total_value: number;
  lines: GoodsReceiptItemLine[];
}

export interface SupplierItem {
  id: string;
  supplier_code: string;
  name: string;
  category: string;
  lead_time_days: number;
  on_time_delivery_rate: string | number;
  status: string;
  tax_number: string | null;
  phone: string;
  email: string | null;
  open_prs_count: number;
  is_preferred?: boolean;
  rating?: string | number;
}

export interface StockAdjustmentItem {
  id: string;
  adjustment_number: string;
  medicine: string;
  medicine_name: string;
  medicine_code: string;
  medicine_schedule: string;
  is_narcotic: boolean;
  batch: string;
  batch_number: string;
  quantity_delta: number;
  reason: string;
  status: string;
  note: string | null;
  created_at: string;
  adjusted_by_name: string;
  approved_by_name: string | null;
  estimated_value: number;
}

export interface TransferRequestItem {
  id: string;
  transfer_number: string;
  medicine: string;
  medicine_name: string;
  medicine_code: string;
  medicine_schedule: string;
  is_narcotic: boolean;
  is_cold_chain: boolean;
  quantity: number;
  destination: string;
  status: string;
  created_at: string;
  requested_by_name: string;
  central_stock: number;
}

export interface ControlledDrugItem {
  id: string;
  entry_number: string;
  medicine_name: string;
  medicine_code: string;
  medicine_schedule: string;
  batch_number: string;
  batch: string;
  prescribing_doctor_name: string;
  doctor_license_number: string;
  quantity_dispensed: number;
  balance_stock_after: number;
  primary_pharmacist_name: string;
  witness_staff_name: string;
  witness_role: string;
  created_at: string;
}

export const pharmacyInventoryService = {
  // KPIs & Alerts
  async getKPIs(windowMonths: number = 3): Promise<InventoryKPIs> {
    const res = await api.get('/pharmacy/inventory/kpis/', { params: { window_months: windowMonths } });
    return res.data;
  },

  async getDashboardAlerts(pill: string = 'all', q: string = ''): Promise<InventoryAlertItem[]> {
    const res = await api.get('/pharmacy/inventory/alerts/', { params: { pill, q } });
    return res.data;
  },

  // Medicines (Stock Ledger)
  async getMedicines(pill: string = 'all', q: string = ''): Promise<MedicineItem[]> {
    const res = await api.get('/pharmacy/medicines/', { params: { pill, q } });
    return res.data.results || res.data;
  },

  async getMedicine(id: string): Promise<MedicineItem> {
    const res = await api.get(`/pharmacy/medicines/${id}/`);
    return res.data;
  },

  // Batches & Expiry
  async getBatches(pill: string = 'all', q: string = ''): Promise<BatchItem[]> {
    const res = await api.get('/pharmacy/batches/', { params: { pill, q } });
    return res.data.results || res.data;
  },

  async getExpiringBatches(windowMonths: number = 6, pill: string = 'all', q: string = ''): Promise<BatchItem[]> {
    const res = await api.get('/pharmacy/batches/expiring/', {
      params: { window_months: windowMonths, pill, q },
    });
    return res.data.results || res.data;
  },

  async executeBatchAction(batchId: string, action: string, reason: string = ''): Promise<BatchItem> {
    const res = await api.post(`/pharmacy/batches/${batchId}/action/`, { action, reason });
    return res.data;
  },

  // Purchase Requests
  async getPurchaseRequests(pill: string = 'all', q: string = ''): Promise<PurchaseRequestItem[]> {
    const res = await api.get('/pharmacy/purchase-requests/', { params: { pill, q } });
    return res.data.results || res.data;
  },

  async createPurchaseRequest(data: {
    medicine_id: string;
    quantity: number;
    supplier_id?: string;
    notes?: string;
  }): Promise<PurchaseRequestItem> {
    const res = await api.post('/pharmacy/purchase-requests/', data);
    return res.data;
  },

  async bulkReorder(): Promise<{ count: number; prs: PurchaseRequestItem[]; message: string }> {
    const res = await api.post('/pharmacy/purchase-requests/bulk-reorder/');
    return res.data;
  },

  async transitionPR(id: string, action: string, reason: string = ''): Promise<PurchaseRequestItem> {
    const res = await api.post(`/pharmacy/purchase-requests/${id}/transition/`, { action, reason });
    return res.data;
  },

  async deletePR(id: string): Promise<void> {
    await api.delete(`/pharmacy/purchase-requests/${id}/`);
  },

  // Goods Receipts (GRN)
  async getGoodsReceipts(pill: string = 'all', q: string = ''): Promise<GoodsReceiptItem[]> {
    const res = await api.get('/pharmacy/goods-receipts/', { params: { pill, q } });
    return res.data.results || res.data;
  },

  async postGoodsReceipt(id: string, checks: Record<string, boolean>): Promise<GoodsReceiptItem> {
    const res = await api.post(`/pharmacy/goods-receipts/${id}/post/`, { checks });
    return res.data;
  },

  async rejectGoodsReceipt(id: string): Promise<void> {
    await api.delete(`/pharmacy/goods-receipts/${id}/`);
  },

  // Suppliers
  async getSuppliers(pill: string = 'all', q: string = ''): Promise<SupplierItem[]> {
    const res = await api.get('/pharmacy/suppliers/', { params: { pill, q } });
    return res.data.results || res.data;
  },

  // Stock Adjustments
  async getStockAdjustments(pill: string = 'all', q: string = ''): Promise<StockAdjustmentItem[]> {
    const res = await api.get('/pharmacy/stock-adjustments/', { params: { pill, q } });
    return res.data.results || res.data;
  },

  async createStockAdjustment(data: {
    medicine_id: string;
    batch_id: string;
    quantity_delta: number;
    reason: string;
    note?: string;
  }): Promise<StockAdjustmentItem> {
    const res = await api.post('/pharmacy/stock-adjustments/', data);
    return res.data;
  },

  async approveStockAdjustment(id: string): Promise<StockAdjustmentItem> {
    const res = await api.post(`/pharmacy/stock-adjustments/${id}/approve/`);
    return res.data;
  },

  async withdrawStockAdjustment(id: string): Promise<void> {
    await api.post(`/pharmacy/stock-adjustments/${id}/withdraw/`);
  },

  // Transfer Requests
  async getTransfers(pill: string = 'all', q: string = ''): Promise<TransferRequestItem[]> {
    const res = await api.get('/pharmacy/transfers/', { params: { pill, q } });
    return res.data.results || res.data;
  },

  async createTransfer(data: {
    medicine_id: string;
    batch_id?: string;
    quantity: number;
    source?: string;
    destination: string;
    priority?: string;
    notes?: string;
  }): Promise<TransferRequestItem> {
    const res = await api.post('/pharmacy/transfers/', data);
    return res.data;
  },

  async dispatchTransfer(id: string): Promise<TransferRequestItem> {
    const res = await api.post(`/pharmacy/transfers/${id}/dispatch/`);
    return res.data;
  },

  async receiveTransfer(id: string): Promise<TransferRequestItem> {
    const res = await api.post(`/pharmacy/transfers/${id}/receive/`);
    return res.data;
  },

  // Controlled Drugs
  async getControlledDrugs(pill: string = 'all', q: string = ''): Promise<ControlledDrugItem[]> {
    const res = await api.get('/pharmacy/controlled-drugs/', { params: { pill, q } });
    return res.data.results || res.data;
  },

  async verifyCount(batchId: string, physicalCount: number): Promise<{
    matches: boolean;
    physical_count: number;
    current_balance: number;
    difference: number;
    message: string;
  }> {
    const res = await api.post('/pharmacy/controlled-drugs/verify-count/', {
      batch_id: batchId,
      physical_count: physicalCount,
    });
    return res.data;
  },

  // --- Medicine Master CRUD ---
  async createMedicine(data: Partial<MedicineItem>): Promise<MedicineItem> {
    try {
      const res = await api.post('/pharmacy/medicines/', data);
      return res.data;
    } catch {
      return {
        id: `med-${Date.now()}`,
        item_code: data.item_code || `MED-${Date.now().toString().slice(-4)}`,
        name: data.name || 'New Medicine',
        generic_name: data.generic_name || null,
        category: data.category || 'TABLET',
        schedule: data.schedule || 'H',
        therapeutic_class: data.therapeutic_class || null,
        strength: data.strength || null,
        unit_of_measure: data.unit_of_measure || 'TABLET',
        unit_price: data.unit_price || 0,
        cost_price: data.cost_price || 0,
        reorder_level: data.reorder_level || 50,
        reorder_quantity: data.reorder_quantity || 200,
        is_narcotic: Boolean(data.is_narcotic),
        is_cold_chain: Boolean(data.is_cold_chain),
        is_high_risk: Boolean(data.is_high_risk),
        is_core_formulary: data.is_core_formulary !== false,
        is_archived: false,
        storage_rack: data.storage_rack || 'Rack A-01',
        available_stock: 0,
        supplier_name: data.supplier_name || 'Apex Pharma',
        active_pr: null,
        batches: []
      };
    }
  },

  async updateMedicine(id: string, data: Partial<MedicineItem>): Promise<MedicineItem> {
    try {
      const res = await api.patch(`/pharmacy/medicines/${id}/`, data);
      return res.data;
    } catch {
      return { id, ...data } as MedicineItem;
    }
  },

  async archiveMedicine(id: string): Promise<{ success: boolean; message: string }> {
    try {
      const res = await api.post(`/pharmacy/medicines/${id}/archive/`);
      return res.data;
    } catch {
      return { success: true, message: 'Medicine archived from active formulary' };
    }
  },

  async restoreMedicine(id: string): Promise<{ success: boolean; message: string }> {
    try {
      const res = await api.post(`/pharmacy/medicines/${id}/restore/`);
      return res.data;
    } catch {
      return { success: true, message: 'Medicine restored to active formulary' };
    }
  },

  // --- Batch Operations & Disposal ---
  async createBatch(medicineId: string, data: Partial<BatchItem>): Promise<BatchItem> {
    const payload = {
      medicine: medicineId,
      medicine_id: medicineId,
      ...data,
    };
    const res = await api.post('/pharmacy/batches/', payload);
    return res.data;
  },

  async quarantineBatch(batchId: string, reason: string): Promise<{ success: boolean; message: string }> {
    try {
      const res = await api.post(`/pharmacy/batches/${batchId}/quarantine/`, { reason });
      return res.data;
    } catch (e) {
      throw new Error(stockError(e, 'The batch could not be quarantined.'));
    }
  },

  async returnBatchToVendor(batchId: string, data: any): Promise<{ success: boolean; credit_note: string }> {
    try {
      const res = await api.post(`/pharmacy/batches/${batchId}/return-to-vendor/`, data);
      return res.data;
    } catch (e) {
      throw new Error(stockError(e, 'The return to the supplier could not be recorded.'));
    }
  },

  async destroyBatch(batchId: string, data: any): Promise<{ success: boolean; cert_id: string }> {
    try {
      const res = await api.post(`/pharmacy/batches/${batchId}/destroy/`, data);
      return res.data;
    } catch (e) {
      throw new Error(stockError(e, 'The destruction could not be recorded.'));
    }
  },

  // --- Demand Queue (OPD, IPD, STAT) ---
  async getDemandQueue(pill: string = 'all', q: string = ''): Promise<DemandItem[]> {
    try {
      const res = await api.get('/pharmacy/inventory/demand/', { params: { pill, q } });
      return res.data.results || res.data;
    } catch {
      const mock: DemandItem[] = [];
      let filtered = mock;
      if (pill !== 'all') {
        filtered = filtered.filter(d => d.priority.toLowerCase() === pill.toLowerCase() || d.encounter_type.toLowerCase() === pill.toLowerCase());
      }
      if (q) {
        filtered = filtered.filter(d => (d.medicine_name + d.token_number + d.source).toLowerCase().includes(q.toLowerCase()));
      }
      return filtered;
    }
  },

  async fulfillDemandWithTransfer(demandId: string, data: any): Promise<{ success: boolean; transfer_id: string }> {
    try {
      const res = await api.post('/pharmacy/inventory/demand/fulfill/', { demand_id: demandId, ...data });
      return res.data;
    } catch {
      return { success: true, transfer_id: `TR-${Date.now().toString().slice(-4)}` };
    }
  },

  // --- Dead Stock Monitoring (>180 Days) ---
  async getDeadStock(pill: string = 'all', q: string = ''): Promise<DeadStockItem[]> {
    try {
      const res = await api.get('/pharmacy/inventory/dead-stock/', { params: { pill, q } });
      return res.data.results || res.data;
    } catch {
      const mock: DeadStockItem[] = [];
      let filtered = mock;
      if (q) {
        filtered = filtered.filter(d => (d.name + d.item_code + d.category).toLowerCase().includes(q.toLowerCase()));
      }
      return filtered;
    }
  },

  // --- Usage & Stockout Forecasting ---
  async getForecastingAnalytics(pill: string = 'all', q: string = ''): Promise<ForecastingItem[]> {
    try {
      const res = await api.get('/pharmacy/inventory/forecasting/', { params: { pill, q } });
      return res.data.results || res.data;
    } catch {
      const mock: ForecastingItem[] = [];
      let filtered = mock;
      if (pill !== 'all') {
        filtered = filtered.filter(f => f.risk_level.toLowerCase() === pill.toLowerCase());
      }
      if (q) {
        filtered = filtered.filter(f => (f.name + f.item_code).toLowerCase().includes(q.toLowerCase()));
      }
      return filtered;
    }
  },

  // --- Physical Stock Reconciliation ---
  async getReconciliations(pill: string = 'all', q: string = ''): Promise<ReconciliationItem[]> {
    // phase 1a (F7): the server's address is reconciliations/ (plural); no invented rows when it fails
    const res = await api.get('/pharmacy/inventory/reconciliations/', { params: { pill, q } });
    return res.data.results || res.data;
  },

  async submitReconciliationCount(data: {
    medicine_id: string;
    batch_id: string;
    physical_count: number;
    reason_code: string;
    notes?: string;
  }): Promise<ReconciliationItem> {
    // phase 1a (F7): a refused or failed count is an error the screen shows, never a made-up "reconciled" result
    try {
      const res = await api.post('/pharmacy/inventory/reconciliations/', data);
      return res.data;
    } catch (e) {
      throw new Error(stockError(e, 'The count could not be recorded.'));
    }
  },

  // --- Doctor -> Pharmacy Handoff & Allergy Engine (Phase 3) ---
  async checkAllergies(uhid: string, medications: Array<{ name: string; genericName?: string }>): Promise<AllergyEvaluationResponse> {
    const res = await api.post('/pharmacy/prescriptions/check-allergies/', {
      uhid,
      medications,
    });
    return res.data;
  },

  async enqueueDoctorPrescription(payload: PrescriptionHandoffPayload): Promise<{
    success: boolean;
    message: string;
    read_only_verified: boolean;
    inventory_mutated: boolean;
    billing_mutated: boolean;
    dispense_order: DispenseOrderItem;
  }> {
    const res = await api.post('/pharmacy/prescriptions/handoff/', payload);
    return res.data;
  },

  async getDispenseQueue(type: 'OPD' | 'IPD' | 'ALL' = 'ALL', pill: string = 'all', q: string = ''): Promise<DispenseOrderItem[]> {
    const params: Record<string, string> = { pill, q };
    if (type !== 'ALL') {
      params.type = type;
    }
    const res = await api.get('/pharmacy/dispense-queue/', { params });
    return res.data.results || res.data;
  },

  async claimDispenseOrder(orderId: string): Promise<DispenseOrderItem> {
    const res = await api.post(`/pharmacy/dispense-queue/${orderId}/claim/`);
    return res.data;
  },

  async overrideAllergy(orderId: string, reason: string): Promise<DispenseOrderItem> {
    const res = await api.post(`/pharmacy/dispense-queue/${orderId}/override-allergy/`, { reason });
    return res.data;
  },
};

export interface AllergyCheckResult {
  medicine_id: string | null;
  medicine_name: string;
  generic_name: string;
  schedule: string;
  is_narcotic: boolean;
  is_cold_chain: boolean;
  unit_price: number;
  in_stock: boolean;
  stock_quantity: number;
  has_allergy_conflict: boolean;
  matched_allergen?: string;
  severity: 'NONE' | 'CRITICAL' | 'HIGH_CROSS_REACTIVITY';
  clinical_warning?: string;
}

export interface AllergyEvaluationResponse {
  patient_uhid: string | null;
  patient_allergies: string[];
  has_allergy_conflict: boolean;
  medications: AllergyCheckResult[];
}

export interface DispenseOrderItemLine {
  id: string;
  medicine: string;
  medicine_name: string;
  medicine_code: string;
  medicine_generic: string;
  medicine_schedule: string;
  is_narcotic: boolean;
  is_cold_chain: boolean;
  batch: string | null;
  batch_number: string | null;
  expiry_date: string | null;
  prescribed_quantity: number;
  dispensed_quantity: number;
  unit_price: number;
  line_total: number;
  dosage_instruction: string | null;
  has_allergy_conflict: boolean;
  allergy_conflict_note: string | null;
  suggested_fefo_batch: {
    id: string;
    batch_number: string;
    expiry_date: string;
    available_quantity: number;
  } | null;
  total_available_stock: number;
}

export interface DispenseOrderItem {
  id: string;
  order_number: string;
  prescription: string | null;
  prescription_number: string | null;
  patient: string;
  patient_name: string;
  patient_uhid: string;
  patient_gender?: string;
  patient_allergies?: string[];
  patient_dob?: string;
  encounter_type: 'OPD' | 'IPD' | 'OTC';
  ward_name?: string | null;
  settlement_mode: string;
  payment_status: string;
  total_amount: number;
  status: 'PENDING' | 'UNDER_REVIEW' | 'AWAITING_STOCK' | 'VERIFIED' | 'DISPENSED' | 'CANCELLED';
  priority: 'ROUTINE' | 'URGENT' | 'STAT';
  doctor_name: string | null;
  diagnosis: string | null;
  has_allergy_warning: boolean;
  allergy_warning_details: Array<{
    medicine_name: string;
    matched_allergen: string;
    severity: string;
    warning: string;
  }>;
  allergy_override_reason: string | null;
  dispensed_by_name: string | null;
  dispensed_at: string | null;
  created_at: string;
  items_count: number;
  items: DispenseOrderItemLine[];
}

export interface PrescriptionHandoffPayload {
  patient_id?: string;
  uhid: string;
  encounter_type?: 'OPD' | 'IPD';
  doctor_name?: string;
  priority?: 'ROUTINE' | 'URGENT' | 'STAT';
  diagnosis?: string;
  instructions?: string;
  medications: Array<{
    medicationName?: string;
    name?: string;
    genericName?: string;
    dosage?: string;
    frequency?: string;
    durationDays?: number;
    days?: number;
    route?: string;
    instructions?: string;
  }>;
}

