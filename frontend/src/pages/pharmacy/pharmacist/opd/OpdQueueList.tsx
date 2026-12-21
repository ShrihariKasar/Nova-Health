// Pharmacy · OPD counter · OpdQueueList (split from OPDPharmacistWorkspace.tsx with no change in behaviour; docs/HEALTHRAY_GAP.md section 21, phase P0).
import React from 'react';
import { Search, Info, PhoneCall } from 'lucide-react';
import type { OpdWorkspace } from './useOpdWorkspace';
import { B, MONO_FONT, getPillStyle } from './opdShared';

export const OpdQueueList: React.FC<{ w: OpdWorkspace }> = ({ w }) => {
  const { activeOrder, expandedPatients, handleCallNext, handleOpenOrder, qSearch, queue, queueLoading, queuePill, setExpandedPatients, setQSearch, setQueuePill } = w;
  return (
    <>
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
                {/* Header Filters & Search */}
                <div style={{ padding: '16px 16px 14px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      alignItems: 'stretch',
                      gap: '10px',
                      flexWrap: 'nowrap',
                    }}
                  >
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                        <h2 style={{ fontSize: '15px', fontWeight: 600, color: '#111827', margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>
                          Prescription Queue
                        </h2>
                        <span
                          style={{
                            fontSize: '11px',
                            fontWeight: 700,
                            color: '#2563eb',
                            background: '#eff6ff',
                            border: '1px solid #bfdbfe',
                            padding: '1px 8px',
                            borderRadius: '9999px',
                            whiteSpace: 'nowrap',
                            flexShrink: 0,
                          }}
                        >
                          {queue.length} Prescriptions
                        </span>
                      </div>
                      <p style={{ fontSize: '12px', color: '#6b7280', margin: '2px 0 0', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>
                        STAT always first, then urgent and routine by wait time
                      </p>
                    </div>

                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center', width: '100%' }}>
                      <div style={{ position: 'relative', width: '100%', minWidth: 0, flex: 1 }}>
                        <Search size={15} style={{ position: 'absolute', left: '11px', top: '11px', color: '#9ca3af' }} />
                        <input
                          id="rx-queue-search"
                          value={qSearch}
                          onChange={(e) => setQSearch(e.target.value)}
                          placeholder="Search patient, UHID or drug"
                          style={{
                            height: '36px',
                            width: '100%',
                            boxSizing: 'border-box',
                            padding: '0 12px 0 34px',
                            border: '1px solid #e5e7eb',
                            borderRadius: '8px',
                            fontSize: '13px',
                            color: '#111827',
                            outline: 'none',
                          }}
                        />
                      </div>
                      <button
                        onClick={handleCallNext}
                        title="Call next patient in queue (Alt+N)"
                        style={{
                          height: '40px',
                          padding: '0 10px',
                          borderRadius: '10px',
                          background: '#ffffff',
                          color: '#1d4ed8',
                          border: '1px solid #bfdbfe',
                          fontSize: '14px',
                          fontWeight: 600,
                          cursor: 'pointer',
                          whiteSpace: 'nowrap',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          flexShrink: 0,
                        }}
                      >
                        <PhoneCall size={13} />
                        <span>Call Next</span>
                      </button>
                    </div>
                  </div>

                  {/* Filter Pills with intentional wrapping to prevent horizontal clipping & nested scrollbars */}
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', minWidth: 0, width: '100%', marginBottom: '4px' }}>
                    {[
                      { key: 'all', label: 'All' },
                      { key: 'new', label: 'New' },
                      { key: 'payment', label: 'Awaiting payment' },
                      { key: 'hold', label: 'On hold' },
                    ].map((p) => (
                      <button
                        key={p.key}
                        onClick={() => setQueuePill(p.key)}
                        style={getPillStyle(queuePill === p.key)}
                      >
                        {p.label}
                      </button>
                    ))}
                    <select
                      aria-label="More filters"
                      value={['all', 'new', 'payment', 'hold'].includes(queuePill) ? '' : queuePill}
                      onChange={(e) => setQueuePill(e.target.value || 'all')}
                      style={{ height: '32px', padding: '0 10px', borderRadius: '9999px', border: '1px solid #d1d5db', background: ['all', 'new', 'payment', 'hold'].includes(queuePill) ? '#ffffff' : '#eff6ff', color: '#374151', fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}
                    >
                      <option value="">More filters</option>
                      <option value="verify">Being checked</option>
                      <option value="dispensing">Paid, to give</option>
                      <option value="partially_dispensed">Partly given</option>
                      <option value="stat">STAT only</option>
                      <option value="cd">Controlled drugs</option>
                      <option value="expired">Not collected (7+ days)</option>
                    </select>
                  </div>
                </div>

                {/* Data View: Unified Compact Row List Across ALL Screens (Vital Info Only) */}
                <div
                  className="med-compact-scroll"
                  style={{
                    overflowY: 'auto',
                    flex: 1,
                    maxHeight: 'calc(100vh - 290px)',
                    borderTop: '1px solid #e5e7eb',
                    minWidth: 0,
                    width: '100%',
                    boxSizing: 'border-box',
                  }}
                >
                  {queueLoading ? (
                    <div style={{ padding: '40px 16px', textAlign: 'center', color: '#6b7280', fontSize: '13px' }}>
                      Loading prescriptions...
                    </div>
                  ) : queue.length === 0 ? (
                    <div style={{ padding: '40px 16px', textAlign: 'center', color: '#6b7280', fontSize: '13px' }}>
                      <div style={{ fontWeight: 600, color: '#111827' }}>No prescriptions waiting</div>
                      <div style={{ fontSize: '12px', color: '#6b7280', marginTop: '4px' }}>New ones will appear here automatically</div>
                    </div>
                  ) : (
                    queue.map((r) => {
                      // one row per patient: their other prescriptions open under it (12 Nov 2026)
                      const mine = queue.filter((x) => x.patient === r.patient);
                      const isFirst = mine[0].id === r.id;
                      if (!isFirst && !expandedPatients[r.patient]) return null;
                      const isSelected = w.v2 && w.justGiven ? w.justGiven.order.id === r.id : activeOrder?.id === r.id;
                      const prioBadge =
                        r.priority === 'STAT' ? B.red : r.priority === 'URGENT' ? B.amber : B.gray;
                      const firstMed = r.items[0]?.medicine_name || 'Prescription Items';
                      const isCd = r.items.some((it) => it.is_narcotic || it.medicine_schedule === 'H1');
                      const isAllergy = r.has_allergy_warning;
                      const isHold = r.status === 'AWAITING_STOCK';

                      return (
                        <div
                          key={r.id}
                          id={`rx-compact-item-${r.id}`}
                          tabIndex={0}
                          role="button"
                          aria-selected={isSelected}
                          onClick={() => handleOpenOrder(r)}
                          className={`med-compact-row ${isSelected ? 'med-selected' : ''}`}
                          style={{
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '6px',
                            padding: '11px 16px',
                            borderBottom: '1px solid #f3f4f6',
                            borderLeft: isSelected ? '3px solid #2563eb' : '3px solid transparent',
                            background: isSelected ? '#eff6ff' : '#ffffff',
                            cursor: 'pointer',
                            userSelect: 'none',
                            minWidth: 0,
                            width: '100%',
                            boxSizing: 'border-box',
                            transition: 'background-color 0.15s ease',
                          }}
                        >
                          {/* Line 1: Patient Name & Priority Badge + Action Button */}
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0, flex: 1, overflow: 'hidden' }}>
                              <span
                                style={{
                                  fontSize: '13px',
                                  fontWeight: isSelected ? 700 : 600,
                                  color: isSelected ? '#1d4ed8' : '#111827',
                                  whiteSpace: 'nowrap',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                }}
                                title={r.patient_name}
                              >
                                {r.patient_name}
                              </span>
                              {isCd && (
                                <span style={{ fontSize: '10px', fontWeight: 700, borderRadius: '3px', padding: '1px 5px', background: '#111827', color: '#fff', flexShrink: 0 }}>
                                  CD
                                </span>
                              )}
                              {isAllergy && (
                                <span style={{ fontSize: '10px', fontWeight: 700, borderRadius: '3px', padding: '1px 5px', background: '#fef2f2', color: '#dc2626', border: '1px solid #fee2e2', flexShrink: 0 }}>
                                  Allergy
                                </span>
                              )}
                              {isFirst && mine.length > 1 && (
                                <span role="button" tabIndex={0} title="This patient's other prescriptions"
                                  onClick={(e) => { e.stopPropagation(); setExpandedPatients((x) => ({ ...x, [r.patient]: !x[r.patient] })); }}
                                  style={{ fontSize: '10px', fontWeight: 700, borderRadius: '3px', padding: '1px 5px', background: '#eff6ff', color: '#1d4ed8', border: '1px solid #bfdbfe', flexShrink: 0, cursor: 'pointer' }}>
                                  {expandedPatients[r.patient] ? 'Hide' : `+${mine.length - 1} more`}
                                </span>
                              )}
                              {!isFirst && (
                                <span style={{ fontSize: '10px', fontWeight: 700, color: '#64748b', flexShrink: 0 }}>↳ same patient</span>
                              )}
                              {(r.same_medicine_elsewhere || []).length > 0 && (
                                <span title={`Also on ${r.same_medicine_elsewhere!.map((d) => `${d.order_number} (${d.medicines.join(', ')})`).join('; ')}`}
                                  style={{ fontSize: '10px', fontWeight: 700, borderRadius: '3px', padding: '1px 5px', background: '#fffbeb', color: '#b45309', border: '1px solid #fde68a', flexShrink: 0 }}>
                                  Duplicate
                                </span>
                              )}
                              {isHold && (
                                <span style={{ fontSize: '10px', fontWeight: 700, borderRadius: '3px', padding: '1px 5px', background: '#fffbeb', color: '#b45309', border: '1px solid #fde68a', flexShrink: 0 }}>
                                  Hold
                                </span>
                              )}
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                              <span
                                style={{
                                  fontSize: '11px',
                                  fontWeight: 600,
                                  padding: '1px 6px',
                                  borderRadius: '4px',
                                  background: prioBadge.bg,
                                  color: prioBadge.fg,
                                  border: `1px solid ${prioBadge.bd}`,
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {r.priority}
                              </span>
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleOpenOrder(r);
                                }}
                                style={{
                                  height: '32px',
                                  padding: '0 8px',
                                  borderRadius: '8px',
                                  fontSize: '13px',
                                  fontWeight: 600,
                                  cursor: 'pointer',
                                  whiteSpace: 'nowrap',
                                  background: isSelected ? '#2563eb' : '#ffffff',
                                  color: isSelected ? '#ffffff' : '#1d4ed8',
                                  border: `1px solid ${isSelected ? '#2563eb' : '#bfdbfe'}`,
                                }}
                              >
                                {isSelected ? 'Continue' : 'Open'}
                              </button>
                            </div>
                          </div>

                          {/* Line 2: Medicine information & Payment badge */}
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12px', minWidth: 0, gap: '8px' }}>
                            <span
                              style={{
                                color: '#374151',
                                fontWeight: 500,
                                whiteSpace: 'nowrap',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                flex: 1,
                                minWidth: 0,
                              }}
                              title={firstMed}
                            >
                              {firstMed} {r.items.length > 1 ? `(+${r.items.length - 1} more)` : ''}
                            </span>
                            <span
                              style={{
                                fontSize: '11px',
                                fontWeight: 600,
                                padding: '1px 6px',
                                borderRadius: '4px',
                                flexShrink: 0,
                                background:
                                  r.payment_status === 'PAID'
                                    ? '#f0fdf4'
                                    : r.payment_status === 'PARTIALLY_PAID'
                                    ? '#fffbeb'
                                    : '#fef2f2',
                                color:
                                  r.payment_status === 'PAID'
                                    ? '#15803d'
                                    : r.payment_status === 'PARTIALLY_PAID'
                                    ? '#b45309'
                                    : '#dc2626',
                                border: `1px solid ${
                                  r.payment_status === 'PAID'
                                    ? '#bbf7d0'
                                    : r.payment_status === 'PARTIALLY_PAID'
                                    ? '#fde68a'
                                    : '#fecaca'
                                }`,
                              }}
                            >
                              {r.payment_status}
                            </span>
                          </div>

                          {/* Line 3: UHID · Doctor and Prescription Status badge */}
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '11px', color: '#6b7280', minWidth: 0, gap: '8px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0, flex: 1, overflow: 'hidden' }}>
                              <span style={{ fontFamily: MONO_FONT, color: '#4b5563', flexShrink: 0 }}>
                                {r.patient_uhid}
                              </span>
                              <span style={{ color: '#9ca3af' }}>·</span>
                              <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {r.doctor_name || r.order_number}
                              </span>
                            </div>
                            <span
                              style={{
                                fontSize: '11px',
                                fontWeight: 600,
                                padding: '1px 6px',
                                borderRadius: '4px',
                                flexShrink: 0,
                                whiteSpace: 'nowrap',
                                background:
                                  r.status === 'PARTIALLY_DISPENSED'
                                    ? '#fffbeb'
                                    : r.status === 'PURCHASED_OUTSIDE'
                                    ? '#f3f4f6'
                                    : isHold
                                    ? '#fffbeb'
                                    : r.status === 'DISPENSED'
                                    ? '#f0fdf4'
                                    : '#eff6ff',
                                color:
                                  r.status === 'PARTIALLY_DISPENSED'
                                    ? '#b45309'
                                    : r.status === 'PURCHASED_OUTSIDE'
                                    ? '#4b5563'
                                    : isHold
                                    ? '#b45309'
                                    : r.status === 'DISPENSED'
                                    ? '#15803d'
                                    : '#1d4ed8',
                                border: `1px solid ${
                                  r.status === 'PARTIALLY_DISPENSED'
                                    ? '#fde68a'
                                    : r.status === 'PURCHASED_OUTSIDE'
                                    ? '#d1d5db'
                                    : isHold
                                    ? '#fde68a'
                                    : r.status === 'DISPENSED'
                                    ? '#bbf7d0'
                                    : '#bfdbfe'
                                }`,
                              }}
                            >
                              {r.status === 'PARTIALLY_DISPENSED'
                                ? 'PARTIAL'
                                : r.status === 'PURCHASED_OUTSIDE'
                                ? 'OUTSIDE'
                                : r.status === 'UNDER_REVIEW'
                                ? 'UNDER REVIEW'
                                : r.status}
                            </span>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Left Panel Footer */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 16px', fontSize: '12px', color: '#6b7280', borderTop: '1px solid #f3f4f6', background: '#fafafa' }}>
                  <span>{queue.length} prescriptions in queue</span>
                  <span>{queue.filter((p) => p.priority === 'STAT').length} STAT active</span>
                </div>
              </div>
    </>
  );
};
