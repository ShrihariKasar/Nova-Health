import React, { useState, useEffect } from 'react';
import {
  X,
  Package,
  Plus,
  Trash2,
  CheckCircle2,
  RotateCcw,
  Clock,
  AlertCircle,
  Truck,
  DollarSign,
  FileText,
  BadgeCheck,
} from 'lucide-react';
import {
  InpatientAdmissionRecord,
  WardMedicationIndentRecord,
  InpatientDrugReturnRecord,
  InpatientMedicationOrderRecord,
  ipdService,
} from '../../services/ipdService';

interface WardDrugIndentModalProps {
  isOpen: boolean;
  onClose: () => void;
  admission: InpatientAdmissionRecord | null;
  onUpdated?: () => void;
}

interface NewIndentLineItem {
  medicineName: string;
  /** the formulary medicine chosen (indents accept formulary medicines only; Pharmacy prices them) */
  medicineId?: string;
  /** the doctor's medication order this line supplies, when prefilled from orders */
  medicationOrderId?: string;
  dosage: string;
  route: string;
  quantityRequested: number;
  unitPrice: string;
}

export const WardDrugIndentModal: React.FC<WardDrugIndentModalProps> = ({
  isOpen,
  onClose,
  admission,
  onUpdated,
}) => {
  const [activeTab, setActiveTab] = useState<'INDENTS' | 'RETURNS'>('INDENTS');
  const [indents, setIndents] = useState<WardMedicationIndentRecord[]>([]);
  const [returns, setReturns] = useState<InpatientDrugReturnRecord[]>([]);
  const [activeOrders, setActiveOrders] = useState<InpatientMedicationOrderRecord[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [successMsg, setSuccessMsg] = useState<string>('');

  // New Indent Form State
  const [showNewIndentForm, setShowNewIndentForm] = useState<boolean>(false);
  const [indentPriority, setIndentPriority] = useState<'ROUTINE' | 'URGENT' | 'STAT_EMERGENCY'>('ROUTINE');
  const [indentNotes, setIndentNotes] = useState<string>('');
  const [lineItems, setLineItems] = useState<NewIndentLineItem[]>([
    { medicineName: '', dosage: '1 dose', route: 'ORAL', quantityRequested: 1, unitPrice: '50.00' },
  ]);

  // New Return Form State
  const [showNewReturnForm, setShowNewReturnForm] = useState<boolean>(false);
  const [returnMedName, setReturnMedName] = useState<string>('');
  const [returnQty, setReturnQty] = useState<number>(1);
  const [returnUnitPrice, setReturnUnitPrice] = useState<string>('50.00');
  const [returnReason, setReturnReason] = useState<string>('MEDICATION_CHANGED');
  const [conditionVerified, setConditionVerified] = useState<boolean>(true);

  useEffect(() => {
    if (isOpen && admission) {
      loadData();
    }
  }, [isOpen, admission]);

  const loadData = async () => {
    if (!admission) return;
    try {
      setLoading(true);
      setErrorMsg('');
      const [indentData, returnData, orderData] = await Promise.all([
        ipdService.getWardIndents(admission.id),
        ipdService.getDrugReturns(admission.id),
        ipdService.getMedicationOrders(admission.id, { status: 'ACTIVE' }),
      ]);
      setIndents(indentData);
      setReturns(returnData);
      setActiveOrders(orderData);
    } catch (err: any) {
      setErrorMsg(err.response?.data?.error || err.message || 'Failed to load indent/return data.');
    } finally {
      setLoading(false);
    }
  };

  const handleAddLineItem = () => {
    setLineItems([
      ...lineItems,
      { medicineName: '', dosage: '1 dose', route: 'ORAL', quantityRequested: 1, unitPrice: '50.00' },
    ]);
  };

  const handleRemoveLineItem = (index: number) => {
    setLineItems(lineItems.filter((_, i) => i !== index));
  };

  const handleLineItemChange = (index: number, field: keyof NewIndentLineItem, value: any) => {
    const updated = [...lineItems];
    updated[index] = { ...updated[index], [field]: value };
    setLineItems(updated);
  };

  // Formulary search for indent lines: picking a suggestion records the medicine; Pharmacy prices it
  const [formulary, setFormulary] = useState<{ id: string; name: string; item_code: string; unit_price: string }[]>([]);
  const handleFormularyInput = (idx: number, value: string) => {
    const match = formulary.find((m) => m.name === value);
    setLineItems((rows) => rows.map((r, i) => (i === idx
      ? { ...r, medicineName: value, medicineId: match?.id, medicationOrderId: match ? undefined : r.medicationOrderId, unitPrice: match ? match.unit_price : r.unitPrice }
      : r)));
    if (!match && value.trim().length >= 2) {
      ipdService.searchFormulary(value.trim()).then(setFormulary).catch(() => setFormulary([]));
    }
  };

  const handlePrefillFromDoctorOrders = () => {
    if (activeOrders.length === 0) {
      setErrorMsg('No active prescription orders found to prefill from.');
      return;
    }
    const prefilled: NewIndentLineItem[] = activeOrders.map((ord) => ({
      medicineName: ord.medicineName,
      medicationOrderId: ord.id,
      dosage: ord.dosage,
      route: ord.route,
      quantityRequested: ord.frequency === 'STAT' ? 1 : ord.frequency === 'TID' ? 3 : ord.frequency === 'BD' ? 2 : 1,
      unitPrice: '65.00',
    }));
    setLineItems(prefilled);
    setSuccessMsg(`Prefilled ${prefilled.length} medication items from doctor's active prescription orders.`);
  };

  const handleSubmitIndent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!admission) return;

    const validItems = lineItems.filter((it) => it.medicineName.trim().length > 0);
    if (validItems.length === 0) {
      setErrorMsg('Please enter at least one medication item with a valid name.');
      return;
    }

    try {
      setSubmitting(true);
      setErrorMsg('');
      await ipdService.createWardIndent(admission.id, {
        admissionId: admission.id,
        priority: indentPriority,
        notes: indentNotes.trim(),
        // the server prices each line from the formulary; the typed price is not sent
        items: validItems.map(({ medicineName, medicineId, medicationOrderId, dosage, route, quantityRequested }) =>
          ({ medicineName, medicineId, medicationOrderId, dosage, route, quantityRequested })),
      });

      setSuccessMsg('Ward medication indent requisition sent to IPD Satellite Pharmacy.');
      setShowNewIndentForm(false);
      setLineItems([{ medicineName: '', dosage: '1 dose', route: 'ORAL', quantityRequested: 1, unitPrice: '50.00' }]);
      setIndentNotes('');
      loadData();
      if (onUpdated) onUpdated();
    } catch (err: any) {
      setErrorMsg(err.response?.data?.error || err.message || 'Failed to submit indent.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDispenseIndent = async (indentId: string) => {
    try {
      setSubmitting(true);
      setErrorMsg('');
      await ipdService.dispenseWardIndent(indentId);
      setSuccessMsg('Indent dispensed by IPD Satellite Pharmacy. Stock dispatched to ward.');
      loadData();
      if (onUpdated) onUpdated();
    } catch (err: any) {
      setErrorMsg(err.response?.data?.error || err.message || 'Failed to dispense indent.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!admission) return;
    if (!returnMedName.trim()) {
      setErrorMsg('Medicine Name is required.');
      return;
    }

    try {
      setSubmitting(true);
      setErrorMsg('');
      await ipdService.createDrugReturn(admission.id, {
        admissionId: admission.id,
        medicineName: returnMedName.trim(),
        quantityReturned: Number(returnQty),
        unitPrice: returnUnitPrice,
        returnReason,
        conditionVerified,
      });

      setSuccessMsg('Unused medication return submitted to Pharmacy.');
      setShowNewReturnForm(false);
      setReturnMedName('');
      setReturnQty(1);
      loadData();
      if (onUpdated) onUpdated();
    } catch (err: any) {
      setErrorMsg(err.response?.data?.error || err.message || 'Failed to submit drug return.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAcceptReturn = async (returnId: string) => {
    try {
      setSubmitting(true);
      setErrorMsg('');
      const res = await ipdService.acceptDrugReturn(returnId);
      setSuccessMsg(`Drug return accepted and credited to patient bill. Credit Note: ${res.creditNoteReference}`);
      loadData();
      if (onUpdated) onUpdated();
    } catch (err: any) {
      setErrorMsg(err.response?.data?.error || err.message || 'Failed to accept return.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen || !admission) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fadeIn">
      <div className="relative w-full max-w-5xl max-h-[92vh] flex flex-col bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-gradient-to-r from-cyan-700 to-blue-800 text-white">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center text-white backdrop-blur-sm">
              <Package className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-lg font-bold">IPD Ward Drug Indent & Returns Center</h2>
              <p className="text-xs text-cyan-100">
                Batch requisitions to IPD Satellite Pharmacy, lot fulfillment & drug return credit note clearance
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
            <span className="font-bold text-slate-800 dark:text-slate-200 text-sm">{admission.patientName}</span>
            <span className="px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-700 font-mono text-slate-700 dark:text-slate-300">
              {admission.uhid}
            </span>
            <span className="text-slate-500">
              Ward: <strong className="text-slate-700 dark:text-slate-200">{admission.wardName}</strong> (Bed {admission.bedNumber || 'Unassigned'})
            </span>
          </div>

          <div className="flex items-center gap-1 font-semibold text-slate-600 dark:text-slate-400">
            <span>Satellite Pharmacy:</span>
            <span className="text-blue-600 dark:text-blue-400 font-bold">Main IPD Pharmacy (Station 1)</span>
          </div>
        </div>

        {/* Sub-Tabs Bar */}
        <div className="px-6 pt-3 border-b border-slate-200 dark:border-slate-800 flex items-center gap-3">
          <button
            type="button"
            onClick={() => setActiveTab('INDENTS')}
            className={`pb-3 text-xs font-bold uppercase tracking-wider flex items-center gap-2 border-b-2 transition-all ${
              activeTab === 'INDENTS'
                ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <Truck className="w-4 h-4" /> Ward Indents / Requisitions ({indents.length})
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('RETURNS')}
            className={`pb-3 text-xs font-bold uppercase tracking-wider flex items-center gap-2 border-b-2 transition-all ${
              activeTab === 'RETURNS'
                ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <RotateCcw className="w-4 h-4" /> Drug Returns & Credit Notes ({returns.length})
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {errorMsg && (
            <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs font-semibold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 flex-shrink-0 text-rose-600" />
              {errorMsg}
            </div>
          )}

          {successMsg && (
            <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs font-semibold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 flex-shrink-0 text-emerald-600" />
              {successMsg}
            </div>
          )}

          {/* TAB 1: INDENTS */}
          {activeTab === 'INDENTS' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100">
                    Ward Medication Indents (Requisitions)
                  </h3>
                  <p className="text-xs text-slate-400">
                    Nurses requisition unit doses in batch; IPD Pharmacy dispenses against indents
                  </p>
                </div>
                {!showNewIndentForm && (
                  <button
                    type="button"
                    onClick={() => setShowNewIndentForm(true)}
                    className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs shadow-sm flex items-center gap-1.5"
                  >
                    <Plus className="w-4 h-4" /> New Ward Indent
                  </button>
                )}
              </div>

              {/* New Indent Form */}
              {showNewIndentForm && (
                <div className="p-5 rounded-2xl bg-blue-50/50 dark:bg-blue-950/20 border-2 border-blue-400 text-slate-800 dark:text-slate-100 space-y-4 animate-fadeIn">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-sm text-blue-900 dark:text-blue-300 flex items-center gap-2">
                      <Truck className="w-4 h-4" /> Create Ward Medication Indent
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handlePrefillFromDoctorOrders}
                        className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-indigo-100 hover:bg-indigo-200 text-indigo-800 dark:bg-indigo-900/50 dark:text-indigo-200 border border-indigo-300"
                        title="Prefill medication lines automatically from active doctor prescription orders"
                      >
                        ⚡ Prefill from Active Orders
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowNewIndentForm(false)}
                        className="p-1 rounded-lg text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <form onSubmit={handleSubmitIndent} className="space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          Indent Priority *
                        </label>
                        <select
                          value={indentPriority}
                          onChange={(e: any) => setIndentPriority(e.target.value)}
                          className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100"
                        >
                          <option value="ROUTINE">ROUTINE (Scheduled ward stock replenishment)</option>
                          <option value="URGENT">URGENT (Patient awaiting morning/evening doses)</option>
                          <option value="STAT_EMERGENCY">STAT EMERGENCY (Immediate crash cart / ICU need)</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          Indent Notes / Special Instructions
                        </label>
                        <input
                          type="text"
                          placeholder="e.g. Ward morning dose replenishment"
                          value={indentNotes}
                          onChange={(e) => setIndentNotes(e.target.value)}
                          className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100"
                        />
                      </div>
                    </div>

                    {/* Line Items */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-300">
                        <span>Requisition Line Items ({lineItems.length})</span>
                        <button
                          type="button"
                          onClick={handleAddLineItem}
                          className="text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1 font-semibold text-xs"
                        >
                          <Plus className="w-3.5 h-3.5" /> Add Another Item
                        </button>
                      </div>

                      <datalist id="ipd-indent-formulary">
                        {formulary.map((m) => <option key={m.id} value={m.name}>{`${m.item_code} · ₹${m.unit_price}`}</option>)}
                      </datalist>
                      <div className="space-y-2">
                        {lineItems.map((item, idx) => (
                          <div
                            key={idx}
                            className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 grid grid-cols-12 gap-2 items-center"
                          >
                            <div className="col-span-5">
                              <input
                                type="text"
                                required
                                list="ipd-indent-formulary"
                                placeholder="Search formulary medicine..."
                                value={item.medicineName}
                                onChange={(e) => handleFormularyInput(idx, e.target.value)}
                                className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                              />
                            </div>

                            <div className="col-span-2">
                              <input
                                type="text"
                                placeholder="Dosage..."
                                value={item.dosage}
                                onChange={(e) => handleLineItemChange(idx, 'dosage', e.target.value)}
                                className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                              />
                            </div>

                            <div className="col-span-2">
                              <select
                                value={item.route}
                                onChange={(e) => handleLineItemChange(idx, 'route', e.target.value)}
                                className="w-full px-2 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                              >
                                <option value="ORAL">ORAL</option>
                                <option value="IV_BOLUS">IV BOLUS</option>
                                <option value="IV_INFUSION">IV INFUSION</option>
                                <option value="IM">IM</option>
                                <option value="SC">SC</option>
                                <option value="INHALATION">INHALATION</option>
                              </select>
                            </div>

                            <div className="col-span-2">
                              <input
                                type="number"
                                min={1}
                                required
                                placeholder="Qty"
                                value={item.quantityRequested}
                                onChange={(e) => handleLineItemChange(idx, 'quantityRequested', Number(e.target.value))}
                                className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-center"
                              />
                            </div>

                            <div className="col-span-1 flex justify-center">
                              {lineItems.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => handleRemoveLineItem(idx)}
                                  className="p-1 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="flex justify-end gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() => setShowNewIndentForm(false)}
                        className="px-4 py-2 text-xs font-semibold rounded-xl bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={submitting}
                        className="px-5 py-2 text-xs font-bold rounded-xl bg-blue-600 hover:bg-blue-500 text-white shadow-lg shadow-blue-900/30 flex items-center gap-1.5"
                      >
                        <Truck className="w-4 h-4" />
                        {submitting ? 'Submitting Indent...' : 'Dispatch Requisition to Pharmacy'}
                      </button>
                    </div>
                  </form>
                </div>
              )}

              {/* Indents List */}
              {loading ? (
                <div className="p-8 text-center text-xs text-slate-400">Loading ward indents...</div>
              ) : indents.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-400 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800">
                  No medication indents generated for this admission. Click "New Ward Indent" above to requisition supplies.
                </div>
              ) : (
                <div className="space-y-3">
                  {indents.map((ind) => (
                    <div
                      key={ind.id}
                      className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3"
                    >
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <div className="flex items-center gap-3">
                          <span className="font-mono font-bold text-xs text-slate-900 dark:text-slate-100">
                            {ind.indentNumber}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-black uppercase ${
                              ind.priority === 'STAT_EMERGENCY'
                                ? 'bg-rose-100 text-rose-800 animate-pulse'
                                : ind.priority === 'URGENT'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-slate-100 text-slate-800'
                            }`}
                          >
                            {ind.priority.replace(/_/g, ' ')}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                              ind.status === 'DISPENSED'
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-blue-100 text-blue-800'
                            }`}
                          >
                            {ind.status}
                          </span>
                        </div>

                        <div className="flex items-center gap-3 text-xs">
                          <span className="text-slate-500">
                            Total Value: <strong className="text-slate-900 dark:text-slate-100 font-mono">₹{ind.totalCost}</strong>
                          </span>
                          {ind.status === 'SUBMITTED' && (
                            <button
                              type="button"
                              onClick={() => handleDispenseIndent(ind.id)}
                              disabled={submitting}
                              className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center gap-1 shadow-sm"
                            >
                              <BadgeCheck className="w-3.5 h-3.5" /> Dispense from IPD Pharmacy
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Items Table */}
                      <div className="overflow-x-auto rounded-lg border border-slate-100 dark:border-slate-800">
                        <table className="w-full text-[11px] text-left">
                          <thead className="bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                            <tr>
                              <th className="p-2">Item</th>
                              <th className="p-2">Route</th>
                              <th className="p-2 text-center">Qty Requested</th>
                              <th className="p-2 text-center">Qty Dispensed</th>
                              <th className="p-2 text-right">Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {ind.items?.map((it) => (
                              <tr key={it.id}>
                                <td className="p-2 font-medium text-slate-800 dark:text-slate-200">
                                  {it.medicineName} ({it.dosage})
                                </td>
                                <td className="p-2 font-mono text-slate-500">{it.route}</td>
                                <td className="p-2 text-center font-mono font-bold">{it.quantityRequested}</td>
                                <td className="p-2 text-center font-mono font-bold text-emerald-600">
                                  {it.quantityDispensed}
                                </td>
                                <td className="p-2 text-right">
                                  <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-slate-100 dark:bg-slate-800">
                                    {it.status}
                                  </span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      <div className="flex justify-between items-center text-[10px] text-slate-400 pt-1">
                        <div>Requisitioned by {ind.requestedByName || 'Staff Nurse'} on {new Date(ind.createdAt).toLocaleString()}</div>
                        {ind.dispensedByName && (
                          <div className="text-emerald-600 dark:text-emerald-400 font-semibold">
                            Dispensed by Pharmacist {ind.dispensedByName} on {new Date(ind.dispensedAt!).toLocaleString()}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: RETURNS */}
          {activeTab === 'RETURNS' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100">
                    Unused Drug Returns & Patient Bill Credits
                  </h3>
                  <p className="text-xs text-slate-400">
                    Return sealed unopened medications to pharmacy; credits running inpatient bill upon inspection
                  </p>
                </div>
                {!showNewReturnForm && (
                  <button
                    type="button"
                    onClick={() => setShowNewReturnForm(true)}
                    className="px-3 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-bold text-xs shadow-sm flex items-center gap-1.5"
                  >
                    <RotateCcw className="w-4 h-4" /> Return Unused Medication
                  </button>
                )}
              </div>

              {/* New Return Form */}
              {showNewReturnForm && (
                <div className="p-5 rounded-2xl bg-purple-50/50 dark:bg-purple-950/20 border-2 border-purple-400 text-slate-800 dark:text-slate-100 space-y-4 animate-fadeIn">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-sm text-purple-900 dark:text-purple-300 flex items-center gap-2">
                      <RotateCcw className="w-4 h-4" /> Submit Drug Return to Pharmacy
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowNewReturnForm(false)}
                      className="p-1 rounded-lg text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <form onSubmit={handleSubmitReturn} className="space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          Medicine Name *
                        </label>
                        <input
                          type="text"
                          required
                          list="ipd-returnable-medicines"
                          placeholder="A medicine Pharmacy issued to this patient"
                          value={returnMedName}
                          onChange={(e) => setReturnMedName(e.target.value)}
                          className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                        />
                        {/* only medicine issued to this admission can be returned; the credit is the price charged */}
                        <datalist id="ipd-returnable-medicines">
                          {Array.from(new Set(indents.flatMap((ind) => ind.items.filter((it) => it.quantityDispensed > 0).map((it) => it.medicineName))))
                            .map((name) => <option key={name} value={name} />)}
                        </datalist>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          Quantity Returned *
                        </label>
                        <input
                          type="number"
                          min={1}
                          required
                          value={returnQty}
                          onChange={(e) => setReturnQty(Number(e.target.value))}
                          className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          Unit Price (₹) *
                        </label>
                        <input
                          type="text"
                          required
                          value={returnUnitPrice}
                          onChange={(e) => setReturnUnitPrice(e.target.value)}
                          className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          Reason for Return *
                        </label>
                        <select
                          value={returnReason}
                          onChange={(e) => setReturnReason(e.target.value)}
                          className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                        >
                          <option value="MEDICATION_CHANGED">Medication Changed by Clinician</option>
                          <option value="MEDICATION_DISCONTINUED">Medication Discontinued</option>
                          <option value="PATIENT_DISCHARGED">Patient Discharged Early</option>
                          <option value="EXCESS_DISPENSED">Excess Dispensed</option>
                          <option value="OTHER">Other Reason</option>
                        </select>
                      </div>

                      <div className="flex items-center pt-5">
                        <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-700 dark:text-slate-300">
                          <input
                            type="checkbox"
                            checked={conditionVerified}
                            onChange={(e) => setConditionVerified(e.target.checked)}
                            className="w-4 h-4 text-purple-600 rounded border-slate-300"
                          />
                          <span>I verify the returned medicine packaging is sealed, undamaged and intact</span>
                        </label>
                      </div>
                    </div>

                    <div className="flex justify-end gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() => setShowNewReturnForm(false)}
                        className="px-4 py-2 text-xs font-semibold rounded-xl bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={submitting}
                        className="px-5 py-2 text-xs font-bold rounded-xl bg-purple-600 hover:bg-purple-500 text-white shadow-lg shadow-purple-900/30 flex items-center gap-1.5"
                      >
                        <RotateCcw className="w-4 h-4" />
                        {submitting ? 'Submitting...' : 'Send Drug Return to Pharmacy'}
                      </button>
                    </div>
                  </form>
                </div>
              )}

              {/* Returns List */}
              {loading ? (
                <div className="p-8 text-center text-xs text-slate-400">Loading drug returns...</div>
              ) : returns.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-400 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800">
                  No unused drug returns logged for this admission.
                </div>
              ) : (
                <div className="space-y-3">
                  {returns.map((ret) => (
                    <div
                      key={ret.id}
                      className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2"
                    >
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <div className="flex items-center gap-3">
                          <span className="font-mono font-bold text-xs text-slate-900 dark:text-slate-100">
                            {ret.returnNumber}
                          </span>
                          <span className="font-semibold text-xs text-slate-800 dark:text-slate-200">
                            {ret.medicineName} (Qty: {ret.quantityReturned})
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                              ret.status === 'ACCEPTED_CREDITED'
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-purple-100 text-purple-800'
                            }`}
                          >
                            {ret.status.replace(/_/g, ' ')}
                          </span>
                        </div>

                        <div className="flex items-center gap-3 text-xs">
                          <span className="text-slate-500">
                            Credit Amount: <strong className="text-emerald-600 font-mono font-bold">₹{ret.creditAmount}</strong>
                          </span>
                          {ret.status === 'SUBMITTED' && (
                            <button
                              type="button"
                              onClick={() => handleAcceptReturn(ret.id)}
                              disabled={submitting}
                              className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center gap-1 shadow-sm"
                            >
                              <DollarSign className="w-3.5 h-3.5" /> Accept & Issue Bill Credit
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between text-[11px] text-slate-500 pt-1">
                        <div>
                          Reason: <span className="font-semibold text-slate-700 dark:text-slate-300">{ret.returnReason.replace(/_/g, ' ')}</span> · Returned by {ret.returnedByName || 'Nurse'}
                        </div>
                        {ret.creditNoteReference && (
                          <div className="font-mono font-bold text-emerald-600 flex items-center gap-1">
                            <BadgeCheck className="w-3.5 h-3.5" /> Credit Note: {ret.creditNoteReference}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-slate-50 dark:bg-slate-800/80 border-t border-slate-200 dark:border-slate-800 flex justify-between items-center text-xs text-slate-500">
          <div>
            IPD Pharmacy Unit-Dose Indenting adheres to <strong>JCI Standard MMU.4 (Medication Dispensing)</strong>
          </div>
          <button
            onClick={onClose}
            className="px-5 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl transition-colors"
          >
            Close Indent Center
          </button>
        </div>
      </div>
    </div>
  );
};
