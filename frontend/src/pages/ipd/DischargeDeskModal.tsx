import React, { useState, useEffect } from 'react';
import {
  X,
  FileCheck2,
  ShieldCheck,
  AlertOctagon,
  Sparkles,
  Archive,
  Printer,
  CheckCircle2,
  Clock,
  AlertTriangle,
  UserCheck,
  Key,
  BadgeAlert,
  ArrowRight,
  Stethoscope,
  Pill,
  TestTube2,
  Scan,
  HeartHandshake,
  DollarSign,
  Plus,
  Trash2,
  Hash,
  Send,
  Building,
  Lock,
} from 'lucide-react';
import {
  InpatientAdmissionRecord,
  DischargeGateClearanceRecord,
  DischargeSummaryRecord,
  NonStandardDischargeRecord,
  TerminalBedCleaningTicketRecord,
  MedicalRecordsDossierRecord,
  ipdService,
} from '../../services/ipdService';
import { brandName } from '../../components/onboarding/useHospitalBrand';

interface DischargeDeskModalProps {
  isOpen: boolean;
  onClose: () => void;
  admission: InpatientAdmissionRecord | null;
  onUpdated?: () => void;
}

export const DischargeDeskModal: React.FC<DischargeDeskModalProps> = ({
  isOpen,
  onClose,
  admission,
  onUpdated,
}) => {
  const [activeTab, setActiveTab] = useState<'CLEARANCE' | 'SUMMARY' | 'GATE_PASS' | 'NON_STANDARD' | 'CLEANING' | 'MRD'>('CLEARANCE');
  const [loading, setLoading] = useState<boolean>(false);
  const [actionLoading, setActionLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [successMsg, setSuccessMsg] = useState<string>('');

  // Domain State
  const [clearance, setClearance] = useState<DischargeGateClearanceRecord | null>(null);
  const [summary, setSummary] = useState<DischargeSummaryRecord | null>(null);
  const [nonStandard, setNonStandard] = useState<NonStandardDischargeRecord | null>(null);
  const [cleaningTickets, setCleaningTickets] = useState<TerminalBedCleaningTicketRecord[]>([]);
  const [mrdDossier, setMrdDossier] = useState<MedicalRecordsDossierRecord | null>(null);

  // Gate 2 Nursing Checklist: the nurse ticks each item (never pre-ticked). Pharmacy, Lab and Radiology clearances are
  // checked by the server against real records (unissued orders, waiting returns, unreported tests).
  const [cannulaRemoved, setCannulaRemoved] = useState<boolean>(false);
  const [linenCollected, setLinenCollected] = useState<boolean>(false);
  const [summaryHandedOver, setSummaryHandedOver] = useState<boolean>(false);
  const [vitalsStable, setVitalsStable] = useState<boolean>(false);

  // Physical Exit Form State
  const [guardName, setGuardName] = useState<string>('');
  const [guardStaffId, setGuardStaffId] = useState<string>('');   // checked against the HR staff register
  const [exitGate, setExitGate] = useState<string>('');

  // Summary Editor Form State
  const [finalDiagnosis, setFinalDiagnosis] = useState<string>('');
  const [hospitalCourse, setHospitalCourse] = useState<string>('');
  const [proceduresSummary, setProceduresSummary] = useState<string>('');
  const [investigationsSummary, setInvestigationsSummary] = useState<string>('');
  const [dischargeCondition, setDischargeCondition] = useState<string>('STABLE');
  const [dischargeMedications, setDischargeMedications] = useState<Array<{
    medicineName: string;
    dosage: string;
    frequency: string;
    duration: string;
    instructions: string;
  }>>([]);
  const [dietaryAdvice, setDietaryAdvice] = useState<string>('');
  const [activityRestrictions, setActivityRestrictions] = useState<string>('');
  const [emergencyRedFlags, setEmergencyRedFlags] = useState<string>('');
  const [followUpDate, setFollowUpDate] = useState<string>('');
  const [followUpInstructions, setFollowUpInstructions] = useState<string>('');

  // Medication row builder
  const [newMedName, setNewMedName] = useState<string>('');
  const [newMedDose, setNewMedDose] = useState<string>('');
  const [newMedFreq, setNewMedFreq] = useState<string>('');
  const [newMedDuration, setNewMedDuration] = useState<string>('');
  const [newMedNotes, setNewMedNotes] = useState<string>('');

  // Non-Standard Discharge Form State
  const [nonStandardType, setNonStandardType] = useState<'LAMA' | 'DAMA' | 'ABSCONDED' | 'EXPIRED' | 'TRANSFERRED_OUT'>('LAMA');
  const [lamaReason, setLamaReason] = useState<string>('');
  const [lamaAttendantName, setLamaAttendantName] = useState<string>('');
  const [lamaAttendantPhone, setLamaAttendantPhone] = useState<string>('');
  const [lamaAttendantRel, setLamaAttendantRel] = useState<string>('');
  const [lamaRisksExplained, setLamaRisksExplained] = useState<boolean>(false);

  // Absconded Form State
  const [abscondedLocation, setAbscondedLocation] = useState<string>('');
  const [abscondedSecurityInformed, setAbscondedSecurityInformed] = useState<boolean>(false);
  const [abscondedPoliceDd, setAbscondedPoliceDd] = useState<string>('');
  const [abscondedBelongings, setAbscondedBelongings] = useState<string>('');

  // Expired / Death Form State
  const [deathImmediateCause, setDeathImmediateCause] = useState<string>('');
  const [deathAntecedentCause, setDeathAntecedentCause] = useState<string>('');
  const [deathUnderlyingCause, setDeathUnderlyingCause] = useState<string>('');
  const [deathPronouncedBy, setDeathPronouncedBy] = useState<string>('');
  const [deathMccdIssued, setDeathMccdIssued] = useState<boolean>(false);
  const [deathMccdNumber, setDeathMccdNumber] = useState<string>('');
  const [deathBodyHandover, setDeathBodyHandover] = useState<string>('');
  const [deathMortuaryColdRoom, setDeathMortuaryColdRoom] = useState<string>('');

  // Transfer Form State
  const [transferHospital, setTransferHospital] = useState<string>('');
  const [transferDoctor, setTransferDoctor] = useState<string>('');
  const [transferAmbulanceTier, setTransferAmbulanceTier] = useState<string>('MOBILE_ICU_VENTILATOR');
  const [transferParamedic, setTransferParamedic] = useState<string>('');

  // Housekeeping Ticket Action State
  const [cleaningHousekeeper, setCleaningHousekeeper] = useState<string>('');
  const [mattressSanitized, setMattressSanitized] = useState<boolean>(false);
  const [linenReplaced, setLinenReplaced] = useState<boolean>(false);
  const [railsWiped, setRailsWiped] = useState<boolean>(false);
  const [bathroomCleaned, setBathroomCleaned] = useState<boolean>(false);
  const [uvCycleDone, setUvCycleDone] = useState<boolean>(false);

  // MRD Form State
  const [mrdPrimaryIcd, setMrdPrimaryIcd] = useState<string>('');
  const [mrdPrimaryIcdDesc, setMrdPrimaryIcdDesc] = useState<string>('');
  const [mrdDrg, setMrdDrg] = useState<string>('');
  const [mrdShelf, setMrdShelf] = useState<string>('');

  useEffect(() => {
    if (isOpen && admission) {
      loadAllDischargeData();
    }
  }, [isOpen, admission]);

  const loadAllDischargeData = async () => {
    if (!admission) return;
    setLoading(true);
    setErrorMsg('');
    try {
      // 1. Fetch Clearance Tracker
      try {
        const cl = await ipdService.getDischargeClearance(admission.id);
        setClearance(cl);
        setCannulaRemoved(cl.cannulaRemoved);
        setLinenCollected(cl.linenAndBadgesCollected);
        setSummaryHandedOver(cl.dischargeSummaryHandedOver);
        setVitalsStable(cl.dischargeVitalsStable);
      } catch {
        // If not initiated yet, cl is null
        setClearance(null);
      }

      // 2. Fetch Summary
      try {
        const sm = await ipdService.getDischargeSummary(admission.id);
        setSummary(sm);
        setFinalDiagnosis(sm.finalDiagnosis || admission.admittingDiagnosis || '');
        setHospitalCourse(sm.hospitalCourse || '');
        setProceduresSummary(sm.proceduresPerformedSummary || '');
        setInvestigationsSummary(sm.investigationFindingsSummary || '');
        setDischargeCondition(sm.dischargeCondition || 'STABLE');
        setDischargeMedications(sm.dischargeMedications || []);
        if (sm.dietaryAdvice) setDietaryAdvice(sm.dietaryAdvice);
        if (sm.activityRestrictions) setActivityRestrictions(sm.activityRestrictions);
        if (sm.emergencyRedFlags) setEmergencyRedFlags(sm.emergencyRedFlags);
        if (sm.followUpDate) setFollowUpDate(sm.followUpDate);
        if (sm.followUpInstructions) setFollowUpInstructions(sm.followUpInstructions);
      } catch {
        setFinalDiagnosis(admission.admittingDiagnosis || '');
      }

      // 3. Fetch Non-Standard Record
      const ns = await ipdService.getNonStandardDischarge(admission.id);
      setNonStandard(ns);

      // 4. Fetch Cleaning Tickets
      try {
        const tickets = await ipdService.getCleaningTickets({ wardId: admission.currentWardId || undefined });
        setCleaningTickets(tickets);
      } catch {
        // ignore
      }

      // 5. Fetch MRD Dossier
      try {
        const mrd = await ipdService.getAdmissionMrdDossier(admission.id);
        setMrdDossier(mrd);
        if (mrd.primaryIcd10Code) setMrdPrimaryIcd(mrd.primaryIcd10Code);
        if (mrd.primaryIcd10Description) setMrdPrimaryIcdDesc(mrd.primaryIcd10Description);
        if (mrd.drgClassification) setMrdDrg(mrd.drgClassification);
        if (mrd.physicalArchiveLocation) setMrdShelf(mrd.physicalArchiveLocation);
      } catch {
        // ignore
      }
    } catch (err: any) {
      setErrorMsg(err.response?.data?.error || err.message || 'Failed to load discharge records.');
    } finally {
      setLoading(false);
    }
  };

  const handleInitiateDischarge = async (type = 'STANDARD') => {
    if (!admission) return;
    setActionLoading(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await ipdService.initiateDischarge(admission.id, {
        dischargeType: type,
        initialNotes: `Discharge initiated for ${admission.patientName} (${admission.admissionNumber}).`,
      });
      setClearance(res);
      setSuccessMsg(`Multi-Gate Discharge Process initiated successfully (${type}).`);
      if (onUpdated) onUpdated();
    } catch (err: any) {
      setErrorMsg(err.response?.data?.error || err.message || 'Error initiating discharge.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleSaveDischargeSummary = async (signNow = false) => {
    if (!admission) return;
    setActionLoading(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const payload = {
        signNow,
        dischargeCondition,
        finalDiagnosis,
        hospitalCourse,
        proceduresSummary,
        investigationsSummary,
        dischargeMedications,
        dietaryAdvice,
        activityRestrictions,
        emergencyRedFlags,
        followUpDate: followUpDate || null,
        followUpInstructions,
        ...(signNow ? {} : { clinicalNotes: 'Draft clinical discharge summary updated.' }),
      };

      const updatedClearance = await ipdService.updateClinicalGate(admission.id, payload);
      setClearance(updatedClearance);

      const updatedSummary = await ipdService.getDischargeSummary(admission.id);
      setSummary(updatedSummary);

      setSuccessMsg(signNow ? 'Gate 1 Cleared: Discharge Summary digitally signed & locked.' : 'Discharge Summary draft saved.');
      if (onUpdated) onUpdated();
    } catch (err: any) {
      setErrorMsg(err.response?.data?.error || err.message || 'Failed to save discharge summary.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleClearDepartmentNoc = async (dept: 'PHARMACY' | 'LAB' | 'RADIOLOGY' | 'NURSING' | 'BLOOD_BANK', cleared = true) => {
    if (!admission) return;
    setActionLoading(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const checklist = dept === 'NURSING' ? {
        cannulaRemoved,
        linenAndBadgesCollected: linenCollected,
        dischargeSummaryHandedOver: summaryHandedOver,
        dischargeVitalsStable: vitalsStable,
      } : {};

      const res = await ipdService.updateDepartmentNoc(admission.id, {
        department: dept,
        cleared,
        checklist,
        notes: `${dept} clearance signed from the discharge desk.`,
      });
      setClearance(res);
      setSuccessMsg(`Gate 2: ${dept} NOC updated successfully.`);
      if (onUpdated) onUpdated();
    } catch (err: any) {
      setErrorMsg(err.response?.data?.error || err.message || `Failed to update ${dept} NOC.`);
    } finally {
      setActionLoading(false);
    }
  };

  const handleSettleFinancialGate = async (override = false) => {
    if (!admission) return;
    let overrideReason = '';
    if (override) {
      overrideReason = (window.prompt('Reason for skipping the clinical and department gates (Hospital Admin only):') || '').trim();
      if (overrideReason.length < 5) {
        setErrorMsg('A reason of at least 5 characters is needed to skip the gates.');
        return;
      }
    }
    setActionLoading(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await ipdService.updateFinancialGate(admission.id, {
        notes: 'Final settlement cleared via Cashier desk.',
        override,
        overrideReason,
      });
      setClearance(res);
      setSuccessMsg('Gate 3 Cleared: Inpatient account reconciled & financially cleared.');
      if (onUpdated) onUpdated();
    } catch (err: any) {
      setErrorMsg(err.response?.data?.error || err.message || 'Financial clearance failed.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleIssueGatePass = async () => {
    if (!admission) return;
    setActionLoading(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      await ipdService.issueGatePass(admission.id);
      const cl = await ipdService.getDischargeClearance(admission.id);
      setClearance(cl);
      setSuccessMsg(`Official Barcoded Gate Pass ${cl.gatePassNumber} issued! Authorized for physical exit.`);
      setActiveTab('GATE_PASS');
      if (onUpdated) onUpdated();
    } catch (err: any) {
      setErrorMsg(err.response?.data?.error || err.message || 'Failed to issue Gate Pass.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleConfirmPhysicalExit = async () => {
    if (!admission) return;
    if (guardName.trim().length < 3 || !guardStaffId.trim()) {
      setErrorMsg("Enter the security guard's full name and staff ID.");
      return;
    }
    setActionLoading(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await ipdService.confirmPhysicalExit(admission.id, {
        guardName: guardName.trim(),
        guardStaffId: guardStaffId.trim(),
        exitGate,
      });
      setSuccessMsg(`Physical exit verified at ${exitGate}! Bed ${admission.bedNumber} marked DIRTY_CLEANING. Cleaning ticket #${res.cleaning_ticket_number} created.`);
      await loadAllDischargeData();
      if (onUpdated) onUpdated();
    } catch (err: any) {
      setErrorMsg(err.response?.data?.error || err.message || 'Physical exit verification failed.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleRecordNonStandardDischarge = async () => {
    if (!admission) return;
    setActionLoading(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const payload: any = {
        dischargeType: nonStandardType,
        notes: `Non-standard discharge (${nonStandardType}) executed.`,
      };
      if (nonStandardType === 'LAMA' || nonStandardType === 'DAMA') {
        payload.lamaReason = lamaReason;
        payload.lamaAttendantName = lamaAttendantName.trim();
        payload.lamaAttendantPhone = lamaAttendantPhone;
        payload.lamaAttendantRelationship = lamaAttendantRel;
        payload.lamaClinicalRisksExplained = lamaRisksExplained;
      } else if (nonStandardType === 'ABSCONDED') {
        payload.abscondedLastSeenLocation = abscondedLocation;
        payload.abscondedSecurityInformed = abscondedSecurityInformed;
        payload.abscondedPoliceDdNumber = abscondedPoliceDd;
        payload.abscondedBelongingsInventory = abscondedBelongings;
      } else if (nonStandardType === 'EXPIRED') {
        payload.expiredImmediateCause = deathImmediateCause;
        payload.expiredAntecedentCause = deathAntecedentCause;
        payload.expiredUnderlyingCause = deathUnderlyingCause;
        payload.expiredPronouncedBy = deathPronouncedBy.trim();
        payload.expiredMccdIssued = deathMccdIssued;
        payload.expiredMccdNumber = deathMccdNumber;
        payload.expiredBodyHandedOverTo = deathBodyHandover;
        payload.expiredMortuaryColdRoomNumber = deathMortuaryColdRoom;
      } else if (nonStandardType === 'TRANSFERRED_OUT') {
        payload.transferReceivingHospital = transferHospital;
        payload.transferAcceptingDoctor = transferDoctor;
        payload.transferAmbulanceTier = transferAmbulanceTier;
        payload.transferParamedicHandover = transferParamedic;
      }

      const rec = await ipdService.createNonStandardDischarge(admission.id, payload);
      setNonStandard(rec);
      setSuccessMsg(`Non-Standard Discharge (${nonStandardType}) recorded and statutory records sealed.`);
      await loadAllDischargeData();
      if (onUpdated) onUpdated();
    } catch (err: any) {
      setErrorMsg(err.response?.data?.error || err.message || 'Failed to record non-standard discharge.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleProcessCleaningTicket = async (ticketId: string, action: 'START' | 'COMPLETE') => {
    setActionLoading(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      // the names the server's cleaning checklist uses (ipd/cleaning.py REQUIRED / OPTIONAL)
      const checklist = {
        mattressSanitized,
        linenChanged: linenReplaced,
        disinfected: railsWiped,
        bathroomSanitized: bathroomCleaned,
        uvCycle: uvCycleDone,
      };
      const res = await ipdService.processCleaningTicket(ticketId, {
        action,
        housekeeperName: cleaningHousekeeper,
        checklist,
        ...(cleaningHousekeeper.trim() ? { notes: `Cleaned by ${cleaningHousekeeper.trim()}.` } : {}),
      });
      setSuccessMsg(`Ticket ${res.ticketNumber}: Bed ${res.bedNumber} is now ${res.status === 'AWAITING_CHECK' ? 'cleaned, waiting for the Ward Manager to check' : res.status}!`);
      if (admission) {
        const tickets = await ipdService.getCleaningTickets({ wardId: admission.currentWardId || undefined });
        setCleaningTickets(tickets);
      }
      if (onUpdated) onUpdated();
    } catch (err: any) {
      setErrorMsg(err.response?.data?.error || err.message || 'Failed to update cleaning ticket.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleSealMrdDossier = async (sealNow = true) => {
    if (!admission) return;
    setActionLoading(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await ipdService.codeAndSealMrdDossier(admission.id, {
        primaryIcd10Code: mrdPrimaryIcd,
        primaryIcd10Description: mrdPrimaryIcdDesc,
        drgClassification: mrdDrg,
        physicalArchiveLocation: mrdShelf,
        sealNow,
        notes: sealNow ? 'Statutory digital integrity seal generated with SHA-256.' : 'MRD coding in progress.',
      });
      setMrdDossier(res);
      setSuccessMsg(sealNow ? `Dossier ${res.dossierNumber} officially SEALED & ARCHIVED with 10-year statutory lock!` : 'MRD coding saved.');
      if (onUpdated) onUpdated();
    } catch (err: any) {
      setErrorMsg(err.response?.data?.error || err.message || 'Failed to update MRD dossier.');
    } finally {
      setActionLoading(false);
    }
  };

  const addDischargeMedication = () => {
    if (!newMedName.trim()) return;
    setDischargeMedications([
      ...dischargeMedications,
      {
        medicineName: newMedName.trim(),
        dosage: newMedDose.trim(),
        frequency: newMedFreq,
        duration: newMedDuration,
        instructions: newMedNotes,
      },
    ]);
    setNewMedName('');
    setNewMedDose('');
  };

  const removeDischargeMedication = (index: number) => {
    setDischargeMedications(dischargeMedications.filter((_, i) => i !== index));
  };

  const handlePrint = () => {
    window.print();
  };

  if (!isOpen || !admission) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="relative w-full max-w-6xl max-h-[94vh] flex flex-col bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        {/* Modal Header */}
        <div className="flex items-center justify-between px-6 py-4 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white border-b border-indigo-800/40">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-indigo-500/20 text-indigo-400 border border-indigo-500/30">
              <FileCheck2 className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-xl font-bold tracking-tight text-white">Multi-Gate Discharge & MRD Archival Desk</h2>
                <span className="text-xs px-2.5 py-0.5 rounded-full font-mono font-medium bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                  {admission.admissionNumber}
                </span>
                <span className="text-xs px-2.5 py-0.5 rounded-full font-semibold uppercase tracking-wider bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                  {admission.status.replace(/_/g, ' ')}
                </span>
              </div>
              <p className="text-xs text-slate-300 mt-0.5">
                Patient: <span className="font-semibold text-white">{admission.patientName}</span> ({admission.uhid}) | Ward: {admission.wardName} - Bed {admission.bedNumber} | Consultant: {admission.doctor}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={handlePrint}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors"
              title="Print Current Document"
            >
              <Printer className="w-4 h-4" />
              <span>Print</span>
            </button>
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Status / Alert Banners */}
        {errorMsg && (
          <div className="px-6 py-2.5 bg-rose-500/10 border-b border-rose-500/20 text-rose-600 dark:text-rose-400 text-xs flex items-center justify-between">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 flex-shrink-0" />
              <span>{errorMsg}</span>
            </div>
            <button onClick={() => setErrorMsg('')} className="text-rose-400 hover:text-rose-600">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
        {successMsg && (
          <div className="px-6 py-2.5 bg-emerald-500/10 border-b border-emerald-500/20 text-emerald-600 dark:text-emerald-400 text-xs flex items-center justify-between">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
              <span>{successMsg}</span>
            </div>
            <button onClick={() => setSuccessMsg('')} className="text-emerald-400 hover:text-emerald-600">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Tab Navigation */}
        <div className="flex items-center gap-1 px-6 pt-3 bg-slate-50 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-800 overflow-x-auto text-xs font-medium">
          <button
            onClick={() => setActiveTab('CLEARANCE')}
            className={`flex items-center gap-2 px-4 py-2.5 border-b-2 transition-all whitespace-nowrap ${
              activeTab === 'CLEARANCE'
                ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400 font-semibold bg-white dark:bg-slate-800/80 rounded-t-lg'
                : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <ShieldCheck className="w-4 h-4" />
            <span>3-Gate Multi-NOC Orchestrator</span>
            {clearance?.isAllGatesCleared && (
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            )}
          </button>
          <button
            onClick={() => setActiveTab('SUMMARY')}
            className={`flex items-center gap-2 px-4 py-2.5 border-b-2 transition-all whitespace-nowrap ${
              activeTab === 'SUMMARY'
                ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400 font-semibold bg-white dark:bg-slate-800/80 rounded-t-lg'
                : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Stethoscope className="w-4 h-4" />
            <span>Clinical Discharge Summary</span>
            {summary?.isDigitallySigned && (
              <span className="text-[10px] px-1.5 py-0.2 rounded font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                SIGNED
              </span>
            )}
          </button>
          <button
            onClick={() => setActiveTab('GATE_PASS')}
            className={`flex items-center gap-2 px-4 py-2.5 border-b-2 transition-all whitespace-nowrap ${
              activeTab === 'GATE_PASS'
                ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400 font-semibold bg-white dark:bg-slate-800/80 rounded-t-lg'
                : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Key className="w-4 h-4" />
            <span>Security Gate Pass</span>
            {clearance?.gatePassIssued && (
              <span className="text-[10px] px-1.5 py-0.2 rounded font-mono font-bold bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300">
                GP ACTIVE
              </span>
            )}
          </button>
          <button
            onClick={() => setActiveTab('NON_STANDARD')}
            className={`flex items-center gap-2 px-4 py-2.5 border-b-2 transition-all whitespace-nowrap ${
              activeTab === 'NON_STANDARD'
                ? 'border-amber-600 text-amber-600 dark:text-amber-400 font-semibold bg-white dark:bg-slate-800/80 rounded-t-lg'
                : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <AlertOctagon className="w-4 h-4 text-amber-500" />
            <span>Non-Standard Discharges (LAMA / Death / Transfer)</span>
            {nonStandard && (
              <span className="text-[10px] px-1.5 py-0.2 rounded font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                {nonStandard.dischargeType}
              </span>
            )}
          </button>
          <button
            onClick={() => setActiveTab('CLEANING')}
            className={`flex items-center gap-2 px-4 py-2.5 border-b-2 transition-all whitespace-nowrap ${
              activeTab === 'CLEANING'
                ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400 font-semibold bg-white dark:bg-slate-800/80 rounded-t-lg'
                : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Sparkles className="w-4 h-4" />
            <span>Terminal Bed Sanitization</span>
          </button>
          <button
            onClick={() => setActiveTab('MRD')}
            className={`flex items-center gap-2 px-4 py-2.5 border-b-2 transition-all whitespace-nowrap ${
              activeTab === 'MRD'
                ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400 font-semibold bg-white dark:bg-slate-800/80 rounded-t-lg'
                : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Archive className="w-4 h-4" />
            <span>MRD Archival & ICD Coding</span>
          </button>
        </div>

        {/* Modal Body Container */}
        <div className="flex-1 overflow-y-auto p-6 bg-slate-100/50 dark:bg-slate-950/40">
          {/* TAB 1: 3-GATE MULTI-NOC ORCHESTRATOR */}
          {activeTab === 'CLEARANCE' && (
            <div className="space-y-6">
              {/* Initiation Bar if not yet initiated */}
              {!clearance && (
                <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col md:flex-row items-center justify-between gap-4">
                  <div>
                    <h3 className="text-base font-bold text-slate-900 dark:text-white">Discharge Clearance Not Initiated</h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      Initiating discharge locks the admission status to <span className="font-mono text-indigo-600 dark:text-indigo-400">DISCHARGE_INITIATED</span> and begins the 3-gate cross-department verification lifecycle.
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      onClick={() => handleInitiateDischarge('STANDARD')}
                      disabled={actionLoading}
                      className="px-5 py-2.5 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white shadow-md shadow-indigo-600/20 flex items-center gap-2 disabled:opacity-50"
                    >
                      <ArrowRight className="w-4 h-4" />
                      <span>Initiate Standard Discharge</span>
                    </button>
                  </div>
                </div>
              )}

              {/* 3-Gate Flow Cards */}
              {clearance && (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                  {/* GATE 1: CLINICAL CLEARANCE */}
                  <div className={`p-5 rounded-2xl border transition-all ${
                    clearance.clinicalCleared
                      ? 'bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-300 dark:border-emerald-800/60'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 shadow-sm'
                  }`}>
                    <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
                      <div className="flex items-center gap-2">
                        <div className={`p-2 rounded-xl ${clearance.clinicalCleared ? 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-400' : 'bg-slate-100 dark:bg-slate-800 text-slate-600'}`}>
                          <Stethoscope className="w-5 h-5" />
                        </div>
                        <div>
                          <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider">Gate 1</h4>
                          <h3 className="text-sm font-bold text-slate-900 dark:text-white">Clinical Clearance</h3>
                        </div>
                      </div>
                      <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                        clearance.clinicalCleared
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-300'
                          : 'bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-300'
                      }`}>
                        {clearance.clinicalCleared ? 'CLEARED' : 'PENDING'}
                      </span>
                    </div>

                    <div className="py-4 space-y-3 text-xs text-slate-600 dark:text-slate-400">
                      <div className="flex items-center justify-between">
                        <span>Consultant Sign-off:</span>
                        <span className="font-semibold text-slate-900 dark:text-white">{admission.doctor}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span>Discharge Summary:</span>
                        <span className={`font-semibold ${clearance.dischargeSummarySigned ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600'}`}>
                          {clearance.dischargeSummarySigned ? 'Digitally Signed' : 'Draft / Unsigned'}
                        </span>
                      </div>
                      {clearance.clinicalClearedAt && (
                        <div className="flex items-center justify-between text-[11px] text-slate-500">
                          <span>Cleared At:</span>
                          <span>{new Date(clearance.clinicalClearedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                        </div>
                      )}
                      <p className="p-2.5 rounded-lg bg-slate-100 dark:bg-slate-800/60 text-[11px] italic">
                        "{clearance.clinicalNotes || 'Doctor clearance notes will appear here.'}"
                      </p>
                    </div>

                    <div className="pt-2">
                      <button
                        onClick={() => setActiveTab('SUMMARY')}
                        className="w-full py-2 px-3 rounded-xl text-xs font-semibold bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/40 flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <FileCheck2 className="w-4 h-4" />
                        <span>Author / Sign Summary</span>
                      </button>
                    </div>
                  </div>

                  {/* GATE 2: DEPARTMENT NOCS */}
                  <div className={`p-5 rounded-2xl border transition-all ${
                    clearance.pharmacyCleared && clearance.labCleared && clearance.radiologyCleared && clearance.nursingCleared
                      ? 'bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-300 dark:border-emerald-800/60'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 shadow-sm'
                  }`}>
                    <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
                      <div className="flex items-center gap-2">
                        <div className={`p-2 rounded-xl ${
                          clearance.pharmacyCleared && clearance.labCleared && clearance.nursingCleared
                            ? 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-400'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600'
                        }`}>
                          <Building className="w-5 h-5" />
                        </div>
                        <div>
                          <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider">Gate 2</h4>
                          <h3 className="text-sm font-bold text-slate-900 dark:text-white">Department NOCs</h3>
                        </div>
                      </div>
                      <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                        clearance.pharmacyCleared && clearance.labCleared && clearance.radiologyCleared && clearance.nursingCleared
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-300'
                          : 'bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-300'
                      }`}>
                        {[clearance.pharmacyCleared, clearance.labCleared, clearance.radiologyCleared, clearance.nursingCleared].filter(Boolean).length} / 4 NOCs
                      </span>
                    </div>

                    <div className="py-3 space-y-2.5 text-xs">
                      {/* Pharmacy NOC */}
                      <div className="flex items-center justify-between p-2 rounded-lg bg-slate-50 dark:bg-slate-800/40">
                        <div className="flex items-center gap-2">
                          <Pill className="w-4 h-4 text-indigo-500" />
                          <span>Pharmacy NOC</span>
                        </div>
                        <button
                          onClick={() => handleClearDepartmentNoc('PHARMACY', !clearance.pharmacyCleared)}
                          disabled={actionLoading}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                            clearance.pharmacyCleared
                              ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/60 dark:text-emerald-300'
                              : 'bg-indigo-600 text-white hover:bg-indigo-700'
                          }`}
                        >
                          {clearance.pharmacyCleared ? 'Cleared ✓' : 'Approve NOC'}
                        </button>
                      </div>

                      {/* Lab NOC */}
                      <div className="flex items-center justify-between p-2 rounded-lg bg-slate-50 dark:bg-slate-800/40">
                        <div className="flex items-center gap-2">
                          <TestTube2 className="w-4 h-4 text-emerald-500" />
                          <span>Pathology Lab NOC</span>
                        </div>
                        <button
                          onClick={() => handleClearDepartmentNoc('LAB', !clearance.labCleared)}
                          disabled={actionLoading}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                            clearance.labCleared
                              ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/60 dark:text-emerald-300'
                              : 'bg-indigo-600 text-white hover:bg-indigo-700'
                          }`}
                        >
                          {clearance.labCleared ? 'Cleared ✓' : 'Approve NOC'}
                        </button>
                      </div>

                      {/* Radiology NOC */}
                      <div className="flex items-center justify-between p-2 rounded-lg bg-slate-50 dark:bg-slate-800/40">
                        <div className="flex items-center gap-2">
                          <Scan className="w-4 h-4 text-blue-500" />
                          <span>Radiology NOC</span>
                        </div>
                        <button
                          onClick={() => handleClearDepartmentNoc('RADIOLOGY', !clearance.radiologyCleared)}
                          disabled={actionLoading}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                            clearance.radiologyCleared
                              ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/60 dark:text-emerald-300'
                              : 'bg-indigo-600 text-white hover:bg-indigo-700'
                          }`}
                        >
                          {clearance.radiologyCleared ? 'Cleared ✓' : 'Approve NOC'}
                        </button>
                      </div>

                      {/* Nursing Station NOC */}
                      <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/40 space-y-2">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <HeartHandshake className="w-4 h-4 text-rose-500" />
                            <span className="font-semibold">Ward Nursing NOC</span>
                          </div>
                          <button
                            onClick={() => handleClearDepartmentNoc('NURSING', !clearance.nursingCleared)}
                            disabled={actionLoading}
                            className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                              clearance.nursingCleared
                                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/60 dark:text-emerald-300'
                                : 'bg-indigo-600 text-white hover:bg-indigo-700'
                            }`}
                          >
                            {clearance.nursingCleared ? 'Cleared ✓' : 'Sign Nursing NOC'}
                          </button>
                        </div>
                        {/* Checklist toggles */}
                        <div className="grid grid-cols-2 gap-1.5 text-[11px] text-slate-600 dark:text-slate-400 pt-1">
                          <label className="flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={cannulaRemoved}
                              onChange={(e) => setCannulaRemoved(e.target.checked)}
                              className="rounded text-indigo-600 focus:ring-indigo-500"
                            />
                            <span>Cannula Removed</span>
                          </label>
                          <label className="flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={linenCollected}
                              onChange={(e) => setLinenCollected(e.target.checked)}
                              className="rounded text-indigo-600 focus:ring-indigo-500"
                            />
                            <span>Badges Collected</span>
                          </label>
                          <label className="flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={vitalsStable}
                              onChange={(e) => setVitalsStable(e.target.checked)}
                              className="rounded text-indigo-600 focus:ring-indigo-500"
                            />
                            <span>Vitals Stable</span>
                          </label>
                          <label className="flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={summaryHandedOver}
                              onChange={(e) => setSummaryHandedOver(e.target.checked)}
                              className="rounded text-indigo-600 focus:ring-indigo-500"
                            />
                            <span>Summary Given</span>
                          </label>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* GATE 3: FINANCIAL GATE */}
                  <div className={`p-5 rounded-2xl border transition-all ${
                    clearance.billingCleared
                      ? 'bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-300 dark:border-emerald-800/60'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 shadow-sm'
                  }`}>
                    <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
                      <div className="flex items-center gap-2">
                        <div className={`p-2 rounded-xl ${clearance.billingCleared ? 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-400' : 'bg-slate-100 dark:bg-slate-800 text-slate-600'}`}>
                          <DollarSign className="w-5 h-5" />
                        </div>
                        <div>
                          <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider">Gate 3</h4>
                          <h3 className="text-sm font-bold text-slate-900 dark:text-white">Financial Clearance</h3>
                        </div>
                      </div>
                      <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                        clearance.billingCleared
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-300'
                          : 'bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-300'
                      }`}>
                        {clearance.billingCleared ? 'SETTLED' : 'PENDING'}
                      </span>
                    </div>

                    <div className="py-4 space-y-2.5 text-xs text-slate-600 dark:text-slate-400">
                      <div className="flex items-center justify-between">
                        <span>Reconciled Bill Total:</span>
                        <span className="font-semibold font-mono text-slate-900 dark:text-white">
                          ₹{parseFloat(clearance.finalBillAmount || '0').toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span>Deposit Applied:</span>
                        <span className="font-semibold font-mono text-emerald-600 dark:text-emerald-400">
                          - ₹{parseFloat(clearance.depositApplied || '0').toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span>TPA Cashless Cover:</span>
                        <span className="font-semibold font-mono text-blue-600 dark:text-blue-400">
                          - ₹{parseFloat(clearance.tpaSettled || '0').toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                        </span>
                      </div>
                      <div className="flex items-center justify-between pt-2 border-t border-slate-200 dark:border-slate-800 text-sm font-bold text-slate-900 dark:text-white">
                        <span>Net Paid by Patient:</span>
                        <span className="font-mono text-indigo-600 dark:text-indigo-400">
                          ₹{parseFloat(clearance.patientPaid || '0').toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                        </span>
                      </div>
                    </div>

                    <div className="pt-2 space-y-2">
                      <button
                        onClick={() => handleSettleFinancialGate(false)}
                        disabled={actionLoading || clearance.billingCleared}
                        className={`w-full py-2.5 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                          clearance.billingCleared
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 cursor-default'
                            : 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-md shadow-emerald-600/20'
                        }`}
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>{clearance.billingCleared ? 'Account Settled & Cleared ✓' : 'Settle & Mark Financially Cleared'}</span>
                      </button>

                      {!clearance.billingCleared && (!clearance.clinicalCleared || !clearance.pharmacyCleared || !clearance.labCleared || !clearance.nursingCleared) && (
                        <button
                          onClick={() => handleSettleFinancialGate(true)}
                          disabled={actionLoading}
                          className="w-full py-1.5 text-[11px] text-slate-500 hover:text-amber-600 flex items-center justify-center gap-1 underline"
                        >
                          <span>Supervisor Emergency Exemption Override</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Security Gate & Physical Exit Confirmation Banner */}
              {clearance && (
                <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col md:flex-row items-center justify-between gap-5">
                  <div className="flex items-center gap-4">
                    <div className={`p-3.5 rounded-2xl ${
                      clearance.physicalExitConfirmed
                        ? 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                        : clearance.gatePassIssued
                        ? 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 animate-pulse'
                        : 'bg-indigo-500/20 text-indigo-600 dark:text-indigo-400'
                    }`}>
                      <Key className="w-7 h-7" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-base font-bold text-slate-900 dark:text-white">Security Gate Pass & Physical Exit</h3>
                        {clearance.gatePassIssued && (
                          <span className="text-xs px-2.5 py-0.5 rounded-full font-mono font-bold bg-indigo-100 text-indigo-700 dark:bg-indigo-900/60 dark:text-indigo-300">
                            {clearance.gatePassNumber}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                        {clearance.physicalExitConfirmed
                          ? `Patient physically exited at ${clearance.physicalExitAt ? new Date(clearance.physicalExitAt).toLocaleString() : 'Hospital Gate'}. Bed vacated and cleaning ticket generated.`
                          : clearance.gatePassIssued
                          ? 'Gate pass active. Security officer confirms physical exit when patient crosses main exit.'
                          : 'Requires Gate 1 (Clinical), Gate 2 (NOCs), and Gate 3 (Financial) to issue official barcoded exit pass.'}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    {!clearance.gatePassIssued ? (
                      <button
                        onClick={handleIssueGatePass}
                        disabled={actionLoading || !clearance.isAllGatesCleared}
                        className="px-5 py-2.5 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white shadow-md shadow-indigo-600/20 flex items-center gap-2 disabled:opacity-50 transition-all"
                      >
                        <Key className="w-4 h-4" />
                        <span>Issue Official Gate Pass</span>
                      </button>
                    ) : !clearance.physicalExitConfirmed ? (
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => setActiveTab('GATE_PASS')}
                          className="px-4 py-2 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 transition-colors flex items-center gap-1.5"
                        >
                          <Printer className="w-4 h-4" />
                          <span>View / Print Pass</span>
                        </button>
                        <button
                          onClick={handleConfirmPhysicalExit}
                          disabled={actionLoading}
                          className="px-5 py-2.5 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white shadow-md shadow-emerald-600/20 flex items-center gap-2 transition-all"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          <span>Confirm Physical Exit</span>
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                          <CheckCircle2 className="w-4 h-4" />
                          <span>Exit Complete</span>
                        </span>
                        <button
                          onClick={() => setActiveTab('CLEANING')}
                          className="px-4 py-2 rounded-xl text-xs font-semibold bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 flex items-center gap-1.5"
                        >
                          <Sparkles className="w-4 h-4" />
                          <span>Cleaning Ticket</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: CLINICAL DISCHARGE SUMMARY AUTHORING & LETTERHEAD */}
          {activeTab === 'SUMMARY' && (
            <div className="space-y-6">
              {/* Top Controls */}
              <div className="flex items-center justify-between p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
                <div className="flex items-center gap-2">
                  <Stethoscope className="w-5 h-5 text-indigo-600" />
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">Inpatient Clinical Discharge Summary</h3>
                    <p className="text-xs text-slate-500">Official medical record required for legal discharge clearance.</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => handleSaveDischargeSummary(false)}
                    disabled={actionLoading}
                    className="px-4 py-2 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 transition-colors"
                  >
                    Save Draft
                  </button>
                  <button
                    onClick={() => handleSaveDischargeSummary(true)}
                    disabled={actionLoading}
                    className="px-5 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white shadow-md shadow-indigo-600/20 flex items-center gap-2"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Digitally Sign & Lock Summary</span>
                  </button>
                </div>
              </div>

              {/* Summary Authoring Form Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {/* Left Column: Diagnoses & Course */}
                <div className="space-y-4">
                  <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                      Final Clinical Diagnosis (ICD-10 aligned)
                    </label>
                    <textarea
                      rows={2}
                      value={finalDiagnosis}
                      onChange={(e) => setFinalDiagnosis(e.target.value)}
                      placeholder="e.g. Acute Community-Acquired Lobar Pneumonia with Mild Hypoxia (Resolved)"
                      className="w-full text-xs p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                      Hospital Course & Treatment Summary
                    </label>
                    <textarea
                      rows={4}
                      value={hospitalCourse}
                      onChange={(e) => setHospitalCourse(e.target.value)}
                      placeholder="Detail hospital stay: response to IV antibiotics, fever defervescence, weaning from oxygen, ambulation."
                      className="w-full text-xs p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                      Surgical & Interventional Procedures Performed
                    </label>
                    <textarea
                      rows={2}
                      value={proceduresSummary}
                      onChange={(e) => setProceduresSummary(e.target.value)}
                      placeholder="e.g. Bedside Pleural Tap (50ml clear aspirate) on Day 2 under USG guidance."
                      className="w-full text-xs p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                      Key Investigation Findings (Lab & Radiology)
                    </label>
                    <textarea
                      rows={2}
                      value={investigationsSummary}
                      onChange={(e) => setInvestigationsSummary(e.target.value)}
                      placeholder="e.g. Admission CXR: RLL consolidation. Discharge repeat CXR: Significant clearing. CBC: TLC normalized (7,200)."
                      className="w-full text-xs p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>

                {/* Right Column: Medications, Advice & Follow-up */}
                <div className="space-y-4">
                  {/* Discharge Medications Builder */}
                  <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                        Discharge Medications (Rx)
                      </label>
                      <span className="text-[11px] text-slate-400">{dischargeMedications.length} items prescribed</span>
                    </div>

                    {/* Table of Medications */}
                    <div className="max-h-48 overflow-y-auto space-y-1.5">
                      {dischargeMedications.map((med, idx) => (
                        <div key={idx} className="flex items-center justify-between p-2 rounded-lg bg-slate-50 dark:bg-slate-950 text-xs border border-slate-200 dark:border-slate-800">
                          <div>
                            <span className="font-semibold text-slate-900 dark:text-white">{med.medicineName}</span>
                            <span className="text-slate-400 ml-2">({med.dosage} · {med.frequency} · {med.duration})</span>
                            <p className="text-[11px] text-slate-500 italic">{med.instructions}</p>
                          </div>
                          <button
                            onClick={() => removeDischargeMedication(idx)}
                            className="p-1 text-slate-400 hover:text-rose-600 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>

                    {/* Quick Add Form */}
                    <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                      <input
                        type="text"
                        placeholder="Drug Name (e.g. Tab Augmentin 625mg)"
                        value={newMedName}
                        onChange={(e) => setNewMedName(e.target.value)}
                        className="text-xs p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 col-span-2"
                      />
                      <input
                        type="text"
                        placeholder="Dose (1 Tab)"
                        value={newMedDose}
                        onChange={(e) => setNewMedDose(e.target.value)}
                        className="text-xs p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                      />
                      <input
                        type="text"
                        placeholder="Frequency (1-0-1)"
                        value={newMedFreq}
                        onChange={(e) => setNewMedFreq(e.target.value)}
                        className="text-xs p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                      />
                      <input
                        type="text"
                        placeholder="Duration (5 Days)"
                        value={newMedDuration}
                        onChange={(e) => setNewMedDuration(e.target.value)}
                        className="text-xs p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                      />
                      <input
                        type="text"
                        placeholder="Instructions (After food)"
                        value={newMedNotes}
                        onChange={(e) => setNewMedNotes(e.target.value)}
                        className="text-xs p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                      />
                      <button
                        onClick={addDischargeMedication}
                        className="col-span-2 py-2 rounded-lg text-xs font-semibold bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 flex items-center justify-center gap-1.5"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add Prescription Item</span>
                      </button>
                    </div>
                  </div>

                  {/* Dietary & Emergency Advice */}
                  <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                      Emergency Warning Signs
                    </label>
                    <textarea
                      rows={2}
                      value={emergencyRedFlags}
                      onChange={(e) => setEmergencyRedFlags(e.target.value)}
                      className="w-full text-xs p-2.5 rounded-lg border border-rose-200 dark:border-rose-900/40 bg-rose-50/40 dark:bg-rose-950/20 text-rose-800 dark:text-rose-300"
                    />
                  </div>

                  {/* Follow-up Details */}
                  <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                          Follow-up Date
                        </label>
                        <input
                          type="date"
                          value={followUpDate}
                          onChange={(e) => setFollowUpDate(e.target.value)}
                          className="w-full text-xs p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                          Discharge Condition
                        </label>
                        <select
                          value={dischargeCondition}
                          onChange={(e) => setDischargeCondition(e.target.value)}
                          className="w-full text-xs p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                        >
                          <option value="STABLE">Stable / Improved</option>
                          <option value="CURED">Cured</option>
                          <option value="CRITICAL">Critical / Guarded</option>
                          <option value="DECEASED">Deceased</option>
                        </select>
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                        OPD Review Instructions
                      </label>
                      <input
                        type="text"
                        value={followUpInstructions}
                        onChange={(e) => setFollowUpInstructions(e.target.value)}
                        className="w-full text-xs p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: OFFICIAL SECURITY GATE PASS */}
          {activeTab === 'GATE_PASS' && (
            <div className="space-y-6">
              {clearance?.gatePassIssued ? (
                <div className="max-w-2xl mx-auto p-8 rounded-2xl bg-white dark:bg-slate-900 border-2 border-slate-300 dark:border-slate-700 shadow-2xl space-y-6">
                  {/* Gate Pass Header */}
                  <div className="text-center border-b pb-5 border-slate-200 dark:border-slate-800">
                    <h1 className="text-2xl font-black tracking-wider text-slate-900 dark:text-white uppercase">
                      {brandName('North Hospital & Medical Centers')}
                    </h1>
                    <p className="text-xs font-medium text-slate-500 uppercase tracking-widest mt-1">
                      Official Inpatient Discharge Exit Authorization Gate Pass
                    </p>
                    <div className="inline-block mt-3 px-4 py-1.5 rounded-full font-mono text-sm font-bold bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                      {clearance.gatePassNumber}
                    </div>
                  </div>

                  {/* Patient & Discharge Details */}
                  <div className="grid grid-cols-2 gap-4 text-xs">
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/40">
                      <span className="text-slate-400 block text-[10px] uppercase">Patient Name</span>
                      <span className="font-bold text-slate-900 dark:text-white text-sm">{admission.patientName}</span>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/40">
                      <span className="text-slate-400 block text-[10px] uppercase">UHID / IPD Record</span>
                      <span className="font-bold text-slate-900 dark:text-white text-sm">{admission.uhid} · {admission.admissionNumber}</span>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/40">
                      <span className="text-slate-400 block text-[10px] uppercase">Ward / Vacated Bed</span>
                      <span className="font-bold text-slate-900 dark:text-white">{admission.wardName} — Bed {admission.bedNumber}</span>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/40">
                      <span className="text-slate-400 block text-[10px] uppercase">Discharge Type</span>
                      <span className="font-bold text-emerald-600 dark:text-emerald-400">{clearance.dischargeType}</span>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/40">
                      <span className="text-slate-400 block text-[10px] uppercase">Gate Pass Issued At</span>
                      <span className="font-semibold text-slate-700 dark:text-slate-300">
                        {clearance.gatePassIssuedAt ? new Date(clearance.gatePassIssuedAt).toLocaleString() : 'Just now'}
                      </span>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/40">
                      <span className="text-slate-400 block text-[10px] uppercase">Security Status</span>
                      <span className="font-bold text-emerald-600 dark:text-emerald-400">
                        {clearance.physicalExitConfirmed ? 'EXIT VERIFIED' : 'AUTHORIZED FOR EXIT'}
                      </span>
                    </div>
                  </div>

                  {/* 3-Gate Verification Seal Box */}
                  <div className="p-4 rounded-xl bg-emerald-50/50 dark:bg-emerald-950/20 border border-emerald-300 dark:border-emerald-800/60 flex items-center justify-between">
                    <div className="space-y-1 text-xs">
                      <div className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300 font-bold">
                        <ShieldCheck className="w-4 h-4" />
                        <span>All 3 clearance gates passed</span>
                      </div>
                      <p className="text-[11px] text-emerald-600 dark:text-emerald-400">
                        Gate 1 (Clinical Summary) · Gate 2 (Pharmacy/Lab/Ward NOCs) · Gate 3 (Billing Settle)
                      </p>
                    </div>
                    <div className="w-16 h-16 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-center text-slate-400">
                      {/* Barcode / QR Simulation */}
                      <span className="text-[9px] font-mono font-bold text-center">|||| | | ||<br/>QR-PASS</span>
                    </div>
                  </div>

                  {/* Security Guard Physical Confirmation Form */}
                  {!clearance.physicalExitConfirmed && (
                    <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3">
                      <h4 className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                        <Key className="w-4 h-4 text-indigo-500" />
                        <span>Security Desk Physical Exit Verification</span>
                      </h4>
                      <div className="grid grid-cols-2 gap-3 text-xs">
                        <div>
                          <label className="block text-[11px] text-slate-500 mb-1">Security guard (full name)</label>
                          <input
                            type="text"
                            value={guardName}
                            onChange={(e) => setGuardName(e.target.value)}
                            className="w-full p-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                          />
                          <label className="block text-[11px] text-slate-500 mb-1 mt-2">Guard staff ID (HR staff register)</label>
                          <input
                            type="text"
                            value={guardStaffId}
                            onChange={(e) => setGuardStaffId(e.target.value)}
                            className="w-full p-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate-500 mb-1">Exit Concourse / Gate</label>
                          <input
                            type="text"
                            value={exitGate}
                            onChange={(e) => setExitGate(e.target.value)}
                            className="w-full p-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                          />
                        </div>
                      </div>
                      <button
                        onClick={handleConfirmPhysicalExit}
                        disabled={actionLoading}
                        className="w-full py-2.5 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white shadow-md shadow-emerald-600/20 flex items-center justify-center gap-2"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Verify Physical Exit & Generate Bed Cleaning Ticket</span>
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="p-12 text-center rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                  <Key className="w-12 h-12 text-slate-300 mx-auto" />
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">Gate Pass Not Yet Issued</h3>
                  <p className="text-xs text-slate-500 max-w-md mx-auto">
                    Please ensure Gate 1 (Clinical Summary), Gate 2 (All Department NOCs), and Gate 3 (Financial Settlement) are completed before issuing the Gate Pass.
                  </p>
                  <button
                    onClick={() => setActiveTab('CLEARANCE')}
                    className="px-4 py-2 rounded-xl text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-700 inline-flex items-center gap-2"
                  >
                    <span>Go to 3-Gate Orchestrator</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* TAB 4: NON-STANDARD DISCHARGES (LAMA / ABSCONDED / DEATH / TRANSFER) */}
          {activeTab === 'NON_STANDARD' && (
            <div className="space-y-6">
              <div className="p-4 rounded-xl bg-amber-50/50 dark:bg-amber-950/20 border border-amber-300 dark:border-amber-800/60 flex items-start gap-3">
                <AlertOctagon className="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5" />
                <div className="text-xs">
                  <h4 className="font-bold text-amber-900 dark:text-amber-300">Statutory Non-Standard Discharge Protocols</h4>
                  <p className="text-amber-700 dark:text-amber-400 mt-0.5">
                    Covers LAMA (Left Against Medical Advice), Absconded/Walkout patients, Hospital Clinical Deaths (MCCD Form 4/4A), and Inter-Hospital Critical Transfers.
                  </p>
                </div>
              </div>

              {/* Type Selector Tabs */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                {[
                  { key: 'LAMA', label: 'LAMA / DAMA', desc: 'Against Medical Advice' },
                  { key: 'ABSCONDED', label: 'Absconded', desc: 'Walkout / Police DD' },
                  { key: 'EXPIRED', label: 'Deceased / Death', desc: 'MCCD & Mortuary' },
                  { key: 'TRANSFERRED_OUT', label: 'Transfer Out', desc: 'Higher Medical Center' },
                ].map((item) => (
                  <button
                    key={item.key}
                    onClick={() => setNonStandardType(item.key as any)}
                    className={`p-4 rounded-xl text-left border transition-all ${
                      nonStandardType === item.key
                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-md shadow-indigo-600/20'
                        : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-slate-300'
                    }`}
                  >
                    <span className="font-bold text-sm block">{item.label}</span>
                    <span className={`text-[11px] block mt-0.5 ${nonStandardType === item.key ? 'text-indigo-100' : 'text-slate-400'}`}>
                      {item.desc}
                    </span>
                  </button>
                ))}
              </div>

              {/* Form Content Based on Selection */}
              <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
                {/* LAMA Form */}
                {nonStandardType === 'LAMA' && (
                  <div className="space-y-4 text-xs">
                    <h3 className="font-bold text-sm text-slate-900 dark:text-white">LAMA / DAMA Declaration Form</h3>
                    <div>
                      <label className="block text-slate-600 dark:text-slate-400 mb-1">Reason for Premature Departure</label>
                      <textarea
                        rows={2}
                        value={lamaReason}
                        onChange={(e) => setLamaReason(e.target.value)}
                        className="w-full p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                      />
                    </div>
                    <div className="grid grid-cols-3 gap-3">
                      <div>
                        <label className="block text-slate-600 dark:text-slate-400 mb-1">Attendant Full Name</label>
                        <input
                          type="text"
                          value={lamaAttendantName}
                          onChange={(e) => setLamaAttendantName(e.target.value)}
                          placeholder="Name of signing attendant"
                          className="w-full p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-600 dark:text-slate-400 mb-1">Attendant Contact Phone</label>
                        <input
                          type="text"
                          value={lamaAttendantPhone}
                          onChange={(e) => setLamaAttendantPhone(e.target.value)}
                          placeholder="10-digit mobile number"
                          className="w-full p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-600 dark:text-slate-400 mb-1">Relationship to Patient</label>
                        <input
                          type="text"
                          value={lamaAttendantRel}
                          onChange={(e) => setLamaAttendantRel(e.target.value)}
                          className="w-full p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                        />
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/40">
                      <label className="flex items-start gap-2 cursor-pointer font-medium text-amber-900 dark:text-amber-300">
                        <input
                          type="checkbox"
                          checked={lamaRisksExplained}
                          onChange={(e) => setLamaRisksExplained(e.target.checked)}
                          className="mt-0.5 rounded text-amber-600 focus:ring-amber-500"
                        />
                        <span>
                          Clinical risks of premature departure (including risk of deterioration, relapse, and mortality) were explicitly explained to patient & attendant. Hospital absolved of liability.
                        </span>
                      </label>
                    </div>
                  </div>
                )}

                {/* Absconded Form */}
                {nonStandardType === 'ABSCONDED' && (
                  <div className="space-y-4 text-xs">
                    <h3 className="font-bold text-sm text-slate-900 dark:text-white">Absconded / Walkout Incident Protocol</h3>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-slate-600 dark:text-slate-400 mb-1">Last Seen Location in Ward</label>
                        <input
                          type="text"
                          value={abscondedLocation}
                          onChange={(e) => setAbscondedLocation(e.target.value)}
                          className="w-full p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-600 dark:text-slate-400 mb-1">Local Police Station DD (Daily Diary) Number</label>
                        <input
                          type="text"
                          placeholder="e.g. DD No. 42-B / PS North Division"
                          value={abscondedPoliceDd}
                          onChange={(e) => setAbscondedPoliceDd(e.target.value)}
                          className="w-full p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-slate-600 dark:text-slate-400 mb-1">Bedside Belongings Inventory & Custody</label>
                      <textarea
                        rows={2}
                        value={abscondedBelongings}
                        onChange={(e) => setAbscondedBelongings(e.target.value)}
                        className="w-full p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                      />
                    </div>
                    <label className="flex items-center gap-2 cursor-pointer font-medium text-slate-700 dark:text-slate-300">
                      <input
                        type="checkbox"
                        checked={abscondedSecurityInformed}
                        onChange={(e) => setAbscondedSecurityInformed(e.target.checked)}
                        className="rounded text-indigo-600"
                      />
                      <span>Hospital Chief Security Officer & Medical Superintendent formally intimated.</span>
                    </label>
                  </div>
                )}

                {/* Expired / Death Form */}
                {nonStandardType === 'EXPIRED' && (
                  <div className="space-y-4 text-xs">
                    <h3 className="font-bold text-sm text-slate-900 dark:text-white">Death in Hospital & MCCD Form 4/4A Protocol</h3>
                    <div className="grid grid-cols-3 gap-3">
                      <div>
                        <label className="block text-slate-600 dark:text-slate-400 mb-1">Immediate Cause of Death (Part 1a)</label>
                        <input
                          type="text"
                          value={deathImmediateCause}
                          onChange={(e) => setDeathImmediateCause(e.target.value)}
                          className="w-full p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-600 dark:text-slate-400 mb-1">Antecedent Cause (Part 1b)</label>
                        <input
                          type="text"
                          value={deathAntecedentCause}
                          onChange={(e) => setDeathAntecedentCause(e.target.value)}
                          className="w-full p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-600 dark:text-slate-400 mb-1">Underlying Cause (Part 1c)</label>
                        <input
                          type="text"
                          value={deathUnderlyingCause}
                          onChange={(e) => setDeathUnderlyingCause(e.target.value)}
                          className="w-full p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-3 gap-3">
                      <div>
                        <label className="block text-slate-600 dark:text-slate-400 mb-1">Pronouncing Doctor</label>
                        <input
                          type="text"
                          value={deathPronouncedBy || admission.doctor}
                          onChange={(e) => setDeathPronouncedBy(e.target.value)}
                          className="w-full p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-600 dark:text-slate-400 mb-1">MCCD Form 4 Number</label>
                        <input
                          type="text"
                          placeholder="MCCD-2026-XXXX"
                          value={deathMccdNumber}
                          onChange={(e) => setDeathMccdNumber(e.target.value)}
                          className="w-full p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-600 dark:text-slate-400 mb-1">Mortuary Cold Chamber #</label>
                        <input
                          type="text"
                          value={deathMortuaryColdRoom}
                          onChange={(e) => setDeathMortuaryColdRoom(e.target.value)}
                          className="w-full p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* Transfer Out Form */}
                {nonStandardType === 'TRANSFERRED_OUT' && (
                  <div className="space-y-4 text-xs">
                    <h3 className="font-bold text-sm text-slate-900 dark:text-white">Transfer to Higher Medical Center Memo</h3>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-slate-600 dark:text-slate-400 mb-1">Receiving Tertiary Hospital</label>
                        <input
                          type="text"
                          value={transferHospital}
                          onChange={(e) => setTransferHospital(e.target.value)}
                          className="w-full p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-600 dark:text-slate-400 mb-1">Accepting Consultant & Contact</label>
                        <input
                          type="text"
                          value={transferDoctor}
                          onChange={(e) => setTransferDoctor(e.target.value)}
                          className="w-full p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-600 dark:text-slate-400 mb-1">Ambulance Transport Tier</label>
                        <select
                          value={transferAmbulanceTier}
                          onChange={(e) => setTransferAmbulanceTier(e.target.value)}
                          className="w-full p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                        >
                          <option value="BASIC_LIFE_SUPPORT">Basic Life Support (BLS)</option>
                          <option value="ADVANCED_LIFE_SUPPORT">Advanced Life Support (ALS)</option>
                          <option value="MOBILE_ICU_VENTILATOR">Mobile ICU with Transport Ventilator</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-slate-600 dark:text-slate-400 mb-1">Handover Paramedic / Escort</label>
                        <input
                          type="text"
                          value={transferParamedic}
                          onChange={(e) => setTransferParamedic(e.target.value)}
                          className="w-full p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* Submit Action */}
                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex justify-end">
                  <button
                    onClick={handleRecordNonStandardDischarge}
                    disabled={actionLoading}
                    className="px-6 py-2.5 rounded-xl text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white shadow-md shadow-amber-600/20 flex items-center gap-2"
                  >
                    <AlertOctagon className="w-4 h-4" />
                    <span>Execute Non-Standard Discharge ({nonStandardType})</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* TAB 5: TERMINAL BED SANITIZATION */}
          {activeTab === 'CLEANING' && (
            <div className="space-y-6">
              <div className="p-4 rounded-xl bg-indigo-50/50 dark:bg-indigo-950/20 border border-indigo-200 dark:border-indigo-800/40 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <Sparkles className="w-5 h-5 text-indigo-600" />
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">Terminal Bed Sanitization & Turnover</h3>
                    <p className="text-xs text-slate-500">
                      Discharged beds remain <span className="font-bold text-amber-600">DIRTY_CLEANING</span> until terminal sanitization checklist is completed.
                    </p>
                  </div>
                </div>
              </div>

              {/* Cleaning Checklist Card */}
              <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Housekeeping Terminal Sanitation Checklist
                </h4>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                  <label className="flex items-center gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/40 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={mattressSanitized}
                      onChange={(e) => setMattressSanitized(e.target.checked)}
                      className="rounded text-indigo-600"
                    />
                    <div>
                      <span className="font-semibold block text-slate-900 dark:text-white">Mattress Sanitization</span>
                      <span className="text-[11px] text-slate-400">Waterproof cover sanitized with sodium hypochlorite (1000 ppm)</span>
                    </div>
                  </label>

                  <label className="flex items-center gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/40 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={linenReplaced}
                      onChange={(e) => setLinenReplaced(e.target.checked)}
                      className="rounded text-indigo-600"
                    />
                    <div>
                      <span className="font-semibold block text-slate-900 dark:text-white">Fresh Linen Replacement</span>
                      <span className="text-[11px] text-slate-400">Autoclaved clean bedsheet, pillow cover, and sanitized blanket</span>
                    </div>
                  </label>

                  <label className="flex items-center gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/40 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={railsWiped}
                      onChange={(e) => setRailsWiped(e.target.checked)}
                      className="rounded text-indigo-600"
                    />
                    <div>
                      <span className="font-semibold block text-slate-900 dark:text-white">Bed Rails & Monitor Stands</span>
                      <span className="text-[11px] text-slate-400">Disinfected side rails, locker, IV stand, and call bell button</span>
                    </div>
                  </label>

                  <label className="flex items-center gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/40 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={bathroomCleaned}
                      onChange={(e) => setBathroomCleaned(e.target.checked)}
                      className="rounded text-indigo-600"
                    />
                    <div>
                      <span className="font-semibold block text-slate-900 dark:text-white">Patient Bathroom Deep Clean</span>
                      <span className="text-[11px] text-slate-400">Floor scrubbed, toilet sanitized, clean towels stocked</span>
                    </div>
                  </label>

                  <label className="flex items-center gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/40 cursor-pointer col-span-2">
                    <input
                      type="checkbox"
                      checked={uvCycleDone}
                      onChange={(e) => setUvCycleDone(e.target.checked)}
                      className="rounded text-indigo-600"
                    />
                    <div>
                      <span className="font-semibold block text-slate-900 dark:text-white">UV-C Air & Surface Cycle</span>
                      <span className="text-[11px] text-slate-400">Automated 15-minute UV germicidal irradiation completed</span>
                    </div>
                  </label>
                </div>

                <div className="pt-2 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-slate-500">Housekeeper:</span>
                    <input
                      type="text"
                      value={cleaningHousekeeper}
                      onChange={(e) => setCleaningHousekeeper(e.target.value)}
                      className="text-xs p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 w-60"
                    />
                  </div>
                  {cleaningTickets.length > 0 && (
                    <button
                      onClick={() => handleProcessCleaningTicket(cleaningTickets[0].id, 'COMPLETE')}
                      disabled={actionLoading}
                      className="px-6 py-2.5 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white shadow-md shadow-emerald-600/20 flex items-center gap-2"
                    >
                      <Sparkles className="w-4 h-4" />
                      <span>Complete Sanitization & Release Bed to Clean Inventory</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 6: MRD ARCHIVE & STATUTORY CODING */}
          {activeTab === 'MRD' && (
            <div className="space-y-6">
              <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <Archive className="w-5 h-5 text-indigo-600" />
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">Medical Records Department (MRD) Dossier</h3>
                    <p className="text-xs text-slate-500">
                      Digital archive record with a SHA-256 integrity seal.
                    </p>
                  </div>
                </div>
                {mrdDossier && (
                  <span className="text-xs px-3 py-1 rounded-full font-mono font-bold bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 border border-indigo-200">
                    {mrdDossier.dossierNumber}
                  </span>
                )}
              </div>

              {/* Coding Grid */}
              <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4 text-xs">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-slate-600 dark:text-slate-400 mb-1 font-semibold">Primary ICD-10 Code</label>
                    <input
                      type="text"
                      value={mrdPrimaryIcd}
                      onChange={(e) => setMrdPrimaryIcd(e.target.value)}
                      placeholder="e.g. J18.9"
                      className="w-full p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 dark:text-slate-400 mb-1 font-semibold">Diagnosis Description</label>
                    <input
                      type="text"
                      value={mrdPrimaryIcdDesc}
                      onChange={(e) => setMrdPrimaryIcdDesc(e.target.value)}
                      placeholder="e.g. Pneumonia, unspecified organism"
                      className="w-full p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 dark:text-slate-400 mb-1 font-semibold">DRG Classification</label>
                    <input
                      type="text"
                      value={mrdDrg}
                      onChange={(e) => setMrdDrg(e.target.value)}
                      className="w-full p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 dark:text-slate-400 mb-1 font-semibold">Physical Archive Shelf Location</label>
                    <input
                      type="text"
                      value={mrdShelf}
                      onChange={(e) => setMrdShelf(e.target.value)}
                      className="w-full p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                    />
                  </div>
                </div>

                {/* Digital Seal Box */}
                {mrdDossier?.digitalSealSha256 && (
                  <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1">
                    <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">
                      SHA-256 Digital Tamper-Proof Seal
                    </span>
                    <p className="font-mono text-[11px] text-emerald-600 dark:text-emerald-400 break-all">
                      {mrdDossier.digitalSealSha256}
                    </p>
                    <p className="text-[10px] text-slate-400">
                      Statutory retention active until: {mrdDossier.statutoryRetentionUntil || '10 Years from Discharge'}
                    </p>
                  </div>
                )}

                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-3">
                  <button
                    onClick={() => handleSealMrdDossier(false)}
                    disabled={actionLoading}
                    className="px-4 py-2 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300"
                  >
                    Save Coding
                  </button>
                  <button
                    onClick={() => handleSealMrdDossier(true)}
                    disabled={actionLoading}
                    className="px-6 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white shadow-md shadow-indigo-600/20 flex items-center gap-2"
                  >
                    <Lock className="w-4 h-4" />
                    <span>Generate Digital Integrity Seal & Seal Dossier</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
