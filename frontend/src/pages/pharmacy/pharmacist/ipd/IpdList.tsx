// Pharmacy · IPD ward supply · IpdList (split from IPDPharmacistWorkspace.tsx with no change in behaviour; docs/HEALTHRAY_GAP.md section 21, phase P0).
import React from 'react';
import { Search, Pill } from 'lucide-react';
import type { IpdWorkspace } from './useIpdWorkspace';
import { PRIO_STYLES, PENDING_STATUS_FILTERS, PENDING_STATUS_STYLES, WARD_RETURN_CLASSIFICATIONS, RETURN_CLASS_STYLES, TABS } from './ipdShared';

export const IpdList: React.FC<{ w: IpdWorkspace }> = ({ w }) => {
  const { activeTab, availableWards, displayedQueue, displayedReturns, getOrderPendingStatus, pendingStatusFilter, queue, returnClassificationFilter, searchQuery, selectedOrderId, selectedReturnId, selectedWard, setCompletedOrder, setPendingStatusFilter, setReturnClassificationFilter, setSearchQuery, setSelectedOrderId, setSelectedReturnId, setSelectedWard } = w;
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
              {/* Header with Title and Count Pill */}
              <div style={{ padding: '16px 16px 14px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                  <h2 style={{ fontSize: '15px', fontWeight: 600, color: '#111827', margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {TABS[activeTab].title}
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
                    {activeTab === 'returns' ? displayedReturns.length : displayedQueue.length} {activeTab === 'returns' ? 'Returns' : 'Orders'}
                  </span>
                </div>
                <p style={{ fontSize: '12px', color: '#6b7280', margin: 0 }}>
                  {TABS[activeTab].subtitle}
                </p>

                {/* 36px Search Input */}
                <div style={{ position: 'relative', width: '100%' }}>
                  <Search size={15} style={{ position: 'absolute', left: '11px', top: '11px', color: '#9ca3af' }} />
                  <input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search patient, admission, ward..."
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

                {/* Ward Pills */}
                <div style={{ display: 'flex', gap: '6px', overflowX: 'auto', paddingBottom: '2px', scrollbarWidth: 'none' }}>
                  {availableWards.map((wardName) => {
                    const isSelected = selectedWard === wardName;
                    return (
                      <button
                        key={wardName}
                        onClick={() => setSelectedWard(wardName)}
                        style={{
                          height: '32px',
                          padding: '0 9px',
                          borderRadius: '8px',
                          fontSize: '13px',
                          fontWeight: 600,
                          cursor: 'pointer',
                          whiteSpace: 'nowrap',
                          background: isSelected ? '#2563eb' : '#ffffff',
                          color: isSelected ? '#ffffff' : '#4b5563',
                          border: `1px solid ${isSelected ? '#2563eb' : '#e5e7eb'}`,
                          flexShrink: 0,
                        }}
                      >
                        {wardName === 'All' ? `All (${queue.length})` : wardName}
                      </button>
                    );
                  })}
                </div>

                {/* Sub-status pills for Pending Issues */}
                {activeTab === 'pending' && (
                  <div style={{ display: 'flex', gap: '5px', overflowX: 'auto', paddingBottom: '2px', scrollbarWidth: 'none', borderTop: '1px solid #f1f5f9', paddingTop: '8px' }}>
                    {PENDING_STATUS_FILTERS.map((st) => {
                      const isSelected = pendingStatusFilter === st;
                      const sStyle = PENDING_STATUS_STYLES[st];
                      return (
                        <button
                          key={st}
                          onClick={() => setPendingStatusFilter(st)}
                          style={{
                            height: '32px',
                            padding: '0 8px',
                            borderRadius: '5px',
                            fontSize: '13px',
                            fontWeight: 600,
                            cursor: 'pointer',
                            whiteSpace: 'nowrap',
                            background: isSelected ? (sStyle ? sStyle.bg : '#2563eb') : '#ffffff',
                            color: isSelected ? (sStyle ? sStyle.fg : '#ffffff') : '#64748b',
                            border: `1px solid ${isSelected ? (sStyle ? sStyle.bd : '#2563eb') : '#e2e8f0'}`,
                            flexShrink: 0,
                          }}
                        >
                          {st}
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Return classification pills */}
                {activeTab === 'returns' && (
                  <div style={{ display: 'flex', gap: '5px', overflowX: 'auto', paddingBottom: '2px', scrollbarWidth: 'none', borderTop: '1px solid #f1f5f9', paddingTop: '8px' }}>
                    {WARD_RETURN_CLASSIFICATIONS.map((cls) => {
                      const isSelected = returnClassificationFilter === cls;
                      const cStyle = RETURN_CLASS_STYLES[cls];
                      return (
                        <button
                          key={cls}
                          onClick={() => setReturnClassificationFilter(cls)}
                          style={{
                            height: '32px',
                            padding: '0 8px',
                            borderRadius: '5px',
                            fontSize: '13px',
                            fontWeight: 600,
                            cursor: 'pointer',
                            whiteSpace: 'nowrap',
                            background: isSelected ? (cStyle ? cStyle.bg : '#2563eb') : '#ffffff',
                            color: isSelected ? (cStyle ? cStyle.fg : '#ffffff') : '#64748b',
                            border: `1px solid ${isSelected ? (cStyle ? cStyle.bd : '#2563eb') : '#e2e8f0'}`,
                            flexShrink: 0,
                          }}
                        >
                          {cls}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Scrollable Items List */}
              <div
                style={{
                  maxHeight: 'calc(100vh - 290px)',
                  overflowY: 'auto',
                  borderTop: '1px solid #f3f4f6',
                  display: 'flex',
                  flexDirection: 'column',
                }}
              >
                {activeTab === 'returns' ? (
                  displayedReturns.length === 0 ? (
                    <div style={{ padding: '36px 16px', textAlign: 'center', color: '#6b7280', fontSize: '13px' }}>
                      No ward returns found
                    </div>
                  ) : (
                    displayedReturns.map((ret) => {
                      const isSelected = ret.id === selectedReturnId;
                      const returnClass = ret.classification || ret.type || 'Unused';
                      const cStyle = RETURN_CLASS_STYLES[returnClass] || RETURN_CLASS_STYLES.Unused;

                      return (
                        <div
                          key={ret.id}
                          onClick={() => setSelectedReturnId(ret.id)}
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
                            <span style={{ fontSize: '14px', fontWeight: 600, color: isSelected ? '#1d4ed8' : '#111827', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '170px' }}>
                              {ret.patient || ret.customer_name}
                            </span>
                            <span style={{ fontSize: '11px', fontWeight: 700, padding: '1px 6px', borderRadius: '4px', background: cStyle.bg, color: cStyle.fg, border: `1px solid ${cStyle.bd}` }}>
                              {returnClass}
                            </span>
                          </div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12px', color: '#64748b' }}>
                            <span style={{ fontFamily: 'monospace', fontSize: '11px', color: '#475569' }}>
                              {ret.return_number || ret.id}
                            </span>
                            <span style={{ fontSize: '11px', color: '#64748b' }}>
                              {ret.ward || 'Ward'} · {ret.bed || 'Bed'}
                            </span>
                          </div>
                          <div style={{ fontSize: '12px', color: '#334155', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {ret.items ? ret.items.map((i: any) => i.name).join(', ') : 'Returned items'}
                          </div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '2px' }}>
                            <span style={{ fontSize: '11px', fontWeight: 600, color: ret.status === 'Credited' ? '#15803d' : '#b45309' }}>
                              ₹{Number(ret.total_refund_amount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                            </span>
                            <span style={{ fontSize: '10px', fontWeight: 700, padding: '1px 6px', borderRadius: '4px', background: ret.status === 'Credited' ? '#f0fdf4' : '#fffbeb', color: ret.status === 'Credited' ? '#15803d' : '#b45309' }}>
                              {ret.status}
                            </span>
                          </div>
                        </div>
                      );
                    })
                  )
                ) : (
                  displayedQueue.length === 0 ? (
                    <div style={{ padding: '36px 16px', textAlign: 'center', color: '#6b7280', fontSize: '13px' }}>
                      No requisitions matching filters
                    </div>
                  ) : (
                    displayedQueue.map((req) => {
                      const isSelected = req.id === selectedOrderId;
                      const prio = PRIO_STYLES[req.priority] || PRIO_STYLES.ROUTINE;
                      const pendingSt = getOrderPendingStatus(req);
                      const pendingStyle = PENDING_STATUS_STYLES[pendingSt] || PENDING_STATUS_STYLES.Reviewing;

                      return (
                        <div
                          key={req.id}
                          onClick={() => {
                            setCompletedOrder(null);
                            setSelectedOrderId(req.id);
                          }}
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
                            <span style={{ fontSize: '14px', fontWeight: 600, color: isSelected ? '#1d4ed8' : '#111827', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '170px' }}>
                              {req.patient_name}
                            </span>
                            <span style={{ fontSize: '11px', fontWeight: 700, padding: '1px 6px', borderRadius: '4px', background: prio.bg, color: prio.fg, border: `1px solid ${prio.bd}` }}>
                              {req.priority}
                            </span>
                          </div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12px', color: '#64748b' }}>
                            <span style={{ fontFamily: 'monospace', fontSize: '11px', color: '#475569' }}>
                              {req.admission_number}
                            </span>
                            <span style={{ fontSize: '11px', color: '#64748b' }}>
                              {req.ward} · {req.bed}
                            </span>
                          </div>
                          <div style={{ fontSize: '12px', color: '#334155', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {req.lines.map((l) => l.name.replace(/ \d.*$/, '')).join(', ')}
                          </div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '2px' }}>
                            <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
                              {req.has_cd && (
                                <span style={{ fontSize: '9px', fontWeight: 700, borderRadius: '3px', padding: '1px 4px', background: '#111827', color: '#ffffff' }}>
                                  CD
                                </span>
                              )}
                              {req.has_cold_chain && (
                                <span style={{ fontSize: '9px', fontWeight: 700, borderRadius: '3px', padding: '1px 4px', background: '#f0f9ff', color: '#0369a1' }}>
                                  COLD
                                </span>
                              )}
                              {req.allergy_conflict && !req.allergy_override && (
                                <span style={{ fontSize: '9px', fontWeight: 700, borderRadius: '3px', padding: '1px 4px', background: '#fef2f2', color: '#dc2626' }}>
                                  ALLERGY
                                </span>
                              )}
                              <span style={{ fontSize: '11px', color: req.priority === 'STAT' ? '#dc2626' : '#64748b', fontWeight: req.priority === 'STAT' ? 700 : 400 }}>
                                {req.wait_minutes}m wait
                              </span>
                            </div>
                            <span
                              style={{
                                fontSize: '10px',
                                fontWeight: 600,
                                padding: '1px 6px',
                                borderRadius: '4px',
                                background: activeTab === 'pending' ? pendingStyle.bg : (req.status === 'DISPENSED' ? '#f0fdf4' : '#eff6ff'),
                                color: activeTab === 'pending' ? pendingStyle.fg : (req.status === 'DISPENSED' ? '#15803d' : '#1d4ed8'),
                                border: `1px solid ${activeTab === 'pending' ? pendingStyle.bd : (req.status === 'DISPENSED' ? '#bbf7d0' : '#bfdbfe')}`,
                              }}
                            >
                              {activeTab === 'pending'
                                ? pendingSt
                                : (req.status === 'DISPENSED' ? 'Issued' : (req.step === 1 ? 'Review' : req.step === 2 ? 'Allocated' : 'Issuing'))}
                            </span>
                          </div>
                        </div>
                      );
                    })
                  )
                )}
              </div>
            </div>
    </>
  );
};
