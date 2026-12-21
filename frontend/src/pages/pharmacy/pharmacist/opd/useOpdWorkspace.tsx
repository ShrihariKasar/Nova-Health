// Pharmacy · OPD counter · state, loading and actions (split from OPDPharmacistWorkspace.tsx with no change in behaviour; docs/HEALTHRAY_GAP.md section 21, phase P0).
import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { useAuth } from '../../../../context/AuthContext';
import { RoleType } from '../../../../types';
import { Receipt } from 'lucide-react';
import { pharmacyOpdService, OPDKPIs, QueueOrder, OTCSale, ReturnRecord, CompletedItem, TPADirectoryItem, CorporateDirectoryItem, CreditAccountItem, IPDAdmissionStatus, ShiftDrawerSummary, SettlementPayload } from '../../../../services/pharmacyOpdService';
import { pharmacyControlledDrugService, EligibleWitnessStaff } from '../../../../services/pharmacyControlledDrugService';
import { DenominationInput } from '../../../billing/executive/cashierMath';
import type { OPDPharmacistWorkspaceProps } from './opdShared';
import { formatINR } from './opdShared';
import { useUiPrefs } from '../../../../styles/useUiPrefs';
import type { RxChip } from '../pharmacyRules';

export function useOpdWorkspace(props: OPDPharmacistWorkspaceProps) {
  const {
  isEmbedded = false,
  activeSubTab,
  onSubTabChange,
  hideSidebar = false,
  hideHeader = false,
  initialQueuePill,
  triggerCallNext,
  openDrawerSignal = 0,
  initialStockSearch = '',
  initialCreateOtc = false,
} = props;

  const [searchParams, setSearchParams] = useSearchParams();
  const currentTab = (activeSubTab || searchParams.get('tab') || 'queue').toLowerCase();

  const { user, role, logout } = useAuth();
  const navigate = useNavigate();
  const isHospitalAdmin = role === RoleType.HOSPITAL_ADMIN || role === RoleType.SUPER_ADMIN;
  const displayName = user ? `${user.firstName || ''} ${user.lastName || ''}`.trim() || user.username : 'Pharmacist';
  const initials = displayName.split(/\s+/).map((p) => p[0]).join('').slice(0, 2).toUpperCase() || 'PH';
  const designation = user?.designation || (role === RoleType.PHARMACIST ? 'Clinical Pharmacist · Dispensing & Ward Supply' : (role ? role.replace(/_/g, ' ') : 'Clinical Pharmacist'));

  // Navigation Tabs
  const setTab = (t: string) => {
    if (onSubTabChange) {
      onSubTabChange(t);
    }
    setSearchParams({ tab: t });
  };

  // State: KPIs
  const [kpis, setKpis] = useState<OPDKPIs>({
    pending_verification: 6,
    stat_count: 1,
    otc_sales_today: 5,
    otc_revenue_today: 554.0,
    pending_returns: 1,
    refund_requests_due: 1,
    refund_amount_due: 28.8,
    cd_entries_today: 5,
    cd_overrides_today: 0,
  });

  // State: Tab 1 - Queue
  const [queue, setQueue] = useState<QueueOrder[]>([]);
  const [queueLoading, setQueueLoading] = useState(false);
  const [qSearch, setQSearch] = useState('');
  const [expandedPatients, setExpandedPatients] = useState<Record<string, boolean>>({});
  const [queuePill, setQueuePill] = useState(initialQueuePill || 'all');
  // new look (section 21, P2): the queue as stage chips + a table; only inside the pharmacist workspace
  const v2 = useUiPrefs().theme === 'v2' && isEmbedded;
  const [rxChip, setRxChip] = useState<RxChip>('all');
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);

  // Sync initialQueuePill changes
  useEffect(() => {
    if (initialQueuePill) {
      setQueuePill(initialQueuePill);
    }
  }, [initialQueuePill]);

  // Listen for external triggerCallNext signal
  const lastTriggerRef = React.useRef<number | undefined>(triggerCallNext);
  useEffect(() => {
    if (triggerCallNext !== undefined && triggerCallNext !== lastTriggerRef.current) {
      lastTriggerRef.current = triggerCallNext;
      handleCallNext();
    }
  }, [triggerCallNext]);

  // State: Tab 2 - OTC
  const [otcSales, setOtcSales] = useState<OTCSale[]>([]);
  const [otcLoading, setOtcLoading] = useState(false);
  const [activeSale, setActiveSale] = useState<any | null>(null);
  const [otcSearch, setOtcSearch] = useState('');
  const [selectedOtcId, setSelectedOtcId] = useState<string | null>(null);

  // State: Tab 3 - Completed Today
  const [completedList, setCompletedList] = useState<CompletedItem[]>([]);
  const [completedLoading, setCompletedLoading] = useState(false);
  const [compSearch, setCompSearch] = useState('');
  const [selectedCompId, setSelectedCompId] = useState<string | null>(null);

  // State: Tab 4 - Returns & Refunds
  const [returnsList, setReturnsList] = useState<ReturnRecord[]>([]);
  const [returnsLoading, setReturnsLoading] = useState(false);
  const [returnPill, setReturnPill] = useState('all');
  const [returnSearch, setReturnSearch] = useState('');
  const [selectedReturnId, setSelectedReturnId] = useState<string | null>(null);
  const [newReturnOpen, setNewReturnOpen] = useState(false);
  const [newReturnSearch, setNewReturnSearch] = useState('');

  // State: Tab 5 - Stock Lookup
  const [stockItems, setStockItems] = useState<any[]>([]);
  const [stockLoading, setStockLoading] = useState(false);
  const [stockPill, setStockPill] = useState('all');
  const [stockSearch, setStockSearch] = useState(initialStockSearch);
  const [selectedStockId, setSelectedStockId] = useState<string | null>(null);
  const [stockNameTip, setStockNameTip] = useState<string | null>(null);

  // Sync initialStockSearch changes and auto-focus search input if on stock tab
  useEffect(() => {
    if (initialStockSearch !== undefined) {
      setStockSearch(initialStockSearch);
    }
  }, [initialStockSearch]);

  // Modals & UI States
  const [allergyModalOpen, setAllergyModalOpen] = useState(false);
  const [overrideReason, setOverrideReason] = useState('');
  const [overrideRemarks, setOverrideRemarks] = useState('');
  const [notification, setNotification] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  // Active Wizard Steppers in Right Panel
  // Queue 7-step wizard fields:
  const [wizardStep, setWizardStep] = useState(1);
  const [idConfirmed, setIdConfirmed] = useState(false);
  const [interactionAck, setInteractionAck] = useState(false);
  const [cdRemarks, setCdRemarks] = useState('');
  // Controlled drugs: a second eligible person witnesses with their own password (F29)
  const [cdWitnessId, setCdWitnessId] = useState('');
  const [cdWitnessPassword, setCdWitnessPassword] = useState('');
  const [cdWitnesses, setCdWitnesses] = useState<EligibleWitnessStaff[]>([]);
  useEffect(() => {
    pharmacyControlledDrugService.getEligibleWitnesses().then(setCdWitnesses).catch(() => setCdWitnesses([]));
  }, []);
  const [cdRxSighted, setCdRxSighted] = useState(false);
  const [cdPhotoId, setCdPhotoId] = useState(false);
  // Phase 5: Billing Settlement & 6 Engines State
  const [tpaDirectory, setTpaDirectory] = useState<TPADirectoryItem[]>([]);
  const [corpDirectory, setCorpDirectory] = useState<CorporateDirectoryItem[]>([]);
  const [creditAccounts, setCreditAccounts] = useState<CreditAccountItem[]>([]);
  const [shiftSummary, setShiftSummary] = useState<ShiftDrawerSummary | null>(null);
  const [shiftDrawerModalOpen, setShiftDrawerModalOpen] = useState(false);
  // the workspace header's Drawer chip opens the open / close shift form (a new number each click)
  // only a new click opens it: coming back to Prescriptions remounts this with the last number, which must not reopen it
  const lastDrawerSignalRef = useRef(openDrawerSignal);
  useEffect(() => {
    if (openDrawerSignal !== lastDrawerSignalRef.current) {
      lastDrawerSignalRef.current = openDrawerSignal;
      setShiftDrawerModalOpen(true);
    }
  }, [openDrawerSignal]);
  const [drawerCounter, setDrawerCounter] = useState('');
  const [openCounts, setOpenCounts] = useState<DenominationInput>({});
  const [closeCounts, setCloseCounts] = useState<DenominationInput>({});
  const [drawerCard, setDrawerCard] = useState('');
  const [drawerUpi, setDrawerUpi] = useState('');
  const [drawerNote, setDrawerNote] = useState('');

  const [paymentModeChoice, setPaymentModeChoice] = useState<
    'PAY_AT_PHARMACY' | 'PAY_AT_RECEPTION' | 'INSURANCE' | 'CORPORATE' | 'CREDIT' | 'IPD_RUNNING_BILL'
  >('PAY_AT_PHARMACY');
  const [tenderMethod, setTenderMethod] = useState<'Cash' | 'Card' | 'UPI'>('Cash');
  const [tenderAmount, setTenderAmount] = useState('');
  const [tenderRef, setTenderRef] = useState('');
  const [receptionRcpt, setReceptionRcpt] = useState('');
  const [receptionPolicy, setReceptionPolicy] = useState<'PRE_PAID' | 'POST_PAID'>('PRE_PAID');

  // Insurance / TPA State
  const [selectedTpaId, setSelectedTpaId] = useState<string>('TPA-STAR-01');
  const [tpaPolicyNo, setTpaPolicyNo] = useState<string>('SH-992140');
  const [tpaPreauthCode, setTpaPreauthCode] = useState<string>('AUTH-STAR-998');
  const [copaySettled, setCopaySettled] = useState<boolean>(true);
  const [copayMethod, setCopayMethod] = useState<'Cash' | 'Card' | 'UPI'>('Card');

  // Corporate B2B State
  const [selectedCorpId, setSelectedCorpId] = useState<string>('CORP-IR-01');
  const [corpBadgeId, setCorpBadgeId] = useState<string>('WR-EMP-88412');
  const [corpAuthLetter, setCorpAuthLetter] = useState<string>('LET-WR-2026-9');

  // Hospital Credit State
  const [selectedCreditId, setSelectedCreditId] = useState<string>('CR-STAFF-01');

  // Motion: fade the right box when the selection changes (HMS bible 19.10)
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    document.querySelectorAll<HTMLElement>('[data-hms-detail]').forEach((el) => {
      if (typeof el.animate === 'function') el.animate([{ opacity: 0.55, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }], { duration: 160, easing: 'ease-out' });
    });
  }, [selectedCompId, selectedOrderId, selectedOtcId, selectedReturnId, selectedStockId]);
  const [creditAuthName, setCreditAuthName] = useState<string>('');
  const [creditJustification, setCreditJustification] = useState<string>('Authorized monthly staff healthcare entitlement');

  // IPD Admission Status
  const [ipdAdmissionStatus, setIpdAdmissionStatus] = useState<IPDAdmissionStatus | null>(null);
  const [payerVerified, setPayerVerified] = useState(false);

  // Completed Dispense Receipt Modal
  const [receiptModalOpen, setReceiptModalOpen] = useState(false);
  const [completedReceiptData, setCompletedReceiptData] = useState<any | null>(null);
  // new look: the prescription just handed over, so the panel shows "Done" (and Call next) instead of the steps
  const [justGiven, setJustGiven] = useState<{ order: QueueOrder; given: { id: string; name: string; qty: number }[]; total: number; mode: string } | null>(null);
  // P3: the prescription just dispensed, for the bill (the list reloads right after, so the open one may change)
  const [receiptOrder, setReceiptOrder] = useState<QueueOrder | null>(null);
  const [pickedLines, setPickedLines] = useState<Record<string, boolean>>({});
  const [labelsAffixed, setLabelsAffixed] = useState(false);
  const [counselLang, setCounselLang] = useState('English');
  const [counselChecks, setCounselChecks] = useState<Record<string, boolean>>({
    dosage: false,
    timing: false,
    side_effects: false,
    storage: false,
    caution: false,
  });

  // Prescription Outcome State (Requirements 1, 2, 3)
  const [prescriptionOutcome, setPrescriptionOutcome] = useState<
    'FULL_PURCHASE' | 'PARTIAL_PURCHASE' | 'PURCHASED_OUTSIDE' | 'DECIDE_LATER'
  >('FULL_PURCHASE');
  const [showOutcomes, setShowOutcomes] = useState(false);
  const selectionForRef = React.useRef<string | null>(null);   // which prescription the medicine ticks belong to   // simplified screen: "Full purchase" unless changed
  const [selectedDispenseItems, setSelectedDispenseItems] = useState<Record<string, boolean>>({});
  const [outsideReason, setOutsideReason] = useState<
    'PATIENT_CHOICE' | 'PRICE_CONCERN' | 'OUT_OF_STOCK' | 'INSURANCE_RESTRICTION'
  >('PATIENT_CHOICE');
  const [outsideNotes, setOutsideNotes] = useState('');
  const [isCreatingOtcSale, setIsCreatingOtcSale] = useState(Boolean(initialCreateOtc));

  useEffect(() => {
    if (initialCreateOtc) {
      setIsCreatingOtcSale(true);
    }
  }, [initialCreateOtc]);

  // Return wizard:
  const [retInspectChecks, setRetInspectChecks] = useState<Record<string, boolean>>({
    sealed: false,
    batch_matches: false,
    expiry_ok: false,
    storage_ok: false,
  });
  const [retDisposition, setRetDisposition] = useState<'restock' | 'quarantine'>('restock');

  // Load KPI data
  const loadKpis = useCallback(async () => {
    try {
      const data = await pharmacyOpdService.getOPDKPIs();
      setKpis(data);
    } catch (err) {
      console.error('Failed to load OPD KPIs:', err);
    }
  }, []);

  // Load Dispense Queue. Only the newest request's answer is shown: typing "nana" sends n, na, nan, nana, and an
  // earlier, slower answer (e.g. for "n") must never overwrite the latest one.
  const queueRequest = useRef(0);
  const loadQueue = useCallback(async () => {
    const mine = ++queueRequest.current;
    setQueueLoading(true);
    try {
      const orders = await pharmacyOpdService.getDispenseQueue({
        pill: queuePill,
        q: qSearch,
      });
      if (mine !== queueRequest.current) return;
      setQueue(orders);
      if (orders.length > 0 && !selectedOrderId) {
        setSelectedOrderId(orders[0].id);
      }
    } catch (err) {
      console.error('Failed to load queue:', err);
    } finally {
      setQueueLoading(false);
    }
  }, [queuePill, qSearch, selectedOrderId]);

  // Load OTC Sales
  const loadOtcSales = useCallback(async () => {
    setOtcLoading(true);
    try {
      const sales = await pharmacyOpdService.getOTCSales({ q: otcSearch });
      setOtcSales(sales);
      if (sales.length > 0 && !selectedOtcId) {
        setSelectedOtcId(sales[0].id);
      }
    } catch (err) {
      console.error('Failed to load OTC sales:', err);
    } finally {
      setOtcLoading(false);
    }
  }, [otcSearch, selectedOtcId]);

  // Load Completed Today
  const loadCompletedToday = useCallback(async () => {
    setCompletedLoading(true);
    try {
      const comp = await pharmacyOpdService.getCompletedToday({ q: compSearch });
      setCompletedList(comp);
      if (comp.length > 0 && !selectedCompId) {
        setSelectedCompId(comp[0].id);
      }
    } catch (err) {
      console.error('Failed to load completed today:', err);
    } finally {
      setCompletedLoading(false);
    }
  }, [compSearch, selectedCompId]);

  // Load Returns
  const loadReturns = useCallback(async () => {
    setReturnsLoading(true);
    try {
      const rets = await pharmacyOpdService.getReturns({ status: returnPill, q: returnSearch });
      setReturnsList(rets);
      if (rets.length > 0 && !selectedReturnId) {
        setSelectedReturnId(rets[0].id);
      }
    } catch (err) {
      console.error('Failed to load returns:', err);
    } finally {
      setReturnsLoading(false);
    }
  }, [returnPill, returnSearch, selectedReturnId]);

  // Load Stock Lookup
  const loadStock = useCallback(async () => {
    setStockLoading(true);
    try {
      const st = await pharmacyOpdService.getStockLookup({ pill: stockPill, q: stockSearch });
      setStockItems(st);
    } catch (err) {
      console.error('Failed to load stock:', err);
    } finally {
      setStockLoading(false);
    }
  }, [stockPill, stockSearch]);

  // Load Billing Settlement Directories & Shift Drawer
  const loadBillingMetadata = useCallback(async () => {
    try {
      const [tpas, corps, credits, drawer] = await Promise.all([
        pharmacyOpdService.getTPADirectory(),
        pharmacyOpdService.getCorporateDirectory(),
        pharmacyOpdService.getCreditAccounts(),
        pharmacyOpdService.getShiftDrawer(),
      ]);
      setTpaDirectory(tpas);
      setCorpDirectory(corps);
      setCreditAccounts(credits);
      setShiftSummary(drawer);
      window.dispatchEvent(new Event('pharmacy-drawer-changed'));   // the header chip refreshes
    } catch (e) {
      console.error('Failed to load billing metadata:', e);
    }
  }, []);

  // Initial & Tab-based effect
  useEffect(() => {
    loadKpis();
    loadBillingMetadata();
    if (currentTab === 'queue') loadQueue();
    else if (currentTab === 'otc') loadOtcSales();
    else if (currentTab === 'done') loadCompletedToday();
    else if (currentTab === 'returns') loadReturns();
    else if (currentTab === 'stock') loadStock();
  }, [currentTab, loadKpis, loadBillingMetadata, loadQueue, loadOtcSales, loadCompletedToday, loadReturns, loadStock]);

  // Active Order object
  // Phase 7: the counter may give another brand of the same medicine (same generic, strength and form)
  const [substituting, setSubstituting] = useState<{ id: string; name: string } | null>(null);
  const activeOrder = useMemo(() => {
    return queue.find((o) => o.id === selectedOrderId) || queue[0] || null;
  }, [queue, selectedOrderId]);

  // Synchronize Active Order changes into local wizard state
  useEffect(() => {
    if (activeOrder) {
      setWizardStep(activeOrder.step || 1);
      setIdConfirmed(activeOrder.identity_confirmed || false);
      setInteractionAck(activeOrder.interaction_acknowledged || false);
      setPaymentModeChoice((activeOrder.settlement_mode as any) || 'PAY_AT_PHARMACY');
      setReceptionRcpt(activeOrder.token_slip_number || activeOrder.payment_reference || '');
      setReceptionPolicy((activeOrder.handover_policy as any) || 'PRE_PAID');

      if (activeOrder.insurance_data) {
        if (activeOrder.insurance_data.policy_number) setTpaPolicyNo(activeOrder.insurance_data.policy_number);
        if (activeOrder.insurance_data.preauth_code) setTpaPreauthCode(activeOrder.insurance_data.preauth_code);
      }
      if (activeOrder.corporate_data) {
        if (activeOrder.corporate_data.employee_badge_id) setCorpBadgeId(activeOrder.corporate_data.employee_badge_id);
        if (activeOrder.corporate_data.auth_letter_ref) setCorpAuthLetter(activeOrder.corporate_data.auth_letter_ref);
      }
      if (activeOrder.credit_data) {
        if (activeOrder.credit_data.authorizer_name) setCreditAuthName(activeOrder.credit_data.authorizer_name);
        if (activeOrder.credit_data.justification_note) setCreditJustification(activeOrder.credit_data.justification_note);
      }

      // Fetch IPD status if IPD encounter or IPD mode
      if (activeOrder.encounter_type === 'IPD' || activeOrder.settlement_mode === 'IPD_RUNNING_BILL') {
        pharmacyOpdService.getIPDAdmissionStatus(activeOrder.patient_uhid || activeOrder.patient)
          .then((res) => setIpdAdmissionStatus(res))
          .catch(() => setIpdAdmissionStatus(null));
      }

      // Sync Prescription Outcome & Selection
      setPrescriptionOutcome((activeOrder.prescription_outcome as any) || 'FULL_PURCHASE');
      setOutsideReason((activeOrder.purchased_outside_reason as any) || 'PATIENT_CHOICE');
      setOutsideNotes(activeOrder.purchased_outside_notes || '');

      // tick every medicine only when a different prescription opens; a refresh of the same one (e.g. after the
      // outcome is saved) keeps the medicines the pharmacist left out (18 Nov 2026)
      if (selectionForRef.current !== activeOrder.id) {
        selectionForRef.current = activeOrder.id;
        const initialSelected: Record<string, boolean> = {};
        activeOrder.items?.forEach((it) => {
          initialSelected[it.id] = true;
        });
        setSelectedDispenseItems(initialSelected);
      }

      // Initialize pick lines
      const picks: Record<string, boolean> = {};
      activeOrder.items?.forEach((it) => {
        picks[it.id] = it.is_picked || false;
      });
      setPickedLines(picks);
    }
  }, [activeOrder]);

  // Derived: billable items and total for partial dispense
  const billableItems = useMemo(() => {
    if (!activeOrder?.items) return [];
    if (prescriptionOutcome === 'PARTIAL_PURCHASE') {
      return activeOrder.items.filter((it) => selectedDispenseItems[it.id] !== false);
    }
    return activeOrder.items;
  }, [activeOrder, prescriptionOutcome, selectedDispenseItems]);

  // 12 Nov 2026: how many of each line to give now (partial purchase); still owed by default
  const [giveQty, setGiveQty] = useState<Record<string, number>>({});
  useEffect(() => { setGiveQty({}); }, [activeOrder?.id]);
  useEffect(() => { setJustGiven((j) => (j && j.order.id !== selectedOrderId ? null : j)); }, [selectedOrderId]);
  const owedOf = (it: { prescribed_quantity: number; dispensed_quantity?: number }) => Math.max(it.prescribed_quantity - (it.dispensed_quantity || 0), 0);
  const qtyOf = (it: { id: string; prescribed_quantity: number; dispensed_quantity?: number }) =>
    prescriptionOutcome === 'PARTIAL_PURCHASE' && giveQty[it.id] !== undefined ? giveQty[it.id] : owedOf(it);
  // 18 Nov 2026: the quantity box shows on every medicine; giving fewer than owed switches to "Some medicines" by itself
  const setQty = (it: { id: string; prescribed_quantity: number; dispensed_quantity?: number }, n: number) => {
    const q = Math.min(Math.max(Number.isFinite(n) ? Math.floor(n) : 1, 1), owedOf(it));
    setGiveQty((x) => ({ ...x, [it.id]: q }));
    if (prescriptionOutcome === 'FULL_PURCHASE' && q < owedOf(it)) void handleOutcomeChange('PARTIAL_PURCHASE');
  };
  const billableTotal = useMemo(() => {
    return billableItems.reduce((acc, it) => acc + Number(it.unit_price || 0) * qtyOf(it), 0);
  }, [billableItems, giveQty, prescriptionOutcome]); // eslint-disable-line react-hooks/exhaustive-deps

  // Notification helper
  const showNotice = (msg: string, type: 'success' | 'error' = 'success') => {
    setNotification({ message: msg, type });
    setTimeout(() => setNotification(null), 4000);
  };

  // ==========================================
  // HANDLERS: TAB 1 - QUEUE & 7-STEP WIZARD
  // ==========================================
  const handleCallNext = async () => {
    setJustGiven(null);
    try {
      const called = await pharmacyOpdService.callNext();
      showNotice(`Called next patient: ${called.patient_name} (${called.order_number})`, 'success');
      setSelectedOrderId(called.id);
      setWizardStep(1);
      loadQueue();
      loadKpis();
    } catch (err: any) {
      // Cycle to the next waiting order in the queue
      if (queue.length > 0) {
        const nextOrder = queue.find((o) => o.id !== selectedOrderId) || queue[0];
        setSelectedOrderId(nextOrder.id);
        setWizardStep(nextOrder.step || 1);
        showNotice(`Calling next in queue: ${nextOrder.patient_name} (${nextOrder.order_number})`, 'success');
      } else {
        showNotice(err.response?.data?.message || 'No patients waiting in queue', 'error');
      }
    }
  };

  const handleOpenOrder = async (order: QueueOrder) => {
    if (selectedOrderId === order.id) {
      if (justGiven?.order.id === order.id) return; // just handed over: Enter must not give again
      // Order is already active! Advance to next step or trigger current step
      if (wizardStep === 1) {
        handleStep1Verify();
      } else if (wizardStep === 2) {
        handleStep2Continue();
      } else if (wizardStep === 3) {
        handleStep3Continue();
      } else if (wizardStep === 4) {
        handleStep4Continue();
      } else if (wizardStep === 5) {
        handleStep5Continue();
      } else if (wizardStep === 6) {
        handleStep6Continue();
      } else if (wizardStep === 7) {
        handleDispenseAndComplete();
      }
      return;
    }

    setSelectedOrderId(order.id);
    setWizardStep(order.step || 1);
    if (order.status === 'PENDING') {
      try {
        const claimed = await pharmacyOpdService.claimOrder(order.id);
        setQueue((prev) => prev.map((o) => (o.id === claimed.id ? claimed : o)));
        showNotice(`Selected & claimed order ${order.order_number}`);
      } catch (err) {
        console.error(err);
        showNotice(`Selected order ${order.order_number}`);
      }
    } else {
      showNotice(`Selected order ${order.order_number}`);
    }
  };

  const handleOutcomeChange = async (
    outcome: 'FULL_PURCHASE' | 'PARTIAL_PURCHASE' | 'PURCHASED_OUTSIDE' | 'DECIDE_LATER'
  ) => {
    setPrescriptionOutcome(outcome);
    if (!activeOrder) return;
    try {
      const updated = await pharmacyOpdService.setOutcome(activeOrder.id, outcome);
      setQueue((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
      if (outcome === 'DECIDE_LATER') {
        showNotice('Prescription marked as Decide Later. Order remains pending in queue.', 'success');
      } else if (outcome === 'PARTIAL_PURCHASE') {
        showNotice('Partial Purchase selected. Choose the specific medicines to dispense below.', 'success');
      } else if (outcome === 'FULL_PURCHASE') {
        const allSel: Record<string, boolean> = {};
        activeOrder.items?.forEach((it) => {
          allSel[it.id] = true;
        });
        setSelectedDispenseItems(allSel);
        showNotice('Full Purchase selected. All prescribed medicines will be dispensed.', 'success');
      }
    } catch (err: any) {
      console.error('Failed to set outcome:', err);
    }
  };

  const handleConfirmPurchasedOutside = async () => {
    if (!activeOrder) return;
    try {
      const updated = await pharmacyOpdService.markPurchasedOutside(
        activeOrder.id,
        outsideReason,
        outsideNotes
      );
      setQueue((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
      showNotice(
        `Prescription ${activeOrder.order_number} closed as Purchased Outside (${outsideReason.replace(/_/g, ' ')}). Zero billing or stock impact.`,
        'success'
      );
      setSelectedOrderId(null);
      loadQueue();
      loadKpis();
    } catch (err: any) {
      showNotice(err.response?.data?.error || 'Failed to mark as purchased outside', 'error');
    }
  };

  const handleToggleDispenseItem = (itemId: string) => {
    setSelectedDispenseItems((prev) => {
      const current = prev[itemId] !== false;
      return { ...prev, [itemId]: !current };
    });
  };

  const handleStep1Verify = async () => {
    if (!idConfirmed) {
      setIdConfirmed(true);
      showNotice('Patient identity confirmed at counter. Advancing to safety checks.', 'success');
    } else {
      showNotice('Prescription verified. Advancing to safety checks.', 'success');
    }
    try {
      if (activeOrder) {
        const updated = await pharmacyOpdService.setStep(activeOrder.id, 2, { identity_confirmed: true });
        setWizardStep(2);
        setQueue((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
      } else {
        setWizardStep(2);
      }
    } catch (err) {
      console.error(err);
      setWizardStep(2);
    }
  };

  const handleAllergyOverrideConfirm = async () => {
    if (!overrideReason.trim()) {
      showNotice('Please select an override reason', 'error');
      return;
    }
    if (!overrideRemarks.trim()) {
      showNotice('Audit remarks are mandatory for allergy overrides', 'error');
      return;
    }
    try {
      if (activeOrder) {
        const updated = await pharmacyOpdService.overrideAllergy(activeOrder.id, overrideReason, overrideRemarks);
        setQueue((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
        setAllergyModalOpen(false);
        showNotice('Allergy warning overridden and logged to audit trail');
        loadKpis();
      }
    } catch (err) {
      console.error(err);
      showNotice('Failed to log allergy override', 'error');
    }
  };

  const handleStep2Continue = async () => {
    if (activeOrder?.has_allergy_warning && !activeOrder.allergy_override_reason) {
      setAllergyModalOpen(true);
      showNotice('Allergy conflict detected. Please confirm override justification.', 'error');
      return;
    }
    try {
      if (activeOrder) {
        const updated = await pharmacyOpdService.setStep(activeOrder.id, 3, {
          interaction_acknowledged: interactionAck,
        });
        setWizardStep(3);
        setQueue((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
        showNotice('Safety checks passed. Select payment settlement engine.', 'success');
      } else {
        setWizardStep(3);
      }
    } catch (err) {
      console.error(err);
      setWizardStep(3);
    }
  };

  const handleStep3SelectMode = async (mode: any) => {
    setPaymentModeChoice(mode);
    if (activeOrder) {
      try {
        const updated = await pharmacyOpdService.setPaymentSource(activeOrder.id, mode, {
          cover_rate: 0.8,
        });
        setQueue((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
      } catch (err) {
        console.error(err);
      }
    }
  };

  const handleStep3Continue = async () => {
    try {
      if (activeOrder) {
        const updated = await pharmacyOpdService.setStep(activeOrder.id, 4);
        setWizardStep(4);
        setQueue((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
        showNotice(`Payment mode selected: ${paymentModeChoice}. Proceeding to settlement.`, 'success');
      } else {
        setWizardStep(4);
      }
    } catch (err) {
      console.error(err);
      setWizardStep(4);
    }
  };

  // Rule E: payments are taken in Billing at dispense (pharmacy counter) or at the cashier (token); the old
  // record-payment / verify-receipt shortcuts that marked orders PAID are gone.

  const handleStep4Continue = async () => {
    if (activeOrder) {
      try {
        const updated = await pharmacyOpdService.setStep(activeOrder.id, 5);
        setWizardStep(5);
        setQueue((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
        showNotice('Settlement recorded. Proceed to FEFO batch picking and labeling.', 'success');
      } catch (err) {
        console.error(err);
        setWizardStep(5);
      }
    } else {
      setWizardStep(5);
    }
  };

  const handleStep5Continue = async () => {
    if (activeOrder) {
      // Auto-pick items if not manually checked (selected billable items only)
      const picks = { ...pickedLines };
      billableItems.forEach((it) => {
        picks[it.id] = true;
      });
      setPickedLines(picks);
      setLabelsAffixed(true);

      try {
        const updated = await pharmacyOpdService.setStep(activeOrder.id, 6);
        setWizardStep(6);
        setQueue((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
        showNotice('Selected items picked & labels affixed. Proceeding to counseling.', 'success');
      } catch (err) {
        console.error(err);
        setWizardStep(6);
      }
    } else {
      setWizardStep(6);
    }
  };

  const isCounselingComplete = !!(
    counselChecks.dosage &&
    counselChecks.timing &&
    counselChecks.side_effects &&
    counselChecks.storage
  );

  const handleStep6Continue = async () => {
    if (!isCounselingComplete) {
      showNotice('All 4 counseling items must be explained and confirmed before proceeding to dispense.', 'error');
      return;
    }

    if (activeOrder) {
      try {
        const updated = await pharmacyOpdService.setStep(activeOrder.id, 7);
        setWizardStep(7);
        setQueue((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
        showNotice('Patient counseling verified. Ready for final dispense.', 'success');
      } catch (err) {
        console.error(err);
        setWizardStep(7);
      }
    } else {
      setWizardStep(7);
    }
  };

  const handleDispenseAndComplete = async () => {
    if (!activeOrder) return;
    if (justGiven?.order.id === activeOrder.id) return;
    if (prescriptionOutcome === 'PARTIAL_PURCHASE' && billableItems.length === 0) {
      showNotice('Please select at least one medicine to dispense.', 'error');
      return;
    }
    try {
      const activeTpa = tpaDirectory.find((t) => t.id === selectedTpaId);
      const activeCorp = corpDirectory.find((c) => c.id === selectedCorpId);

      const givenNow = billableItems.filter((it) => owedOf(it) > 0 && qtyOf(it) > 0).map((it) => ({ id: it.id, name: it.medicine_name, qty: qtyOf(it) }));
      const selectedIds = prescriptionOutcome === 'PARTIAL_PURCHASE'
        ? billableItems.map((it) => it.id)
        : activeOrder.items?.filter((it) => !it.is_dispensed).map((it) => it.id) || [];

      // Rule E: the money is taken in Billing in this same call; nothing is handed over unless it goes through
      const tender = (mode: string, amount: number) => [{ tender_mode: mode.toUpperCase(), amount, reference: tenderRef.trim() }];
      const copay = activeTpa ? Math.round(billableTotal * Number(activeTpa.co_pay_pct || 0)) / 100 : 0;
      const settlement: SettlementPayload = { settlement_mode: paymentModeChoice };
      if (paymentModeChoice === 'PAY_AT_PHARMACY') settlement.tenders = tender(tenderMethod, billableTotal);
      if (paymentModeChoice === 'INSURANCE') {
        Object.assign(settlement, { account_id: activeTpa?.code, preauth_code: tpaPreauthCode.trim(), policy_number: tpaPolicyNo.trim() });
        if (copay > 0) settlement.tenders = tender(copayMethod, copay);
      }
      if (paymentModeChoice === 'CORPORATE') Object.assign(settlement, { account_id: activeCorp?.code, employee_id: corpBadgeId.trim() });

      const dispensed = await pharmacyOpdService.dispenseOrder(activeOrder.id, {
        counseling: {
          ...counselChecks,
          language: counselLang,
          pharmacist: displayName,
        },
        picks: pickedLines,
        selected_item_ids: selectedIds,
        quantities: prescriptionOutcome === 'PARTIAL_PURCHASE'
          ? Object.fromEntries(billableItems.map((it) => [it.id, qtyOf(it)]))
          : undefined,
        cd_data: {
          witness_id: cdWitnessId || undefined,
          witness_password: cdWitnessPassword || undefined,
          rx_sighted: cdRxSighted,
          photo_id: cdPhotoId,
          remarks: cdRemarks,
        },
        settlement,
      });
      setCdWitnessPassword('');

      if (dispensed.receipt_data?.type === 'RECEPTION_TOKEN_SLIP' && dispensed.payment_status !== 'PAID') {
        showNotice(`Token ${dispensed.token_slip_number} issued for ${formatINR(Number(dispensed.receipt_data.amount_due || 0))}: the patient pays at the cashier, then press Dispense again to hand over.`, 'success');
        setQueue((prev) => prev.map((o) => (o.id === dispensed.id ? dispensed : o)));
        return;
      }

      const outcomeText = dispensed.status === 'PARTIALLY_DISPENSED' ? 'partially dispensed' : 'dispensed & fulfilled';
      if (v2) {
        setJustGiven({ order: dispensed, given: givenNow, total: billableTotal, mode: paymentModeChoice });
        showNotice(`${dispensed.order_number}: ${dispensed.status === 'PARTIALLY_DISPENSED' ? 'medicines given, the rest stays open to collect later' : 'all medicines given'}.`, 'success');
      } else {
        showNotice(`Prescription ${dispensed.order_number} ${outcomeText} and settled via ${paymentModeChoice}!`, 'success');
      }
      if (dispensed.receipt_data) {
        setCompletedReceiptData(dispensed.receipt_data);
        setReceiptOrder(dispensed);
        setReceiptModalOpen(true);
      }
      loadQueue();
      loadKpis();
      loadBillingMetadata();
    } catch (err: any) {
      showNotice(err.response?.data?.error || 'Failed to complete dispense', 'error');
    }
  };

  const handlePutOnHold = async () => {
    if (!activeOrder) return;
    try {
      const updated = await pharmacyOpdService.holdOrder(activeOrder.id, 'Awaiting batch delivery from warehouse');
      setQueue((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
      showNotice(`Prescription ${updated.order_number} put on hold`);
      loadKpis();
    } catch (err) {
      console.error(err);
    }
  };

  const handleResumeOrder = async () => {
    if (!activeOrder) return;
    try {
      const updated = await pharmacyOpdService.resumeOrder(activeOrder.id);
      setQueue((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
      showNotice(`Prescription ${updated.order_number} resumed`);
      loadKpis();
    } catch (err) {
      console.error(err);
    }
  };

  // ==========================================
  // HANDLERS: TAB 4 - RETURNS & REFUNDS
  // ==========================================
  const activeReturn = useMemo(() => {
    return returnsList.find((r) => r.id === selectedReturnId) || returnsList[0] || null;
  }, [returnsList, selectedReturnId]);

  // Active OTC sale memo & filter
  const [otcModeFilter, setOtcModeFilter] = useState<'all' | 'Cash' | 'Card' | 'UPI'>('all');
  const filteredOtcSales = useMemo(() => {
    return otcSales.filter((s) => {
      const q = otcSearch.trim().toLowerCase();
      const matchesSearch = !q ||
        s.sale_number?.toLowerCase().includes(q) ||
        s.customer_name?.toLowerCase().includes(q) ||
        s.customer_phone?.toLowerCase().includes(q);
      const matchesMode = otcModeFilter === 'all' || s.payment_mode?.toUpperCase() === otcModeFilter.toUpperCase();
      return matchesSearch && matchesMode;
    });
  }, [otcSales, otcSearch, otcModeFilter]);

  const activeOtcSale = useMemo(() => {
    return filteredOtcSales.find((s) => s.id === selectedOtcId) || filteredOtcSales[0] || otcSales[0] || null;
  }, [filteredOtcSales, otcSales, selectedOtcId]);

  // Active Completed memo & filter
  const [compFilter, setCompFilter] = useState<string>('all');
  const filteredCompleted = useMemo(() => {
    return completedList.filter((c) => {
      const q = compSearch.trim().toLowerCase();
      const matchesSearch = !q ||
        c.patient?.toLowerCase().includes(q) ||
        c.uhid?.toLowerCase().includes(q) ||
        c.id?.toLowerCase().includes(q);
      const matchesPill = compFilter === 'all' ||
        (compFilter === 'cash' && c.mode?.toLowerCase().includes('cash')) ||
        (compFilter === 'card' && c.mode?.toLowerCase().includes('card')) ||
        (compFilter === 'tpa' && c.mode?.toLowerCase().includes('tpa'));
      return matchesSearch && matchesPill;
    });
  }, [completedList, compSearch, compFilter]);

  const activeCompleted = useMemo(() => {
    return filteredCompleted.find((c) => c.id === selectedCompId) || filteredCompleted[0] || completedList[0] || null;
  }, [filteredCompleted, completedList, selectedCompId]);

  // Active Stock memo & filter
  const filteredStockItems = useMemo(() => {
    return stockItems.filter((s) => {
      const q = stockSearch.trim().toLowerCase();
      const matchesSearch = !q ||
        s.name?.toLowerCase().includes(q) ||
        s.code?.toLowerCase().includes(q);
      const matchesPill = stockPill === 'all' ||
        (stockPill === 'low' && s.in_stock > 0 && s.in_stock < s.reorder_level) ||
        (stockPill === 'out' && s.in_stock === 0) ||
        (stockPill === 'exp' && s.status?.toLowerCase().includes('expir'));
      return matchesSearch && matchesPill;
    });
  }, [stockItems, stockSearch, stockPill]);

  // The detail panel and the highlighted row both follow this value, so they never disagree. If search
  // or a filter hides the chosen medicine, the first visible row stands in until the filter is cleared.
  const activeStockItem = useMemo(() => {
    return filteredStockItems.find((s) => s.id === selectedStockId) || filteredStockItems[0] || null;
  }, [filteredStockItems, selectedStockId]);

  const selectStockByOffset = useCallback((delta: number | 'first' | 'last') => {
    if (!filteredStockItems.length) return;
    const idx = filteredStockItems.findIndex((s) => s.id === activeStockItem?.id);
    const next = delta === 'first' ? 0
      : delta === 'last' ? filteredStockItems.length - 1
      : Math.min(filteredStockItems.length - 1, Math.max(0, (idx < 0 ? 0 : idx) + delta));
    const id = filteredStockItems[next].id;
    setSelectedStockId(id);
    requestAnimationFrame(() => document.getElementById(`stock-row-${id}`)?.scrollIntoView({ block: 'nearest' }));
  }, [filteredStockItems, activeStockItem]);

  const handleStockListKey = (e: React.KeyboardEvent, fromSearch = false) => {
    const keys: Record<string, number | 'first' | 'last'> = { ArrowDown: 1, ArrowUp: -1, PageDown: 5, PageUp: -5 };
    if (!fromSearch) Object.assign(keys, { Home: 'first', End: 'last' });
    if (!(e.key in keys)) return;
    e.preventDefault();
    selectStockByOffset(keys[e.key]);
  };

  // Quantities straight from the inventory ledger: counter shelf + central store = total sellable
  // (expired and quarantined batches are already excluded by the API).
  const stockView = useMemo(() => {
    const s = activeStockItem;
    if (!s) return null;
    const batches = [...(s.batches || [])].sort((a: any, b: any) => String(a.expiry_date).localeCompare(String(b.expiry_date)));
    const firstCounter = batches.find((b: any) => b.is_counter_stock && (b.available_quantity ?? 0) > 0);
    const batchTotal = batches.reduce((sum: number, b: any) => sum + (b.available_quantity ?? 0), 0);
    const withStock = batches.filter((b: any) => (b.available_quantity ?? 0) > 0);
    const sameGeneric = s.generic
      ? stockItems.filter((x) => x.id !== s.id && (x.generic || '').toLowerCase() === s.generic.toLowerCase())
      : [];
    return {
      counter: s.counter_stock ?? 0,
      central: s.central_stock ?? 0,
      total: s.in_stock ?? 0,
      batches,
      batchTotal,
      dispenseNextId: firstCounter?.id || null,
      nearestExpiry: withStock[0]?.expiry_date || null,
      sameGeneric,
    };
  }, [activeStockItem, stockItems]);

  const handleInspectReturnConfirm = async (disposition: 'restock' | 'quarantine') => {
    if (!activeReturn) return;
    try {
      const updated = await pharmacyOpdService.inspectReturn(activeReturn.id, retInspectChecks, disposition);
      setReturnsList((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      showNotice(`Return ${updated.return_number} marked Inspected (${disposition})`);
      loadKpis();
    } catch (err) {
      console.error(err);
      showNotice('Inspection update failed', 'error');
    }
  };

  const handleProcessRefundConfirm = async () => {
    if (!activeReturn) return;
    try {
      const updated = await pharmacyOpdService.processRefund(activeReturn.id);
      setReturnsList((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      showNotice(`Refund of ${formatINR(Number(updated.total_refund_amount))} successfully posted via ${updated.refund_route}`);
      loadKpis();
    } catch (err) {
      console.error(err);
      showNotice('Refund processing failed', 'error');
    }
  };

  const handleRejectReturnConfirm = async () => {
    if (!activeReturn) return;
    try {
      const updated = await pharmacyOpdService.rejectReturn(activeReturn.id, 'Inspection failed / Non-returnable item');
      setReturnsList((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      showNotice(`Return ${updated.return_number} rejected`);
      loadKpis();
    } catch (err) {
      console.error(err);
      showNotice('Failed to reject return', 'error');
    }
  };

  // Navigation Items
  const navItems = [
    { id: 'queue', label: 'Dispensing queue', count: kpis.pending_verification, dot: false },
    { id: 'otc', label: 'OTC sales', count: kpis.otc_sales_today, dot: false },
    { id: 'done', label: 'Completed today', count: completedList.length || 6, dot: false },
    { id: 'returns', label: 'Returns & refunds', count: kpis.pending_returns, dot: kpis.pending_returns > 0 },
    { id: 'stock', label: 'Stock lookup', count: null, dot: false },
  ];
  return {
    isEmbedded,
    activeSubTab,
    onSubTabChange,
    hideSidebar,
    hideHeader,
    initialQueuePill,
    triggerCallNext,
    openDrawerSignal,
    initialStockSearch,
    initialCreateOtc,
    searchParams,
    setSearchParams,
    currentTab,
    user,
    role,
    logout,
    navigate,
    isHospitalAdmin,
    displayName,
    initials,
    designation,
    setTab,
    kpis,
    setKpis,
    queue,
    setQueue,
    queueLoading,
    setQueueLoading,
    qSearch,
    setQSearch,
    expandedPatients,
    setExpandedPatients,
    queuePill,
    setQueuePill,
    v2,
    justGiven,
    rxChip,
    setRxChip,
    selectedOrderId,
    setSelectedOrderId,
    lastTriggerRef,
    otcSales,
    setOtcSales,
    otcLoading,
    setOtcLoading,
    activeSale,
    setActiveSale,
    otcSearch,
    setOtcSearch,
    selectedOtcId,
    setSelectedOtcId,
    completedList,
    setCompletedList,
    completedLoading,
    setCompletedLoading,
    compSearch,
    setCompSearch,
    selectedCompId,
    setSelectedCompId,
    returnsList,
    setReturnsList,
    returnsLoading,
    setReturnsLoading,
    returnPill,
    setReturnPill,
    returnSearch,
    setReturnSearch,
    selectedReturnId,
    setSelectedReturnId,
    newReturnOpen,
    setNewReturnOpen,
    newReturnSearch,
    setNewReturnSearch,
    stockItems,
    setStockItems,
    stockLoading,
    setStockLoading,
    stockPill,
    setStockPill,
    stockSearch,
    setStockSearch,
    selectedStockId,
    setSelectedStockId,
    stockNameTip,
    setStockNameTip,
    allergyModalOpen,
    setAllergyModalOpen,
    overrideReason,
    setOverrideReason,
    overrideRemarks,
    setOverrideRemarks,
    notification,
    setNotification,
    wizardStep,
    setWizardStep,
    idConfirmed,
    setIdConfirmed,
    interactionAck,
    setInteractionAck,
    cdRemarks,
    setCdRemarks,
    cdWitnessId,
    setCdWitnessId,
    cdWitnessPassword,
    setCdWitnessPassword,
    cdWitnesses,
    setCdWitnesses,
    cdRxSighted,
    setCdRxSighted,
    cdPhotoId,
    setCdPhotoId,
    tpaDirectory,
    setTpaDirectory,
    corpDirectory,
    setCorpDirectory,
    creditAccounts,
    setCreditAccounts,
    shiftSummary,
    setShiftSummary,
    shiftDrawerModalOpen,
    setShiftDrawerModalOpen,
    drawerCounter,
    setDrawerCounter,
    openCounts,
    setOpenCounts,
    closeCounts,
    setCloseCounts,
    drawerCard,
    setDrawerCard,
    drawerUpi,
    setDrawerUpi,
    drawerNote,
    setDrawerNote,
    paymentModeChoice,
    setPaymentModeChoice,
    tenderMethod,
    setTenderMethod,
    tenderAmount,
    setTenderAmount,
    tenderRef,
    setTenderRef,
    receptionRcpt,
    setReceptionRcpt,
    receptionPolicy,
    setReceptionPolicy,
    selectedTpaId,
    setSelectedTpaId,
    tpaPolicyNo,
    setTpaPolicyNo,
    tpaPreauthCode,
    setTpaPreauthCode,
    copaySettled,
    setCopaySettled,
    copayMethod,
    setCopayMethod,
    selectedCorpId,
    setSelectedCorpId,
    corpBadgeId,
    setCorpBadgeId,
    corpAuthLetter,
    setCorpAuthLetter,
    selectedCreditId,
    setSelectedCreditId,
    creditAuthName,
    setCreditAuthName,
    creditJustification,
    setCreditJustification,
    ipdAdmissionStatus,
    setIpdAdmissionStatus,
    payerVerified,
    setPayerVerified,
    receiptModalOpen,
    setReceiptModalOpen,
    completedReceiptData,
    setCompletedReceiptData,
    receiptOrder,
    setReceiptOrder,
    pickedLines,
    setPickedLines,
    labelsAffixed,
    setLabelsAffixed,
    counselLang,
    setCounselLang,
    counselChecks,
    setCounselChecks,
    prescriptionOutcome,
    setPrescriptionOutcome,
    showOutcomes,
    setShowOutcomes,
    selectionForRef,
    selectedDispenseItems,
    setSelectedDispenseItems,
    outsideReason,
    setOutsideReason,
    outsideNotes,
    setOutsideNotes,
    isCreatingOtcSale,
    setIsCreatingOtcSale,
    retInspectChecks,
    setRetInspectChecks,
    retDisposition,
    setRetDisposition,
    loadKpis,
    queueRequest,
    loadQueue,
    loadOtcSales,
    loadCompletedToday,
    loadReturns,
    loadStock,
    loadBillingMetadata,
    substituting,
    setSubstituting,
    activeOrder,
    billableItems,
    giveQty,
    setGiveQty,
    owedOf,
    qtyOf,
    setQty,
    billableTotal,
    showNotice,
    handleCallNext,
    handleOpenOrder,
    handleOutcomeChange,
    handleConfirmPurchasedOutside,
    handleToggleDispenseItem,
    handleStep1Verify,
    handleAllergyOverrideConfirm,
    handleStep2Continue,
    handleStep3SelectMode,
    handleStep3Continue,
    handleStep4Continue,
    handleStep5Continue,
    isCounselingComplete,
    handleStep6Continue,
    handleDispenseAndComplete,
    handlePutOnHold,
    handleResumeOrder,
    activeReturn,
    otcModeFilter,
    setOtcModeFilter,
    filteredOtcSales,
    activeOtcSale,
    compFilter,
    setCompFilter,
    filteredCompleted,
    activeCompleted,
    filteredStockItems,
    activeStockItem,
    selectStockByOffset,
    handleStockListKey,
    stockView,
    handleInspectReturnConfirm,
    handleProcessRefundConfirm,
    handleRejectReturnConfirm,
    navItems,
  };
}

export type OpdWorkspace = ReturnType<typeof useOpdWorkspace>;
