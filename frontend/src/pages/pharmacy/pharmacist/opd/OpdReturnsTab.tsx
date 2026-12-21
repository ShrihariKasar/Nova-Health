// Pharmacy · OPD counter · OpdReturnsTab (split from OPDPharmacistWorkspace.tsx with no change in behaviour; docs/HEALTHRAY_GAP.md section 21, phase P0).
import React from 'react';
import { Search, RotateCcw, Plus, Check, Receipt, CircleX } from 'lucide-react';
import type { OpdWorkspace } from './useOpdWorkspace';
import { formatINR, MONO_FONT, getPillStyle } from './opdShared';
import { OpdReturnsV2 } from './OpdReturnsV2';

export const OpdReturnsTab: React.FC<{ w: OpdWorkspace }> = ({ w }) => {
  const { activeReturn, currentTab, handleInspectReturnConfirm, handleProcessRefundConfirm, handleRejectReturnConfirm, retInspectChecks, returnPill, returnSearch, returnsList, selectedReturnId, setNewReturnOpen, setRetInspectChecks, setReturnPill, setReturnSearch, setSelectedReturnId } = w;
  // New look (phase P5): a table with a side panel
  if (currentTab === 'returns' && w.v2) return <OpdReturnsV2 w={w} />;
  return (
    <>
      {currentTab === 'returns' && (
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
                      Returns &amp; Refunds
                    </h2>
                    <span
                      style={{
                        fontSize: '11px',
                        fontWeight: 700,
                        color: '#b45309',
                        background: '#fffbeb',
                        border: '1px solid #fde68a',
                        padding: '1px 8px',
                        borderRadius: '9999px',
                        whiteSpace: 'nowrap',
                        flexShrink: 0,
                      }}
                    >
                      {returnsList.length} Requests
                    </span>
                  </div>
                  <p style={{ fontSize: '12px', color: '#6b7280', margin: 0 }}>
                    Inspect, restock or quarantine, then execute refund
                  </p>

                  <div style={{ position: 'relative', width: '100%' }}>
                    <Search size={15} style={{ position: 'absolute', left: '11px', top: '11px', color: '#9ca3af' }} />
                    <input
                      value={returnSearch}
                      onChange={(e) => setReturnSearch(e.target.value)}
                      placeholder="Search patient or return ID..."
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

                  {/* Status Pills */}
                  <div style={{ display: 'flex', gap: '6px', overflowX: 'auto', paddingBottom: '2px', scrollbarWidth: 'none' }}>
                    {['all', 'Requested', 'Inspected', 'Refunded', 'Rejected'].map((p) => (
                      <button
                        key={p}
                        onClick={() => setReturnPill(p)}
                        style={getPillStyle(returnPill === p)}
                      >
                        {p === 'all' ? 'All Returns' : p}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Returns List */}
                <div
                  style={{
                    maxHeight: 'calc(100vh - 290px)',
                    overflowY: 'auto',
                    borderTop: '1px solid #f3f4f6',
                    display: 'flex',
                    flexDirection: 'column',
                  }}
                >
                  {returnsList.length === 0 ? (
                    <div style={{ padding: '36px 16px', textAlign: 'center', color: '#6b7280', fontSize: '13px' }}>
                      No returns match the selected filter.
                    </div>
                  ) : (
                    returnsList.map((r) => {
                      const isSel = selectedReturnId === r.id;
                      return (
                        <div
                          key={r.id}
                          onClick={() => setSelectedReturnId(r.id)}
                          style={{
                            padding: '12px 14px',
                            borderBottom: '1px solid #f1f5f9',
                            borderLeft: isSel ? '3px solid #2563eb' : '3px solid transparent',
                            background: isSel ? '#eff6ff' : '#ffffff',
                            cursor: 'pointer',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '5px',
                            transition: 'all 0.12s ease',
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <span style={{ fontSize: '13px', fontWeight: 700, color: isSel ? '#1d4ed8' : '#111827', fontFamily: MONO_FONT }}>
                              {r.return_number}
                            </span>
                            <span style={{ fontSize: '13px', fontWeight: 700, color: '#111827' }}>
                              {formatINR(Number(r.total_refund_amount))}
                            </span>
                          </div>
                          <div style={{ fontSize: '13px', fontWeight: 600, color: '#374151', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {r.patient_name}
                          </div>
                          <div style={{ fontSize: '12px', color: '#6b7280', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {r.items[0]?.medicine_name} × {r.items[0]?.quantity_returned || 1}
                          </div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '3px' }}>
                            <span style={{ fontSize: '11px', color: '#475569' }}>
                              {r.refund_route}
                            </span>
                            <span
                              style={{
                                fontSize: '11px',
                                fontWeight: 600,
                                padding: '1px 6px',
                                borderRadius: '4px',
                                background:
                                  r.status === 'Refunded'
                                    ? '#f0fdf4'
                                    : r.status === 'Inspected'
                                    ? '#eff6ff'
                                    : r.status === 'Rejected'
                                    ? '#f3f4f6'
                                    : '#fffbeb',
                                color:
                                  r.status === 'Refunded'
                                    ? '#15803d'
                                    : r.status === 'Inspected'
                                    ? '#1d4ed8'
                                    : r.status === 'Rejected'
                                    ? '#6b7280'
                                    : '#b45309',
                                border: `1px solid ${
                                  r.status === 'Refunded'
                                    ? '#bbf7d0'
                                    : r.status === 'Inspected'
                                    ? '#bfdbfe'
                                    : r.status === 'Rejected'
                                    ? '#e5e7eb'
                                    : '#fde68a'
                                }`,
                              }}
                            >
                              {r.status}
                            </span>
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
                    <RotateCcw size={20} color="#b45309" />
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <h3 style={{ fontSize: '18px', fontWeight: 700, color: '#111827', margin: 0, fontFamily: MONO_FONT }}>
                          {activeReturn?.return_number || 'RETURN INTAKE'}
                        </h3>
                        <span style={{ fontSize: '11px', fontWeight: 700, color: '#1d4ed8', background: '#eff6ff', border: '1px solid #bfdbfe', padding: '2px 8px', borderRadius: '6px' }}>
                          {activeReturn?.status || 'Requested'}
                        </span>
                        <span style={{ fontSize: '11px', fontWeight: 600, color: '#0f766e', background: '#f0fdfa', border: '1px solid #ccfbf1', padding: '2px 8px', borderRadius: '6px' }}>
                          Posts to Billing
                        </span>
                      </div>
                      <p style={{ fontSize: '12px', color: '#64748b', margin: '2px 0 0' }}>
                        Medicine return intake &amp; multi-gate quality audit
                      </p>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <button
                      onClick={() => setNewReturnOpen(true)}
                      style={{
                        height: '40px',
                        padding: '0 16px',
                        borderRadius: '10px',
                        border: 'none',
                        background: '#2563eb',
                        color: '#ffffff',
                        fontSize: '14px',
                        fontWeight: 600,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                      }}
                    >
                      <Plus size={15} />
                      New Return Intake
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
                      Patient Name
                    </div>
                    <div style={{ fontSize: '14px', fontWeight: 600, color: '#111827', marginTop: '3px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {activeReturn?.patient_name || 'Patient'}
                    </div>
                    <div style={{ fontSize: '12px', color: '#64748b', marginTop: '1px' }}>
                      Ref: {activeReturn?.original_reference || 'DISP-ORIGINAL'}
                    </div>
                  </div>

                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', letterSpacing: '0.04em', textTransform: 'uppercase' }}>
                      Return Reason
                    </div>
                    <div style={{ fontSize: '14px', fontWeight: 600, color: '#111827', marginTop: '3px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {activeReturn?.reason || 'Unused medication'}
                    </div>
                    <div style={{ fontSize: '12px', color: '#64748b', marginTop: '1px' }}>
                      Route: {activeReturn?.refund_route || 'Original Card'}
                    </div>
                  </div>

                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', letterSpacing: '0.04em', textTransform: 'uppercase' }}>
                      Item Count
                    </div>
                    <div style={{ fontSize: '14px', fontWeight: 600, color: '#111827', marginTop: '3px' }}>
                      {activeReturn?.items?.length || 1} line item(s)
                    </div>
                    <div style={{ fontSize: '12px', color: '#64748b', marginTop: '1px' }}>
                      {activeReturn?.items[0]?.quantity_returned || 1} units returned
                    </div>
                  </div>

                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', letterSpacing: '0.04em', textTransform: 'uppercase' }}>
                      Refund Due
                    </div>
                    <div style={{ fontSize: '16px', fontWeight: 700, color: '#b45309', marginTop: '2px' }}>
                      {formatINR(Number(activeReturn?.total_refund_amount || 0))}
                    </div>
                    <div style={{ fontSize: '11px', color: '#64748b', marginTop: '1px' }}>
                      Pending Pharmacist Clearance
                    </div>
                  </div>
                </div>

                {/* Content Body: Inspection, Checks & Disposition */}
                <div style={{ flex: 1, overflowY: 'auto', padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
                  {activeReturn?.non_returnable_note && (
                    <div style={{ display: 'flex', gap: '10px', padding: '12px 16px', borderRadius: '10px', background: '#fef2f2', border: '1px solid #fecaca' }}>
                      <CircleX size={18} color="#dc2626" style={{ flexShrink: 0, marginTop: '2px' }} />
                      <div>
                        <div style={{ fontSize: '14px', fontWeight: 600, color: '#dc2626' }}>Non-Returnable Clinical Item</div>
                        <div style={{ fontSize: '13px', color: '#4b5563', marginTop: '2px' }}>{activeReturn.non_returnable_note}</div>
                      </div>
                    </div>
                  )}

                  {/* Return Line Item Detail */}
                  <div>
                    <div style={{ fontSize: '12px', fontWeight: 700, color: '#475569', letterSpacing: '0.04em', textTransform: 'uppercase', marginBottom: '8px' }}>
                      Returned Medication Information
                    </div>
                    <div style={{ border: '1px solid #e5e7eb', borderRadius: '10px', overflow: 'hidden' }}>
                      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(220px, 2fr) 120px 80px 100px 100px', background: '#f8fafc', padding: '10px 14px', fontSize: '11px', fontWeight: 700, color: '#64748b', letterSpacing: '0.04em', borderBottom: '1px solid #e5e7eb' }}>
                        <div>MEDICINE</div>
                        <div>ORIGINAL BATCH</div>
                        <div style={{ textAlign: 'center' }}>QTY</div>
                        <div style={{ textAlign: 'right' }}>UNIT REFUND</div>
                        <div style={{ textAlign: 'right' }}>LINE TOTAL</div>
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(220px, 2fr) 120px 80px 100px 100px', padding: '12px 14px', alignItems: 'center', fontSize: '13px' }}>
                        <div>
                          <div style={{ fontWeight: 600, color: '#111827' }}>{activeReturn?.items[0]?.medicine_name}</div>
                          <div style={{ fontSize: '11px', color: '#64748b' }}>Dispense Ref: {activeReturn?.original_reference}</div>
                        </div>
                        <div style={{ fontFamily: MONO_FONT, fontSize: '12px', color: '#475569' }}>
                          {activeReturn?.items[0]?.batch_number || 'BAT-MATCHED'}
                        </div>
                        <div style={{ textAlign: 'center', fontWeight: 600, color: '#111827' }}>
                          {activeReturn?.items[0]?.quantity_returned || 1}
                        </div>
                        <div style={{ textAlign: 'right', color: '#475569' }}>
                          {formatINR(Number(activeReturn?.items[0]?.refund_unit_price || 0))}
                        </div>
                        <div style={{ textAlign: 'right', fontWeight: 600, color: '#b45309' }}>
                          {formatINR(Number(activeReturn?.total_refund_amount || 0))}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Physical Quality Checklist */}
                  {activeReturn?.status === 'Requested' && !activeReturn?.non_returnable_note && (
                    <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                      <div style={{ fontSize: '12px', fontWeight: 700, color: '#475569', letterSpacing: '0.04em', textTransform: 'uppercase' }}>
                        Physical Quality Inspection Protocol
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '10px' }}>
                        {[
                          { key: 'sealed', label: 'Pack sealed & unopened' },
                          { key: 'batch_matches', label: 'Batch number matches dispense record' },
                          { key: 'expiry_ok', label: 'Expiry date is beyond 3 months' },
                          { key: 'storage_ok', label: 'Storage temperature integrity maintained' },
                        ].map((c) => (
                          <div
                            key={c.key}
                            onClick={() => setRetInspectChecks({ ...retInspectChecks, [c.key]: !retInspectChecks[c.key] })}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '10px',
                              padding: '10px 12px',
                              border: '1px solid #e2e8f0',
                              borderRadius: '8px',
                              background: '#ffffff',
                              cursor: 'pointer',
                              userSelect: 'none',
                            }}
                          >
                            <span
                              style={{
                                width: '18px',
                                height: '18px',
                                flexShrink: 0,
                                borderRadius: '4px',
                                border: `1.5px solid ${retInspectChecks[c.key] ? '#2563eb' : '#d1d5db'}`,
                                background: retInspectChecks[c.key] ? '#2563eb' : '#ffffff',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                              }}
                            >
                              {retInspectChecks[c.key] && <Check size={12} color="#ffffff" strokeWidth={3} className="hms-tick" />}
                            </span>
                            <span style={{ fontSize: '13px', color: '#1e293b' }}>{c.label}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Ready for Refund Status Box */}
                  {activeReturn?.status === 'Inspected' && (
                    <div style={{ display: 'flex', gap: '12px', padding: '16px', borderRadius: '10px', background: '#f0f9ff', border: '1px solid #bae6fd' }}>
                      <Receipt size={22} color="#0369a1" style={{ flexShrink: 0 }} />
                      <div>
                        <div style={{ fontSize: '14px', fontWeight: 600, color: '#0369a1' }}>
                          Physical Inspection Passed ({activeReturn.disposition || 'Restocked'})
                        </div>
                        <div style={{ fontSize: '13px', color: '#334155', marginTop: '2px' }}>
                          Quality checks verified. Executing refund will post a reversal transaction to Billing via {activeReturn.refund_route}.
                        </div>
                      </div>
                    </div>
                  )}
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
                    Refund reversal strictly audits against cashier drawer and admission ledger
                  </span>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    {activeReturn?.status === 'Requested' && !activeReturn?.non_returnable_note && (
                      <>
                        <button
                          onClick={() => handleInspectReturnConfirm('quarantine')}
                          style={{
                            height: '40px',
                            padding: '0 14px',
                            borderRadius: '10px',
                            background: '#ffffff',
                            color: '#b45309',
                            border: '1px solid #fde68a',
                            fontSize: '14px',
                            fontWeight: 600,
                            cursor: 'pointer',
                          }}
                        >
                          Quarantine / Dispose
                        </button>
                        <button
                          onClick={() => handleInspectReturnConfirm('restock')}
                          style={{
                            height: '40px',
                            padding: '0 18px',
                            borderRadius: '10px',
                            background: '#2563eb',
                            color: '#ffffff',
                            border: 'none',
                            fontSize: '14px',
                            fontWeight: 600,
                            cursor: 'pointer',
                          }}
                        >
                          Pass Quality &amp; Restock
                        </button>
                      </>
                    )}

                    {activeReturn?.status === 'Inspected' && (
                      <button
                        onClick={handleProcessRefundConfirm}
                        style={{
                          height: '40px',
                          padding: '0 20px',
                          borderRadius: '10px',
                          background: '#16a34a',
                          color: '#ffffff',
                          border: 'none',
                          fontSize: '14px',
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        Execute Refund ({formatINR(Number(activeReturn.total_refund_amount))})
                      </button>
                    )}

                    {activeReturn?.non_returnable_note && activeReturn.status !== 'Rejected' && (
                      <button
                        onClick={handleRejectReturnConfirm}
                        style={{
                          height: '40px',
                          padding: '0 16px',
                          borderRadius: '10px',
                          background: '#dc2626',
                          color: '#ffffff',
                          border: 'none',
                          fontSize: '14px',
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                      >
                        Reject Return
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
    </>
  );
};
