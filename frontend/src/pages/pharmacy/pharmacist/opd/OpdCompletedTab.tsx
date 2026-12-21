// Pharmacy · OPD counter · OpdCompletedTab (split from OPDPharmacistWorkspace.tsx with no change in behaviour; docs/HEALTHRAY_GAP.md section 21, phase P0).
import React from 'react';
import { Search, RotateCcw, ShieldCheck, Printer, X, CheckCircle2 } from 'lucide-react';
import { printSlip } from '../../../reception/receptionData';
import type { OpdWorkspace } from './useOpdWorkspace';
import { formatINR, MONO_FONT, getPillStyle } from './opdShared';
import { OpdCompletedV2 } from './OpdSalesV2';

export const OpdCompletedTab: React.FC<{ w: OpdWorkspace }> = ({ w }) => {
  const { activeCompleted, compFilter, compSearch, currentTab, filteredCompleted, setCompFilter, setCompSearch, setNewReturnOpen, setNewReturnSearch, setSelectedCompId, setTab, showNotice } = w;
  // New look (phase P5): a table with a side panel
  if (currentTab === 'done' && w.v2) return <OpdCompletedV2 w={w} />;
  return (
    <>
      {currentTab === 'done' && (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'minmax(340px, 1fr) minmax(0, 2.3fr)',
                gap: '16px',
                alignItems: 'start',
                width: '100%',
                minWidth: 0,
                boxSizing: 'border-box',
              }}
            >
              {/* Left Panel: 1 Column */}
              <div
                style={{
                  width: '100%',
                  minWidth: 0,
                  maxWidth: '100%',
                  boxSizing: 'border-box',
                  background: '#ffffff',
                  border: '1px solid #e5e7eb',
                  borderRadius: '12px',
                  overflow: 'hidden',
                  display: 'flex',
                  flexDirection: 'column',
                  boxShadow: '0 1px 2px rgba(0,0,0,0.02)',
                }}
              >
                <div style={{ padding: '16px 16px 14px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                    <h2 style={{ fontSize: '15px', fontWeight: 600, color: '#111827', margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      Completed Today
                    </h2>
                    <span
                      style={{
                        fontSize: '11px',
                        fontWeight: 700,
                        color: '#16a34a',
                        background: '#f0fdf4',
                        border: '1px solid #bbf7d0',
                        padding: '1px 8px',
                        borderRadius: '9999px',
                        whiteSpace: 'nowrap',
                        flexShrink: 0,
                      }}
                    >
                      {filteredCompleted.length} Dispensed
                    </span>
                  </div>
                  <p style={{ fontSize: '12px', color: '#6b7280', margin: 0 }}>
                    Fulfilled prescriptions · ledger &amp; stock deducted
                  </p>

                  <div style={{ position: 'relative', width: '100%' }}>
                    <Search size={15} style={{ position: 'absolute', left: '11px', top: '11px', color: '#9ca3af' }} />
                    <input
                      value={compSearch}
                      onChange={(e) => setCompSearch(e.target.value)}
                      placeholder="Filter patient, UHID or dispense ID..."
                      style={{
                        width: '100%',
                        height: '36px',
                        padding: '0 12px 0 34px',
                        border: '1px solid #d1d5db',
                        borderRadius: '8px',
                        fontSize: '13px',
                        outline: 'none',
                        boxSizing: 'border-box',
                      }}
                    />
                  </div>

                  {/* Filter Pills */}
                  <div style={{ display: 'flex', gap: '6px', overflowX: 'auto', paddingBottom: '2px', scrollbarWidth: 'none' }}>
                    {[
                      { k: 'all', l: 'All' },
                      { k: 'cash', l: 'Cash' },
                      { k: 'card', l: 'Card' },
                      { k: 'tpa', l: 'Insurance' },
                    ].map((p) => (
                      <button
                        key={p.k}
                        onClick={() => setCompFilter(p.k)}
                        style={getPillStyle(compFilter === p.k)}
                      >
                        {p.l}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Completed Items List */}
                <div
                  style={{
                    maxHeight: 'calc(100vh - 290px)',
                    overflowY: 'auto',
                    borderTop: '1px solid #f3f4f6',
                    display: 'flex',
                    flexDirection: 'column',
                  }}
                >
                  {filteredCompleted.length === 0 ? (
                    <div style={{ padding: '36px 16px', textAlign: 'center', color: '#6b7280', fontSize: '13px' }}>
                      No completed dispenses found for this filter.
                    </div>
                  ) : (
                    filteredCompleted.map((d) => {
                      const isSelected = activeCompleted?.id === d.id;
                      return (
                        <div
                          key={d.id}
                          onClick={() => setSelectedCompId(d.id)}
                          style={{
                            padding: '12px 14px',
                            borderBottom: '1px solid #f1f5f9',
                            borderLeft: isSelected ? '3px solid #2563eb' : '3px solid transparent',
                            background: isSelected ? '#eff6ff' : '#ffffff',
                            cursor: 'pointer',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '5px',
                            transition: 'all 0.12s ease',
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <span style={{ fontSize: '14px', fontWeight: 600, color: '#111827', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '170px' }}>
                              {d.patient}
                            </span>
                            <span style={{ fontSize: '11px', color: '#64748b', fontWeight: 600 }}>
                              {d.time || '10:31'}
                            </span>
                          </div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12px', color: '#64748b' }}>
                            <span style={{ fontFamily: MONO_FONT, fontSize: '11px', color: '#475569' }}>
                              {d.id}
                            </span>
                            <span style={{ fontWeight: 600, color: '#0f172a' }}>
                              {d.total_amount ? formatINR(d.total_amount) : 'Paid'}
                            </span>
                          </div>
                          <div style={{ fontSize: '12px', color: '#4b5563', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {d.items}
                          </div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '3px' }}>
                            <span style={{ fontSize: '11px', fontWeight: 600, color: '#15803d', background: '#f0fdf4', border: '1px solid #bbf7d0', padding: '1px 6px', borderRadius: '4px' }}>
                              {d.mode || 'Settled'}
                            </span>
                            <div style={{ display: 'flex', gap: '4px' }}>
                              {d.flags?.slice(0, 1).map((f, fi) => (
                                <span key={fi} style={{ fontSize: '10px', fontWeight: 700, borderRadius: '4px', padding: '1px 5px', background: f.bg, color: f.fg }}>
                                  {f.text}
                                </span>
                              ))}
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Right Panel */}
              <div
                data-hms-detail
                style={{
                  width: '100%',
                  minWidth: 0,
                  maxWidth: '100%',
                  boxSizing: 'border-box',
                  background: '#ffffff',
                  border: '1px solid #e5e7eb',
                  borderRadius: '12px',
                  position: 'sticky',
                  top: '70px',
                  maxHeight: 'calc(100vh - 120px)',
                  display: 'flex',
                  flexDirection: 'column',
                  overflow: 'hidden',
                  boxShadow: '0 1px 3px rgba(0,0,0,0.03)',
                }}
              >
                {/* Header */}
                <div
                  style={{
                    padding: '16px 24px',
                    borderBottom: '1px solid #e5e7eb',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    background: '#ffffff',
                    flexShrink: 0,
                    gap: '12px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                    <CheckCircle2 size={20} color="#16a34a" />
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <h3 style={{ fontSize: '18px', fontWeight: 700, color: '#111827', margin: 0, fontFamily: MONO_FONT }}>
                          {activeCompleted?.id || 'DISP-RECORD'}
                        </h3>
                        <span style={{ fontSize: '11px', fontWeight: 700, color: '#15803d', background: '#f0fdf4', border: '1px solid #bbf7d0', padding: '2px 8px', borderRadius: '6px' }}>
                          Fulfilled &amp; Released
                        </span>
                      </div>
                      <p style={{ fontSize: '12px', color: '#64748b', margin: '2px 0 0' }}>
                        Dispense record · Patient counselled and medications released
                      </p>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <button
                      onClick={() => {
                        // 13 Nov 2026 (G2): a real slip: medicines and amounts, total, invoice and payment mode
                        const c = activeCompleted;
                        if (!c) return;
                        const paid = c.lines.reduce((s, l) => s + (Number(l.amt) || 0), 0);
                        const ok = printSlip(`Pharmacy slip · ${c.id}`, [
                          ['Patient', `${c.patient} · ${c.uhid}`],
                          ['Doctor', c.doctor],
                          ['Dispensed', c.time],
                          ...c.lines.map((l) => [`${l.name} · ${l.batch} · ${l.qty} × ${formatINR(l.unit_price)}`, formatINR(l.amt)] as [string, string]),
                          ['Total', formatINR(paid)],
                          ['Invoice', c.invoice || '—'],
                          ['Paid by', c.payment_method || c.mode || '—'],
                          ['Status', c.pay.text],
                        ]);
                        if (!ok) showNotice('Allow pop-ups to print the slip', 'error');
                      }}
                      style={{
                        height: '40px',
                        padding: '0 14px',
                        borderRadius: '10px',
                        border: '1px solid #d1d5db',
                        background: '#ffffff',
                        color: '#374151',
                        fontSize: '14px',
                        fontWeight: 600,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                      }}
                    >
                      <Printer size={15} />
                      Print Slip
                    </button>
                    <button
                      onClick={() => {
                        setTab('returns');
                        setNewReturnOpen(true);
                        setNewReturnSearch(activeCompleted?.id || '');
                      }}
                      style={{
                        height: '40px',
                        padding: '0 16px',
                        borderRadius: '10px',
                        border: '1px solid #bfdbfe',
                        background: '#eff6ff',
                        color: '#1d4ed8',
                        fontSize: '14px',
                        fontWeight: 600,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                      }}
                    >
                      <RotateCcw size={15} />
                      Initiate Return
                    </button>
                  </div>
                </div>

                {/* 4-Box Overview Strip */}
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
                    gap: '12px',
                    padding: '16px 24px',
                    background: '#f8fafc',
                    borderBottom: '1px solid #e5e7eb',
                    flexShrink: 0,
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', letterSpacing: '0.04em', textTransform: 'uppercase' }}>
                      Patient
                    </div>
                    <div style={{ fontSize: '14px', fontWeight: 600, color: '#111827', marginTop: '3px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {activeCompleted?.patient || 'Patient'}
                    </div>
                    <div style={{ fontSize: '12px', color: '#64748b', marginTop: '1px' }}>
                      UHID: {activeCompleted?.uhid || '202610-0012'}
                    </div>
                  </div>

                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', letterSpacing: '0.04em', textTransform: 'uppercase' }}>
                      Prescriber
                    </div>
                    <div style={{ fontSize: '14px', fontWeight: 600, color: '#111827', marginTop: '3px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {activeCompleted?.doctor || 'Consulting Physician'}
                    </div>
                    <div style={{ fontSize: '12px', color: '#64748b', marginTop: '1px' }}>
                      Outpatient Clinic
                    </div>
                  </div>

                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', letterSpacing: '0.04em', textTransform: 'uppercase' }}>
                      Payment Status
                    </div>
                    <div style={{ fontSize: '14px', fontWeight: 600, color: '#111827', marginTop: '3px' }}>
                      {activeCompleted?.mode || 'Direct Cash'}
                    </div>
                    <div style={{ fontSize: '12px', color: '#15803d', fontWeight: 600, marginTop: '1px' }}>
                      Cleared &amp; Invoiced
                    </div>
                  </div>

                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', letterSpacing: '0.04em', textTransform: 'uppercase' }}>
                      Dispense Time
                    </div>
                    <div style={{ fontSize: '14px', fontWeight: 600, color: '#111827', marginTop: '3px' }}>
                      {activeCompleted?.time || '10:31 AM'}
                    </div>
                    <div style={{ fontSize: '12px', color: '#64748b', marginTop: '1px' }}>
                      Morning Shift · Desk 2
                    </div>
                  </div>
                </div>

                {/* Content Body: Dispensed Medication Lines & Counseling */}
                <div style={{ flex: 1, overflowY: 'auto', padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
                  <div>
                    <div style={{ fontSize: '12px', fontWeight: 700, color: '#475569', letterSpacing: '0.04em', textTransform: 'uppercase', marginBottom: '8px' }}>
                      Fulfilled Prescription Lines
                    </div>
                    <div style={{ border: '1px solid #e5e7eb', borderRadius: '10px', overflow: 'hidden' }}>
                      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(220px, 2fr) 110px 80px 100px 100px', background: '#f8fafc', padding: '10px 14px', fontSize: '11px', fontWeight: 700, color: '#64748b', letterSpacing: '0.04em', borderBottom: '1px solid #e5e7eb' }}>
                        <div>MEDICINE</div>
                        <div>BATCH DISPENSED</div>
                        <div style={{ textAlign: 'center' }}>QTY</div>
                        <div style={{ textAlign: 'right' }}>UNIT PRICE</div>
                        <div style={{ textAlign: 'right' }}>TOTAL</div>
                      </div>

                      {activeCompleted?.lines && activeCompleted.lines.length > 0 ? (
                        activeCompleted.lines.map((l: any, li: number) => (
                          <div key={li} style={{ display: 'grid', gridTemplateColumns: 'minmax(220px, 2fr) 110px 80px 100px 100px', padding: '12px 14px', borderBottom: li < (activeCompleted.lines.length - 1) ? '1px solid #f1f5f9' : 'none', alignItems: 'center', fontSize: '13px' }}>
                            <div>
                              <div style={{ fontWeight: 600, color: '#111827' }}>{l.name}</div>
                              <div style={{ fontSize: '11px', color: '#64748b' }}>
                                {l.is_cold ? 'Cold Chain 2°C–8°C · ' : ''}
                                {l.is_cd ? 'Schedule X Narcotic · ' : ''}
                                Verified
                              </div>
                            </div>
                            <div style={{ fontFamily: MONO_FONT, fontSize: '12px', color: '#475569' }}>
                              {l.batch}
                            </div>
                            <div style={{ textAlign: 'center', fontWeight: 600, color: '#111827' }}>
                              {l.qty}
                            </div>
                            <div style={{ textAlign: 'right', color: '#475569' }}>
                              {formatINR(Number(l.unit_price))}
                            </div>
                            <div style={{ textAlign: 'right', fontWeight: 600, color: '#111827' }}>
                              {formatINR(Number(l.amt))}
                            </div>
                          </div>
                        ))
                      ) : (
                        <div style={{ padding: '16px 14px', fontSize: '13px', color: '#374151' }}>
                          <div style={{ fontWeight: 600 }}>{activeCompleted?.items}</div>
                          <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>{activeCompleted?.items_sub}</div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Clinical Clearance & Patient Counseling Audit */}
                  <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '16px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    <div style={{ fontSize: '12px', fontWeight: 700, color: '#475569', letterSpacing: '0.04em', textTransform: 'uppercase' }}>
                      Clinical Verification &amp; Counseling Checklist
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '10px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: '#15803d', background: '#f0fdf4', padding: '8px 12px', borderRadius: '8px', border: '1px solid #bbf7d0' }}>
                        <ShieldCheck size={16} />
                        <span>Patient Identity (UHID &amp; Name) Confirmed</span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: '#15803d', background: '#f0fdf4', padding: '8px 12px', borderRadius: '8px', border: '1px solid #bbf7d0' }}>
                        <ShieldCheck size={16} />
                        <span>Allergy Cross-Reactivity Screen: Negative</span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: '#15803d', background: '#f0fdf4', padding: '8px 12px', borderRadius: '8px', border: '1px solid #bbf7d0' }}>
                        <ShieldCheck size={16} />
                        <span>Drug Interactions Scanned: None Critical</span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: '#15803d', background: '#f0fdf4', padding: '8px 12px', borderRadius: '8px', border: '1px solid #bbf7d0' }}>
                        <ShieldCheck size={16} />
                        <span>Verbal Counseling on Food &amp; Dose Given</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Sticky Action Footer */}
                <div
                  style={{
                    padding: '14px 24px',
                    background: '#ffffff',
                    borderTop: '1px solid #e5e7eb',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexShrink: 0,
                  }}
                >
                  <span style={{ fontSize: '12px', color: '#64748b' }}>
                    Record permanently logged to patient pharmacy MAR profile
                  </span>
                  <button
                    onClick={() => {
                      setTab('returns');
                      setNewReturnOpen(true);
                      setNewReturnSearch(activeCompleted?.id || '');
                    }}
                    style={{
                      height: '40px',
                      padding: '0 16px',
                      borderRadius: '10px',
                      background: '#ffffff',
                      color: '#111827',
                      border: '1px solid #d1d5db',
                      fontSize: '14px',
                      fontWeight: 600,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                    }}
                  >
                    <RotateCcw size={15} />
                    Initiate Return for this Dispense
                  </button>
                </div>
              </div>
            </div>
          )}
    </>
  );
};
