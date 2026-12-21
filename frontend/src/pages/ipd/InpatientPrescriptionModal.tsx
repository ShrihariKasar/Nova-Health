import React, { useState, useEffect } from 'react';
import {
  X,
  AlertTriangle,
  Pill,
  ShieldAlert,
  Clock,
  CheckCircle2,
  Ban,
  FileText,
  AlertOctagon,
  Lock,
} from 'lucide-react';
import {
  InpatientAdmissionRecord,
  InpatientMedicationOrderRecord,
  ipdService,
} from '../../services/ipdService';

interface InpatientPrescriptionModalProps {
  isOpen: boolean;
  onClose: () => void;
  admission: InpatientAdmissionRecord | null;
  onOrderCreated?: () => void;
}

const COMMON_DRUGS = [
  { name: 'Ceftriaxone 1g Injection', generic: 'Ceftriaxone Sodium', defaultRoute: 'IV_INFUSION', defaultFreq: 'BD', defaultDose: '1g', isHighAlert: false, isNarcotic: false },
  { name: 'Pantoprazole 40mg IV', generic: 'Pantoprazole Sodium', defaultRoute: 'IV_BOLUS', defaultFreq: 'OD', defaultDose: '40mg', isHighAlert: false, isNarcotic: false },
  { name: 'Paracetamol 650mg Tablet', generic: 'Acetaminophen / Paracetamol', defaultRoute: 'ORAL', defaultFreq: 'TID', defaultDose: '650mg', isHighAlert: false, isNarcotic: false },
  { name: 'Amoxicillin 500mg Capsule', generic: 'Amoxicillin Trihydrate', defaultRoute: 'ORAL', defaultFreq: 'TID', defaultDose: '500mg', isHighAlert: false, isNarcotic: false },
  { name: 'Augmentin 625mg Tablet', generic: 'Amoxicillin + Clavulanate', defaultRoute: 'ORAL', defaultFreq: 'BD', defaultDose: '625mg', isHighAlert: false, isNarcotic: false },
  { name: 'Fentanyl 50mcg/ml Injection', generic: 'Fentanyl Citrate', defaultRoute: 'IV_BOLUS', defaultFreq: 'STAT', defaultDose: '50mcg', isHighAlert: true, isNarcotic: true },
  { name: 'Tramadol 50mg Injection', generic: 'Tramadol Hydrochloride', defaultRoute: 'IV_BOLUS', defaultFreq: 'BD', defaultDose: '50mg', isHighAlert: true, isNarcotic: true },
  { name: 'Ondansetron 4mg IV', generic: 'Ondansetron Hydrochloride', defaultRoute: 'IV_BOLUS', defaultFreq: 'BD', defaultDose: '4mg', isHighAlert: false, isNarcotic: false },
  { name: 'Meropenem 1g Injection', generic: 'Meropenem Trihydrate', defaultRoute: 'IV_INFUSION', defaultFreq: 'TID', defaultDose: '1g', isHighAlert: true, isNarcotic: false },
  { name: 'Normal Saline 0.9% 500ml', generic: 'Sodium Chloride 0.9%', defaultRoute: 'IV_INFUSION', defaultFreq: 'BD', defaultDose: '500ml', isHighAlert: false, isNarcotic: false },
];

export const InpatientPrescriptionModal: React.FC<InpatientPrescriptionModalProps> = ({
  isOpen,
  onClose,
  admission,
  onOrderCreated,
}) => {
  const [orders, setOrders] = useState<InpatientMedicationOrderRecord[]>([]);
  const [loadingOrders, setLoadingOrders] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [successMsg, setSuccessMsg] = useState<string>('');

  // Form State
  const [medicineName, setMedicineName] = useState<string>('');
  const [genericName, setGenericName] = useState<string>('');
  const [dosage, setDosage] = useState<string>('1 dose');
  const [route, setRoute] = useState<string>('ORAL');
  const [frequency, setFrequency] = useState<string>('BD');
  const [instructions, setInstructions] = useState<string>('');
  const [isHighAlert, setIsHighAlert] = useState<boolean>(false);
  const [isNarcotic, setIsNarcotic] = useState<boolean>(false);

  // Hard Allergy Stop State
  const [hasAllergyWarning, setHasAllergyWarning] = useState<boolean>(false);
  const [matchedAllergen, setMatchedAllergen] = useState<string>('');
  const [allergyDetails, setAllergyDetails] = useState<string>('');
  const [overrideAuthorized, setOverrideAuthorized] = useState<boolean>(false);
  const [overrideReason, setOverrideReason] = useState<string>('');

  // Discontinue prompt
  const [discontinuingId, setDiscontinuingId] = useState<string | null>(null);
  const [discontinueReason, setDiscontinueReason] = useState<string>('');

  useEffect(() => {
    if (isOpen && admission) {
      loadMedicationOrders();
      resetForm();
    }
  }, [isOpen, admission]);

  // Client-side quick check against patient allergies
  useEffect(() => {
    if (!admission || !medicineName) {
      setHasAllergyWarning(false);
      return;
    }
    const medLower = medicineName.toLowerCase();
    const patientAllergies = admission.patientAllergies || [];
    let detectedConflict = false;
    let allergenFound = '';
    let details = '';

    for (const a of patientAllergies) {
      const aLower = a.toLowerCase().trim();
      if (aLower && medLower.includes(aLower)) {
        detectedConflict = true;
        allergenFound = a;
        details = `Prescribed medication directly matches patient's recorded allergen: ${a}.`;
        break;
      }
      // Cross-reactivity: penicillin vs amoxicillin / augmentin / ampicillin
      if (aLower.includes('penicillin') && (medLower.includes('amox') || medLower.includes('amp') || medLower.includes('augmentin'))) {
        detectedConflict = true;
        allergenFound = a;
        details = `Known Penicillin allergy cross-reacts with beta-lactam antibiotic (${medicineName}).`;
        break;
      }
      // Cross-reactivity: NSAID / Aspirin vs Ibuprofen
      if ((aLower.includes('aspirin') || aLower.includes('nsaid')) && (medLower.includes('ibuprofen') || medLower.includes('diclofenac'))) {
        detectedConflict = true;
        allergenFound = a;
        details = `Known NSAID sensitivity cross-reacts with prescribed medication (${medicineName}).`;
        break;
      }
    }

    setHasAllergyWarning(detectedConflict);
    setMatchedAllergen(allergenFound);
    setAllergyDetails(details);
    if (!detectedConflict) {
      setOverrideAuthorized(false);
      setOverrideReason('');
    }
  }, [medicineName, admission]);

  const loadMedicationOrders = async () => {
    if (!admission) return;
    try {
      setLoadingOrders(true);
      const data = await ipdService.getMedicationOrders(admission.id);
      setOrders(data);
    } catch (err: any) {
      console.error('Failed to load medication orders:', err);
    } finally {
      setLoadingOrders(false);
    }
  };

  const resetForm = () => {
    setMedicineName('');
    setGenericName('');
    setDosage('1 dose');
    setRoute('ORAL');
    setFrequency('BD');
    setInstructions('');
    setIsHighAlert(false);
    setIsNarcotic(false);
    setHasAllergyWarning(false);
    setMatchedAllergen('');
    setAllergyDetails('');
    setOverrideAuthorized(false);
    setOverrideReason('');
    setErrorMsg('');
    setSuccessMsg('');
    setDiscontinuingId(null);
  };

  const handleSelectPredefined = (drug: typeof COMMON_DRUGS[0]) => {
    setMedicineName(drug.name);
    setGenericName(drug.generic);
    setRoute(drug.defaultRoute);
    setFrequency(drug.defaultFreq);
    setDosage(drug.defaultDose);
    setIsHighAlert(drug.isHighAlert);
    setIsNarcotic(drug.isNarcotic);
  };

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!admission) return;
    if (!medicineName.trim()) {
      setErrorMsg('Medicine Name is required.');
      return;
    }

    if (hasAllergyWarning && (!overrideAuthorized || !overrideReason.trim())) {
      setErrorMsg('ALLERGY HARD STOP: Consultant clinical override authorization and reason are required to prescribe this medication.');
      return;
    }

    try {
      setSubmitting(true);
      setErrorMsg('');
      await ipdService.createMedicationOrder(admission.id, {
        medicineName: medicineName.trim(),
        genericName: genericName.trim(),
        dosage: dosage.trim(),
        route,
        frequency,
        instructions: instructions.trim(),
        isHighAlert,
        isNarcotic,
        allergyOverrideAuthorized: overrideAuthorized,
        allergyOverrideReason: overrideReason.trim(),
      });

      setSuccessMsg(`Prescription order for ${medicineName} created and scheduled in e-MAR.`);
      resetForm();
      loadMedicationOrders();
      if (onOrderCreated) onOrderCreated();
    } catch (err: any) {
      const data = err.response?.data;
      if (data?.hasAllergyConflict) {
        setHasAllergyWarning(true);
        setMatchedAllergen(data.matchedAllergen || 'Known Allergen');
        setAllergyDetails(data.conflictDetails || 'Cross-reactive drug class conflict.');
        setErrorMsg(data.error || 'Allergy hard stop triggered.');
      } else {
        setErrorMsg(data?.error || err.message || 'Failed to create prescription order.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleDiscontinueOrder = async (orderId: string) => {
    if (!discontinueReason.trim()) {
      setErrorMsg('Please specify a discontinuation reason.');
      return;
    }
    try {
      setSubmitting(true);
      setErrorMsg('');
      await ipdService.discontinueMedicationOrder(orderId, discontinueReason.trim());
      setSuccessMsg('Order discontinued and remaining scheduled doses held.');
      setDiscontinuingId(null);
      setDiscontinueReason('');
      loadMedicationOrders();
      if (onOrderCreated) onOrderCreated();
    } catch (err: any) {
      setErrorMsg(err.response?.data?.error || err.message || 'Failed to discontinue order.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen || !admission) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fadeIn">
      <div className="relative w-full max-w-5xl max-h-[92vh] flex flex-col bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-gradient-to-r from-blue-700 to-indigo-800 text-white">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center text-white backdrop-blur-sm">
              <Pill className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-lg font-bold">Inpatient Prescription Pad & Allergy Safety</h2>
              <p className="text-xs text-blue-100">
                Prescribe medications with real-time allergy hard-stops & auto e-MAR schedule generation
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-white/80 hover:text-white hover:bg-white/10 rounded-xl transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Patient Summary Strip */}
        <div className="px-6 py-3 bg-slate-100 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-4">
            <span className="font-bold text-slate-800 dark:text-slate-200 text-sm">
              {admission.patientName}
            </span>
            <span className="px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-700 font-mono text-slate-700 dark:text-slate-300">
              {admission.uhid}
            </span>
            <span className="text-slate-500">
              Bed: <strong className="text-slate-700 dark:text-slate-200">{admission.bedNumber || 'Unassigned'}</strong> ({admission.wardName})
            </span>
            <span className="text-slate-500">
              Consultant: <strong className="text-slate-700 dark:text-slate-200">{admission.doctor}</strong>
            </span>
          </div>

          {/* Allergies Highlight */}
          <div className="flex items-center gap-2">
            <span className="font-semibold text-slate-600 dark:text-slate-400">Documented Allergies:</span>
            {admission.patientAllergies && admission.patientAllergies.length > 0 ? (
              <div className="flex items-center gap-1.5 flex-wrap">
                {admission.patientAllergies.map((alg, i) => (
                  <span
                    key={i}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-bold bg-rose-100 dark:bg-rose-950/80 text-rose-700 dark:text-rose-300 border border-rose-300 dark:border-rose-800 animate-pulse"
                  >
                    <AlertTriangle className="w-3 h-3 text-rose-600 dark:text-rose-400" />
                    {alg}
                  </span>
                ))}
              </div>
            ) : (
              <span className="text-emerald-600 dark:text-emerald-400 font-medium">No Known Drug Allergies (NKDA)</span>
            )}
          </div>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {errorMsg && (
            <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 flex items-start gap-3">
              <AlertOctagon className="w-5 h-5 text-rose-600 dark:text-rose-400 flex-shrink-0 mt-0.5" />
              <div className="text-xs leading-relaxed font-medium">{errorMsg}</div>
            </div>
          )}

          {successMsg && (
            <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 flex items-center gap-3">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 flex-shrink-0" />
              <div className="text-xs font-semibold">{successMsg}</div>
            </div>
          )}

          {/* New Prescription Form */}
          <div className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                <FileText className="w-4 h-4 text-blue-600" /> Write New Prescription Order
              </h3>
              <span className="text-xs text-slate-400">Quick Formulary Prefill:</span>
            </div>

            {/* Quick Formulary Chips */}
            <div className="flex items-center gap-1.5 flex-wrap">
              {COMMON_DRUGS.slice(0, 6).map((drug, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => handleSelectPredefined(drug)}
                  className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-white dark:bg-slate-800 hover:bg-blue-50 dark:hover:bg-blue-900/30 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 transition-all flex items-center gap-1"
                >
                  {drug.isNarcotic && <Lock className="w-2.5 h-2.5 text-amber-500" />}
                  {drug.isHighAlert && <AlertTriangle className="w-2.5 h-2.5 text-rose-500" />}
                  {drug.name.split(' ')[0]}
                </button>
              ))}
            </div>

            <form onSubmit={handleSubmitOrder} className="space-y-4 pt-2">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="md:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Medicine Name *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Inj. Ceftriaxone 1g, Tab. Paracetamol 650mg"
                    value={medicineName}
                    onChange={(e) => setMedicineName(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Generic Chemical Name
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Ceftriaxone Sodium"
                    value={genericName}
                    onChange={(e) => setGenericName(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Dosage *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. 500mg, 1 tablet, 100ml"
                    value={dosage}
                    onChange={(e) => setDosage(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Route of Administration *
                  </label>
                  <select
                    value={route}
                    onChange={(e) => setRoute(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="ORAL">ORAL (By Mouth)</option>
                    <option value="IV_BOLUS">IV BOLUS (Direct IV Push)</option>
                    <option value="IV_INFUSION">IV INFUSION (Drip in Fluid)</option>
                    <option value="IM">IM (Intramuscular)</option>
                    <option value="SC">SC (Subcutaneous)</option>
                    <option value="INHALATION">INHALATION / Nebulization</option>
                    <option value="TOPICAL">TOPICAL</option>
                    <option value="SUBLINGUAL">SUBLINGUAL</option>
                    <option value="RECTAL">RECTAL</option>
                    <option value="OTHER">OTHER</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Frequency *
                  </label>
                  <select
                    value={frequency}
                    onChange={(e) => setFrequency(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="STAT">STAT (Immediate Single Dose)</option>
                    <option value="OD">OD (Once Daily - 08:00)</option>
                    <option value="BD">BD (Twice Daily - 08:00, 20:00)</option>
                    <option value="TID">TID (Thrice Daily - 08:00, 14:00, 20:00)</option>
                    <option value="QID">QID (Four Times - 06:00, 12:00, 18:00, 24:00)</option>
                    <option value="Q4H">Q4H (Every 4 Hours)</option>
                    <option value="Q6H">Q6H (Every 6 Hours)</option>
                    <option value="Q8H">Q8H (Every 8 Hours)</option>
                    <option value="HS">HS (Bedtime - 21:00)</option>
                    <option value="PRN">PRN (As Needed)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Instructions / Admin Rules
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. After food, slow push over 5m"
                    value={instructions}
                    onChange={(e) => setInstructions(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              {/* High Alert & Narcotic Toggles */}
              <div className="flex flex-wrap items-center gap-6 pt-1">
                <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={isHighAlert}
                    onChange={(e) => setIsHighAlert(e.target.checked)}
                    className="w-4 h-4 text-rose-600 rounded border-slate-300 focus:ring-rose-500"
                  />
                  <span className="flex items-center gap-1 text-rose-700 dark:text-rose-400">
                    <AlertTriangle className="w-3.5 h-3.5" /> High-Alert Medication (Dual-witness required)
                  </span>
                </label>

                <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={isNarcotic}
                    onChange={(e) => setIsNarcotic(e.target.checked)}
                    className="w-4 h-4 text-purple-600 rounded border-slate-300 focus:ring-purple-500"
                  />
                  <span className="flex items-center gap-1 text-purple-700 dark:text-purple-400">
                    <Lock className="w-3.5 h-3.5" /> Schedule X / Narcotic Controlled Substance
                  </span>
                </label>
              </div>

              {/* HARD ALLERGY STOP WARNING BANNER */}
              {hasAllergyWarning && (
                <div className="p-4 rounded-xl bg-rose-100 dark:bg-rose-950/80 border-2 border-rose-500 text-rose-900 dark:text-rose-100 space-y-3 animate-pulse">
                  <div className="flex items-center gap-2 font-black text-sm text-rose-700 dark:text-rose-300 uppercase tracking-wide">
                    <AlertOctagon className="w-5 h-5 text-rose-600" />
                    HARD ALLERGY STOP ENFORCEMENT
                  </div>
                  <p className="text-xs font-medium leading-relaxed">
                    Patient has a documented hypersensitivity to <strong>"{matchedAllergen}"</strong>. {allergyDetails}
                    <br />
                    Prescribing is <strong>BLOCKED</strong> by clinical safety rules to prevent severe anaphylaxis.
                    To bypass this stop, a Consultant clinical justification is required.
                  </p>

                  <div className="p-3 bg-white/80 dark:bg-slate-900/80 rounded-lg border border-rose-300 dark:border-rose-700 space-y-2">
                    <label className="flex items-center gap-2 cursor-pointer text-xs font-bold text-rose-800 dark:text-rose-200">
                      <input
                        type="checkbox"
                        checked={overrideAuthorized}
                        onChange={(e) => setOverrideAuthorized(e.target.checked)}
                        className="w-4 h-4 text-rose-600 rounded border-rose-400 focus:ring-rose-500"
                      />
                      I confirm Senior Consultant Clinical Override Authorization
                    </label>

                    {overrideAuthorized && (
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          Mandatory Clinical Justification Reason *
                        </label>
                        <textarea
                          required
                          rows={2}
                          placeholder="e.g. Non-anaphylactic mild childhood reaction confirmed; desensitization protocol active; emergency resuscitation team notified."
                          value={overrideReason}
                          onChange={(e) => setOverrideReason(e.target.value)}
                          className="w-full p-2 text-xs rounded-lg border border-rose-300 dark:border-rose-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-rose-500"
                        />
                      </div>
                    )}
                  </div>
                </div>
              )}

              <div className="flex justify-end pt-2">
                <button
                  type="submit"
                  disabled={submitting || (hasAllergyWarning && (!overrideAuthorized || !overrideReason.trim()))}
                  className={`px-5 py-2.5 rounded-xl font-bold text-xs uppercase tracking-wider flex items-center gap-2 transition-all ${
                    hasAllergyWarning
                      ? overrideAuthorized && overrideReason.trim()
                        ? 'bg-amber-600 hover:bg-amber-500 text-white shadow-lg shadow-amber-900/30'
                        : 'bg-slate-300 dark:bg-slate-700 text-slate-500 cursor-not-allowed'
                      : 'bg-blue-600 hover:bg-blue-500 text-white shadow-lg shadow-blue-900/30'
                  }`}
                >
                  <Pill className="w-4 h-4" />
                  {submitting
                    ? 'Transmitting Order...'
                    : hasAllergyWarning
                    ? 'Override Allergy & Prescribe'
                    : 'Authorize Prescription Order'}
                </button>
              </div>
            </form>
          </div>

          {/* Active Inpatient Medication Orders List */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                <Clock className="w-4 h-4 text-indigo-600" /> Current Inpatient Prescription Orders ({orders.length})
              </h3>
              <button
                type="button"
                onClick={loadMedicationOrders}
                className="text-xs text-blue-600 hover:underline font-medium"
              >
                Refresh
              </button>
            </div>

            {loadingOrders ? (
              <div className="p-8 text-center text-xs text-slate-400">Loading active medication orders...</div>
            ) : orders.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800">
                No medication orders prescribed yet for this admission. Use the form above to prescribe.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold border-b border-slate-200 dark:border-slate-700">
                    <tr>
                      <th className="p-3">Medicine & Generic</th>
                      <th className="p-3">Dose & Route</th>
                      <th className="p-3">Frequency & Slots</th>
                      <th className="p-3">Safety Flags</th>
                      <th className="p-3">Prescriber</th>
                      <th className="p-3">Status</th>
                      <th className="p-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {orders.map((ord) => (
                      <tr key={ord.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                        <td className="p-3">
                          <div className="font-bold text-slate-900 dark:text-slate-100">{ord.medicineName}</div>
                          {ord.genericName && (
                            <div className="text-[11px] text-slate-500">{ord.genericName}</div>
                          )}
                          {ord.instructions && (
                            <div className="text-[10px] text-blue-600 dark:text-blue-400 italic mt-0.5">
                              "{ord.instructions}"
                            </div>
                          )}
                        </td>
                        <td className="p-3">
                          <div className="font-semibold text-slate-800 dark:text-slate-200">{ord.dosage}</div>
                          <div className="text-[10px] font-mono text-slate-500">{ord.route}</div>
                        </td>
                        <td className="p-3">
                          <span className="font-bold text-slate-800 dark:text-slate-200">{ord.frequency}</span>
                          <div className="flex gap-1 flex-wrap mt-0.5">
                            {ord.scheduledTimes?.map((t, idx) => (
                              <span key={idx} className="px-1.5 py-0.2 rounded bg-slate-200 dark:bg-slate-700 text-[10px] font-mono">
                                {t}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="p-3">
                          <div className="flex flex-col gap-1 items-start">
                            {ord.isHighAlert && (
                              <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 text-[10px] font-bold">
                                ⚠️ High-Alert
                              </span>
                            )}
                            {ord.isNarcotic && (
                              <span className="px-1.5 py-0.5 rounded bg-purple-100 text-purple-700 text-[10px] font-bold">
                                🔒 Narcotic
                              </span>
                            )}
                            {ord.hasAllergyConflict && (
                              <span
                                className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold cursor-help"
                                title={`Overridden by Dr. ${ord.allergyOverriddenByName || 'Doctor'}: ${ord.allergyOverrideReason}`}
                              >
                                ⚡ Allergy Overridden
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="p-3">
                          <div className="font-medium text-slate-800 dark:text-slate-200">{ord.prescribedByName || 'Attending Doctor'}</div>
                          <div className="text-[10px] text-slate-500">{new Date(ord.createdAt).toLocaleDateString()}</div>
                        </td>
                        <td className="p-3">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                              ord.status === 'ACTIVE'
                                ? 'bg-emerald-100 text-emerald-800'
                                : ord.status === 'DISCONTINUED'
                                ? 'bg-rose-100 text-rose-800'
                                : 'bg-slate-100 text-slate-800'
                            }`}
                          >
                            {ord.status}
                          </span>
                        </td>
                        <td className="p-3 text-right">
                          {ord.status === 'ACTIVE' && (
                            <div>
                              {discontinuingId === ord.id ? (
                                <div className="flex items-center gap-1.5 justify-end">
                                  <input
                                    type="text"
                                    placeholder="Discontinue reason..."
                                    value={discontinueReason}
                                    onChange={(e) => setDiscontinueReason(e.target.value)}
                                    className="px-2 py-1 text-[11px] rounded border border-rose-300 dark:border-rose-700 bg-white dark:bg-slate-900"
                                  />
                                  <button
                                    type="button"
                                    disabled={submitting}
                                    onClick={() => handleDiscontinueOrder(ord.id)}
                                    className="px-2 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white font-bold text-[10px]"
                                  >
                                    Confirm
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setDiscontinuingId(null)}
                                    className="px-2 py-1 rounded bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300 text-[10px]"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDiscontinuingId(ord.id);
                                    setDiscontinueReason('');
                                  }}
                                  className="px-2.5 py-1 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 border border-rose-200 dark:border-rose-800 font-semibold text-[11px] inline-flex items-center gap-1"
                                >
                                  <Ban className="w-3 h-3" /> Discontinue
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-slate-50 dark:bg-slate-800/80 border-t border-slate-200 dark:border-slate-800 flex justify-end">
          <button
            onClick={onClose}
            className="px-5 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl transition-colors"
          >
            Close Prescription Pad
          </button>
        </div>
      </div>
    </div>
  );
};
