// Pharmacy · OPD counter · new look (docs/HEALTHRAY_GAP.md section 21): what the panel shows right after "Give medicines &
// finish": what was given, what was paid, what is still to collect (part given), then Print slip and Call next patient.
import React from 'react';
import { CheckCircle2, Printer, UserRoundPlus } from 'lucide-react';
import { HmsButton, HmsNotice } from '../../../../components/hms';
import { T } from '../../../../styles/tokens';
import type { OpdWorkspace } from './useOpdWorkspace';
import { MONO_FONT, formatINR } from './opdShared';

const PAID_BY: Record<string, string> = {
  PAY_AT_PHARMACY: 'paid at the counter',
  PAY_AT_RECEPTION: 'paid at the cashier',
  INSURANCE: 'billed to insurance',
  CORPORATE: 'billed to the company',
  IPD_RUNNING_BILL: 'added to the IPD bill',
};
const SECTION: React.CSSProperties = { fontSize: '12px', fontWeight: 700, letterSpacing: '0.05em', textTransform: 'uppercase', color: T.label };
const ROW: React.CSSProperties = { display: 'flex', justifyContent: 'space-between', gap: '12px', padding: '8px 0', borderBottom: `1px solid ${T.divider}`, fontSize: '14px', color: T.text };

export const OpdDoneV2: React.FC<{ w: OpdWorkspace; done: NonNullable<OpdWorkspace['justGiven']> }> = ({ w, done }) => {
  const { completedReceiptData, handleCallNext, setReceiptModalOpen } = w;
  const { order, given, total, mode } = done;
  const left = (order.items || []).filter((it) => !it.is_dispensed).map((it) => ({ id: it.id, name: it.medicine_name, qty: Math.max(it.prescribed_quantity - (it.dispensed_quantity || 0), 0) }));
  const partial = left.length > 0;

  return (
    <>
      <div style={{ overflowY: 'auto', flex: 1, minHeight: 0 }}>
        <div style={{ padding: '20px 24px 16px', borderBottom: `1px solid ${T.divider}`, display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <h2 style={{ fontSize: '18px', fontWeight: 700, color: T.text, margin: 0 }}>{order.patient_name}</h2>
          <div style={{ fontSize: '13px', color: T['text-secondary'] }}>
            {order.order_number} · <span style={{ fontFamily: MONO_FONT }}>{order.patient_uhid}</span> · {order.doctor_name}
          </div>
        </div>
        <div style={{ padding: '16px 24px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <HmsNotice tone={partial ? 'blue' : 'green'}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              <CheckCircle2 size={16} aria-hidden="true" className="hms-tick" />
              <strong>{partial ? 'Part given' : 'All medicines given'}</strong>
            </span>
            {` · ${formatINR(total)} ${PAID_BY[mode] || 'settled'}`}
          </HmsNotice>

          <section aria-label="Given now">
            <div style={SECTION}>Given now</div>
            {given.length === 0 ? (
              <div style={{ fontSize: '14px', color: T['text-secondary'], paddingTop: '8px' }}>No medicine was handed over.</div>
            ) : given.map((g) => (
              <div key={g.id} style={ROW}><span>{g.name}</span><span style={{ fontFamily: MONO_FONT, fontWeight: 600 }}>× {g.qty}</span></div>
            ))}
          </section>

          {partial && (
            <section aria-label="Still to collect">
              <div style={SECTION}>Still to collect</div>
              {left.map((l) => (
                <div key={l.id} style={ROW}><span>{l.name}</span><span style={{ fontFamily: MONO_FONT, fontWeight: 600 }}>× {l.qty}</span></div>
              ))}
              <div style={{ fontSize: '13px', color: T['text-secondary'], paddingTop: '8px' }}>
                The prescription stays in the queue as Part given. When the patient comes back, open it to give the rest.
              </div>
            </section>
          )}
        </div>
      </div>
      <div style={{ padding: '16px 20px', borderTop: `1px solid ${T['border-card']}`, display: 'flex', gap: '8px' }}>
        {completedReceiptData && <HmsButton icon={Printer} onClick={() => setReceiptModalOpen(true)}>Print slip</HmsButton>}
        <div style={{ flex: 1 }}>
          <HmsButton variant="primary" icon={UserRoundPlus} onClick={handleCallNext} block>Call next patient</HmsButton>
        </div>
      </div>
    </>
  );
};
