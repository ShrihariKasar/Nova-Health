// Pharmacy · IPD ward supply · state, loading and actions (split from IPDPharmacistWorkspace.tsx with no change in behaviour; docs/HEALTHRAY_GAP.md section 21, phase P0).
import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { X } from 'lucide-react';
import { useAuth } from '../../../../context/AuthContext';
import { useUiPrefs } from '../../../../styles/useUiPrefs';
import pharmacyIpdService, { IPDKPIMetrics, IPDWardRequest, IPDWardReturn, IPDLineItem, IPDAlternative, IPDSubstitutionAudit, IPDHandoverRecord } from '../../../../services/pharmacyIpdService';
import type { IPDPharmacistWorkspaceProps } from './ipdShared';

export function useIpdWorkspace(props: IPDPharmacistWorkspaceProps) {
  const {
  isEmbedded = false,
  activeSubTab,
  onSubTabChange,
  hideSidebar = false,
  hideHeader = false,
  triggerCallNext,
} = props;

  const navigate = useNavigate();
  // New look (docs/HEALTHRAY_GAP.md section 21, phase P4): only inside the pharmacist workspace
  const v2 = useUiPrefs().theme === 'v2' && isEmbedded;
  const { user, logout } = useAuth();

  const displayName = user?.firstName ? `${user.firstName} ${user.lastName || ''}`.trim() : user?.username || 'Pharmacist';
  const designation = user?.designation || (user?.employeeId ? `Clinical Pharmacist · ${user.employeeId}` : 'Clinical Pharmacist');
  const initials = displayName
    .split(' ')
    .filter(Boolean)
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase() || 'SN';

  // Navigation / Tabs
  const [internalActiveTab, setInternalActiveTab] = useState<'requests' | 'pending' | 'issued' | 'emergency' | 'returns'>('requests');
  const activeTab = activeSubTab || internalActiveTab;
  const setActiveTab = (t: 'requests' | 'pending' | 'issued' | 'emergency' | 'returns') => {
    setInternalActiveTab(t);
    if (onSubTabChange) onSubTabChange(t);
  };
  const [selectedWard, setSelectedWard] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');

  // Sub-Filters for Pending Issues & Returns
  const [pendingStatusFilter, setPendingStatusFilter] = useState<string>('All Pending');
  const [returnClassificationFilter, setReturnClassificationFilter] = useState<string>('All returns');

  // Data State
  const [kpis, setKpis] = useState<IPDKPIMetrics | null>(null);
  const [queue, setQueue] = useState<IPDWardRequest[]>([]);
  const [returnsList, setReturnsList] = useState<IPDWardReturn[]>([]);
  const [loading, setLoading] = useState(false);

  // Selected Items & Completed Order Retention
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);

  const [selectedReturnId, setSelectedReturnId] = useState<string | null>(null);
  // Motion: fade the right box when the selection changes (HMS bible 19.10)
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    document.querySelectorAll<HTMLElement>('[data-hms-detail]').forEach((el) => {
      if (typeof el.animate === 'function') el.animate([{ opacity: 0.55, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }], { duration: 160, easing: 'ease-out' });
    });
  }, [selectedOrderId, selectedReturnId]);
  const [completedOrder, setCompletedOrder] = useState<IPDWardRequest | null>(null);

  // Notifications
  const [notice, setNotice] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);
  const showNotice = (msg: string, type: 'success' | 'error' = 'success') => {
    setNotice({ msg, type });
    setTimeout(() => setNotice(null), 4000);
  };

  // Right Panel 5-Step Operational Wizard State (Requirement 2)
  const [wizardStep, setWizardStep] = useState(1);
  const [allergyOverrideOpen, setAllergyOverrideOpen] = useState(false);
  const [allergyOverrideText, setAllergyOverrideText] = useState('');
  const [orderReviewMar, setOrderReviewMar] = useState(false);
  const [orderReviewDup, setOrderReviewDup] = useState(false);
  const [cdRemarks, setCdRemarks] = useState('');
  const [itemDecisions, setItemDecisions] = useState<Record<string, 'partial' | 'hold' | ''>>({});
  const [pickedChecks, setPickedChecks] = useState<Record<string, boolean>>({});
  const [labelsAffixed, setLabelsAffixed] = useState(false);
  const [coldPackBox, setColdPackBox] = useState(false);
  const [cdRegisterBag, setCdRegisterBag] = useState(false);

  // Handover Tracking State (Requirement 4)
  const [receivingNurse, setReceivingNurse] = useState('');   // P6: the real receiving nurse is typed or picked, never a demo name
  const [collectionTimeInput, setCollectionTimeInput] = useState(
    new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
  );
  const pharmacistName = user?.employeeId ? `${displayName} · ${user.employeeId}` : displayName;
  const [handoverCounted, setHandoverCounted] = useState(false);
  const [handoverSigned, setHandoverSigned] = useState(false);
  const [handoverFridge, setHandoverFridge] = useState(false);
  const [cdReceiverSig, setCdReceiverSig] = useState(false);
  const [cdHandoverRemarks, setCdHandoverRemarks] = useState('');

  // Alternative Medicine Workflow State (Requirement 3)
  const [substitutionModalOpen, setSubstitutionModalOpen] = useState(false);
  const [substitutingItem, setSubstitutingItem] = useState<IPDLineItem | null>(null);
  const [selectedSubstitute, setSelectedSubstitute] = useState<IPDAlternative | null>(null);
  const [prescriberApprovalNotes, setPrescriberApprovalNotes] = useState('Formulary approved therapeutic substitute due to stockout');
  const [prescriberApprovedCheck, setPrescriberApprovedCheck] = useState(true);

  // Emergency Modal State
  const [emergencyModalOpen, setEmergencyModalOpen] = useState(false);
  const [emergencyReasonInput, setEmergencyReasonInput] = useState('');
  const [emergencyNurseInput, setEmergencyNurseInput] = useState('');
  const [emergencyCdRemarks, setEmergencyCdRemarks] = useState('Schedule X emergency dose verified');

  // Load KPIs
  const loadKpis = useCallback(async () => {
    try {
      const data = await pharmacyIpdService.getIPDKPIs();
      setKpis(data);
    } catch (err) {
      console.error('Failed to load IPD KPIs:', err);
    }
  }, []);

  // Load Queue
  const loadQueue = useCallback(async () => {
    setLoading(true);
    try {
      if (activeTab === 'returns') {
        const rets = await pharmacyIpdService.getWardReturns({
          ward: selectedWard,
          q: searchQuery,
          classification: returnClassificationFilter !== 'All returns' ? returnClassificationFilter : undefined,
        });
        setReturnsList(rets);
        setSelectedReturnId((prev) => prev || (rets.length > 0 ? rets[0].id : null));
      } else {
        const qData = await pharmacyIpdService.getIPDQueue({
          tab: activeTab,
          ward: selectedWard,
          q: searchQuery,
          pending_status: pendingStatusFilter !== 'All Pending' ? pendingStatusFilter : undefined,
        });
        setQueue(qData);
        setSelectedOrderId((prev) => prev || (qData.length > 0 ? qData[0].id : null));
      }
    } catch (err) {
      console.error('Failed to load queue:', err);
    } finally {
      setLoading(false);
    }
  }, [activeTab, selectedWard, searchQuery, pendingStatusFilter, returnClassificationFilter]);

  useEffect(() => {
    loadKpis();
    loadQueue();
    const interval = setInterval(() => {
      loadKpis();
      loadQueue();
    }, 15000);
    return () => clearInterval(interval);
  }, [loadKpis, loadQueue]);

  // Active Order Object - retains completedOrder in Step 5 until explicitly confirmed
  const activeOrder = useMemo(() => {
    if (completedOrder && (!selectedOrderId || selectedOrderId === completedOrder.id)) {
      return completedOrder;
    }
    return queue.find((o) => o.id === selectedOrderId) || queue[0] || null;
  }, [queue, selectedOrderId, completedOrder]);

  // Track previous active order ID to avoid resetting wizard state on 15s polling cycles
  const lastActiveOrderIdRef = useRef<string | null>(null);

  // Sync wizard step when active order changes
  useEffect(() => {
    if (!activeOrder) {
      lastActiveOrderIdRef.current = null;
      return;
    }

    const isDifferentOrder = lastActiveOrderIdRef.current !== activeOrder.id;

    if (isDifferentOrder) {
      // Switched to a new order: initialize wizard step and fresh checklist
      lastActiveOrderIdRef.current = activeOrder.id;
      setWizardStep(activeOrder.status === 'DISPENSED' ? 5 : activeOrder.step ? Math.min(5, Math.max(1, activeOrder.step)) : 1);
      setReceivingNurse(activeOrder.nurse_name || '');
      setCollectionTimeInput(new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }));
      setOrderReviewMar(false);
      setOrderReviewDup(false);
      setAllergyOverrideOpen(false);
      setAllergyOverrideText(activeOrder.allergy_override || '');
      setLabelsAffixed(false);
      setColdPackBox(false);
      setCdRegisterBag(false);
      setHandoverCounted(false);
      setHandoverSigned(false);
      setHandoverFridge(false);
      setCdReceiverSig(false);
      const picks: Record<string, boolean> = {};
      activeOrder.lines.forEach((l) => {
        picks[l.id] = l.is_picked || false;
      });
      setPickedChecks(picks);
    } else {
      // Same order refreshed via background polling interval (15s):
      // Retain the pharmacist's current in-progress wizardStep and checks!
      if (activeOrder.status === 'DISPENSED') {
        setWizardStep((curr) => (curr !== 5 ? 5 : curr));
      }
      // Preserve any local picks made by the pharmacist while pulling any new items
      setPickedChecks((prev) => {
        const merged = { ...prev };
        activeOrder.lines.forEach((l) => {
          if (merged[l.id] === undefined) {
            merged[l.id] = l.is_picked || false;
          }
        });
        return merged;
      });
    }
  }, [activeOrder]);

  // Active Return Object
  const activeReturn = useMemo(() => {
    return returnsList.find((r) => r.id === selectedReturnId) || returnsList[0] || null;
  }, [returnsList, selectedReturnId]);

  // Wards list
  const availableWards = useMemo(() => {
    // P6: 'All' and the wards that have requests (no fixed demo ward names)
    return ['All', ...new Set(queue.map((q) => q.ward).filter(Boolean))];
  }, [queue]);

  // Determine computed pending status for queue items (Requirement 6)
  const getOrderPendingStatus = useCallback((o: IPDWardRequest): string => {
    if (o.status === 'DISPENSED') return 'Issued';
    if (o.any_shortage) return 'Partially Issued';
    if (o.step === 1) return 'Reviewing';
    if (o.step === 2) return 'Allocated';
    if (o.step >= 3) return 'Awaiting Pickup';
    return 'Reviewing';
  }, []);

  // Filtered Queue by pending sub-status
  const displayedQueue = useMemo(() => {
    if (activeTab !== 'pending' || pendingStatusFilter === 'All Pending') {
      return queue;
    }
    return queue.filter((o) => getOrderPendingStatus(o) === pendingStatusFilter);
  }, [queue, activeTab, pendingStatusFilter, getOrderPendingStatus]);

  // Filtered Returns by Classification (Requirement 7)
  const displayedReturns = useMemo(() => {
    if (returnClassificationFilter === 'All returns') {
      return returnsList;
    }
    return returnsList.filter((r) => {
      const cls = r.classification || r.type || 'Unused';
      return cls.toLowerCase() === returnClassificationFilter.toLowerCase();
    });
  }, [returnsList, returnClassificationFilter]);

  // Handlers
  // Confirm Step 5 and Proceed to Next Patient
  const handleProceedToNextPatient = () => {
    const finishedId = completedOrder?.id || activeOrder?.id;
    setCompletedOrder(null);
    const remainingOpen = queue.filter(
      (o) => o.id !== finishedId && o.status !== 'DISPENSED' && !o.is_cancelled && !o.hold_reason
    );
    if (remainingOpen.length > 0) {
      const nextOrder = remainingOpen[0];
      setSelectedOrderId(nextOrder.id);
      showNotice(`Confirmed handover. Loaded next request: ${nextOrder.order_number} (${nextOrder.patient_name})`);
    } else {
      setSelectedOrderId(null);
      showNotice('Handover complete! All pending ward requests have been processed.', 'success');
    }
  };

  const handleCallNext = () => {
    setCompletedOrder(null);
    const openOrders = queue.filter((o) => o.status !== 'DISPENSED' && !o.is_cancelled && !o.hold_reason);
    if (openOrders.length > 0) {
      const next = openOrders[0];
      setSelectedOrderId(next.id);
      setActiveTab(next.priority === 'STAT' ? 'emergency' : 'requests');
      showNotice(`Called next request: ${next.order_number} (${next.patient_name})`);
    } else {
      showNotice('No pending ward requests waiting', 'error');
    }
  };

  // Listen for external triggerCallNext signal
  const lastTriggerRef = useRef<number | undefined>(triggerCallNext);
  useEffect(() => {
    if (triggerCallNext !== undefined && triggerCallNext !== lastTriggerRef.current) {
      lastTriggerRef.current = triggerCallNext;
      handleCallNext();
    }
  }, [triggerCallNext]);

  const handleQueryPrescriber = async () => {
    if (!activeOrder) return;
    const reason = prompt('Enter query notes for prescriber:', 'Allergy warning detected on regimen');
    if (!reason) return;
    try {
      await pharmacyIpdService.queryPrescriber(activeOrder.id, reason);
      showNotice(`Prescriber query sent for ${activeOrder.order_number}`);
      loadQueue();
      loadKpis();
    } catch (err: any) {
      showNotice(err.response?.data?.error || 'Failed to query prescriber', 'error');
    }
  };

  const handleCancelRequest = async () => {
    if (!activeOrder) return;
    const reason = prompt('Reason for request cancellation:', 'Patient discharged / order stopped on MAR');
    if (!reason) return;
    try {
      await pharmacyIpdService.cancelRequest(activeOrder.id, reason);
      showNotice(`Request ${activeOrder.order_number} cancelled`);
      loadQueue();
      loadKpis();
    } catch (err: any) {
      showNotice(err.response?.data?.error || 'Failed to cancel request', 'error');
    }
  };

  // Open Alternative Prescriber Approval Modal (Requirement 3)
  const handleOpenSubstitutionModal = (item: IPDLineItem, alt: IPDAlternative) => {
    setSubstitutingItem(item);
    setSelectedSubstitute(alt);
    setPrescriberApprovalNotes(`Hospital formulary equivalent substitution (${alt.name}) requested due to stockout`);
    setPrescriberApprovedCheck(true);
    setSubstitutionModalOpen(true);
  };

  // Execute Prescriber Approval & Record Substitution Audit (Requirement 3)
  const handleAuthorizeSubstitution = async () => {
    if (!activeOrder || !substitutingItem || !selectedSubstitute) return;
    const auditRecord: IPDSubstitutionAudit = {
      id: `SUB-${Date.now().toString().slice(-4)}`,
      original_code: substitutingItem.code,
      original_name: substitutingItem.name,
      substitute_code: selectedSubstitute.code,
      substitute_name: selectedSubstitute.name,
      prescriber_name: activeOrder.doctor_name || '',
      prescriber_approved: prescriberApprovedCheck,
      approval_notes: prescriberApprovalNotes,
      reason: selectedSubstitute.reason || 'Therapeutic alternative due to stock shortage',
      requested_at: new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
      approved_at: prescriberApprovedCheck ? new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : undefined,
      pharmacist: pharmacistName,
    };

    try {
      await pharmacyIpdService.requestPrescriberApproval(activeOrder.id, {
        item_id: substitutingItem.id,
        substitute_code: selectedSubstitute.code,
        substitute_name: selectedSubstitute.name,
        prescriber_name: activeOrder.doctor_name || '',
        reason: selectedSubstitute.reason,
        approval_notes: prescriberApprovalNotes,
        prescriber_approved: prescriberApprovedCheck,
      });

      // Update local state directly for immediate reactivity
      substitutingItem.name = `${selectedSubstitute.name} (Substituted)`;
      substitutingItem.code = selectedSubstitute.code;
      substitutingItem.available_stock = selectedSubstitute.stock;
      substitutingItem.substitution_audit = auditRecord;
      if (!activeOrder.substitution_history) {
        activeOrder.substitution_history = [];
      }
      activeOrder.substitution_history.push(auditRecord);

      setSubstitutionModalOpen(false);
      showNotice(`Substitution authorized: ${selectedSubstitute.name} approved by ${activeOrder.doctor_name}`);
      loadQueue();
    } catch (err: any) {
      showNotice(err.response?.data?.error || 'Failed to record substitution', 'error');
    }
  };

  // Execute Handover and Issue (Requirement 2 & 4)
  const handleExecuteIssue = async () => {
    if (!activeOrder) return;
    try {
      const handoverRecord: IPDHandoverRecord = {
        handed_over_by: pharmacistName,
        collected_by: receivingNurse,
        collection_time: collectionTimeInput,
        items_count: activeOrder.lines.length,
        cd_verified: activeOrder.has_cd,
        cold_chain_verified: activeOrder.has_cold_chain,
        notes: cdHandoverRemarks || 'Ward handover complete and verified against MAR.',
      };

      await pharmacyIpdService.issueToWard(activeOrder.id, {
        received_by: receivingNurse,
        collected_by: receivingNurse,
        collection_time: collectionTimeInput,
        handed_over_by: pharmacistName,
        cd_remarks: cdRemarks || cdHandoverRemarks,
      });

      // Retain finished order in Step 5 so pharmacist can review the full summary
      const updatedHandoverHistory = [...(activeOrder.handover_history || []), handoverRecord];
      const finished: IPDWardRequest = {
        ...activeOrder,
        status: 'DISPENSED',
        step: 5,
        handover_history: updatedHandoverHistory,
        tracking: {
          ...activeOrder.tracking,
          collected_by_nurse: receivingNurse,
          collection_time: collectionTimeInput,
          handed_over_by_pharmacist: pharmacistName,
          issued_at: new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
        },
        lines: activeOrder.lines.map((l) => ({
          ...l,
          mar_status: 'Ready To Administer',
        })),
      };

      setCompletedOrder(finished);
      setWizardStep(5); // Complete
      showNotice(`Order ${finished.order_number} handed over to Nurse ${receivingNurse} (${finished.ward} ${finished.bed})`);
      loadQueue();
      loadKpis();
    } catch (err: any) {
      showNotice(err.response?.data?.error || 'Failed to issue order', 'error');
    }
  };

  // Emergency Release
  const handleExecuteEmergency = async () => {
    if (!activeOrder) return;
    if (emergencyReasonInput.trim().length < 10) {
      showNotice('Please enter an emergency justification (min 10 characters)', 'error');
      return;
    }
    if (!emergencyNurseInput.trim()) {
      showNotice('Enter the name of the nurse receiving the medicines', 'error');
      return;
    }
    try {
      await pharmacyIpdService.emergencyRelease(activeOrder.id, {
        reason: emergencyReasonInput.trim(),
        received_by: emergencyNurseInput,
        cd_remarks: emergencyCdRemarks,
      });
      const finished: IPDWardRequest = {
        ...activeOrder,
        status: 'DISPENSED',
        step: 5,
        is_emergency: true,
        emergency_reason: emergencyReasonInput.trim(),
        tracking: {
          ...activeOrder.tracking,
          collected_by_nurse: emergencyNurseInput,
          collection_time: new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
          handed_over_by_pharmacist: pharmacistName,
          issued_at: new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
        },
        lines: activeOrder.lines.map((l) => ({
          ...l,
          mar_status: 'Ready To Administer',
        })),
      };

      setCompletedOrder(finished);
      setEmergencyModalOpen(false);
      setWizardStep(5); // Complete
      showNotice(`Emergency STAT release executed for ${finished.order_number}`);
      loadQueue();
      loadKpis();
    } catch (err: any) {
      showNotice(err.response?.data?.error || 'Emergency release failed', 'error');
    }
  };

  // Process Ward Returns with Classification (Requirement 7)
  const handleProcessReturn = async (action: 'receive' | 'inspect' | 'complete', disp = 'restock') => {
    if (!activeReturn) return;
    try {
      await pharmacyIpdService.processWardReturn(activeReturn.id, {
        action,
        disposition: disp,
        classification: activeReturn.classification || activeReturn.type || 'Unused',
      });
      showNotice(`Return ${activeReturn.return_number || activeReturn.id} processed as ${disp.toUpperCase()}`);
      loadQueue();
      loadKpis();
    } catch (err: any) {
      showNotice(err.response?.data?.error || 'Failed to process return', 'error');
    }
  };
  return {
    v2,
    isEmbedded,
    activeSubTab,
    onSubTabChange,
    hideSidebar,
    hideHeader,
    triggerCallNext,
    navigate,
    user,
    logout,
    displayName,
    designation,
    initials,
    internalActiveTab,
    setInternalActiveTab,
    activeTab,
    setActiveTab,
    selectedWard,
    setSelectedWard,
    searchQuery,
    setSearchQuery,
    pendingStatusFilter,
    setPendingStatusFilter,
    returnClassificationFilter,
    setReturnClassificationFilter,
    kpis,
    setKpis,
    queue,
    setQueue,
    returnsList,
    setReturnsList,
    loading,
    setLoading,
    selectedOrderId,
    setSelectedOrderId,
    selectedReturnId,
    setSelectedReturnId,
    completedOrder,
    setCompletedOrder,
    notice,
    setNotice,
    showNotice,
    wizardStep,
    setWizardStep,
    allergyOverrideOpen,
    setAllergyOverrideOpen,
    allergyOverrideText,
    setAllergyOverrideText,
    orderReviewMar,
    setOrderReviewMar,
    orderReviewDup,
    setOrderReviewDup,
    cdRemarks,
    setCdRemarks,
    itemDecisions,
    setItemDecisions,
    pickedChecks,
    setPickedChecks,
    labelsAffixed,
    setLabelsAffixed,
    coldPackBox,
    setColdPackBox,
    cdRegisterBag,
    setCdRegisterBag,
    receivingNurse,
    setReceivingNurse,
    collectionTimeInput,
    setCollectionTimeInput,
    pharmacistName,
    handoverCounted,
    setHandoverCounted,
    handoverSigned,
    setHandoverSigned,
    handoverFridge,
    setHandoverFridge,
    cdReceiverSig,
    setCdReceiverSig,
    cdHandoverRemarks,
    setCdHandoverRemarks,
    substitutionModalOpen,
    setSubstitutionModalOpen,
    substitutingItem,
    setSubstitutingItem,
    selectedSubstitute,
    setSelectedSubstitute,
    prescriberApprovalNotes,
    setPrescriberApprovalNotes,
    prescriberApprovedCheck,
    setPrescriberApprovedCheck,
    emergencyModalOpen,
    setEmergencyModalOpen,
    emergencyReasonInput,
    setEmergencyReasonInput,
    emergencyNurseInput,
    setEmergencyNurseInput,
    emergencyCdRemarks,
    setEmergencyCdRemarks,
    loadKpis,
    loadQueue,
    activeOrder,
    lastActiveOrderIdRef,
    activeReturn,
    availableWards,
    getOrderPendingStatus,
    displayedQueue,
    displayedReturns,
    handleProceedToNextPatient,
    handleCallNext,
    lastTriggerRef,
    handleQueryPrescriber,
    handleCancelRequest,
    handleOpenSubstitutionModal,
    handleAuthorizeSubstitution,
    handleExecuteIssue,
    handleExecuteEmergency,
    handleProcessReturn,
  };
}

export type IpdWorkspace = ReturnType<typeof useIpdWorkspace>;
