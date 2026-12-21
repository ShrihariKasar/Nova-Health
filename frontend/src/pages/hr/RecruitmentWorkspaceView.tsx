import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  Briefcase,
  Building2,
  Calendar,
  Check,
  CheckCircle,
  Clock,
  ExternalLink,
  Eye,
  FileCheck,
  FileText,
  Filter,
  Layers,
  MessageSquare,
  Plus,
  RefreshCw,
  Search,
  Send,
  Shield,
  ShieldCheck,
  Star,
  TrendingUp,
  UserCheck,
  UserPlus,
  Users,
  X
} from 'lucide-react';
import {
  HmsBadge,
  HmsButton,
  HmsCountChips,
  HmsDetailBody,
  HmsDetailFooter,
  HmsDetailHeader,
  HmsEmpty,
  HmsMasterDetail,
  HmsStatusPill,
  HmsTable,
  resolveActiveKey,
  stateOfTone,
  type HmsColumn,
  type HmsListRow,
  HmsField,
  HmsModal,
  HmsNotice,
  HmsRow,
  HmsSection,
  INPUT,
  PANEL,
  TEXTAREA,
  initialsOf,
  type HmsTone
} from '../../components/hms';
import {
  CANDIDATE_STAGE_META,
  REQUISITION_STATUS_META,
  hrService,
  serverMessage,
  type CandidateStage,
  type InterviewRecommendation,
  type JobApplication,
  type JobRequisition,
  type RecruitmentOverview,
  type RequisitionStatus
} from '../../services/hrService';
import { useUiPrefs } from '../../styles/useUiPrefs';
import { HR_STAGE_GROUPS, hrRaiseDepartments, hrSentence, hrStageGroup } from './hrRules';
import api from '../../services/api';

interface RecruitmentWorkspaceViewProps {
  notify: (msg: string, tone?: 'success' | 'error') => void;
  /** new look: a requisition status to open on (?f=, e.g. PENDING_APPROVAL from Headcount approvals) */
  filter?: string;
  /** new look: this person's HR capabilities, to show only the buttons they may use */
  caps?: string[];
  /** a Department Admin's own departments: they move their own candidates along and record interviews (server rule) */
  myDepartments?: string[];
}
const REQ_PILLS: [string, string][] = [['PENDING_APPROVAL', 'Pending sanction'], ['APPROVED', 'Sanctioned & active'], ['FILLED', 'Filled'], ['REJECTED', 'Rejected'], ['ALL', 'All']];

const formatDate = (s?: string | null) => {
  if (!s) return '—';
  try {
    return new Date(s).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  } catch {
    return s;
  }
};

export const RecruitmentWorkspaceView: React.FC<RecruitmentWorkspaceViewProps> = ({ notify, filter, caps = [], myDepartments = [] }) => {
  // new look (docs/HEALTHRAY_GAP.md section 24, H4): chips switch the three lists; tables with a side panel
  const v2 = useUiPrefs().theme === 'v2';
  const [stageGroup, setStageGroup] = useState('all');
  const [pickedReq, setPickedReq] = useState<string | null>(null);
  const [pickedApp, setPickedApp] = useState<string | null>(null);
  const [activeSubtab, setActiveSubtab] = useState<'REQUISITIONS' | 'PIPELINE' | 'WORKFORCE_PLAN'>('REQUISITIONS');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Data states
  const [overview, setOverview] = useState<RecruitmentOverview | null>(null);
  const [requisitions, setRequisitions] = useState<JobRequisition[]>([]);
  const [candidates, setCandidates] = useState<JobApplication[]>([]);

  // Filter states
  const [selectedDept, setSelectedDept] = useState<string>('');
  const [reqStatusFilter, setReqStatusFilter] = useState<string>(filter && REQ_PILLS.some(([k]) => k === filter) ? filter : 'ALL');
  const [stageFilter, setStageFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Modals state
  const [isRaiseModalOpen, setIsRaiseModalOpen] = useState(false);
  const [raiseTitle, setRaiseTitle] = useState('');
  const [raiseDeptCode, setRaiseDeptCode] = useState('');
  const [raiseRole, setRaiseRole] = useState('');                 // role and engagement are chosen (gap §30.10 H10)
  const [raiseEngagement, setRaiseEngagement] = useState('');
  const [raiseOpenings, setRaiseOpenings] = useState(1);
  const [raiseTargetDate, setRaiseTargetDate] = useState('');
  const [raiseExperience, setRaiseExperience] = useState<number | ''>('');
  const [raiseQualification, setRaiseQualification] = useState('');
  const [raiseJustification, setRaiseJustification] = useState('');
  const [submittingRaise, setSubmittingRaise] = useState(false);
  const [raiseError, setRaiseError] = useState<string | null>(null);

  // Sanction Requisition Modal
  const [sanctionItem, setSanctionItem] = useState<{ req: JobRequisition; approve: boolean } | null>(null);
  const [sanctionNote, setSanctionNote] = useState('');
  const [submittingSanction, setSubmittingSanction] = useState(false);
  const [sanctionError, setSanctionError] = useState<string | null>(null);

  // Add Candidate Modal
  const [isAddCandidateOpen, setIsAddCandidateOpen] = useState(false);
  const [candReqId, setCandReqId] = useState('');
  const [candName, setCandName] = useState('');
  const [candEmail, setCandEmail] = useState('');
  const [candPhone, setCandPhone] = useState('');
  const [candQual, setCandQual] = useState('');
  const [candExp, setCandExp] = useState<number | ''>('');   // the candidate's experience is entered, not assumed
  const [candEmployer, setCandEmployer] = useState('');
  const [candDesig, setCandDesig] = useState('');
  const [candNote, setCandNote] = useState('');
  const [candResume, setCandResume] = useState<File | null>(null);
  const [submittingCand, setSubmittingCand] = useState(false);
  const [candError, setCandError] = useState<string | null>(null);

  // Inspect Application Drawer / Modal
  const [selectedApp, setSelectedApp] = useState<JobApplication | null>(null);
  const [appStageNote, setAppStageNote] = useState('');
  const [advancingStage, setAdvancingStage] = useState(false);

  // Stage changes and interviews: recruitment permission, or the requisition's own department (server rule)
  const canWorkOn = (a: JobApplication) => caps.includes('hr.manage_recruitment') || myDepartments.includes(a.requisition.department.code);

  // Interview Modal
  const [isInterviewModalOpen, setIsInterviewModalOpen] = useState(false);
  const [roundName, setRoundName] = useState('');   // outcome and rating are the interviewer's, never pre-set (gap §30.10 H6)
  const [ivRecommendation, setIvRecommendation] = useState<InterviewRecommendation | ''>('');
  const [ivRating, setIvRating] = useState<number | ''>('');
  const [ivFeedback, setIvFeedback] = useState('');
  const [submittingInterview, setSubmittingInterview] = useState(false);
  const [interviewError, setInterviewError] = useState<string | null>(null);

  // Job Offer Modal
  const [isOfferModalOpen, setIsOfferModalOpen] = useState(false);
  const [offerDesig, setOfferDesig] = useState('');
  const [offerGrade, setOfferGrade] = useState('');
  const [offerJoiningDate, setOfferJoiningDate] = useState('');
  const [offerNotes, setOfferNotes] = useState('');
  const [submittingOffer, setSubmittingOffer] = useState(false);
  const [offerError, setOfferError] = useState<string | null>(null);

  // Onboard Transition Gate
  const [onboardingCandidate, setOnboardingCandidate] = useState(false);

  const loadData = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const [overviewRes, reqsRes, candsRes] = await Promise.all([
        hrService.recruitmentOverview(),
        hrService.jobRequisitions(selectedDept ? { department: selectedDept } : undefined),
        hrService.candidates(selectedDept ? { department: selectedDept } : undefined)
      ]);
      setOverview(overviewRes);
      setRequisitions(reqsRes);
      setCandidates(candsRes);
    } catch (err) {
      setError(serverMessage(err, 'Failed to load recruitment and workforce planning data.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [selectedDept]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Every hospital department, for Raise requisition (the lists below only know departments already in use).
  const [orgDepts, setOrgDepts] = useState<{ code: string; name: string }[]>([]);
  useEffect(() => {
    api.get<{ code: string; name: string }[]>('/organization/departments')
      .then((r) => setOrgDepts(r.data.map((d) => ({ code: d.code, name: d.name }))))
      .catch(() => setOrgDepts([]));
  }, []);

  // Departments from overview or requisitions
  const departmentsList = useMemo(() => {
    if (overview?.departments && overview.departments.length > 0) {
      return overview.departments.map((d) => ({ code: d.departmentCode, name: d.departmentName }));
    }
    const depts = new Map<string, string>();
    requisitions.forEach((r) => depts.set(r.department.code, r.department.name));
    return Array.from(depts.entries()).map(([code, name]) => ({ code, name }));
  }, [overview, requisitions]);
  const raiseDepts = hrRaiseDepartments(orgDepts, departmentsList);

  // Filtered Requisitions
  const filteredRequisitions = useMemo(() => {
    return requisitions.filter((r) => {
      if (reqStatusFilter !== 'ALL' && r.status !== reqStatusFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchTitle = r.title.toLowerCase().includes(q);
        const matchCode = r.code.toLowerCase().includes(q);
        const matchRole = r.role.toLowerCase().includes(q);
        if (!matchTitle && !matchCode && !matchRole) return false;
      }
      return true;
    });
  }, [requisitions, reqStatusFilter, searchQuery]);

  // Filtered Candidates
  const filteredCandidates = useMemo(() => {
    return candidates.filter((c) => {
      if (stageFilter !== 'ALL' && c.stage !== stageFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchName = c.candidate.fullName.toLowerCase().includes(q);
        const matchEmail = c.candidate.email.toLowerCase().includes(q);
        const matchCode = c.candidate.candidateCode.toLowerCase().includes(q);
        const matchReq = c.requisition.title.toLowerCase().includes(q);
        if (!matchName && !matchEmail && !matchCode && !matchReq) return false;
      }
      return true;
    });
  }, [candidates, stageFilter, searchQuery]);

  // Handle Raise Requisition Submit
  const handleRaiseSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!raiseTitle.trim() || raiseTitle.trim().length < 3) {
      setRaiseError('Title must be at least 3 characters.');
      return;
    }
    if (!raiseDeptCode) {
      setRaiseError('Please select a department.');
      return;
    }
    if (!raiseRole || !raiseEngagement) {
      setRaiseError('Choose the role and the engagement type.');
      return;
    }

    setSubmittingRaise(true);
    setRaiseError(null);
    try {
      await hrService.createJobRequisition({
        departmentCode: raiseDeptCode,
        title: raiseTitle.trim(),
        role: raiseRole,
        engagementType: raiseEngagement,
        openingsCount: raiseOpenings,
        targetDate: raiseTargetDate || undefined,
        minExperienceYears: raiseExperience === '' ? 0 : raiseExperience,   // blank: no minimum
        qualification: raiseQualification.trim(),
        justification: raiseJustification.trim(),
      });
      notify('Vacancy requisition submitted for Hospital Admin headcount sanction.', 'success');
      setIsRaiseModalOpen(false);
      setRaiseTitle('');
      setRaiseJustification('');
      await loadData(true);
    } catch (err) {
      setRaiseError(serverMessage(err, 'Failed to raise requisition.'));
    } finally {
      setSubmittingRaise(false);
    }
  };

  // Handle Sanction Requisition
  const handleSanctionSubmit = async () => {
    if (!sanctionItem) return;
    setSubmittingSanction(true);
    setSanctionError(null);
    try {
      await hrService.sanctionJobRequisition(sanctionItem.req.id, sanctionItem.approve, sanctionNote.trim());
      notify(
        sanctionItem.approve
          ? `Sanctioned ${sanctionItem.req.code} for ${sanctionItem.req.openingsCount} opening(s).`
          : `Rejected requisition ${sanctionItem.req.code}.`,
        sanctionItem.approve ? 'success' : undefined
      );
      setSanctionItem(null);
      setSanctionNote('');
      await loadData(true);
    } catch (err) {
      setSanctionError(serverMessage(err, 'Failed to sanction requisition.'));
    } finally {
      setSubmittingSanction(false);
    }
  };

  // Handle Add Candidate Submit
  const handleAddCandidateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!candReqId) {
      setCandError('Please select a target job requisition.');
      return;
    }
    if (!candName.trim() || candName.trim().length < 2) {
      setCandError('Candidate full name is required.');
      return;
    }
    if (!candEmail.trim() || !candEmail.includes('@')) {
      setCandError('Valid candidate email is required.');
      return;
    }

    setSubmittingCand(true);
    setCandError(null);
    try {
      const form = new FormData();
      form.append('requisitionId', candReqId);
      form.append('fullName', candName.trim());
      form.append('email', candEmail.trim());
      if (candPhone.trim()) form.append('phone', candPhone.trim());
      if (candQual.trim()) form.append('qualification', candQual.trim());
      if (candExp !== '') form.append('totalExperienceYears', String(candExp));
      if (candEmployer.trim()) form.append('currentEmployer', candEmployer.trim());
      if (candDesig.trim()) form.append('currentDesignation', candDesig.trim());
      if (candNote.trim()) form.append('stageNote', candNote.trim());
      if (candResume) form.append('resume', candResume);

      await hrService.createCandidateApplication(form);
      notify(`Candidate ${candName} added to recruitment pipeline.`, 'success');
      setIsAddCandidateOpen(false);
      setCandName('');
      setCandEmail('');
      setCandPhone('');
      setCandResume(null);
      await loadData(true);
    } catch (err) {
      setCandError(serverMessage(err, 'Failed to add candidate.'));
    } finally {
      setSubmittingCand(false);
    }
  };

  // Stage change for an application
  const handleStageChange = async (appId: string, newStage: string) => {
    setAdvancingStage(true);
    try {
      const updated = await hrService.updateApplicationStage(appId, newStage, appStageNote);
      notify(`Application stage moved to ${newStage}.`, 'success');
      setSelectedApp(updated);
      setAppStageNote('');
      await loadData(true);
    } catch (err) {
      notify(serverMessage(err, 'Failed to update stage.'), 'error');
    } finally {
      setAdvancingStage(false);
    }
  };

  // Submit interview evaluation
  const handleInterviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedApp) return;
    if (!roundName.trim() || !ivRecommendation || ivRating === '' || ivRating < 1 || ivRating > 5) {
      setInterviewError('Enter the round, choose the recommendation and give a rating from 1 to 5.');
      return;
    }
    setSubmittingInterview(true);
    setInterviewError(null);
    try {
      const updated = await hrService.recordInterview(selectedApp.id, {
        roundName: roundName.trim(),
        recommendation: ivRecommendation,
        rating: ivRating,
        feedback: ivFeedback.trim(),
      });
      notify('Interview evaluation recorded.', 'success');
      setSelectedApp(updated);
      setIsInterviewModalOpen(false);
      setIvFeedback('');
      await loadData(true);
    } catch (err) {
      setInterviewError(serverMessage(err, 'Failed to record interview evaluation.'));
    } finally {
      setSubmittingInterview(false);
    }
  };

  // Submit formal offer
  const handleOfferSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedApp) return;
    if (!offerJoiningDate) {
      setOfferError('Proposed joining date is required.');
      return;
    }

    setSubmittingOffer(true);
    setOfferError(null);
    try {
      const updated = await hrService.extendOffer(selectedApp.id, {
        offeredDesignation: offerDesig.trim() || selectedApp.requisition.title,
        offeredGrade: offerGrade.trim(),
        proposedJoiningDate: offerJoiningDate,
        notes: offerNotes.trim(),
      });
      notify(`Offer extended to ${selectedApp.candidate.fullName}.`, 'success');
      setSelectedApp(updated);
      setIsOfferModalOpen(false);
      await loadData(true);
    } catch (err) {
      setOfferError(serverMessage(err, 'Failed to extend job offer.'));
    } finally {
      setSubmittingOffer(false);
    }
  };

  // Candidate accepts / declines offer
  const handleDecideOffer = async (offerId: string, accepted: boolean) => {
    try {
      const updated = await hrService.decideOffer(offerId, accepted);
      notify(accepted ? 'Offer marked as accepted!' : 'Offer marked as declined.', accepted ? 'success' : undefined);
      setSelectedApp(updated);
      await loadData(true);
    } catch (err) {
      notify(serverMessage(err, 'Failed to record offer decision.'), 'error');
    }
  };

  // Transition Gate: Onboard candidate
  const handleOnboardCandidate = async () => {
    if (!selectedApp) return;
    setOnboardingCandidate(true);
    try {
      const res = await hrService.onboardCandidate(selectedApp.id);
      notify(`Hired ${res.fullName}! Created worker record ${res.workerCode} and initiated onboarding checklist.`, 'success');
      setSelectedApp(res.application);
      await loadData(true);
    } catch (err) {
      notify(serverMessage(err, 'Failed to transition candidate to onboarding.'), 'error');
    } finally {
      setOnboardingCandidate(false);
    }
  };

  if (loading) {
    return (
      <div style={{ padding: '60px 0', textAlign: 'center', color: '#64748b' }}>
        <RefreshCw size={32} style={{ margin: '0 auto 12px', animation: 'spin 1s linear infinite' }} />
        <div style={{ fontSize: '15px', fontWeight: 500 }}>Loading recruitment pipeline and workforce planning…</div>
      </div>
    );
  }

  if (error && !overview) {
    return (
      <div style={{ padding: '24px', backgroundColor: '#fef2f2', border: '1px solid #fecaca', borderRadius: '12px', color: '#dc2626' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px', fontWeight: 700 }}>
          <AlertTriangle size={18} />
          <span>Error loading recruitment data</span>
        </div>
        <div>{error}</div>
        <HmsButton style={{ marginTop: '12px' }} onClick={() => void loadData()}>Retry</HmsButton>
      </div>
    );
  }

  const kpis = overview?.kpis || {
    totalSanctioned: 0,
    filledCount: 0,
    activeVacancies: 0,
    pendingSanction: 0,
    inPipeline: 0,
    interviewsCount: 0,
    offersExtended: 0,
    offersAccepted: 0,
    joinedCount: 0,
  };

  const dialogs = (
    <>
      {/* MODAL 1: RAISE REQUISITION */}
      {isRaiseModalOpen && (
        <HmsModal
          title="Raise Vacancy Requisition"
          onClose={() => setIsRaiseModalOpen(false)}
          busy={submittingRaise}
          width={640}
          description="Initiates a new staff hiring request. Requires Hospital Admin headcount approval before publishing."
          footer={
            <>
              <HmsButton onClick={() => setIsRaiseModalOpen(false)} disabled={submittingRaise}>
                Cancel
              </HmsButton>
              <HmsButton variant="primary" disabled={submittingRaise} onClick={handleRaiseSubmit}>
                {submittingRaise ? 'Submitting…' : 'Submit Requisition'}
              </HmsButton>
            </>
          }
        >
          <form onSubmit={handleRaiseSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <HmsField label="Position Title" htmlFor="rq-title" required hint="e.g. Senior Medical Officer - Emergency">
              <input
                id="rq-title"
                style={INPUT}
                value={raiseTitle}
                onChange={(e) => setRaiseTitle(e.target.value)}
                placeholder="Job title or designation"
                disabled={submittingRaise}
              />
            </HmsField>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '12px' }}>
              <HmsField label="Department" htmlFor="rq-dept" required>
                <select
                  id="rq-dept"
                  style={INPUT}
                  value={raiseDeptCode}
                  onChange={(e) => setRaiseDeptCode(e.target.value)}
                  disabled={submittingRaise}
                >
                  {raiseDepts.map((d) => (
                    <option key={d.code} value={d.code}>
                      {d.name} ({d.code})
                    </option>
                  ))}
                </select>
              </HmsField>

              <HmsField label="Role Category" htmlFor="rq-role" required>
                <select
                  id="rq-role"
                  style={INPUT}
                  value={raiseRole}
                  onChange={(e) => setRaiseRole(e.target.value)}
                  disabled={submittingRaise}
                >
                  <option value="" disabled>Choose…</option>
                  <option value="DOCTOR">Doctor</option>
                  <option value="NURSE">Nurse</option>
                  <option value="PHARMACIST">Pharmacist</option>
                  <option value="LAB_TECH">Lab Technician</option>
                  <option value="RADIOLOGIST">Radiologist</option>
                  <option value="RECEPTIONIST">Receptionist</option>
                  <option value="CASHIER">Billing Cashier</option>
                  <option value="HR_EXECUTIVE">HR Executive</option>
                </select>
              </HmsField>

              <HmsField label="Engagement Type" htmlFor="rq-eng" required>
                <select
                  id="rq-eng"
                  style={INPUT}
                  value={raiseEngagement}
                  onChange={(e) => setRaiseEngagement(e.target.value)}
                  disabled={submittingRaise}
                >
                  <option value="" disabled>Choose…</option>
                  <option value="PERMANENT">Permanent Full-Time</option>
                  <option value="CONTRACT">Fixed-Term Contract</option>
                  <option value="VISITING_CONSULTANT">Visiting Consultant</option>
                </select>
              </HmsField>

              <HmsField label="Number of Openings" htmlFor="rq-cnt" required>
                <input
                  id="rq-cnt"
                  type="number"
                  min={1}
                  max={50}
                  style={INPUT}
                  value={raiseOpenings}
                  onChange={(e) => setRaiseOpenings(parseInt(e.target.value) || 1)}
                  disabled={submittingRaise}
                />
              </HmsField>

              <HmsField label="Min Experience (Years)" htmlFor="rq-exp">
                <input
                  id="rq-exp"
                  type="number"
                  step="0.5"
                  min={0}
                  style={INPUT}
                  value={raiseExperience}
                  onChange={(e) => setRaiseExperience(e.target.value === '' ? '' : parseFloat(e.target.value) || 0)}
                  disabled={submittingRaise}
                />
              </HmsField>

              <HmsField label="Target Joining Date" htmlFor="rq-date">
                <input
                  id="rq-date"
                  type="date"
                  style={INPUT}
                  value={raiseTargetDate}
                  onChange={(e) => setRaiseTargetDate(e.target.value)}
                  disabled={submittingRaise}
                />
              </HmsField>
            </div>

            <HmsField label="Required Qualification" htmlFor="rq-qual" hint="e.g. MBBS, MD (General Medicine)">
              <input
                id="rq-qual"
                style={INPUT}
                value={raiseQualification}
                onChange={(e) => setRaiseQualification(e.target.value)}
                disabled={submittingRaise}
              />
            </HmsField>

            <HmsField label="Business Justification &amp; Budget Reference" htmlFor="rq-just" required>
              <textarea
                id="rq-just"
                style={TEXTAREA}
                value={raiseJustification}
                onChange={(e) => setRaiseJustification(e.target.value)}
                placeholder="State why this position is required (e.g. bed expansion, replacement of vacated post)…"
                disabled={submittingRaise}
              />
            </HmsField>

            {raiseError && (
              <div role="alert" style={{ color: '#dc2626', fontSize: '13px' }}>
                {raiseError}
              </div>
            )}
          </form>
        </HmsModal>
      )}

      {/* MODAL 2: SANCTION REQUISITION */}
      {sanctionItem && (
        <HmsModal
          title={sanctionItem.approve ? 'Sanction Headcount & Authorize Vacancy' : 'Reject Requisition'}
          onClose={() => setSanctionItem(null)}
          busy={submittingSanction}
          width={520}
          description={`${sanctionItem.req.code} · ${sanctionItem.req.title} (${sanctionItem.req.department.name})`}
          footer={
            <>
              <HmsButton onClick={() => setSanctionItem(null)} disabled={submittingSanction}>
                Cancel
              </HmsButton>
              <HmsButton
                variant={sanctionItem.approve ? 'primary' : 'danger'}
                disabled={submittingSanction}
                onClick={handleSanctionSubmit}
              >
                {submittingSanction ? 'Saving…' : sanctionItem.approve ? 'Sanction & Activate' : 'Reject Sanction'}
              </HmsButton>
            </>
          }
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div style={{ fontSize: '13px', color: '#475569', lineHeight: 1.5 }}>
              {sanctionItem.approve
                ? `Authorizing ${sanctionItem.req.openingsCount} opening(s) under hospital headcount sanction. This will allow HR to attach candidates and schedule interviews.`
                : 'Rejecting this requisition will return it to the requesting department admin with your rationale.'}
            </div>

            <HmsField label="Sanction / Approval Comments" htmlFor="sn-note">
              <textarea
                id="sn-note"
                style={TEXTAREA}
                value={sanctionNote}
                onChange={(e) => setSanctionNote(e.target.value)}
                placeholder="e.g. Approved under approved departmental staffing budget."
                disabled={submittingSanction}
              />
            </HmsField>

            {sanctionError && (
              <div role="alert" style={{ color: '#dc2626', fontSize: '13px' }}>
                {sanctionError}
              </div>
            )}
          </div>
        </HmsModal>
      )}

      {/* MODAL 3: ADD CANDIDATE */}
      {isAddCandidateOpen && (
        <HmsModal
          title="Add Candidate Application"
          onClose={() => setIsAddCandidateOpen(false)}
          busy={submittingCand}
          width={640}
          description="Register an applicant into the candidate talent pool for an active requisition."
          footer={
            <>
              <HmsButton onClick={() => setIsAddCandidateOpen(false)} disabled={submittingCand}>
                Cancel
              </HmsButton>
              <HmsButton variant="primary" disabled={submittingCand} onClick={handleAddCandidateSubmit}>
                {submittingCand ? 'Saving…' : 'Add to Pipeline'}
              </HmsButton>
            </>
          }
        >
          <form onSubmit={handleAddCandidateSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <HmsField label="Job Requisition" htmlFor="cd-req" required>
              <select
                id="cd-req"
                style={INPUT}
                value={candReqId}
                onChange={(e) => setCandReqId(e.target.value)}
                disabled={submittingCand}
              >
                {requisitions.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.title} ({r.code} · {r.department.name}) [{r.status}]
                  </option>
                ))}
              </select>
            </HmsField>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '12px' }}>
              <HmsField label="Full Name" htmlFor="cd-name" required>
                <input
                  id="cd-name"
                  style={INPUT}
                  value={candName}
                  onChange={(e) => setCandName(e.target.value)}
                  placeholder="Applicant's full name"
                  disabled={submittingCand}
                />
              </HmsField>

              <HmsField label="Email" htmlFor="cd-email" required>
                <input
                  id="cd-email"
                  type="email"
                  style={INPUT}
                  value={candEmail}
                  onChange={(e) => setCandEmail(e.target.value)}
                  placeholder="name@example.com"
                  disabled={submittingCand}
                />
              </HmsField>

              <HmsField label="Phone" htmlFor="cd-phone">
                <input
                  id="cd-phone"
                  style={INPUT}
                  value={candPhone}
                  onChange={(e) => setCandPhone(e.target.value)}
                  placeholder="Mobile number"
                  disabled={submittingCand}
                />
              </HmsField>

              <HmsField label="Highest Qualification" htmlFor="cd-qual">
                <input
                  id="cd-qual"
                  style={INPUT}
                  value={candQual}
                  onChange={(e) => setCandQual(e.target.value)}
                  placeholder="e.g. MBBS, M.S. (Ortho)"
                  disabled={submittingCand}
                />
              </HmsField>

              <HmsField label="Total Experience (Years)" htmlFor="cd-exp">
                <input
                  id="cd-exp"
                  type="number"
                  step="0.5"
                  min={0}
                  style={INPUT}
                  value={candExp}
                  onChange={(e) => setCandExp(e.target.value === '' ? '' : parseFloat(e.target.value) || 0)}
                  disabled={submittingCand}
                />
              </HmsField>

              <HmsField label="Current Employer / Hospital" htmlFor="cd-emp">
                <input
                  id="cd-emp"
                  style={INPUT}
                  value={candEmployer}
                  onChange={(e) => setCandEmployer(e.target.value)}
                  placeholder="e.g. Apollo Hospital"
                  disabled={submittingCand}
                />
              </HmsField>
            </div>

            <HmsField label="Resume / CV Document" htmlFor="cd-file" hint="PDF or DOC up to 10MB">
              <input
                id="cd-file"
                type="file"
                accept=".pdf,.doc,.docx"
                style={{ ...INPUT, padding: '7px 12px' }}
                onChange={(e) => setCandResume(e.target.files?.[0] || null)}
                disabled={submittingCand}
              />
            </HmsField>

            <HmsField label="Initial Screening Notes" htmlFor="cd-note">
              <textarea
                id="cd-note"
                style={TEXTAREA}
                value={candNote}
                onChange={(e) => setCandNote(e.target.value)}
                placeholder="Initial remarks regarding candidate background, notice period, etc."
                disabled={submittingCand}
              />
            </HmsField>

            {candError && (
              <div role="alert" style={{ color: '#dc2626', fontSize: '13px' }}>
                {candError}
              </div>
            )}
          </form>
        </HmsModal>
      )}

      {/* DRAWER / MODAL 4: INSPECT CANDIDATE APPLICATION & TRANSITION GATE */}
      {selectedApp && (
        <HmsModal
          title={`${selectedApp.candidate.fullName} · Candidacy`}
          onClose={() => setSelectedApp(null)}
          width={760}
          description={`Applied for ${selectedApp.requisition.title} (${selectedApp.requisition.department.name}) · ${selectedApp.candidate.candidateCode}`}
          footer={
            <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', alignItems: 'center' }}>
              <div style={{ display: 'flex', gap: '8px' }}>
                {selectedApp.stage === 'OFFER_ACCEPTED' && !selectedApp.hiredWorker && caps.includes('hr.manage_onboarding') && (
                  <HmsButton
                    variant="primary"
                    icon={UserCheck}
                    disabled={onboardingCandidate}
                    onClick={handleOnboardCandidate}
                  >
                    {onboardingCandidate ? 'Converting…' : 'Initiate Onboarding & Create Employee'}
                  </HmsButton>
                )}
                {selectedApp.stage !== 'OFFER_ACCEPTED' && selectedApp.stage !== 'JOINED' && caps.includes('hr.manage_recruitment') && (
                  <HmsButton
                    icon={Send}
                    onClick={() => {
                      setOfferDesig(selectedApp.requisition.title);
                      setOfferGrade('');
                      setOfferJoiningDate('');
                      setOfferNotes('');
                      setOfferError(null);
                      setIsOfferModalOpen(true);
                    }}
                  >
                    Extend Job Offer
                  </HmsButton>
                )}
                {canWorkOn(selectedApp) && <HmsButton
                  icon={Calendar}
                  onClick={() => {
                    setRoundName('');
                    setIvRecommendation('');
                    setIvRating('');
                    setIvFeedback('');
                    setInterviewError(null);
                    setIsInterviewModalOpen(true);
                  }}
                >
                  Record Interview
                </HmsButton>}
              </div>
              <HmsButton onClick={() => setSelectedApp(null)}>Close</HmsButton>
            </div>
          }
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
            {/* Status & Transition Gate Notice */}
            {selectedApp.stage === 'JOINED' && selectedApp.hiredWorker && (
              <HmsNotice tone="green">
                <strong>Hired &amp; Converted:</strong> This candidate has joined as employee{' '}
                <strong>{selectedApp.hiredWorker.workerCode}</strong>. Active onboarding checklist is underway.
              </HmsNotice>
            )}
            {selectedApp.stage === 'OFFER_ACCEPTED' && !selectedApp.hiredWorker && (
              <HmsNotice tone="blue">
                <strong>Offer Accepted!</strong> Candidate has accepted the job offer. Click 'Initiate Onboarding &amp; Create Employee' to transition into the employee master.
              </HmsNotice>
            )}

            {/* Candidate Details & Stage Switcher */}
            <HmsSection title="Candidacy Status">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <span style={{ fontSize: '13px', color: '#64748b' }}>Current Stage:</span>
                  <HmsBadge tone={CANDIDATE_STAGE_META[selectedApp.stage]?.tone || 'blue'}>
                    {selectedApp.stageLabel}
                  </HmsBadge>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <select
                    style={{ ...INPUT, height: '34px', width: 'auto', fontSize: '12px' }}
                    value={selectedApp.stage}
                    onChange={(e) => void handleStageChange(selectedApp.id, e.target.value)}
                    disabled={advancingStage || selectedApp.stage === 'JOINED' || !canWorkOn(selectedApp)}
                  >
                    <option value="APPLIED">Application Received</option>
                    <option value="SHORTLISTED">Shortlisted</option>
                    <option value="INTERVIEW_SCHEDULED">Interview Scheduled</option>
                    <option value="INTERVIEW_PASSED">Interview Recommended</option>
                    <option value="OFFER_EXTENDED">Offer Extended</option>
                    <option value="OFFER_ACCEPTED">Offer Accepted</option>
                    <option value="REJECTED">Rejected</option>
                    <option value="WITHDRAWN">Withdrawn</option>
                  </select>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '10px', marginTop: '12px', fontSize: '12px', color: '#334155' }}>
                <div><strong>Email:</strong> {selectedApp.candidate.email}</div>
                <div><strong>Phone:</strong> {selectedApp.candidate.phone || '—'}</div>
                <div><strong>Experience:</strong> {selectedApp.candidate.totalExperienceYears} yrs</div>
                <div><strong>Current Employer:</strong> {selectedApp.candidate.currentEmployer || '—'}</div>
                <div><strong>Qualification:</strong> {selectedApp.candidate.highestQualification || '—'}</div>
                <div><strong>Designation:</strong> {selectedApp.candidate.currentDesignation || '—'}</div>
              </div>
            </HmsSection>

            {/* Interview Assessments */}
            <HmsSection title={`Interview Evaluations (${selectedApp.interviews.length})`}>
              {selectedApp.interviews.length === 0 ? (
                <HmsEmpty>No interview rounds logged yet.</HmsEmpty>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {selectedApp.interviews.map((iv) => (
                    <div
                      key={iv.id}
                      style={{
                        border: '1px solid #e2e8f0',
                        borderRadius: '8px',
                        padding: '12px 14px',
                        backgroundColor: '#f8fafc',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '4px' }}>
                        <span style={{ fontWeight: 700, fontSize: '13px', color: '#0f172a' }}>{iv.roundName}</span>
                        <HmsBadge tone={iv.recommendation === 'RECOMMEND_HIRE' ? 'green' : iv.recommendation === 'REJECT' ? 'red' : 'amber'}>
                          {iv.recommendationLabel}
                        </HmsBadge>
                      </div>
                      <div style={{ fontSize: '11px', color: '#64748b' }}>
                        Evaluated by {iv.interviewer.name} ({iv.interviewer.roleLabel}) · Rating: {iv.rating} / 5
                      </div>
                      {iv.feedback && (
                        <div style={{ marginTop: '6px', fontSize: '12px', color: '#334155', fontStyle: 'italic' }}>
                          "{iv.feedback}"
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </HmsSection>

            {/* Job Offer Details */}
            {selectedApp.offer && (
              <HmsSection title="Employment Offer">
                <div
                  style={{
                    border: '1px solid #c7d2fe',
                    backgroundColor: '#eef2ff',
                    borderRadius: '8px',
                    padding: '14px 16px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                    <span style={{ fontWeight: 700, fontSize: '14px', color: '#1e1b4b' }}>
                      {selectedApp.offer.offeredDesignation}
                    </span>
                    <HmsBadge tone={selectedApp.offer.status === 'ACCEPTED' ? 'green' : selectedApp.offer.status === 'DECLINED' ? 'red' : 'amber'}>
                      {selectedApp.offer.statusLabel}
                    </HmsBadge>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '6px', fontSize: '12px', color: '#312e81' }}>
                    <div><strong>Proposed Joining:</strong> {formatDate(selectedApp.offer.proposedJoiningDate)}</div>
                    <div><strong>Extended By:</strong> {selectedApp.offer.extendedBy}</div>
                    {selectedApp.offer.offeredGrade && <div><strong>Grade:</strong> {selectedApp.offer.offeredGrade}</div>}
                    {selectedApp.offer.acceptedAt && <div><strong>Accepted On:</strong> {formatDate(selectedApp.offer.acceptedAt)}</div>}
                  </div>
                  {selectedApp.offer.notes && (
                    <div style={{ marginTop: '8px', fontSize: '12px', color: '#4338ca' }}>
                      Notes: {selectedApp.offer.notes}
                    </div>
                  )}

                  {selectedApp.offer.status === 'EXTENDED' && (
                    <div style={{ marginTop: '12px', display: 'flex', gap: '8px' }}>
                      <HmsButton size="sm" variant="primary" onClick={() => void handleDecideOffer(selectedApp.offer!.id, true)}>
                        Mark Accepted
                      </HmsButton>
                      <HmsButton size="sm" onClick={() => void handleDecideOffer(selectedApp.offer!.id, false)}>
                        Mark Declined
                      </HmsButton>
                    </div>
                  )}
                </div>
              </HmsSection>
            )}
          </div>
        </HmsModal>
      )}

      {/* MODAL 5: RECORD INTERVIEW */}
      {isInterviewModalOpen && (
        <HmsModal
          title="Record Interview Evaluation"
          onClose={() => setIsInterviewModalOpen(false)}
          busy={submittingInterview}
          width={540}
          description={`Clinical or departmental assessment for ${selectedApp?.candidate.fullName}.`}
          footer={
            <>
              <HmsButton onClick={() => setIsInterviewModalOpen(false)} disabled={submittingInterview}>
                Cancel
              </HmsButton>
              <HmsButton variant="primary" disabled={submittingInterview} onClick={handleInterviewSubmit}>
                {submittingInterview ? 'Saving…' : 'Record Assessment'}
              </HmsButton>
            </>
          }
        >
          <form onSubmit={handleInterviewSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <HmsField label="Round Title" htmlFor="iv-rnd" required>
              <input
                id="iv-rnd"
                style={INPUT}
                value={roundName}
                onChange={(e) => setRoundName(e.target.value)}
                placeholder="e.g. Clinical Skills / HOD Interview"
                disabled={submittingInterview}
              />
            </HmsField>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '12px' }}>
              <HmsField label="Recommendation" htmlFor="iv-rec" required>
                <select
                  id="iv-rec"
                  style={INPUT}
                  value={ivRecommendation}
                  onChange={(e) => setIvRecommendation(e.target.value as InterviewRecommendation)}
                  disabled={submittingInterview}
                >
                  <option value="" disabled>Choose…</option>
                  <option value="RECOMMEND_HIRE">Recommend Hire</option>
                  <option value="HOLD">Hold / Neutral</option>
                  <option value="REJECT">Do Not Recommend</option>
                </select>
              </HmsField>

              <HmsField label="Rating (1 to 5)" htmlFor="iv-rate" required>
                <input
                  id="iv-rate"
                  type="number"
                  min={1}
                  max={5}
                  style={INPUT}
                  value={ivRating}
                  onChange={(e) => setIvRating(e.target.value === '' ? '' : parseInt(e.target.value) || '')}
                  disabled={submittingInterview}
                />
              </HmsField>
            </div>

            <HmsField label="Interview Feedback &amp; Clinical Notes" htmlFor="iv-fb">
              <textarea
                id="iv-fb"
                style={TEXTAREA}
                value={ivFeedback}
                onChange={(e) => setIvFeedback(e.target.value)}
                placeholder="Specific clinical competencies, communication, and rationale…"
                disabled={submittingInterview}
              />
            </HmsField>

            {interviewError && (
              <div role="alert" style={{ color: '#dc2626', fontSize: '13px' }}>
                {interviewError}
              </div>
            )}
          </form>
        </HmsModal>
      )}

      {/* MODAL 6: EXTEND JOB OFFER */}
      {isOfferModalOpen && (
        <HmsModal
          title="Extend Employment Offer"
          onClose={() => setIsOfferModalOpen(false)}
          busy={submittingOffer}
          width={540}
          description={`Formal job offer for ${selectedApp?.candidate.fullName}.`}
          footer={
            <>
              <HmsButton onClick={() => setIsOfferModalOpen(false)} disabled={submittingOffer}>
                Cancel
              </HmsButton>
              <HmsButton variant="primary" disabled={submittingOffer} onClick={handleOfferSubmit}>
                {submittingOffer ? 'Saving…' : 'Extend Offer'}
              </HmsButton>
            </>
          }
        >
          <form onSubmit={handleOfferSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <HmsField label="Offered Designation" htmlFor="of-desig" required>
              <input
                id="of-desig"
                style={INPUT}
                value={offerDesig}
                onChange={(e) => setOfferDesig(e.target.value)}
                placeholder="Official job designation"
                disabled={submittingOffer}
              />
            </HmsField>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '12px' }}>
              <HmsField label="Grade / Pay Band" htmlFor="of-grd">
                <input
                  id="of-grd"
                  style={INPUT}
                  value={offerGrade}
                  onChange={(e) => setOfferGrade(e.target.value)}
                  placeholder="e.g. GRADE_B"
                  disabled={submittingOffer}
                />
              </HmsField>

              <HmsField label="Proposed Joining Date" htmlFor="of-date" required>
                <input
                  id="of-date"
                  type="date"
                  style={INPUT}
                  value={offerJoiningDate}
                  onChange={(e) => setOfferJoiningDate(e.target.value)}
                  disabled={submittingOffer}
                />
              </HmsField>
            </div>

            <HmsField label="Offer Terms &amp; Special Conditions" htmlFor="of-note">
              <textarea
                id="of-note"
                style={TEXTAREA}
                value={offerNotes}
                onChange={(e) => setOfferNotes(e.target.value)}
                placeholder="Probation terms, bonus notes, or shift expectations…"
                disabled={submittingOffer}
              />
            </HmsField>

            {offerError && (
              <div role="alert" style={{ color: '#dc2626', fontSize: '13px' }}>
                {offerError}
              </div>
            )}
          </form>
        </HmsModal>
      )}
    </>
  );

  if (v2) {
    const canManage = caps.includes('hr.manage_recruitment');
    const canSanction = caps.includes('hr.approve_headcount');
    const pill = (tone: HmsTone, text: string) => <HmsStatusPill state={stateOfTone(tone)} label={hrSentence(text)} />;
    const refresh = <HmsButton variant="ghost" icon={RefreshCw} onClick={() => void loadData(true)} disabled={refreshing}>Refresh</HmsButton>;
    const deptSelect = (
      <select aria-label="Filter by department" style={{ ...INPUT, height: '36px' }} value={selectedDept} onChange={(e) => setSelectedDept(e.target.value)}>
        <option value="">All departments</option>
        {departmentsList.map((d) => <option key={d.code} value={d.code}>{d.name}</option>)}
      </select>
    );
    const reqCount = (k: string) => (k === 'ALL' ? requisitions.length : requisitions.filter((r) => r.status === k).length);
    const reqRows: HmsListRow[] = filteredRequisitions.map((r) => ({
      key: r.id, title: r.title, sub: `${r.code} · ${r.roleLabel || r.role} · ${r.engagementLabel}`,
      metaLeft: r.department.name, metaRight: `${r.filledCount} / ${r.openingsCount} filled · ${r.activeCandidatesCount} in pipeline`,
      badge: pill((REQUISITION_STATUS_META[r.status] || REQUISITION_STATUS_META.DRAFT).tone, (REQUISITION_STATUS_META[r.status] || REQUISITION_STATUS_META.DRAFT).label),
    }));
    const reqKey = resolveActiveKey(reqRows, pickedReq);
    const req = requisitions.find((r) => r.id === reqKey);
    const apps = filteredCandidates.filter((c) => stageGroup === 'all' || hrStageGroup(c.stage) === stageGroup);
    const appRows: HmsListRow[] = apps.map((c) => ({
      key: c.id, title: c.candidate.fullName, sub: `${c.candidate.candidateCode} · ${c.candidate.totalExperienceYears} yrs${c.candidate.highestQualification ? ` · ${c.candidate.highestQualification}` : ''}`,
      metaLeft: `${c.requisition.title} (${c.requisition.department.code})`, metaRight: `Applied ${formatDate(c.createdAt)}`,
      badge: pill((CANDIDATE_STAGE_META[c.stage] || CANDIDATE_STAGE_META.APPLIED).tone, (CANDIDATE_STAGE_META[c.stage] || CANDIDATE_STAGE_META.APPLIED).label),
    }));
    const appKey = resolveActiveKey(appRows, pickedApp);
    const app = candidates.find((c) => c.id === appKey);
    type PlanRow = { code: string; name: string; sanctioned: number; filled: number; open: number; pipeline: number; total?: boolean };
    const plan: PlanRow[] = [
      { code: 'ALL', name: 'All departments', sanctioned: kpis.totalSanctioned, filled: kpis.filledCount, open: kpis.activeVacancies, pipeline: kpis.inPipeline, total: true },
      ...(overview?.departments || []).map((d) => ({ code: d.departmentCode, name: d.departmentName, sanctioned: d.sanctionedCount, filled: d.filledCount, open: d.openVacancies, pipeline: d.pipelineCount })),
    ];
    const rate = (d: PlanRow) => (d.sanctioned > 0 ? Math.round((d.filled / d.sanctioned) * 100) : 100);
    const planCols: HmsColumn<PlanRow>[] = [
      { key: 'dept', header: 'Department', render: (d) => <span style={{ fontWeight: d.total ? 700 : 600 }}>{d.name}</span> },
      { key: 'sanctioned', header: 'Sanctioned', align: 'right', mono: true, render: (d) => String(d.sanctioned) },
      { key: 'filled', header: 'Filled', align: 'right', mono: true, render: (d) => String(d.filled) },
      { key: 'open', header: 'Open vacancies', align: 'right', mono: true, render: (d) => String(d.open) },
      { key: 'pipeline', header: 'In pipeline', align: 'right', mono: true, render: (d) => String(d.pipeline) },
      { key: 'rate', header: 'Filled %', align: 'right', render: (d) => pill(rate(d) >= 90 ? 'green' : rate(d) >= 70 ? 'amber' : 'red', `${rate(d)}%`) },
    ];
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        {error && <HmsNotice tone="red">{error}</HmsNotice>}
        <HmsCountChips label="Recruitment lists" value={activeSubtab} onChange={(k) => setActiveSubtab(k as typeof activeSubtab)} items={[
          { key: 'REQUISITIONS', label: 'Job requisitions', count: requisitions.length, state: kpis.pendingSanction ? 'waiting' : undefined },
          { key: 'PIPELINE', label: 'Candidate pipeline', count: candidates.length },
          { key: 'WORKFORCE_PLAN', label: 'Workforce plan', count: null },
        ]} />
        {activeSubtab === 'REQUISITIONS' && (
          <HmsMasterDetail listId="hr-requisitions" title="Job requisitions" total={requisitions.length} rows={reqRows} search={searchQuery} onSearch={setSearchQuery}
            description="Vacancies raised by HR and departments; the Hospital Admin sanctions the headcount before candidates can be attached."
            searchPlaceholder="Search title, code or role"
            pills={REQ_PILLS.map(([k, l]) => ({ key: k, label: l, count: reqCount(k), tone: k === 'PENDING_APPROVAL' && reqCount(k) ? 'amber' as const : undefined }))}
            activePill={reqStatusFilter} onPill={(k) => { setReqStatusFilter(k); setPickedReq(null); }} selectedKey={reqKey} onSelect={setPickedReq}
            leftExtra={deptSelect}
            headerAction={<div style={{ display: 'flex', gap: '8px' }}>{refresh}{canManage && <HmsButton icon={Plus} onClick={() => { setRaiseDeptCode(raiseDepts[0]?.code || ''); setIsRaiseModalOpen(true); }}>Raise requisition</HmsButton>}</div>}
            layout="table" tableHeaders={{ title: 'Position', metaLeft: 'Department', metaRight: 'Headcount', badge: 'Status' }}
            primaryLabel="open" detailLabel="Requisition" emptyText="No job requisitions match."
            renderDetail={() => {
              if (!req) return <HmsEmpty>{reqRows.length ? 'Select a requisition.' : 'Nothing to show.'}</HmsEmpty>;
              const meta = REQUISITION_STATUS_META[req.status] || REQUISITION_STATUS_META.DRAFT;
              return (
                <>
                  <HmsDetailHeader icon={Briefcase} title={req.title} badge={pill(meta.tone, meta.label)} subtitle={`${req.code} · ${req.department.name}`} />
                  <HmsDetailBody>
                    <HmsSection title="Vacancy">
                      <HmsRow label="Role" value={req.roleLabel || req.role} />
                      <HmsRow label="Engagement" value={req.engagementLabel} />
                      <HmsRow label="Openings" hint={`${req.activeCandidatesCount} candidate(s) in pipeline · ${req.applicationsCount} application(s)`} value={`${req.filledCount} / ${req.openingsCount} filled`} />
                      <HmsRow label="Target date" value={formatDate(req.targetDate)} />
                      <HmsRow label="Minimum experience" value={`${req.minExperienceYears} yrs`} />
                      <HmsRow label="Qualification" value={req.qualification || '—'} last />
                    </HmsSection>
                    <HmsSection title="Sanction">
                      <HmsRow label="Requested" hint={`by ${req.requestedBy}`} value={formatDate(req.requestedAt)} />
                      <HmsRow label="Justification" hint={req.justification || '—'} value="" />
                      <HmsRow label={req.status === 'REJECTED' ? 'Rejected' : 'Sanctioned'} hint={req.decisionNote || undefined} value={req.sanctionedBy ? `${req.sanctionedBy} · ${formatDate(req.sanctionedAt)}` : '—'} last />
                    </HmsSection>
                  </HmsDetailBody>
                  {((req.status === 'PENDING_APPROVAL' && canSanction) || (req.status === 'APPROVED' && canManage)) && (
                    <HmsDetailFooter>
                      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                        {req.status === 'PENDING_APPROVAL' && canSanction && <>
                          <HmsButton variant="primary" icon={Check} onClick={() => { setSanctionItem({ req, approve: true }); setSanctionNote(''); setSanctionError(null); }}>Sanction</HmsButton>
                          <HmsButton variant="danger" icon={X} onClick={() => { setSanctionItem({ req, approve: false }); setSanctionNote(''); setSanctionError(null); }}>Reject</HmsButton>
                        </>}
                        {req.status === 'APPROVED' && canManage && <HmsButton icon={UserPlus} onClick={() => { setCandReqId(req.id); setIsAddCandidateOpen(true); }}>Add candidate</HmsButton>}
                      </div>
                    </HmsDetailFooter>
                  )}
                </>
              );
            }} />
        )}
        {activeSubtab === 'PIPELINE' && (
          <HmsMasterDetail listId="hr-candidates" title="Candidate pipeline" total={candidates.length} rows={appRows} search={searchQuery} onSearch={setSearchQuery}
            description="Applicants against sanctioned requisitions, from screening through interview and offer to joining."
            searchPlaceholder="Search name, e-mail, code or position"
            pills={[{ key: 'all', label: 'All', count: filteredCandidates.length }, ...HR_STAGE_GROUPS.map((g) => ({ key: g.key, label: g.label, count: filteredCandidates.filter((c) => hrStageGroup(c.stage) === g.key).length }))]}
            activePill={stageGroup} onPill={(k) => { setStageGroup(k); setPickedApp(null); }} selectedKey={appKey} onSelect={setPickedApp}
            leftExtra={deptSelect}
            headerAction={<div style={{ display: 'flex', gap: '8px' }}>{refresh}{canManage && <HmsButton icon={UserPlus} onClick={() => { const a = requisitions.find((r) => r.status === 'APPROVED'); setCandReqId(a?.id || requisitions[0]?.id || ''); setIsAddCandidateOpen(true); }}>Add candidate</HmsButton>}</div>}
            layout="table" tableHeaders={{ title: 'Candidate', metaLeft: 'Position', metaRight: 'Applied', badge: 'Stage' }}
            primaryLabel="open" detailLabel="Candidate" emptyText="No candidates match."
            renderDetail={() => {
              if (!app) return <HmsEmpty>{appRows.length ? 'Select a candidate.' : 'Nothing to show.'}</HmsEmpty>;
              const meta = CANDIDATE_STAGE_META[app.stage] || CANDIDATE_STAGE_META.APPLIED;
              return (
                <>
                  <HmsDetailHeader avatar={initialsOf(app.candidate.fullName)} title={app.candidate.fullName} badge={pill(meta.tone, meta.label)} subtitle={app.candidate.candidateCode} />
                  <HmsDetailBody>
                    <HmsSection title="Candidate">
                      <HmsRow label="Position" value={`${app.requisition.title} (${app.requisition.department.code})`} />
                      <HmsRow label="Contact" value={`${app.candidate.email} · ${app.candidate.phone || 'no phone'}`} />
                      <HmsRow label="Experience" value={`${app.candidate.totalExperienceYears} yrs${app.candidate.currentEmployer ? ` at ${app.candidate.currentEmployer}` : ''}`} />
                      <HmsRow label="Qualification" value={app.candidate.highestQualification || '—'} />
                      <HmsRow label="Applied" value={formatDate(app.createdAt)} />
                      <HmsRow label="Interviews" value={app.interviews.length ? `${app.interviews.length} round(s) evaluated` : 'None yet'} />
                      <HmsRow label="Offer" value={app.offer ? hrSentence(app.offer.status.charAt(0) + app.offer.status.slice(1).toLowerCase()) : 'None yet'} last />
                    </HmsSection>
                  </HmsDetailBody>
                  <HmsDetailFooter>
                    <HmsButton variant="primary" icon={ArrowRight} onClick={() => setSelectedApp(app)}>Open candidacy</HmsButton>
                  </HmsDetailFooter>
                </>
              );
            }} />
        )}
        {activeSubtab === 'WORKFORCE_PLAN' && (
          <HmsTable<PlanRow> caption="Headcount sanctioned and filled, by department" showCaption columns={planCols} rows={plan} rowKey={(d) => d.code}
            empty="No departmental workforce plans yet." />
        )}
        {dialogs}
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* KPI Stat Strip */}
      <div
        style={{
          ...PANEL,
          padding: '20px 24px',
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
          gap: '20px',
          alignItems: 'center',
          background: 'linear-gradient(180deg, #ffffff 0%, #f8fafc 100%)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px', borderRight: '1px solid #e2e8f0', paddingRight: '16px' }}>
          <div
            style={{
              width: '50px',
              height: '50px',
              borderRadius: '12px',
              backgroundColor: '#eff6ff',
              border: '1px solid #bfdbfe',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#2563eb',
            }}
          >
            <Briefcase size={26} />
          </div>
          <div>
            <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>
              Sanctioned Headcount
            </div>
            <div style={{ fontSize: '24px', fontWeight: 800, color: '#0f172a' }}>
              {kpis.totalSanctioned}
            </div>
            <div style={{ fontSize: '12px', color: '#16a34a' }}>
              {kpis.filledCount} positions filled
            </div>
          </div>
        </div>

        <div>
          <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>
            Open Vacancies
          </div>
          <div style={{ fontSize: '22px', fontWeight: 700, color: kpis.activeVacancies > 0 ? '#d97706' : '#1e293b' }}>
            {kpis.activeVacancies}
          </div>
          <div style={{ fontSize: '12px', color: '#64748b' }}>
            {kpis.pendingSanction > 0 ? `${kpis.pendingSanction} pending sanction` : 'All sanctioned'}
          </div>
        </div>

        <div>
          <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>
            In Active Pipeline
          </div>
          <div style={{ fontSize: '22px', fontWeight: 700, color: '#2563eb' }}>
            {kpis.inPipeline}
          </div>
          <div style={{ fontSize: '12px', color: '#64748b' }}>
            {kpis.interviewsCount} in interview stages
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>
              Offers &amp; Joined
            </span>
            <span style={{ fontSize: '12px', fontWeight: 700, color: '#16a34a' }}>
              {kpis.joinedCount} Onboarded
            </span>
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <HmsButton
              size="sm"
              variant="primary"
              icon={Plus}
              onClick={() => {
                setRaiseDeptCode(raiseDepts[0]?.code || '');
                setIsRaiseModalOpen(true);
              }}
            >
              Raise Requisition
            </HmsButton>
            <HmsButton
              size="sm"
              icon={UserPlus}
              onClick={() => {
                const approvedReq = requisitions.find((r) => r.status === 'APPROVED');
                setCandReqId(approvedReq?.id || requisitions[0]?.id || '');
                setIsAddCandidateOpen(true);
              }}
            >
              Add Candidate
            </HmsButton>
          </div>
        </div>
      </div>

      {/* Subtab Navigation and Filter Bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '12px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <button
            onClick={() => setActiveSubtab('REQUISITIONS')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 16px',
              borderRadius: '8px',
              fontSize: '13px',
              fontWeight: 700,
              border: activeSubtab === 'REQUISITIONS' ? '1px solid #2563eb' : '1px solid #e2e8f0',
              backgroundColor: activeSubtab === 'REQUISITIONS' ? '#eff6ff' : '#ffffff',
              color: activeSubtab === 'REQUISITIONS' ? '#1d4ed8' : '#64748b',
              cursor: 'pointer',
            }}
          >
            <Briefcase size={15} />
            <span>Job Requisitions ({requisitions.length})</span>
          </button>

          <button
            onClick={() => setActiveSubtab('PIPELINE')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 16px',
              borderRadius: '8px',
              fontSize: '13px',
              fontWeight: 700,
              border: activeSubtab === 'PIPELINE' ? '1px solid #2563eb' : '1px solid #e2e8f0',
              backgroundColor: activeSubtab === 'PIPELINE' ? '#eff6ff' : '#ffffff',
              color: activeSubtab === 'PIPELINE' ? '#1d4ed8' : '#64748b',
              cursor: 'pointer',
            }}
          >
            <Users size={15} />
            <span>Candidate Pipeline ({candidates.length})</span>
          </button>

          <button
            onClick={() => setActiveSubtab('WORKFORCE_PLAN')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 16px',
              borderRadius: '8px',
              fontSize: '13px',
              fontWeight: 700,
              border: activeSubtab === 'WORKFORCE_PLAN' ? '1px solid #2563eb' : '1px solid #e2e8f0',
              backgroundColor: activeSubtab === 'WORKFORCE_PLAN' ? '#eff6ff' : '#ffffff',
              color: activeSubtab === 'WORKFORCE_PLAN' ? '#1d4ed8' : '#64748b',
              cursor: 'pointer',
            }}
          >
            <TrendingUp size={15} />
            <span>Workforce Planning</span>
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <button
            onClick={() => void loadData(true)}
            disabled={refreshing}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 12px',
              borderRadius: '8px',
              border: '1px solid #e2e8f0',
              backgroundColor: '#ffffff',
              color: '#334155',
              fontSize: '13px',
              fontWeight: 600,
              cursor: refreshing ? 'not-allowed' : 'pointer',
            }}
          >
            <RefreshCw size={14} style={{ animation: refreshing ? 'spin 1s linear infinite' : 'none' }} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* SUBTAB 1: JOB REQUISITIONS */}
      {activeSubtab === 'REQUISITIONS' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {/* Filter Bar */}
          <div
            style={{
              ...PANEL,
              padding: '14px 18px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px',
              flexWrap: 'wrap',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flex: 1, minWidth: '240px' }}>
              <Search size={16} color="#94a3b8" />
              <input
                aria-label="Search requisitions"
                placeholder="Search requisition title, code, role…"
                style={{ ...INPUT, height: '36px', maxWidth: '360px' }}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <select
                aria-label="Filter by department"
                style={{ ...INPUT, height: '36px', width: 'auto', minWidth: '180px' }}
                value={selectedDept}
                onChange={(e) => setSelectedDept(e.target.value)}
              >
                <option value="">All Departments</option>
                {departmentsList.map((d) => (
                  <option key={d.code} value={d.code}>
                    {d.name}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by requisition status"
                style={{ ...INPUT, height: '36px', width: 'auto', minWidth: '160px' }}
                value={reqStatusFilter}
                onChange={(e) => setReqStatusFilter(e.target.value)}
              >
                <option value="ALL">All Requisition Statuses</option>
                <option value="PENDING_APPROVAL">Pending Sanction</option>
                <option value="APPROVED">Sanctioned &amp; Active</option>
                <option value="FILLED">Positions Filled</option>
                <option value="REJECTED">Rejected</option>
              </select>
            </div>
          </div>

          {/* Table */}
          <div style={{ ...PANEL, overflow: 'hidden' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
              <thead>
                <tr style={{ backgroundColor: '#f8fafc', borderBottom: '1px solid #e2e8f0', textAlign: 'left', color: '#64748b' }}>
                  <th style={{ padding: '12px 18px', fontWeight: 700 }}>Position &amp; Requisition</th>
                  <th style={{ padding: '12px 14px', fontWeight: 700 }}>Department &amp; Type</th>
                  <th style={{ padding: '12px 14px', fontWeight: 700 }}>Headcount</th>
                  <th style={{ padding: '12px 14px', fontWeight: 700 }}>Status</th>
                  <th style={{ padding: '12px 14px', fontWeight: 700 }}>Target Date</th>
                  <th style={{ padding: '12px 18px', textAlign: 'right', fontWeight: 700 }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredRequisitions.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ padding: '36px 0', textAlign: 'center' }}>
                      <HmsEmpty>No job requisitions match the selected filters.</HmsEmpty>
                    </td>
                  </tr>
                ) : (
                  filteredRequisitions.map((req) => {
                    const meta = REQUISITION_STATUS_META[req.status] || REQUISITION_STATUS_META.DRAFT;
                    return (
                      <tr
                        key={req.id}
                        style={{ borderBottom: '1px solid #f1f5f9', transition: 'background-color 0.1s ease' }}
                        onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = '#fafafa')}
                        onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                      >
                        <td style={{ padding: '12px 18px' }}>
                          <div style={{ fontWeight: 600, color: '#0f172a' }}>{req.title}</div>
                          <div style={{ fontSize: '11px', color: '#64748b', fontFamily: 'monospace' }}>
                            {req.code} · by {req.requestedBy}
                          </div>
                        </td>

                        <td style={{ padding: '12px 14px' }}>
                          <div style={{ fontWeight: 500, color: '#1e293b' }}>{req.department.name}</div>
                          <div style={{ fontSize: '11px', color: '#64748b' }}>
                            {req.engagementLabel} · {req.roleLabel || req.role}
                          </div>
                        </td>

                        <td style={{ padding: '12px 14px' }}>
                          <div style={{ fontWeight: 700, color: req.filledCount >= req.openingsCount ? '#16a34a' : '#d97706' }}>
                            {req.filledCount} / {req.openingsCount} Filled
                          </div>
                          <div style={{ fontSize: '11px', color: '#64748b' }}>
                            {req.activeCandidatesCount} candidate(s) in pipeline
                          </div>
                        </td>

                        <td style={{ padding: '12px 14px' }}>
                          <HmsBadge tone={meta.tone} dot>
                            {meta.label}
                          </HmsBadge>
                          {req.sanctionedBy && (
                            <div style={{ fontSize: '10px', color: '#64748b', marginTop: '2px' }}>
                              Sanctioned by {req.sanctionedBy}
                            </div>
                          )}
                        </td>

                        <td style={{ padding: '12px 14px', color: '#334155' }}>
                          {formatDate(req.targetDate)}
                        </td>

                        <td style={{ padding: '12px 18px', textAlign: 'right' }}>
                          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '6px' }}>
                            {req.status === 'PENDING_APPROVAL' && (
                              <HmsButton
                                size="sm"
                                variant="primary"
                                onClick={() => {
                                  setSanctionItem({ req, approve: true });
                                  setSanctionNote('');
                                  setSanctionError(null);
                                }}
                              >
                                Sanction
                              </HmsButton>
                            )}
                            {req.status === 'APPROVED' && (
                              <HmsButton
                                size="sm"
                                onClick={() => {
                                  setCandReqId(req.id);
                                  setIsAddCandidateOpen(true);
                                }}
                              >
                                + Candidate
                              </HmsButton>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SUBTAB 2: CANDIDATE PIPELINE (ATS) */}
      {activeSubtab === 'PIPELINE' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {/* Filters Bar */}
          <div
            style={{
              ...PANEL,
              padding: '14px 18px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px',
              flexWrap: 'wrap',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flex: 1, minWidth: '240px' }}>
              <Search size={16} color="#94a3b8" />
              <input
                aria-label="Search candidates"
                placeholder="Search candidate name, email, qualification…"
                style={{ ...INPUT, height: '36px', maxWidth: '360px' }}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <select
                aria-label="Filter by department"
                style={{ ...INPUT, height: '36px', width: 'auto', minWidth: '180px' }}
                value={selectedDept}
                onChange={(e) => setSelectedDept(e.target.value)}
              >
                <option value="">All Departments</option>
                {departmentsList.map((d) => (
                  <option key={d.code} value={d.code}>
                    {d.name}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by pipeline stage"
                style={{ ...INPUT, height: '36px', width: 'auto', minWidth: '170px' }}
                value={stageFilter}
                onChange={(e) => setStageFilter(e.target.value)}
              >
                <option value="ALL">All Pipeline Stages</option>
                <option value="APPLIED">Applied / Screening</option>
                <option value="SHORTLISTED">Shortlisted</option>
                <option value="INTERVIEW_SCHEDULED">Interview Scheduled</option>
                <option value="INTERVIEW_PASSED">Interview Recommended</option>
                <option value="OFFER_EXTENDED">Offer Extended</option>
                <option value="OFFER_ACCEPTED">Offer Accepted</option>
                <option value="JOINED">Joined &amp; Onboarded</option>
                <option value="REJECTED">Rejected</option>
              </select>
            </div>
          </div>

          {/* Candidates Grid / List */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(360px, 1fr))', gap: '16px' }}>
            {filteredCandidates.length === 0 ? (
              <div style={{ gridColumn: '1 / -1', padding: '36px 0', textAlign: 'center', ...PANEL }}>
                <HmsEmpty>No candidate applications match the selected pipeline filters.</HmsEmpty>
              </div>
            ) : (
              filteredCandidates.map((app) => {
                const meta = CANDIDATE_STAGE_META[app.stage] || CANDIDATE_STAGE_META.APPLIED;
                return (
                  <div
                    key={app.id}
                    style={{
                      ...PANEL,
                      padding: '18px 20px',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      gap: '14px',
                      transition: 'border-color 0.15s ease',
                    }}
                  >
                    <div>
                      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '8px', marginBottom: '8px' }}>
                        <span
                          style={{
                            backgroundColor: meta.bg,
                            color: meta.color,
                            border: `1px solid ${meta.border}`,
                            borderRadius: '6px',
                            padding: '2px 8px',
                            fontSize: '11px',
                            fontWeight: 700,
                          }}
                        >
                          {meta.label}
                        </span>
                        <span style={{ fontSize: '11px', color: '#64748b' }}>
                          Applied {formatDate(app.createdAt)}
                        </span>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <div
                          style={{
                            width: '36px',
                            height: '36px',
                            borderRadius: '8px',
                            backgroundColor: '#eff6ff',
                            color: '#1d4ed8',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontWeight: 700,
                            fontSize: '13px',
                          }}
                        >
                          {initialsOf(app.candidate.fullName)}
                        </div>
                        <div>
                          <h4 style={{ margin: 0, fontSize: '15px', fontWeight: 700, color: '#0f172a' }}>
                            {app.candidate.fullName}
                          </h4>
                          <div style={{ fontSize: '12px', color: '#64748b' }}>
                            {app.candidate.email} · {app.candidate.phone || 'No phone'}
                          </div>
                        </div>
                      </div>

                      <div style={{ marginTop: '12px', display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px' }}>
                        <div style={{ color: '#334155' }}>
                          <strong style={{ color: '#64748b' }}>Position:</strong> {app.requisition.title} ({app.requisition.department.code})
                        </div>
                        <div style={{ color: '#334155' }}>
                          <strong style={{ color: '#64748b' }}>Experience:</strong> {app.candidate.totalExperienceYears} yrs
                          {app.candidate.currentEmployer ? ` at ${app.candidate.currentEmployer}` : ''}
                        </div>
                        {app.candidate.highestQualification && (
                          <div style={{ color: '#334155' }}>
                            <strong style={{ color: '#64748b' }}>Qualification:</strong> {app.candidate.highestQualification}
                          </div>
                        )}
                        {app.interviews.length > 0 && (
                          <div style={{ marginTop: '4px', fontSize: '11px', color: '#059669', fontWeight: 600 }}>
                            ✓ {app.interviews.length} interview round(s) evaluated
                          </div>
                        )}
                        {app.offer && (
                          <div style={{ marginTop: '4px', fontSize: '11px', color: '#7c3aed', fontWeight: 600 }}>
                            ★ Offer extended ({app.offer.status})
                          </div>
                        )}
                      </div>
                    </div>

                    <div style={{ borderTop: '1px solid #f1f5f9', paddingTop: '12px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <span style={{ fontSize: '11px', color: '#64748b', fontFamily: 'monospace' }}>
                        {app.candidate.candidateCode}
                      </span>
                      <HmsButton size="sm" onClick={() => setSelectedApp(app)}>
                        Inspect &amp; Advance
                      </HmsButton>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* SUBTAB 3: WORKFORCE PLANNING & HEADCOUNT REGISTER */}
      {activeSubtab === 'WORKFORCE_PLAN' && (
        <div style={{ ...PANEL, overflow: 'hidden' }}>
          <div style={{ padding: '16px 20px', borderBottom: '1px solid #e2e8f0', backgroundColor: '#f8fafc' }}>
            <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 700, color: '#0f172a' }}>
              Hospital Departmental Headcount Sanctions &amp; Fulfillment
            </h3>
            <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
              Tracks authorized openings sanctioned by Hospital Administration against filled positions and current candidate pipelines.
            </div>
          </div>

          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
            <thead>
              <tr style={{ backgroundColor: '#ffffff', borderBottom: '1px solid #e2e8f0', textAlign: 'left', color: '#64748b' }}>
                <th style={{ padding: '12px 18px', fontWeight: 700 }}>Department</th>
                <th style={{ padding: '12px 14px', fontWeight: 700 }}>Sanctioned Headcount</th>
                <th style={{ padding: '12px 14px', fontWeight: 700 }}>Filled Positions</th>
                <th style={{ padding: '12px 14px', fontWeight: 700 }}>Open Vacancies</th>
                <th style={{ padding: '12px 14px', fontWeight: 700 }}>Active Pipeline</th>
                <th style={{ padding: '12px 18px', textAlign: 'right', fontWeight: 700 }}>Fulfillment Rate</th>
              </tr>
            </thead>
            <tbody>
              {overview?.departments.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ padding: '36px 0', textAlign: 'center' }}>
                    <HmsEmpty>No departmental workforce plans configured yet.</HmsEmpty>
                  </td>
                </tr>
              ) : (
                overview?.departments.map((dept) => {
                  const rate = dept.sanctionedCount > 0 ? Math.round((dept.filledCount / dept.sanctionedCount) * 100) : 100;
                  return (
                    <tr
                      key={dept.departmentCode}
                      style={{ borderBottom: '1px solid #f1f5f9' }}
                    >
                      <td style={{ padding: '12px 18px' }}>
                        <div style={{ fontWeight: 600, color: '#0f172a' }}>{dept.departmentName}</div>
                        <div style={{ fontSize: '11px', color: '#64748b' }}>{dept.departmentCode}</div>
                      </td>

                      <td style={{ padding: '12px 14px', fontWeight: 600, color: '#1e293b' }}>
                        {dept.sanctionedCount}
                      </td>

                      <td style={{ padding: '12px 14px', fontWeight: 600, color: '#16a34a' }}>
                        {dept.filledCount}
                      </td>

                      <td style={{ padding: '12px 14px', fontWeight: 600, color: dept.openVacancies > 0 ? '#dc2626' : '#64748b' }}>
                        {dept.openVacancies}
                      </td>

                      <td style={{ padding: '12px 14px', color: '#2563eb', fontWeight: 600 }}>
                        {dept.pipelineCount} candidate(s)
                      </td>

                      <td style={{ padding: '12px 18px', textAlign: 'right' }}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                          <span style={{ fontWeight: 700, color: rate >= 90 ? '#16a34a' : rate >= 70 ? '#d97706' : '#dc2626' }}>
                            {rate}%
                          </span>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {dialogs}
    </div>
  );
};
