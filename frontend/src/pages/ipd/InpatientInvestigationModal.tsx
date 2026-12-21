import React, { useState, useEffect } from 'react';
import {
  X,
  FlaskConical,
  Activity,
  AlertTriangle,
  FileText,
  CheckCircle2,
  PhoneCall,
  QrCode,
  ShieldAlert,
  Send,
  Radio,
  Clock,
  Sparkles,
  ChevronRight,
  UserCheck,
} from 'lucide-react';
import {
  InpatientAdmissionRecord,
  InpatientInvestigationOrderRecord,
  ipdService,
} from '../../services/ipdService';

interface InpatientInvestigationModalProps {
  isOpen: boolean;
  onClose: () => void;
  admission: InpatientAdmissionRecord | null;
  onUpdated?: () => void;
}

export const InpatientInvestigationModal: React.FC<InpatientInvestigationModalProps> = ({
  isOpen,
  onClose,
  admission,
  onUpdated,
}) => {
  const [activeTab, setActiveTab] = useState<'ORDERS' | 'PHLEBOTOMY' | 'CRITICAL' | 'REPORTS'>('ORDERS');
  const [orders, setOrders] = useState<InpatientInvestigationOrderRecord[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [successMsg, setSuccessMsg] = useState<string>('');

  // New Order Form state
  const [orderType, setOrderType] = useState<'LAB' | 'RADIOLOGY'>('LAB');
  const [priority, setPriority] = useState<'ROUTINE' | 'URGENT' | 'STAT_EMERGENCY'>('ROUTINE');
  const [isBedsidePortable, setIsBedsidePortable] = useState<boolean>(false);
  const [testName, setTestName] = useState<string>('');
  // Lab tests come from the Lab catalog: the Lab collects, reports and signs them, and the result returns here
  const [catalog, setCatalog] = useState<{ id: string; testCode: string; name: string; category: string }[]>([]);
  const [studies, setStudies] = useState<{ id: string; code: string; name: string; modality: string }[]>([]);
  useEffect(() => {
    ipdService.labCatalog().then(setCatalog).catch(() => setCatalog([]));
    ipdService.radiologyCatalog().then(setStudies).catch(() => setStudies([]));
  }, []);
  const catalogMatch = catalog.find((t) => t.name === testName || t.testCode === testName);
  const studyMatch = studies.find((t) => t.name === testName || t.code === testName);
  const [clinicalIndication, setClinicalIndication] = useState<string>('');

  // Bedside Phlebotomy scan confirmation state
  const [selectedCollectOrder, setSelectedCollectOrder] = useState<InpatientInvestigationOrderRecord | null>(null);
  const [wristbandScanned, setWristbandScanned] = useState<boolean>(false);
  const [scanBarcodeValue, setScanBarcodeValue] = useState<string>('');

  // Critical Value Telephone Read-Back state
  const [selectedCriticalOrder, setSelectedCriticalOrder] = useState<InpatientInvestigationOrderRecord | null>(null);
  const [readBackConfirmed, setReadBackConfirmed] = useState<boolean>(false);
  const [doctorNotifiedName, setDoctorNotifiedName] = useState<string>('');

  // Report details viewer state
  const [selectedReportOrder, setSelectedReportOrder] = useState<InpatientInvestigationOrderRecord | null>(null);

  useEffect(() => {
    if (isOpen && admission) {
      loadOrders();
    }
  }, [isOpen, admission]);

  const loadOrders = async () => {
    if (!admission) return;
    setLoading(true);
    setErrorMsg('');
    try {
      const data = await ipdService.getInvestigationOrders(admission.id);
      setOrders(data);
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.error || err.message || 'Failed to load investigation orders.');
    } finally {
      setLoading(false);
    }
  };

  const handleCreateOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!admission) return;
    if (!testName.trim()) {
      setErrorMsg('Investigation test name is required.');
      return;
    }

    setSubmitting(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      await ipdService.createInvestigationOrder(admission.id, {
        orderType,
        priority,
        isBedsidePortable,
        testName: testName.trim(),
        ...(orderType === 'LAB' && catalogMatch ? { labTestId: catalogMatch.id, testCode: catalogMatch.testCode } : {}),
        ...(orderType === 'RADIOLOGY' && studyMatch ? { studyId: studyMatch.id, studyCode: studyMatch.code } : {}),
        clinicalIndication: clinicalIndication.trim(),
      });
      setSuccessMsg(`Order for ${testName} created successfully.`);
      setTestName('');
      setClinicalIndication('');
      setIsBedsidePortable(false);
      setPriority('ROUTINE');
      await loadOrders();
      if (onUpdated) onUpdated();
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.error || err.message || 'Failed to submit investigation order.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmCollection = async () => {
    if (!selectedCollectOrder) return;
    if (!wristbandScanned) {
      setErrorMsg('Mandatory Patient UHID Wristband scan confirmation required prior to specimen collection.');
      return;
    }

    setSubmitting(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      await ipdService.collectInvestigationSample(selectedCollectOrder.id, {
        wristbandScannedVerified: true,
        sampleBarcode: scanBarcodeValue || selectedCollectOrder.sampleBarcode,
      });
      setSuccessMsg(`Bedside specimen for ${selectedCollectOrder.testName} marked collected.`);
      setSelectedCollectOrder(null);
      setWristbandScanned(false);
      setScanBarcodeValue('');
      await loadOrders();
      if (onUpdated) onUpdated();
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.error || err.message || 'Failed to confirm sample collection.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAcknowledgeCritical = async () => {
    if (!selectedCriticalOrder) return;
    if (!readBackConfirmed) {
      setErrorMsg('NABH Compliance: Telephone verbal read-back confirmation is required.');
      return;
    }
    if (!doctorNotifiedName.trim()) {
      setErrorMsg('Please enter the name of the consultant doctor verbally informed.');
      return;
    }

    setSubmitting(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      await ipdService.acknowledgeCriticalInvestigationAlert(selectedCriticalOrder.id, {
        criticalReadBackConfirmed: true,
        criticalDoctorNotified: doctorNotifiedName.trim(),
      });
      setSuccessMsg(`Critical alert acknowledged with verbal telephone read-back.`);
      setSelectedCriticalOrder(null);
      setReadBackConfirmed(false);
      setDoctorNotifiedName('');
      await loadOrders();
      if (onUpdated) onUpdated();
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.error || err.message || 'Failed to acknowledge critical alert.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen || !admission) return null;

  const criticalOrders = orders.filter((o) => o.isCritical && !o.criticalAcknowledgedAt);
  const pendingCollection = orders.filter((o) => o.status === 'ORDERED' && o.orderType === 'LAB');
  const completedOrders = orders.filter((o) => o.status === 'COMPLETED');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="relative w-full max-w-5xl max-h-[92vh] flex flex-col bg-slate-900 border border-slate-700/80 rounded-2xl shadow-2xl overflow-hidden text-slate-100">
        
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-700/80 bg-slate-800/80">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-cyan-500/20 text-cyan-400 border border-cyan-500/30">
              <FlaskConical className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-xl font-bold tracking-tight text-white">Inpatient Investigations & Bedside Diagnostics</h2>
                <span className="px-2 py-0.5 text-xs font-semibold rounded-full bg-cyan-950 text-cyan-300 border border-cyan-700/50">
                  Phase 6 Lab & Radiology
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Bedside Phlebotomy • Mobile X-Ray / Portable USG • Critical Value Verbal Read-Back Protocol
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-700/50 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Patient Demographics Strip */}
        <div className="px-6 py-2.5 bg-slate-800/40 border-b border-slate-700/60 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-4">
            <div>
              <span className="text-slate-400">Patient: </span>
              <span className="font-semibold text-slate-100">{admission.patientName}</span>
              <span className="text-slate-400 ml-1">({admission.patientGender}, {admission.patientAge ?? 'N/A'}y)</span>
            </div>
            <div>
              <span className="text-slate-400">UHID: </span>
              <span className="font-mono font-medium text-cyan-300">{admission.uhid}</span>
            </div>
            <div>
              <span className="text-slate-400">Ward & Bed: </span>
              <span className="font-medium text-amber-300">{admission.wardName} • Bed {admission.bedNumber}</span>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div>
              <span className="text-slate-400">Admitting Doctor: </span>
              <span className="text-slate-200">{admission.doctor}</span>
            </div>
          </div>
        </div>

        {/* Critical Alert Warning Banner */}
        {criticalOrders.length > 0 && (
          <div className="px-6 py-3 bg-rose-950/80 border-b border-rose-600/60 flex items-center justify-between text-rose-200 animate-pulse">
            <div className="flex items-center gap-3">
              <ShieldAlert className="w-6 h-6 text-rose-400 flex-shrink-0" />
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-rose-300">
                  Critical Panic Value Alert Requiring Verbal Telephone Read-Back ({criticalOrders.length})
                </p>
                <p className="text-xs text-rose-100 mt-0.5">
                  {criticalOrders[0].testName}: {criticalOrders[0].criticalAlertDetails || 'Urgent critical result reported'}
                </p>
              </div>
            </div>
            <button
              onClick={() => {
                setSelectedCriticalOrder(criticalOrders[0]);
                setActiveTab('CRITICAL');
              }}
              className="px-3 py-1.5 text-xs font-bold rounded-lg bg-rose-600 hover:bg-rose-500 text-white shadow-lg transition-colors flex items-center gap-1.5"
            >
              <PhoneCall className="w-3.5 h-3.5" />
              Perform Verbal Read-Back
            </button>
          </div>
        )}

        {/* Global Notifications */}
        {errorMsg && (
          <div className="mx-6 mt-3 px-4 py-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 flex-shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
        {successMsg && (
          <div className="mx-6 mt-3 px-4 py-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        {/* Navigation Tabs */}
        <div className="flex border-b border-slate-700/80 px-6 bg-slate-900/50">
          <button
            onClick={() => setActiveTab('ORDERS')}
            className={`py-3 px-4 text-xs font-semibold border-b-2 transition-all flex items-center gap-2 ${
              activeTab === 'ORDERS'
                ? 'border-cyan-400 text-cyan-400 bg-cyan-950/30'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Activity className="w-4 h-4" />
            Orders & Requisitions ({orders.length})
          </button>
          <button
            onClick={() => setActiveTab('PHLEBOTOMY')}
            className={`py-3 px-4 text-xs font-semibold border-b-2 transition-all flex items-center gap-2 ${
              activeTab === 'PHLEBOTOMY'
                ? 'border-cyan-400 text-cyan-400 bg-cyan-950/30'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <QrCode className="w-4 h-4" />
            Bedside Phlebotomy Worklist ({pendingCollection.length})
          </button>
          <button
            onClick={() => setActiveTab('CRITICAL')}
            className={`py-3 px-4 text-xs font-semibold border-b-2 transition-all flex items-center gap-2 ${
              activeTab === 'CRITICAL'
                ? 'border-rose-400 text-rose-400 bg-rose-950/30'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <PhoneCall className="w-4 h-4" />
            Critical Value Escalations {criticalOrders.length > 0 && `(${criticalOrders.length} Urgent)`}
          </button>
          <button
            onClick={() => setActiveTab('REPORTS')}
            className={`py-3 px-4 text-xs font-semibold border-b-2 transition-all flex items-center gap-2 ${
              activeTab === 'REPORTS'
                ? 'border-emerald-400 text-emerald-400 bg-emerald-950/30'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <FileText className="w-4 h-4" />
            Results & Signed Reports ({completedOrders.length})
          </button>
        </div>

        {/* Tab Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          
          {/* TAB 1: ORDERS & REQUISITIONS */}
          {activeTab === 'ORDERS' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              
              {/* Left Column: New Order Form */}
              <div className="lg:col-span-5 bg-slate-800/50 p-5 rounded-xl border border-slate-700/60 space-y-4">
                <div className="flex items-center justify-between border-b border-slate-700 pb-3">
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-cyan-400" />
                    Place Inpatient Investigation Order
                  </h3>
                </div>

                <form onSubmit={handleCreateOrder} className="space-y-4 text-xs">
                  {/* Order Type Toggle */}
                  <div>
                    <label className="block text-slate-300 font-medium mb-1.5">Investigation Modality</label>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setOrderType('LAB')}
                        className={`p-2.5 rounded-lg border flex items-center justify-center gap-2 font-medium transition-all ${
                          orderType === 'LAB'
                            ? 'bg-cyan-500/20 border-cyan-500 text-cyan-300'
                            : 'bg-slate-800 border-slate-700 text-slate-400 hover:border-slate-600'
                        }`}
                      >
                        <FlaskConical className="w-4 h-4" />
                        Laboratory
                      </button>
                      <button
                        type="button"
                        onClick={() => setOrderType('RADIOLOGY')}
                        className={`p-2.5 rounded-lg border flex items-center justify-center gap-2 font-medium transition-all ${
                          orderType === 'RADIOLOGY'
                            ? 'bg-purple-500/20 border-purple-500 text-purple-300'
                            : 'bg-slate-800 border-slate-700 text-slate-400 hover:border-slate-600'
                        }`}
                      >
                        <Radio className="w-4 h-4" />
                        Radiology / Imaging
                      </button>
                    </div>
                  </div>

                  {/* Priority Selector */}
                  <div>
                    <label className="block text-slate-300 font-medium mb-1.5">Priority & Urgency</label>
                    <div className="grid grid-cols-3 gap-2">
                      {(['ROUTINE', 'URGENT', 'STAT_EMERGENCY'] as const).map((p) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => setPriority(p)}
                          className={`p-2 rounded-lg border text-center font-medium transition-all ${
                            priority === p
                              ? p === 'STAT_EMERGENCY'
                                ? 'bg-rose-500/20 border-rose-500 text-rose-300 font-bold'
                                : p === 'URGENT'
                                ? 'bg-amber-500/20 border-amber-500 text-amber-300 font-bold'
                                : 'bg-cyan-500/20 border-cyan-500 text-cyan-300 font-bold'
                              : 'bg-slate-800 border-slate-700 text-slate-400 hover:border-slate-600'
                          }`}
                        >
                          {p === 'STAT_EMERGENCY' ? 'STAT' : p}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Bedside Portable Toggle */}
                  <div className="p-3 rounded-lg bg-slate-900/60 border border-slate-700/80">
                    <label className="flex items-start gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isBedsidePortable}
                        onChange={(e) => setIsBedsidePortable(e.target.checked)}
                        className="mt-0.5 rounded border-slate-600 text-cyan-500 focus:ring-cyan-400"
                      />
                      <div>
                        <span className="font-semibold text-slate-200">Bedside / Portable Service Requisition</span>
                        <p className="text-[11px] text-slate-400 mt-0.5">
                          Patient is non-ambulatory / ICU / Ward bound. Requisition mobile X-Ray, bedside ultrasound, or bedside phlebotomist sample draw.
                        </p>
                      </div>
                    </label>
                  </div>

                  {/* Test Name */}
                  <div>
                    <label className="block text-slate-300 font-medium mb-1">Investigation Name / Test Code *</label>
                    <input
                      type="text"
                      list={orderType === 'LAB' ? 'ipd-lab-catalog' : 'ipd-radiology-catalog'}
                      value={testName}
                      onChange={(e) => setTestName(e.target.value)}
                      placeholder={orderType === 'LAB' ? 'e.g. CBC, Serum Electrolytes, Arterial Blood Gas (ABG)' : 'e.g. Mobile Chest X-Ray AP, Bedside USG Abdomen (FAST)'}
                      className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-slate-200 placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
                    />
                  </div>

                  <datalist id="ipd-radiology-catalog">
                    {studies.map((t) => <option key={t.id} value={t.name}>{`${t.code} · ${t.modality}`}</option>)}
                  </datalist>
                  <datalist id="ipd-lab-catalog">
                    {catalog.map((t) => <option key={t.id} value={t.name}>{`${t.testCode} · ${t.category}`}</option>)}
                  </datalist>

                  {/* Clinical Indication */}
                  <div>
                    <label className="block text-slate-300 font-medium mb-1">Clinical Indication / Diagnostic Query</label>
                    <textarea
                      rows={2}
                      value={clinicalIndication}
                      onChange={(e) => setClinicalIndication(e.target.value)}
                      placeholder="e.g. Sudden hypotension, suspected acute GI re-bleed, evaluate pulmonary congestion..."
                      className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-slate-200 placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submitting || !testName.trim()}
                    className="w-full py-2.5 px-4 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-semibold text-xs shadow-lg transition-all flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    <Send className="w-4 h-4" />
                    {submitting ? 'Placing Order...' : 'Submit Inpatient Order'}
                  </button>
                </form>
              </div>

              {/* Right Column: Investigation Orders Table */}
              <div className="lg:col-span-7 bg-slate-800/30 p-5 rounded-xl border border-slate-700/60 space-y-4">
                <div className="flex items-center justify-between border-b border-slate-700 pb-3">
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <Activity className="w-4 h-4 text-cyan-400" />
                    Active Investigation Orders
                  </h3>
                  <span className="text-xs text-slate-400">{orders.length} Total</span>
                </div>

                {loading ? (
                  <div className="py-12 text-center text-slate-400 text-xs">Loading orders...</div>
                ) : orders.length === 0 ? (
                  <div className="py-12 text-center text-slate-500 text-xs">
                    No inpatient investigation orders recorded yet.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {orders.map((o) => (
                      <div
                        key={o.id}
                        className={`p-3.5 rounded-xl border transition-all ${
                          o.isCritical
                            ? 'bg-rose-950/20 border-rose-500/50'
                            : 'bg-slate-800/70 border-slate-700/60 hover:border-slate-600'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-mono text-xs text-cyan-400 font-semibold">{o.orderNumber}</span>
                              <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${
                                o.orderType === 'LAB' ? 'bg-cyan-950 text-cyan-300 border border-cyan-800' : 'bg-purple-950 text-purple-300 border border-purple-800'
                              }`}>
                                {o.orderType}
                              </span>
                              {o.priority === 'STAT_EMERGENCY' && (
                                <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-rose-950 text-rose-300 border border-rose-800 animate-pulse">
                                  STAT
                                </span>
                              )}
                              {o.isBedsidePortable && (
                                <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-950 text-amber-300 border border-amber-800">
                                  BEDSIDE PORTABLE
                                </span>
                              )}
                              {o.isCritical && (
                                <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-rose-600 text-white animate-bounce">
                                  CRITICAL ALERT
                                </span>
                              )}
                            </div>
                            <h4 className="text-sm font-bold text-slate-100">{o.testName}</h4>
                            {o.clinicalIndication && (
                              <p className="text-xs text-slate-400 italic">Indication: {o.clinicalIndication}</p>
                            )}
                            <div className="flex items-center gap-4 text-[11px] text-slate-400 pt-1">
                              <span>By: {o.orderedDoctorName || o.orderedByName || 'Attending Doctor'}</span>
                              <span>•</span>
                              <span>{new Date(o.orderedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                              {o.sampleBarcode && (
                                <>
                                  <span>•</span>
                                  <span className="font-mono text-slate-300">Barcode: {o.sampleBarcode}</span>
                                </>
                              )}
                            </div>
                          </div>

                          <div className="flex flex-col items-end gap-2">
                            <span className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
                              o.status === 'COMPLETED'
                                ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                                : o.status === 'SAMPLE_COLLECTED'
                                ? 'bg-blue-950 text-blue-300 border border-blue-800'
                                : o.status === 'IN_ANALYSIS'
                                ? 'bg-purple-950 text-purple-300 border border-purple-800'
                                : 'bg-slate-700 text-slate-300'
                            }`}>
                              {o.status.replace('_', ' ')}
                            </span>

                            {o.status === 'ORDERED' && o.orderType === 'LAB' && (
                              <button
                                onClick={() => {
                                  setSelectedCollectOrder(o);
                                  setActiveTab('PHLEBOTOMY');
                                }}
                                className="px-2.5 py-1 text-xs rounded bg-cyan-600 hover:bg-cyan-500 text-white font-medium flex items-center gap-1 transition-colors"
                              >
                                Collect Sample
                              </button>
                            )}

                            {o.status === 'COMPLETED' && (
                              <button
                                onClick={() => {
                                  setSelectedReportOrder(o);
                                  setActiveTab('REPORTS');
                                }}
                                className="px-2.5 py-1 text-xs rounded bg-slate-700 hover:bg-slate-600 text-slate-200 font-medium flex items-center gap-1 transition-colors"
                              >
                                View Report
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: BEDSIDE PHLEBOTOMY WORKLIST */}
          {activeTab === 'PHLEBOTOMY' && (
            <div className="space-y-6">
              <div className="bg-slate-800/40 p-4 rounded-xl border border-slate-700/60 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <QrCode className="w-4 h-4 text-cyan-400" />
                    Bedside Phlebotomy & Specimen Collection Worklist
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Mandatory UHID barcode scan verification on patient wristband prior to drawing blood samples (NABH Patient Identification Standard).
                  </p>
                </div>
                <span className="px-3 py-1 text-xs font-semibold rounded-full bg-cyan-950 text-cyan-300 border border-cyan-800">
                  {pendingCollection.length} Pending Collection
                </span>
              </div>

              {selectedCollectOrder && (
                <div className="bg-cyan-950/30 p-5 rounded-xl border border-cyan-500/50 space-y-4">
                  <div className="flex items-center justify-between border-b border-cyan-500/30 pb-3">
                    <h4 className="text-sm font-bold text-cyan-300 flex items-center gap-2">
                      <UserCheck className="w-4 h-4 text-cyan-400" />
                      Verify Specimen Collection for: {selectedCollectOrder.testName}
                    </h4>
                    <button
                      onClick={() => setSelectedCollectOrder(null)}
                      className="text-xs text-slate-400 hover:text-white"
                    >
                      Cancel
                    </button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                    <div>
                      <span className="text-slate-400">Order Ref:</span>
                      <p className="font-mono font-bold text-white">{selectedCollectOrder.orderNumber}</p>
                    </div>
                    <div>
                      <span className="text-slate-400">Sample Tube Barcode:</span>
                      <p className="font-mono font-bold text-cyan-300">{selectedCollectOrder.sampleBarcode || 'Generated on Collection'}</p>
                    </div>
                  </div>

                  <div className="p-4 rounded-lg bg-slate-900/80 border border-cyan-500/40 space-y-3">
                    <label className="flex items-center gap-3 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={wristbandScanned}
                        onChange={(e) => setWristbandScanned(e.target.checked)}
                        className="w-4 h-4 rounded border-cyan-500 text-cyan-500 focus:ring-cyan-400"
                      />
                      <div>
                        <span className="font-semibold text-white">Patient UHID Wristband Barcode Scanned & Identity Confirmed</span>
                        <p className="text-[11px] text-slate-400">
                          Verified barcode matches UHID: <span className="font-mono text-cyan-300">{admission.uhid}</span> ({admission.patientName})
                        </p>
                      </div>
                    </label>

                    <div className="pt-2">
                      <label className="block text-slate-300 text-xs font-medium mb-1">
                        Optional: Scan or Confirm Tube Barcode
                      </label>
                      <input
                        type="text"
                        value={scanBarcodeValue}
                        onChange={(e) => setScanBarcodeValue(e.target.value)}
                        placeholder={selectedCollectOrder.sampleBarcode || 'Scan tube barcode'}
                        className="w-full px-3 py-1.5 bg-slate-800 border border-slate-700 rounded text-xs text-slate-200 placeholder-slate-500 font-mono focus:border-cyan-400 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => setSelectedCollectOrder(null)}
                      className="px-4 py-2 text-xs rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-800"
                    >
                      Dismiss
                    </button>
                    <button
                      type="button"
                      disabled={submitting || !wristbandScanned}
                      onClick={handleConfirmCollection}
                      className="px-4 py-2 text-xs font-bold rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white shadow-lg transition-colors flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      {submitting ? 'Confirming...' : 'Confirm Bedside Collection'}
                    </button>
                  </div>
                </div>
              )}

              {pendingCollection.length === 0 ? (
                <div className="py-12 text-center text-slate-500 text-xs">
                  All laboratory specimens have been collected and dispatched to the pathology lab.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {pendingCollection.map((o) => (
                    <div
                      key={o.id}
                      className="p-4 rounded-xl bg-slate-800/60 border border-slate-700/80 flex flex-col justify-between gap-3"
                    >
                      <div>
                        <div className="flex items-center justify-between">
                          <span className="font-mono text-xs font-bold text-cyan-400">{o.orderNumber}</span>
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            o.priority === 'STAT_EMERGENCY' ? 'bg-rose-950 text-rose-300 border border-rose-800' : 'bg-slate-700 text-slate-300'
                          }`}>
                            {o.priority}
                          </span>
                        </div>
                        <h4 className="text-sm font-bold text-white mt-1">{o.testName}</h4>
                        <p className="text-xs text-slate-400 mt-0.5 font-mono">Barcode: {o.sampleBarcode}</p>
                      </div>

                      <button
                        onClick={() => setSelectedCollectOrder(o)}
                        className="w-full py-2 px-3 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-semibold text-xs transition-colors flex items-center justify-center gap-2"
                      >
                        <QrCode className="w-4 h-4" />
                        Verify UHID & Draw Sample
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: CRITICAL VALUE ESCALATIONS & VERBAL READ-BACK */}
          {activeTab === 'CRITICAL' && (
            <div className="space-y-6">
              <div className="bg-rose-950/40 p-4 rounded-xl border border-rose-600/60 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-rose-300 flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4 text-rose-400" />
                    Critical Panic Value Escalations (NABH / JCI Verbal Telephone Read-Back)
                  </h3>
                  <p className="text-xs text-rose-200 mt-0.5">
                    Lab critical panic values must be received via telephone read-back, confirmed word-for-word, and escalated immediately to the consultant physician.
                  </p>
                </div>
              </div>

              {selectedCriticalOrder && (
                <div className="bg-rose-950/60 p-5 rounded-xl border border-rose-500 space-y-4">
                  <div className="flex items-center justify-between border-b border-rose-500/40 pb-3">
                    <h4 className="text-sm font-bold text-rose-200 flex items-center gap-2">
                      <PhoneCall className="w-4 h-4 text-rose-400" />
                      Document Telephone Read-Back for: {selectedCriticalOrder.testName}
                    </h4>
                    <button
                      onClick={() => setSelectedCriticalOrder(null)}
                      className="text-xs text-rose-300 hover:text-white"
                    >
                      Cancel
                    </button>
                  </div>

                  <div className="p-3 bg-black/40 rounded-lg border border-rose-600/40 text-xs space-y-1">
                    <span className="text-rose-400 font-bold uppercase tracking-wider">Critical Panic Alert Reported:</span>
                    <p className="text-rose-100 font-medium">
                      {selectedCriticalOrder.criticalAlertDetails || 'Critical value flagged by Laboratory/Radiology'}
                    </p>
                  </div>

                  <div className="p-4 rounded-lg bg-slate-900/80 border border-rose-500/40 space-y-3">
                    <label className="flex items-start gap-3 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={readBackConfirmed}
                        onChange={(e) => setReadBackConfirmed(e.target.checked)}
                        className="mt-0.5 w-4 h-4 rounded border-rose-500 text-rose-600 focus:ring-rose-500"
                      />
                      <div>
                        <span className="font-semibold text-white">Telephone Verbal Read-Back Confirmed (Mandatory)</span>
                        <p className="text-[11px] text-slate-400 mt-0.5">
                          I certify that I verbally read back the complete patient UHID, test name, and critical value to the reporting laboratory technician/pathologist over the telephone.
                        </p>
                      </div>
                    </label>

                    <div className="pt-2">
                      <label className="block text-slate-300 text-xs font-medium mb-1">
                        Attending Consultant Doctor Notified *
                      </label>
                      <input
                        type="text"
                        value={doctorNotifiedName}
                        onChange={(e) => setDoctorNotifiedName(e.target.value)}
                        placeholder={`e.g. ${admission.doctor} (Notified via mobile intercom at ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})`}
                        className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded text-xs text-slate-200 placeholder-slate-500 focus:border-rose-400 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => setSelectedCriticalOrder(null)}
                      className="px-4 py-2 text-xs rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-800"
                    >
                      Dismiss
                    </button>
                    <button
                      type="button"
                      disabled={submitting || !readBackConfirmed || !doctorNotifiedName.trim()}
                      onClick={handleAcknowledgeCritical}
                      className="px-4 py-2 text-xs font-bold rounded-lg bg-rose-600 hover:bg-rose-500 text-white shadow-lg transition-colors flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      {submitting ? 'Acknowledging...' : 'Acknowledge Critical Alert'}
                    </button>
                  </div>
                </div>
              )}

              {orders.filter((o) => o.isCritical).length === 0 ? (
                <div className="py-12 text-center text-slate-500 text-xs">
                  No critical panic values have been reported for this inpatient admission.
                </div>
              ) : (
                <div className="space-y-3">
                  {orders.filter((o) => o.isCritical).map((o) => (
                    <div
                      key={o.id}
                      className={`p-4 rounded-xl border ${
                        o.criticalAcknowledgedAt
                          ? 'bg-slate-800/60 border-slate-700/80'
                          : 'bg-rose-950/40 border-rose-500/80'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-4">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs font-bold text-rose-300">{o.orderNumber}</span>
                            <span className="font-bold text-sm text-white">{o.testName}</span>
                          </div>
                          <p className="text-xs text-rose-200 font-medium">
                            {o.criticalAlertDetails || 'Critical Panic Value Reported'}
                          </p>
                          {o.criticalAcknowledgedAt ? (
                            <div className="text-[11px] text-emerald-400 flex items-center gap-2 pt-1">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Read-Back Confirmed by {o.criticalAcknowledgedByName || 'Ward Nurse'}</span>
                              <span>•</span>
                              <span>Doctor Notified: {o.criticalDoctorNotified}</span>
                            </div>
                          ) : (
                            <p className="text-[11px] text-rose-400 font-semibold pt-1">
                              PENDING TELEPHONE READ-BACK ACKNOWLEDGMENT
                            </p>
                          )}
                        </div>

                        {!o.criticalAcknowledgedAt && (
                          <button
                            onClick={() => setSelectedCriticalOrder(o)}
                            className="px-3 py-1.5 text-xs font-bold rounded-lg bg-rose-600 hover:bg-rose-500 text-white shadow transition-colors flex items-center gap-1.5"
                          >
                            <PhoneCall className="w-3.5 h-3.5" />
                            Perform Read-Back
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 4: RESULTS & SIGNED REPORTS */}
          {activeTab === 'REPORTS' && (
            <div className="space-y-6">
              <div className="bg-slate-800/40 p-4 rounded-xl border border-slate-700/60 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <FileText className="w-4 h-4 text-emerald-400" />
                    Verified Investigation Reports & Findings
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Digitally verified diagnostic findings, lab reports, and portable imaging studies.
                  </p>
                </div>
                <span className="px-3 py-1 text-xs font-semibold rounded-full bg-emerald-950 text-emerald-300 border border-emerald-800">
                  {completedOrders.length} Completed Reports
                </span>
              </div>

              {selectedReportOrder && (
                <div className="bg-slate-800/80 p-5 rounded-xl border border-slate-700 space-y-4">
                  <div className="flex items-center justify-between border-b border-slate-700 pb-3">
                    <div>
                      <h4 className="text-sm font-bold text-emerald-400">{selectedReportOrder.testName}</h4>
                      <p className="text-xs text-slate-400 font-mono">{selectedReportOrder.orderNumber}</p>
                    </div>
                    <button
                      onClick={() => setSelectedReportOrder(null)}
                      className="text-xs text-slate-400 hover:text-white"
                    >
                      Close Viewer
                    </button>
                  </div>

                  <div className="space-y-3 text-xs">
                    <div>
                      <span className="text-slate-400 font-semibold block mb-1">Diagnostic Summary / Impression:</span>
                      <div className="p-3 bg-slate-900 rounded-lg text-slate-200 font-medium">
                        {selectedReportOrder.resultsSummary || 'No result summary recorded.'}
                      </div>
                    </div>

                    {selectedReportOrder.findingsJson && (
                      <div>
                        <span className="text-slate-400 font-semibold block mb-1">Structured Findings:</span>
                        <pre className="p-3 bg-slate-900 rounded-lg text-slate-300 font-mono text-[11px] overflow-x-auto">
                          {JSON.stringify(selectedReportOrder.findingsJson, null, 2)}
                        </pre>
                      </div>
                    )}

                    <div className="flex items-center justify-between pt-3 border-t border-slate-700/80 text-[11px] text-slate-400">
                      <span>Verified & Signed By: {selectedReportOrder.reportSignedByName || 'Pathologist / Radiologist'}</span>
                      <span>Signed At: {selectedReportOrder.reportSignedAt ? new Date(selectedReportOrder.reportSignedAt).toLocaleString() : 'N/A'}</span>
                    </div>
                  </div>
                </div>
              )}

              {completedOrders.length === 0 ? (
                <div className="py-12 text-center text-slate-500 text-xs">
                  No completed investigation reports available yet.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {completedOrders.map((o) => (
                    <div
                      key={o.id}
                      className="p-4 rounded-xl bg-slate-800/60 border border-slate-700/80 flex flex-col justify-between gap-3 hover:border-slate-600 transition-colors"
                    >
                      <div>
                        <div className="flex items-center justify-between">
                          <span className="font-mono text-xs font-bold text-emerald-400">{o.orderNumber}</span>
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-950 text-emerald-300 border border-emerald-800">
                            SIGNED
                          </span>
                        </div>
                        <h4 className="text-sm font-bold text-white mt-1">{o.testName}</h4>
                        <p className="text-xs text-slate-300 mt-1 line-clamp-2">
                          {o.resultsSummary || 'No result summary recorded.'}
                        </p>
                      </div>

                      <button
                        onClick={() => setSelectedReportOrder(o)}
                        className="w-full py-2 px-3 rounded-lg bg-slate-700 hover:bg-slate-600 text-slate-200 font-semibold text-xs transition-colors flex items-center justify-center gap-2"
                      >
                        <FileText className="w-4 h-4 text-emerald-400" />
                        View Full Findings & Report
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-slate-700/80 bg-slate-800/80 flex items-center justify-between">
          <div className="text-xs text-slate-400 flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-cyan-400"></span>
            <span>Inpatient Diagnostic Management Station • NABH/JCI Read-Back Mandate</span>
          </div>
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-slate-700 hover:bg-slate-600 text-white font-medium text-xs transition-colors"
          >
            Close
          </button>
        </div>

      </div>
    </div>
  );
};
