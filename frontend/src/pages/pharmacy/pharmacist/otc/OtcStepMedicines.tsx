// Pharmacy · OTC sale · OtcStepMedicines (split from NewOTCSalePage.tsx with no change in behaviour; docs/HEALTHRAY_GAP.md section 21, phase P0).
import React from 'react';
import { Check, Search, Plus, Trash2, Package } from 'lucide-react';
import type { OtcSale } from './useOtcSale';
import { MONO_FONT, formatINR } from './otcShared';

export const OtcStepMedicines: React.FC<{ w: OtcSale }> = ({ w }) => {
  const { addToCart, cart, cartFlash, cartTotals, currentStep, medSearchLoading, medSearchQuery, medSearchResults, removeFromCart, setCart, setCurrentStep, setMedSearchQuery, updateCartDiscount, updateCartQty } = w;
  return (
    <>
      {currentStep === 2 && (
          <div style={{ display: 'flex', gap: '24px', alignItems: 'flex-start' }}>
            {/* Left: Medicine Search Directory (60%) */}
            <div style={{ flex: '1 1 55%', background: '#fff', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '24px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                <div>
                  <h2 style={{ fontSize: '16px', fontWeight: 700, color: '#0f172a', margin: 0 }}>Formulary Medicine Search</h2>
                  <p style={{ fontSize: '12px', color: '#64748b', margin: '2px 0 0' }}>Search medicines by brand name, generic name, or item code</p>
                </div>
                <span style={{ fontSize: '12px', color: '#64748b' }}>Showing live FEFO stock</span>
              </div>

              {/* Search Bar */}
              <div style={{ position: 'relative', marginBottom: '16px' }}>
                <Search size={18} color="#94a3b8" style={{ position: 'absolute', left: '14px', top: '12px' }} />
                <input
                  value={medSearchQuery}
                  onChange={(e) => setMedSearchQuery(e.target.value)}
                  placeholder="Type drug name (e.g. Paracetamol, Cetirizine, ORS, Amoxicillin)..."
                  style={{
                    width: '100%',
                    height: '42px',
                    padding: '0 16px 0 42px',
                    border: '1px solid #cbd5e1',
                    borderRadius: '8px',
                    fontSize: '13px',
                    outline: 'none',
                  }}
                />
              </div>

              {/* Medicine List */}
              <div style={{ maxHeight: '460px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {medSearchLoading ? (
                  <div style={{ padding: '32px', textAlign: 'center', color: '#64748b', fontSize: '13px' }}>Searching stock database...</div>
                ) : medSearchResults.length === 0 ? (
                  <div style={{ padding: '32px', textAlign: 'center', color: '#64748b', fontSize: '13px' }}>
                    No medicines found. Try another search term.
                  </div>
                ) : (
                  medSearchResults.map((med) => {
                    const isOutOfStock = med.available_stock <= 0;
                    return (
                      <div
                        key={med.id}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          padding: '12px 14px',
                          border: '1px solid #e2e8f0',
                          borderRadius: '8px',
                          background: isOutOfStock ? '#f8fafc' : '#fff',
                        }}
                      >
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                            <span style={{ fontSize: '14px', fontWeight: 600, color: '#0f172a' }}>{med.name}</span>
                            <span
                              style={{
                                fontSize: '11px',
                                fontWeight: 600,
                                borderRadius: '4px',
                                padding: '1px 6px',
                                background: med.schedule === 'OTC' ? '#f0fdf4' : '#eff6ff',
                                color: med.schedule === 'OTC' ? '#15803d' : '#1d4ed8',
                                border: `1px solid ${med.schedule === 'OTC' ? '#bbf7d0' : '#bfdbfe'}`,
                              }}
                            >
                              {med.schedule === 'OTC' ? 'OTC Approved' : `Sch ${med.schedule}`}
                            </span>
                            {med.is_narcotic && (
                              <span style={{ fontSize: '10px', fontWeight: 700, background: '#111827', color: '#fff', padding: '1px 5px', borderRadius: '3px' }}>
                                CD
                              </span>
                            )}
                          </div>
                          <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
                            {med.generic_name} {med.strength && `· ${med.strength}`}
                          </div>
                          <div style={{ fontSize: '12px', color: isOutOfStock ? '#dc2626' : '#16a34a', fontWeight: 500, marginTop: '2px' }}>
                            {isOutOfStock ? 'Out of Stock' : `Available Stock: ${med.available_stock} units`}
                          </div>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
                          <div style={{ textAlign: 'right' }}>
                            <div style={{ fontSize: '15px', fontWeight: 700, color: '#0f172a' }}>
                              {formatINR(Number(med.unit_price))}
                            </div>
                            <div style={{ fontSize: '10px', color: '#94a3b8' }}>MRP incl. taxes</div>
                          </div>
                          <button
                            type="button"
                            disabled={isOutOfStock}
                            onClick={() => addToCart(med)}
                            style={{
                              height: '40px',
                              padding: '0 12px',
                              borderRadius: '10px',
                              background: isOutOfStock ? '#e2e8f0' : '#2563eb',
                              color: isOutOfStock ? '#94a3b8' : '#fff',
                              border: 'none',
                              fontSize: '14px',
                              fontWeight: 600,
                              cursor: isOutOfStock ? 'not-allowed' : 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '4px',
                            }}
                          >
                            <Plus size={14} /> Add
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Right: Counter Cart (45%) */}
            <div style={{ flex: '1 1 45%', background: '#fff', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '24px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                <h2 style={{ fontSize: '16px', fontWeight: 700, color: '#0f172a', margin: 0 }}>
                  Cart Items ({cart.length})
                </h2>
                {cart.length > 0 && (
                  <button
                    onClick={() => setCart([])}
                    style={{ background: 'transparent', border: 'none', color: '#dc2626', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}
                  >
                    Clear All
                  </button>
                )}
              </div>

              {cart.length === 0 ? (
                <div style={{ padding: '48px 16px', textAlign: 'center', border: '2px dashed #e2e8f0', borderRadius: '8px' }}>
                  <Package size={36} color="#cbd5e1" style={{ margin: '0 auto 10px' }} />
                  <div style={{ fontSize: '14px', fontWeight: 600, color: '#475569' }}>No medicines in counter cart</div>
                  <div style={{ fontSize: '12px', color: '#94a3b8', marginTop: '4px' }}>
                    Search from the formulary on the left and click Add
                  </div>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', maxHeight: '360px', overflowY: 'auto' }}>
                  {cart.map((item) => (
                    <div
                      key={item.medicine_id}
                      className={cartFlash?.id === item.medicine_id ? (cartFlash.kind === 'new' ? 'hms-row-in' : 'hms-flash-up') : undefined}
                      style={{
                        padding: '12px',
                        border: '1px solid #e2e8f0',
                        borderRadius: '8px',
                        background: '#fafafa',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                        <div>
                          <div style={{ fontSize: '13px', fontWeight: 600, color: '#0f172a' }}>{item.name}</div>
                          <div style={{ fontSize: '11px', color: '#64748b' }}>
                            {item.schedule !== 'OTC' && (
                              <span style={{ color: '#b45309', fontWeight: 600 }}>Sch {item.schedule} · Rx Required</span>
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeFromCart(item.medicine_id)}
                          style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer', padding: '2px' }}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>

                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '10px' }}>
                        {/* Quantity Stepper */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <button
                            type="button"
                            onClick={() => updateCartQty(item.medicine_id, -1)}
                            style={{ width: '28px', height: '28px', borderRadius: '4px', border: '1px solid #cbd5e1', background: '#fff', cursor: 'pointer', fontWeight: 700 }}
                          >
                            -
                          </button>
                          <span style={{ width: '32px', textAlign: 'center', fontSize: '13px', fontWeight: 700, fontFamily: MONO_FONT }}>
                            {item.quantity}
                          </span>
                          <button
                            type="button"
                            onClick={() => updateCartQty(item.medicine_id, 1)}
                            style={{ width: '28px', height: '28px', borderRadius: '4px', border: '1px solid #cbd5e1', background: '#fff', cursor: 'pointer', fontWeight: 700 }}
                          >
                            +
                          </button>
                        </div>

                        {/* Discount Selector */}
                        <select
                          value={item.discount_percent}
                          onChange={(e) => updateCartDiscount(item.medicine_id, Number(e.target.value))}
                          style={{ height: '28px', padding: '0 6px', fontSize: '11px', borderRadius: '4px', border: '1px solid #cbd5e1', background: '#fff' }}
                        >
                          {[0, 2, 5, 8, 10, 15, 20].map((d) => (
                            <option key={d} value={d}>{d}% Disc</option>
                          ))}
                        </select>

                        {/* Line Total */}
                        <div style={{ textAlign: 'right' }}>
                          <div style={{ fontSize: '14px', fontWeight: 700, color: '#0f172a' }}>
                            {formatINR(item.line_total)}
                          </div>
                          <div style={{ fontSize: '10px', color: '#94a3b8' }}>
                            @{formatINR(item.unit_price)}/ea
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Cart Summary */}
              {cart.length > 0 && (
                <div style={{ marginTop: '20px', padding: '16px', background: '#f8fafc', borderRadius: '8px', border: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', color: '#64748b' }}>
                    <span>Gross Subtotal ({cartTotals.totalUnits} items)</span>
                    <span>{formatINR(cartTotals.grossSubtotal)}</span>
                  </div>
                  {cartTotals.totalDiscount > 0 && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', color: '#16a34a' }}>
                      <span>Discount</span>
                      <span>- {formatINR(cartTotals.totalDiscount)}</span>
                    </div>
                  )}
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: '#94a3b8' }}>
                    <span>GST (12% inclusive)</span>
                    <span>{formatINR(cartTotals.gstIncluded)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: '8px', borderTop: '1px solid #cbd5e1', fontSize: '16px', fontWeight: 700, color: '#0f172a' }}>
                    <span>Total Payable</span>
                    <span key={cartTotals.netTotal} className="hms-bump" aria-live="polite">{formatINR(cartTotals.netTotal)}</span>
                  </div>
                </div>
              )}

              <div style={{ marginTop: '20px', display: 'flex', justifyContent: 'space-between' }}>
                <button
                  type="button"
                  onClick={() => setCurrentStep(1)}
                  style={{ height: '40px', padding: '0 16px', borderRadius: '10px', border: '1px solid #cbd5e1', background: '#fff', fontSize: '14px', fontWeight: 600, cursor: 'pointer' }}
                >
                  ← Back to Customer
                </button>
                <button
                  type="button"
                  disabled={cart.length === 0}
                  onClick={() => setCurrentStep(3)}
                  style={{
                    height: '40px',
                    padding: '0 20px',
                    borderRadius: '10px',
                    background: cart.length === 0 ? '#cbd5e1' : '#2563eb',
                    color: '#fff',
                    border: 'none',
                    fontSize: '14px',
                    fontWeight: 600,
                    cursor: cart.length === 0 ? 'not-allowed' : 'pointer',
                  }}
                >
                  Proceed to Compliance Check →
                </button>
              </div>
            </div>
          </div>
        )}
    </>
  );
};
