// Pharmacy · controlled-drug register · state, loading and actions (split from ControlledDrugRegisterWorkspace.tsx with no change in behaviour; docs/HEALTHRAY_GAP.md section 21, phase P0).
import { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { X } from 'lucide-react';
import pharmacyControlledDrugService, { ControlledDrugVaultItem, ControlledDrugRegisterEntry, ControlledDrugSummaryMetrics, InspectionReportData } from '../../../../services/pharmacyControlledDrugService';
import { useUiPrefs } from '../../../../styles/useUiPrefs';
import type { ControlledDrugRegisterWorkspaceProps } from './cdShared';

export function useCdRegister(props: ControlledDrugRegisterWorkspaceProps) {
  const {
  isEmbedded = false,
  hideSidebar = false,
  hideHeader = false,
} = props;

  const navigate = useNavigate();
  // New look (docs/HEALTHRAY_GAP.md section 21, phase P6): only inside the new-look pharmacist workspace
  const v2 = useUiPrefs().theme === 'v2' && isEmbedded;
  const [cdView, setCdView] = useState<'register' | 'vault'>('register');
  const [selectedVaultId, setSelectedVaultId] = useState<string | null>(null);
  const [cdNotice, setCdNotice] = useState<string | null>(null);

  // Data States
  const [vaultItems, setVaultItems] = useState<ControlledDrugVaultItem[]>([]);
  const [entries, setEntries] = useState<ControlledDrugRegisterEntry[]>([]);
  const [metrics, setMetrics] = useState<ControlledDrugSummaryMetrics | null>(null);
  const [loading, setLoading] = useState(false);

  // Filters
  const [activePill, setActivePill] = useState<'all' | 'X' | 'H1' | 'disc'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Selected item for drawer
  const [selectedEntry, setSelectedEntry] = useState<ControlledDrugRegisterEntry | null>(null);

  // Reconcile Modal State
  const [isReconcileOpen, setIsReconcileOpen] = useState(false);
  const [reconcileBatchId, setReconcileBatchId] = useState('');
  const [physicalCount, setPhysicalCount] = useState<number>(0);
  const [reconcileReason, setReconcileReason] = useState('Daily morning vault audit');
  const [reconcileDiscrepancyNotes, setReconcileDiscrepancyNotes] = useState('');
  const [reconcileWitnessId, setReconcileWitnessId] = useState('');
  const [reconcileWitnessPin, setReconcileWitnessPin] = useState('');
  const [reconcileWitnessVerified, setReconcileWitnessVerified] = useState(false);
  const [reconcileError, setReconcileError] = useState<string | null>(null);
  const [eligibleWitnesses, setEligibleWitnesses] = useState<any[]>([]);

  // Export Modal State
  const [isExportOpen, setIsExportOpen] = useState(false);
  const [inspectionData, setInspectionData] = useState<InspectionReportData | null>(null);
  const [exportLoading, setExportLoading] = useState(false);

  // Fetch all initial data
  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const [vData, regData, mData, wData] = await Promise.all([
        pharmacyControlledDrugService.getVaultInventory(),
        pharmacyControlledDrugService.getRegisterEntries({
          pill: activePill,
          q: searchQuery,
        }),
        pharmacyControlledDrugService.getSummaryMetrics(),
        pharmacyControlledDrugService.getEligibleWitnesses(),
      ]);

      setVaultItems(vData);
      setEntries(regData);
      setMetrics(mData);
      setEligibleWitnesses(wData);
      if (wData.length > 0 && !reconcileWitnessId) {
        setReconcileWitnessId(wData[0].id);
      }
      if (regData.length > 0 && !selectedEntry) {
        setSelectedEntry(regData[0]);
      }
    } catch (err) {
      console.error('Failed to load controlled drug data', err);
    } finally {
      setLoading(false);
    }
  }, [activePill, searchQuery]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Handle Export Click
  const handleOpenExport = async () => {
    setIsExportOpen(true);
    setExportLoading(true);
    try {
      const rep = await pharmacyControlledDrugService.exportReport();
      setInspectionData(rep);
    } catch (err) {
      console.error('Failed to fetch inspection report', err);
    } finally {
      setExportLoading(false);
    }
  };

  // Handle Verify Witness for Reconcile
  const handleVerifyReconcileWitness = async () => {
    if (!reconcileWitnessId || !reconcileWitnessPin) {
      setReconcileError('Please select a witness and enter their PIN (e.g. 4412).');
      return;
    }
    try {
      const res = await pharmacyControlledDrugService.verifyWitness(
        reconcileWitnessId,
        reconcileWitnessPin
      );
      if (res.valid) {
        setReconcileWitnessVerified(true);
        setReconcileError(null);
      } else {
        setReconcileError(res.error || 'Witness verification failed.');
      }
    } catch (err: any) {
      setReconcileError(err.response?.data?.error || 'Invalid witness credentials.');
    }
  };

  // Submit Reconciliation
  const handleSubmitReconciliation = async () => {
    if (!reconcileBatchId) {
      setReconcileError('Please select a vault batch.');
      return;
    }
    if (!reconcileWitnessVerified) {
      setReconcileError('Secondary witness countersignature is mandatory.');
      return;
    }

    try {
      await pharmacyControlledDrugService.reconcileVault({
        batch_id: reconcileBatchId,
        physical_count: Number(physicalCount),
        reason: reconcileReason,
        discrepancy_reason: reconcileDiscrepancyNotes,
        witness_id: reconcileWitnessId,
      });

      setIsReconcileOpen(false);
      setReconcileWitnessVerified(false);
      setReconcileWitnessPin('');
      fetchData();
    } catch (err: any) {
      setReconcileError(err.response?.data?.error || 'Reconciliation submission failed.');
    }
  };

  // Selected batch for reconciliation
  const activeReconcileBatch = useMemo(() => {
    for (const v of vaultItems) {
      const b = v.batches.find((b) => b.id === reconcileBatchId);
      if (b) return { batch: b, medicine: v };
    }
    return null;
  }, [vaultItems, reconcileBatchId]);

  // Opens the shelf count on a batch (default: the first vault batch, as the old buttons did) with its register balance
  const openReconcile = (batchId?: string) => {
    const all = vaultItems.flatMap((v) => v.batches);
    const b = all.find((x) => x.id === batchId) || all[0];
    if (b) {
      setReconcileBatchId(b.id);
      setPhysicalCount(b.available_quantity);
    }
    setReconcileError(null);
    setIsReconcileOpen(true);
  };

  const variance = activeReconcileBatch
    ? physicalCount - activeReconcileBatch.batch.available_quantity
    : 0;
  return {
    v2,
    cdView,
    setCdView,
    selectedVaultId,
    setSelectedVaultId,
    openReconcile,
    cdNotice,
    setCdNotice,
    isEmbedded,
    hideSidebar,
    hideHeader,
    navigate,
    vaultItems,
    setVaultItems,
    entries,
    setEntries,
    metrics,
    setMetrics,
    loading,
    setLoading,
    activePill,
    setActivePill,
    searchQuery,
    setSearchQuery,
    selectedEntry,
    setSelectedEntry,
    isReconcileOpen,
    setIsReconcileOpen,
    reconcileBatchId,
    setReconcileBatchId,
    physicalCount,
    setPhysicalCount,
    reconcileReason,
    setReconcileReason,
    reconcileDiscrepancyNotes,
    setReconcileDiscrepancyNotes,
    reconcileWitnessId,
    setReconcileWitnessId,
    reconcileWitnessPin,
    setReconcileWitnessPin,
    reconcileWitnessVerified,
    setReconcileWitnessVerified,
    reconcileError,
    setReconcileError,
    eligibleWitnesses,
    setEligibleWitnesses,
    isExportOpen,
    setIsExportOpen,
    inspectionData,
    setInspectionData,
    exportLoading,
    setExportLoading,
    fetchData,
    handleOpenExport,
    handleVerifyReconcileWitness,
    handleSubmitReconciliation,
    activeReconcileBatch,
    variance,
  };
}

export type CdRegister = ReturnType<typeof useCdRegister>;
