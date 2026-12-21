// OPD pharmacy counter: give another company's brand of the same medicine (client onboarding Phase 7). Only brands with
// the same generic, strength and form that are in stock are offered (server: dispense-queue/<id>/substitutes); a reason
// is required and the patient must be told. A different medicine needs the prescriber, not the counter.
import React, { useEffect, useState } from 'react';
import { Repeat } from 'lucide-react';
import { HMS, HmsButton, HmsField, HmsModal, HmsNotice, INPUT } from '../../../components/hms';
import api from '../../../services/api';
import { pharmacyOpdService } from '../../../services/pharmacyOpdService';

interface Option { id: string; code: string; name: string; brand: string; manufacturer: string; strength: string; unitPrice: number; stock: number }
interface Reply { prescribed?: { name: string; generic: string; strength: string; stock: number }; substitutes: Option[]; note?: string }

export const SubstituteBrandModal: React.FC<{ orderId: string; itemId: string; itemName: string; onClose: () => void; onDone: () => void }> = ({
  orderId, itemId, itemName, onClose, onDone,
}) => {
  const [d, setD] = useState<Reply | null>(null);
  const [pick, setPick] = useState('');
  const [reason, setReason] = useState('Prescribed brand out of stock');
  const [told, setTold] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get(`/pharmacy/dispense-queue/${orderId}/substitutes/`, { params: { item_id: itemId } })
      .then((r) => { setD(r.data); if (r.data.substitutes?.[0]) setPick(r.data.substitutes[0].id); })
      .catch(() => setError('The brands could not be loaded.'));
  }, [orderId, itemId]);

  const save = async () => {
    setBusy(true);
    setError('');
    try {
      await pharmacyOpdService.substituteItem(orderId, itemId, pick, `${reason.trim()} · patient informed`);
      onDone();
      onClose();
    } catch (e) {
      setError(String((e as { response?: { data?: { error?: string } } })?.response?.data?.error || 'The brand could not be changed.'));
    } finally {
      setBusy(false);
    }
  };

  const options = d?.substitutes || [];
  return (
    <HmsModal title={`Give another brand of ${itemName}`} onClose={onClose} busy={busy} width={560}
      footer={<><HmsButton onClick={onClose} disabled={busy}>Cancel</HmsButton>
        <HmsButton variant="primary" icon={Repeat} onClick={() => void save()} disabled={busy || !pick || reason.trim().length < 5 || !told}>{busy ? 'Changing…' : 'Give this brand'}</HmsButton></>}>
      {d?.prescribed && (
        <div style={{ fontSize: '13px', color: HMS.textSecondary }}>
          Prescribed: <strong style={{ color: HMS.text }}>{d.prescribed.name}</strong> ({d.prescribed.generic} {d.prescribed.strength}) · {d.prescribed.stock} in stock
        </div>
      )}
      {d && !options.length && (
        <HmsNotice tone="amber">{d.note || 'No other brand of the same medicine, strength and form is in stock. A different medicine needs the prescriber to change the prescription.'}</HmsNotice>
      )}
      {options.length > 0 && (
        <div role="radiogroup" aria-label="Brand" style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          {options.map((o) => {
            const on = o.id === pick;
            return (
              <button key={o.id} type="button" role="radio" aria-checked={on} onClick={() => setPick(o.id)}
                style={{ textAlign: 'left', padding: '10px 12px', borderRadius: '10px', cursor: 'pointer', border: `1px solid ${on ? HMS.primary : HMS.border}`, background: on ? HMS.primaryTint : '#fff' }}>
                <div style={{ fontWeight: 600, fontSize: '14px' }}>{o.name}</div>
                <div style={{ fontSize: '12px', color: HMS.textSecondary }}>
                  {[o.brand, o.manufacturer].filter(Boolean).join(' · ') || o.code} · Rs. {o.unitPrice.toFixed(2)} per unit · {o.stock} in stock
                </div>
              </button>
            );
          })}
        </div>
      )}
      {options.length > 0 && (
        <>
          <HmsField label="Reason" required htmlFor="sub-reason">
            <input id="sub-reason" style={INPUT} value={reason} onChange={(e) => setReason(e.target.value)} />
          </HmsField>
          <label style={{ display: 'flex', gap: '8px', alignItems: 'center', fontSize: '13px' }}>
            <input type="checkbox" checked={told} onChange={(e) => setTold(e.target.checked)} /> The patient has been told about the change of brand
          </label>
          <div style={{ fontSize: '12px', color: HMS.textSecondary }}>Same medicine, strength and form only. The change and its reason are recorded on the bill and in the audit trail.</div>
        </>
      )}
      {error && <div role="alert"><HmsNotice tone="red">{error}</HmsNotice></div>}
    </HmsModal>
  );
};

export default SubstituteBrandModal;
