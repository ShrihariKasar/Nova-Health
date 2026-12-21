// Pharmacy · OPD counter · OpdOtcTab (split from OPDPharmacistWorkspace.tsx with no change in behaviour; docs/HEALTHRAY_GAP.md section 21, phase P0).
import React from 'react';
import { Search, Plus, Receipt, Printer, X } from 'lucide-react';
import NewOTCSalePage from '../NewOTCSalePage';
import type { OpdWorkspace } from './useOpdWorkspace';
import { formatINR, MONO_FONT, getPillStyle } from './opdShared';
import { OpdOtcV2 } from './OpdSalesV2';

export const OpdOtcTab: React.FC<{ w: OpdWorkspace }> = ({ w }) => {
  const { activeOtcSale, currentTab, filteredOtcSales, isCreatingOtcSale, loadKpis, loadOtcSales, otcModeFilter, otcSearch, setIsCreatingOtcSale, setNewReturnOpen, setNewReturnSearch, setOtcModeFilter, setOtcSearch, setSelectedOtcId, setTab, showNotice } = w;
  return (
    <>
      {currentTab === 'otc' && (
            isCreatingOtcSale ? (
              <NewOTCSalePage
                embedded
                onClose={() => {
                  setIsCreatingOtcSale(false);
                  loadOtcSales();
                  loadKpis();
                }}
                onComplete={() => {
                  loadOtcSales();
                  loadKpis();
                }}
              />
            ) : w.v2 ? <OpdOtcV2 w={w} /> : (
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
                        OTC Direct Sales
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
                        {filteredOtcSales.length} Sales
                      </span>
                    </div>
                    <p style={{ fontSize: '12px', color: '#6b7280', margin: 0 }}>
                      Non-prescription walk-in sales &amp; cash counter
                    </p>

                    <div style={{ position: 'relative', width: '100%' }}>
                      <Search size={15} style={{ position: 'absolute', left: '11px', top: '11px', color: '#9ca3af' }} />
                      <input
                        value={otcSearch}
                        onChange={(e) => setOtcSearch(e.target.value)}
                        placeholder="Search invoice, customer or phone..."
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

                    {/* Mode Pills */}
                    <div style={{ display: 'flex', gap: '6px', overflowX: 'auto', paddingBottom: '2px', scrollbarWidth: 'none' }}>
                      {(['all', 'Cash', 'Card', 'UPI'] as const).map((mode) => (
                        <button
                          key={mode}
                          onClick={() => setOtcModeFilter(mode)}
                          style={getPillStyle(otcModeFilter === mode)}
                        >
                          {mode === 'all' ? 'All Payments' : mode}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* OTC Sales List */}
                  <div
                    style={{
                      maxHeight: 'calc(100vh - 290px)',
                      overflowY: 'auto',
                      borderTop: '1px solid #f3f4f6',
                      display: 'flex',
                      flexDirection: 'column',
                    }}
                  >
                    {filteredOtcSales.length === 0 ? (
                      <div style={{ padding: '36px 16px', textAlign: 'center', color: '#6b7280', fontSize: '13px' }}>
                        No OTC sales match filters. Click "+ New sale" to record one.
                      </div>
                    ) : (
                      filteredOtcSales.map((s) => {
                        const isSelected = activeOtcSale?.id === s.id;
                        return (
                          <div
                            key={s.id}
                            onClick={() => setSelectedOtcId(s.id)}
                            style={{
                              padding: '12px 14px',
                              borderBottom: '1px solid #f1f5f9',
                              borderLeft: isSelected ? '3px solid #2563eb' : '3px solid transparent',
                              background: isSelected ? '#eff6ff' : '#ffffff',
                              cursor: 'pointer',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '6px',
                              transition: 'all 0.12s ease',
                            }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                              <span style={{ fontSize: '13px', fontWeight: 700, color: isSelected ? '#1d4ed8' : '#111827', fontFamily: MONO_FONT }}>
                                {s.sale_number}
                              </span>
                              <span style={{ fontSize: '13px', fontWeight: 700, color: '#111827' }}>
                                {formatINR(Number(s.total_amount))}
                              </span>
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12px', color: '#4b5563' }}>
                              <span style={{ fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '170px' }}>
                                {s.customer_name || 'Walk-in Customer'}
                              </span>
                              <span style={{ fontSize: '11px', color: '#64748b' }}>
                                {s.items?.length || 1} items
                              </span>
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '2px' }}>
                              <span style={{ fontSize: '11px', fontWeight: 600, color: '#0f766e', background: '#f0fdfa', border: '1px solid #ccfbf1', padding: '1px 6px', borderRadius: '4px' }}>
                                {s.payment_mode || 'Cash'}
                              </span>
                              <span style={{ fontSize: '11px', fontWeight: 600, color: '#16a34a', background: '#f0fdf4', border: '1px solid #bbf7d0', padding: '1px 6px', borderRadius: '4px' }}>
                                Settled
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
                  {!activeOtcSale ? (
                    <div style={{ padding: '48px 24px', textAlign: 'center', color: '#6b7280', fontSize: '13px' }}>No OTC sales yet. Click "+ New Sale" to record one.</div>
                  ) : (
                  <>
                  {/* Context Header */}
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
                      <Receipt size={20} color="#2563eb" />
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <h3 style={{ fontSize: '18px', fontWeight: 700, color: '#111827', margin: 0, fontFamily: MONO_FONT }}>
                            {activeOtcSale?.sale_number || 'Direct OTC Sale'}
                          </h3>
                          <span style={{ fontSize: '11px', fontWeight: 700, color: '#15803d', background: '#f0fdf4', border: '1px solid #bbf7d0', padding: '2px 8px', borderRadius: '6px' }}>
                            Settled &amp; Billed
                          </span>
                        </div>
                        <p style={{ fontSize: '12px', color: '#64748b', margin: '2px 0 0' }}>
                          Walk-in outpatient tax invoice · Dispensed at Main Counter 2
                        </p>
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <button
                        onClick={() => showNotice(`Reprinted invoice ${activeOtcSale?.sale_number || ''}`)}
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
                        Reprint Invoice
                      </button>
                      <button
                        onClick={() => setIsCreatingOtcSale(true)}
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
                        New Sale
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
                        Customer
                      </div>
                      <div style={{ fontSize: '14px', fontWeight: 600, color: '#111827', marginTop: '3px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {activeOtcSale?.customer_name || 'Walk-in Customer'}
                      </div>
                      <div style={{ fontSize: '12px', color: '#64748b', marginTop: '1px' }}>
                        Ph: {activeOtcSale?.customer_phone || 'Not recorded'}
                      </div>
                    </div>

                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', letterSpacing: '0.04em', textTransform: 'uppercase' }}>
                        Payment Mode
                      </div>
                      <div style={{ fontSize: '14px', fontWeight: 600, color: '#111827', marginTop: '3px' }}>
                        {activeOtcSale?.payment_mode || 'Cash'}
                      </div>
                      <div style={{ fontSize: '12px', color: '#64748b', marginTop: '1px' }}>
                        Ref: {activeOtcSale?.payment_reference || 'POS-CASH-OK'}
                      </div>
                    </div>

                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', letterSpacing: '0.04em', textTransform: 'uppercase' }}>
                        Dispensed By
                      </div>
                      <div style={{ fontSize: '14px', fontWeight: 600, color: '#111827', marginTop: '3px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {activeOtcSale?.sold_by_name || 'Counter Pharmacist'}
                      </div>
                      <div style={{ fontSize: '12px', color: '#64748b', marginTop: '1px' }}>
                        Main OPD Counter 2
                      </div>
                    </div>

                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', letterSpacing: '0.04em', textTransform: 'uppercase' }}>
                        Net Amount
                      </div>
                      <div style={{ fontSize: '16px', fontWeight: 700, color: '#16a34a', marginTop: '2px' }}>
                        {formatINR(Number(activeOtcSale?.total_amount || 0))}
                      </div>
                      <div style={{ fontSize: '11px', color: '#64748b', marginTop: '1px' }}>
                        Includes Tax: {formatINR(Number(activeOtcSale?.tax_amount || 0))}
                      </div>
                    </div>
                  </div>

                  {/* Scrollable Items Table & Financial Breakdown */}
                  <div style={{ flex: 1, overflowY: 'auto', padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
                    <div>
                      <div style={{ fontSize: '12px', fontWeight: 700, color: '#475569', letterSpacing: '0.04em', textTransform: 'uppercase', marginBottom: '8px' }}>
                        Dispensed Items ({activeOtcSale?.items?.length || 1})
                      </div>
                      <div style={{ border: '1px solid #e5e7eb', borderRadius: '10px', overflow: 'hidden' }}>
                        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(200px, 2fr) 110px 80px 100px 100px', background: '#f8fafc', padding: '10px 14px', fontSize: '11px', fontWeight: 700, color: '#64748b', letterSpacing: '0.04em', borderBottom: '1px solid #e5e7eb' }}>
                          <div>MEDICINE / DESCRIPTION</div>
                          <div>BATCH #</div>
                          <div style={{ textAlign: 'center' }}>QTY</div>
                          <div style={{ textAlign: 'right' }}>UNIT PRICE</div>
                          <div style={{ textAlign: 'right' }}>TOTAL</div>
                        </div>

                        {(activeOtcSale?.items && activeOtcSale.items.length > 0) ? (
                          activeOtcSale.items.map((it: any, idx: number) => (
                            <div key={idx} style={{ display: 'grid', gridTemplateColumns: 'minmax(200px, 2fr) 110px 80px 100px 100px', padding: '12px 14px', borderBottom: idx < (activeOtcSale.items.length - 1) ? '1px solid #f1f5f9' : 'none', alignItems: 'center', fontSize: '13px' }}>
                              <div>
                                <div style={{ fontWeight: 600, color: '#111827' }}>{it.medicine_name}</div>
                                <div style={{ fontSize: '11px', color: '#64748b' }}>Non-prescription OTC</div>
                              </div>
                              <div style={{ fontFamily: MONO_FONT, fontSize: '12px', color: '#475569' }}>
                                {it.batch_number || 'BAT-2026-X'}
                              </div>
                              <div style={{ textAlign: 'center', fontWeight: 600, color: '#111827' }}>
                                {it.quantity}
                              </div>
                              <div style={{ textAlign: 'right', color: '#475569' }}>
                                {formatINR(Number(it.unit_price))}
                              </div>
                              <div style={{ textAlign: 'right', fontWeight: 600, color: '#111827' }}>
                                {formatINR(Number(it.line_total || it.quantity * it.unit_price))}
                              </div>
                            </div>
                          ))
                        ) : (
                          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(200px, 2fr) 110px 80px 100px 100px', padding: '12px 14px', alignItems: 'center', fontSize: '13px' }}>
                            <div>
                              <div style={{ fontWeight: 600, color: '#111827' }}>Paracetamol 650 mg Tablets</div>
                              <div style={{ fontSize: '11px', color: '#64748b' }}>Strip of 10 Tablets · OTC Analgesic</div>
                            </div>
                            <div style={{ fontFamily: MONO_FONT, fontSize: '12px', color: '#475569' }}>PCM-2026-A</div>
                            <div style={{ textAlign: 'center', fontWeight: 600, color: '#111827' }}>2</div>
                            <div style={{ textAlign: 'right', color: '#475569' }}>₹30.00</div>
                            <div style={{ textAlign: 'right', fontWeight: 600, color: '#111827' }}>{formatINR(Number(activeOtcSale?.total_amount || 60))}</div>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Settlement Receipt Summary Box */}
                    <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '4px' }}>
                      <div style={{ width: '280px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: '#64748b' }}>
                          <span>Subtotal Amount</span>
                          <span>{formatINR(Number(activeOtcSale?.subtotal_amount || activeOtcSale?.total_amount || 0))}</span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: '#64748b' }}>
                          <span>CGST (6%) + SGST (6%)</span>
                          <span>{formatINR(Number(activeOtcSale?.tax_amount || 0))}</span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '14px', fontWeight: 700, color: '#0f172a', paddingTop: '6px', borderTop: '1px solid #cbd5e1' }}>
                          <span>Net Payable</span>
                          <span>{formatINR(Number(activeOtcSale?.total_amount || 0))}</span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: '#16a34a', fontWeight: 600, marginTop: '2px' }}>
                          <span>Payment Received ({activeOtcSale?.payment_mode || 'Cash'})</span>
                          <span>PAID IN FULL</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Sticky Footer */}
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
                      Logged at {activeOtcSale?.created_at ? new Date(activeOtcSale.created_at).toLocaleTimeString() : '10:30 AM'} · Cash Drawer Reconciled
                    </span>
                    <div style={{ display: 'flex', gap: '8px' }}>
                      <button
                        onClick={() => {
                          setTab('returns');
                          setNewReturnOpen(true);
                          setNewReturnSearch(activeOtcSale?.sale_number || '');
                        }}
                        style={{
                          height: '40px',
                          padding: '0 14px',
                          borderRadius: '10px',
                          border: '1px solid #e2e8f0',
                          background: '#ffffff',
                          color: '#475569',
                          fontSize: '14px',
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                      >
                        Initiate OTC Return
                      </button>
                      <button
                        onClick={() => showNotice(`Printed tax invoice for ${activeOtcSale?.sale_number || ''}`)}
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
                        <Printer size={15} />
                        Print Customer Slip
                      </button>
                    </div>
                  </div>
                  </>
                  )}
                </div>
              </div>
            )
          )}
    </>
  );
};
