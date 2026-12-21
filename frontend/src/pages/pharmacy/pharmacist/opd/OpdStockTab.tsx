// Pharmacy · OPD counter · OpdStockTab (split from OPDPharmacistWorkspace.tsx with no change in behaviour; docs/HEALTHRAY_GAP.md section 21, phase P0).
import React from 'react';
import { Search, Plus, X, Boxes } from 'lucide-react';
import { pharmacyInventoryService } from '../../../../services/pharmacyInventoryService';
import type { OpdWorkspace } from './useOpdWorkspace';
import { MONO_FONT, highlightMatch } from './opdShared';
import { OpdStockV2 } from './OpdStockV2';

export const OpdStockTab: React.FC<{ w: OpdWorkspace }> = ({ w }) => {
  const { activeStockItem, currentTab, filteredStockItems, handleStockListKey, onSubTabChange, setIsCreatingOtcSale, setSelectedStockId, setStockNameTip, setStockPill, setStockSearch, setTab, showNotice, stockItems, stockLoading, stockNameTip, stockPill, stockSearch, stockView } = w;
  // New look (phase P5): a table with a side panel
  if (currentTab === 'stock' && w.v2) return <OpdStockV2 w={w} />;
  return (
    <>
      {currentTab === 'stock' && (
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
                      Counter Stock Lookup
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
                      {filteredStockItems.length} Items
                    </span>
                  </div>
                  <p style={{ fontSize: '12px', color: '#6b7280', margin: 0 }}>
                    Live read from pharmacy inventory ledger
                  </p>

                  {/* Big & Highlighted Stock Search Bar */}
                  <div style={{ position: 'relative', width: '100%' }}>
                    <Search
                      size={18}
                      style={{
                        position: 'absolute',
                        left: '14px',
                        top: '14px',
                        color: '#2563eb',
                        pointerEvents: 'none',
                      }}
                    />
                    <input
                      id="pharmacy-stock-search-input"
                      value={stockSearch}
                      onChange={(e) => setStockSearch(e.target.value)}
                      onKeyDown={(e) => handleStockListKey(e, true)}
                      aria-controls="pharmacy-stock-listbox"
                      aria-activedescendant={activeStockItem ? `stock-row-${activeStockItem.id}` : undefined}
                      placeholder="Search medicine, generic or code..."
                      autoFocus
                      style={{
                        width: '100%',
                        height: '46px',
                        padding: '0 38px 0 42px',
                        border: '2px solid #2563eb',
                        borderRadius: '10px',
                        fontSize: '14px',
                        fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
                        fontWeight: 500,
                        color: '#111827',
                        background: '#ffffff',
                        boxShadow: '0 0 0 3px rgba(37, 99, 235, 0.12), 0 1px 3px rgba(0, 0, 0, 0.05)',
                        outline: 'none',
                        boxSizing: 'border-box',
                        transition: 'all 0.15s ease',
                      }}
                    />
                    {stockSearch && (
                      <button
                        onClick={() => setStockSearch('')}
                        title="Clear search"
                        style={{
                          position: 'absolute',
                          right: '12px',
                          top: '13px',
                          background: '#f1f5f9',
                          border: 'none',
                          borderRadius: '50%',
                          width: '20px',
                          height: '20px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer',
                          color: '#64748b',
                          padding: 0,
                        }}
                      >
                        <X size={13} />
                      </button>
                    )}
                  </div>

                  {/* Stock Pills with HMS Design Bible Typography & Colors */}
                  <div style={{ display: 'flex', gap: '6px', overflowX: 'auto', paddingBottom: '2px', scrollbarWidth: 'none' }}>
                    {[
                      { k: 'all', l: 'All Items', count: stockItems.length, color: 'blue' },
                      { k: 'low', l: 'Low Stock', count: stockItems.filter((s) => s.in_stock > 0 && s.in_stock < s.reorder_level).length, color: 'amber' },
                      { k: 'out', l: 'Out of Stock', count: stockItems.filter((s) => s.in_stock === 0).length, color: 'red' },
                      { k: 'exp', l: 'Near Expiry', count: stockItems.filter((s) => s.status?.toLowerCase().includes('expir')).length, color: 'orange' },
                    ].map((p) => {
                      const isActive = stockPill === p.k;
                      let bg = '#ffffff';
                      let fg = '#4b5563';
                      let bd = '#e5e7eb';
                      let shadow = 'none';

                      if (isActive) {
                        if (p.color === 'blue') {
                          bg = '#2563eb';
                          fg = '#ffffff';
                          bd = '#2563eb';
                          shadow = '0 1px 3px rgba(37, 99, 235, 0.25)';
                        } else if (p.color === 'amber') {
                          bg = '#fffbeb';
                          fg = '#b45309';
                          bd = '#fde68a';
                          shadow = '0 1px 3px rgba(245, 158, 11, 0.15)';
                        } else if (p.color === 'red') {
                          bg = '#fef2f2';
                          fg = '#dc2626';
                          bd = '#fecaca';
                          shadow = '0 1px 3px rgba(220, 38, 38, 0.15)';
                        } else if (p.color === 'orange') {
                          bg = '#fff7ed';
                          fg = '#c2410c';
                          bd = '#fed7aa';
                          shadow = '0 1px 3px rgba(194, 65, 12, 0.15)';
                        }
                      }

                      return (
                        <button
                          key={p.k}
                          onClick={() => setStockPill(p.k)}
                          style={{
                            height: '32px',
                            padding: '0 12px',
                            borderRadius: '9999px',
                            fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
                            fontSize: '13px',
                            fontWeight: 600,
                            letterSpacing: '-0.01em',
                            cursor: 'pointer',
                            whiteSpace: 'nowrap',
                            background: bg,
                            color: fg,
                            border: `1px solid ${bd}`,
                            boxShadow: shadow,
                            outline: 'none',
                            transition: 'all 0.15s ease',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '5px',
                            flexShrink: 0,
                          }}
                        >
                          <span>{p.l}</span>
                          <span
                            style={{
                              fontSize: '11px',
                              fontWeight: 700,
                              opacity: isActive && p.color === 'blue' ? 0.9 : 0.85,
                              padding: '1px 5px',
                              borderRadius: '4px',
                              background: isActive && p.color === 'blue' ? 'rgba(255,255,255,0.22)' : '#f1f5f9',
                              color: isActive && p.color === 'blue' ? '#ffffff' : '#64748b',
                            }}
                          >
                            {p.count}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Stock Items List — listbox: arrows / Home / End move the selection, which drives the right panel */}
                <div
                  id="pharmacy-stock-listbox"
                  role="listbox"
                  aria-label="Counter stock items"
                  tabIndex={-1}
                  onKeyDown={(e) => handleStockListKey(e)}
                  style={{
                    maxHeight: 'calc(100vh - 290px)',
                    overflowY: 'auto',
                    borderTop: '1px solid #f3f4f6',
                    display: 'flex',
                    flexDirection: 'column',
                    outline: 'none',
                  }}
                >
                  {filteredStockItems.length === 0 ? (
                    <div style={{ padding: '36px 16px', textAlign: 'center', color: '#6b7280', fontSize: '13px' }}>
                      No formulary stock matches your search.
                    </div>
                  ) : (
                    filteredStockItems.map((s) => {
                      const isSel = activeStockItem?.id === s.id;
                      const isOutOfStock = s.in_stock === 0;
                      const isLowStock = !isOutOfStock && s.in_stock < s.reorder_level;
                      const showNameTip = stockNameTip === s.id;
                      const openNameTip = () => {
                        const el = document.getElementById(`stock-name-${s.id}`);
                        if (el && el.scrollWidth > el.clientWidth) setStockNameTip(s.id);
                      };

                      return (
                        <div
                          key={s.id}
                          id={`stock-row-${s.id}`}
                          role="option"
                          aria-selected={isSel}
                          aria-label={`${s.name}, ${s.in_stock} units total, ${s.counter_stock ?? 0} on counter, ${s.status}`}
                          aria-describedby={showNameTip ? `stock-name-tip-${s.id}` : undefined}
                          tabIndex={isSel ? 0 : -1}
                          onClick={() => setSelectedStockId(s.id)}
                          onFocus={() => { setSelectedStockId(s.id); openNameTip(); }}
                          onBlur={() => setStockNameTip(null)}
                          onMouseEnter={openNameTip}
                          onMouseLeave={() => setStockNameTip(null)}
                          style={{
                            position: 'relative',
                            padding: '12px 14px',
                            borderBottom: '1px solid #f1f5f9',
                            borderLeft: isSel ? '3px solid #2563eb' : '3px solid transparent',
                            background: isSel ? '#eff6ff' : '#ffffff',
                            boxShadow: isSel ? 'inset 0 0 0 1px #bfdbfe' : 'none',
                            cursor: 'pointer',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '5px',
                            outline: 'none',
                            transition: 'all 0.12s ease',
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                            <span
                              id={`stock-name-${s.id}`}
                              title={s.name}
                              style={{ flex: '1 1 auto', minWidth: 0, fontSize: '14px', fontWeight: 600, color: isSel ? '#1d4ed8' : '#111827', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                            >
                              {highlightMatch(s.name, stockSearch)}
                            </span>
                            <span
                              title="Total sellable: counter shelf + central store"
                              style={{ flexShrink: 0, whiteSpace: 'nowrap', fontSize: '13px', fontWeight: 700, color: isOutOfStock ? '#dc2626' : isLowStock ? '#b45309' : '#111827' }}
                            >
                              {s.in_stock} <span style={{ fontSize: '11px', fontWeight: 600, color: '#64748b' }}>total</span>
                            </span>
                          </div>
                          {showNameTip && (
                            <div
                              id={`stock-name-tip-${s.id}`}
                              role="tooltip"
                              style={{
                                position: 'absolute',
                                top: '34px',
                                left: '12px',
                                right: '12px',
                                zIndex: 5,
                                background: '#111827',
                                color: '#ffffff',
                                fontSize: '12px',
                                fontWeight: 500,
                                lineHeight: 1.4,
                                padding: '6px 8px',
                                borderRadius: '6px',
                                boxShadow: '0 4px 12px rgba(17,24,39,0.18)',
                                pointerEvents: 'none',
                              }}
                            >
                              {s.name}
                            </div>
                          )}
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', fontSize: '12px', color: '#64748b' }}>
                            <span style={{ fontFamily: MONO_FONT, fontSize: '11px', color: '#475569', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {highlightMatch(s.code, stockSearch)}
                            </span>
                            <span style={{ fontSize: '11px', color: '#64748b', flexShrink: 0, whiteSpace: 'nowrap' }}>
                              Counter {s.counter_stock ?? 0} · Reorder {s.reorder_level}
                            </span>
                          </div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '3px' }}>
                            <span style={{ fontSize: '10px', fontWeight: 700, padding: '1px 5px', borderRadius: '4px', background: s.is_narcotic ? '#111827' : '#eff6ff', color: s.is_narcotic ? '#ffffff' : '#1d4ed8' }}>
                              {s.is_narcotic ? 'Narcotic · CD' : `Sch. ${s.schedule || 'H'}`}
                            </span>
                            <span
                              style={{
                                fontSize: '11px',
                                fontWeight: 600,
                                padding: '1px 6px',
                                borderRadius: '4px',
                                background: isOutOfStock ? '#fef2f2' : isLowStock ? '#fffbeb' : '#f0fdf4',
                                color: isOutOfStock ? '#dc2626' : isLowStock ? '#b45309' : '#15803d',
                                border: `1px solid ${isOutOfStock ? '#fecaca' : isLowStock ? '#fde68a' : '#bbf7d0'}`,
                              }}
                            >
                              {s.status}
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
                {!activeStockItem || !stockView ? (
                  <div style={{ padding: '48px 24px', textAlign: 'center', color: '#6b7280', fontSize: '13px' }}>
                    {stockLoading ? 'Loading stock…' : 'Select a medicine to see its counter and central-store stock.'}
                  </div>
                ) : (
                <>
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
                    <Search size={20} color="#2563eb" />
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <h3 aria-live="polite" style={{ fontSize: '18px', fontWeight: 700, color: '#111827', margin: 0 }}>
                          {highlightMatch(activeStockItem.name, stockSearch)}
                        </h3>
                        <span style={{ fontSize: '11px', fontWeight: 700, color: '#1d4ed8', background: '#eff6ff', border: '1px solid #bfdbfe', padding: '2px 8px', borderRadius: '6px', fontFamily: MONO_FONT }}>
                          {highlightMatch(activeStockItem.code, stockSearch)}
                        </span>
                        <span style={{ fontSize: '11px', fontWeight: 700, color: '#ffffff', background: '#111827', padding: '2px 8px', borderRadius: '6px' }}>
                          {activeStockItem.is_narcotic ? 'Schedule X' : `Schedule ${activeStockItem.schedule || 'H'}`}
                        </span>
                      </div>
                      <p style={{ fontSize: '12px', color: '#64748b', margin: '2px 0 0' }}>
                        {activeStockItem.generic ? `${activeStockItem.generic} · ` : ''}Counter shelf and central store balances from the inventory ledger
                      </p>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                    <button
                      title="Ask the central store to move stock to OPD Counter 2"
                      onClick={async () => {
                        try {
                          const res = await pharmacyInventoryService.createTransfer({
                            medicine_id: activeStockItem.id,
                            quantity: activeStockItem.reorder_level || 50,
                            destination: 'OPD Counter 2',
                            priority: stockView.counter === 0 ? 'STAT' : 'ROUTINE',
                            notes: `OPD counter replenishment for ${activeStockItem.name}`
                          });
                          showNotice(`Transfer request ${res.transfer_number || ''} sent to the central store for ${activeStockItem.name}.`);
                        } catch (err: any) {
                          showNotice(`Transfer request for ${activeStockItem.name} failed: ${err?.response?.data?.error || err?.response?.data?.detail || 'please retry'}.`);
                        }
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
                      <Boxes size={15} />
                      Request Transfer to Counter
                    </button>
                    <button
                      title="Start a walk-in sale without a prescription"
                      onClick={() => {
                        setIsCreatingOtcSale(true);
                        if (onSubTabChange) onSubTabChange('otc'); else setTab('otc');
                      }}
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
                      New OTC Sale
                    </button>
                  </div>
                </div>

                {/* Stock overview: counter shelf + central store = total sellable */}
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(5, minmax(0, 1fr))',
                    gap: '12px',
                    padding: '16px 24px',
                    background: '#f8fafc',
                    borderBottom: '1px solid #e5e7eb',
                    flexShrink: 0,
                  }}
                >
                  {[
                    {
                      label: 'On Counter Shelf',
                      value: `${stockView.counter} units`,
                      color: stockView.counter === 0 ? '#dc2626' : '#111827',
                      note: 'Ready to dispense here',
                    },
                    {
                      label: 'Central Store',
                      value: `${stockView.central} units`,
                      color: '#111827',
                      note: stockView.central > 0 ? 'Transfer to counter to sell' : 'Nothing to transfer',
                    },
                    {
                      label: 'Total Sellable',
                      value: `${stockView.total} units`,
                      color: stockView.total === 0 ? '#dc2626' : stockView.total < activeStockItem.reorder_level ? '#b45309' : '#16a34a',
                      note: 'Counter + central · excl. expired',
                    },
                    {
                      label: 'Reorder Threshold',
                      value: `${activeStockItem.reorder_level} units`,
                      color: '#111827',
                      note: 'Flags when total falls below',
                    },
                    {
                      label: 'Nearest Expiry',
                      value: stockView.nearestExpiry || '—',
                      color: '#111827',
                      note: activeStockItem.is_cold_chain ? 'Cold chain (2°C–8°C)' : 'Room temp (<25°C)',
                    },
                  ].map((box) => (
                    <div key={box.label} style={{ minWidth: 0 }}>
                      <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', letterSpacing: '0.04em', textTransform: 'uppercase' }}>
                        {box.label}
                      </div>
                      <div style={{ fontSize: '18px', fontWeight: 700, color: box.color, marginTop: '2px' }}>
                        {box.value}
                      </div>
                      <div style={{ fontSize: '11px', color: '#64748b', marginTop: '1px' }}>
                        {box.note}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Content Body: Batches by location & same-generic alternatives */}
                <div style={{ flex: 1, overflowY: 'auto', padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
                  <div>
                    <div style={{ fontSize: '12px', fontWeight: 700, color: '#475569', letterSpacing: '0.04em', textTransform: 'uppercase', marginBottom: '8px' }}>
                      Batches by Location (FEFO order)
                    </div>
                    <div style={{ border: '1px solid #e5e7eb', borderRadius: '10px', overflow: 'hidden' }}>
                      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(130px, 1.1fr) minmax(150px, 1.3fr) 100px 110px 100px 130px', background: '#f8fafc', padding: '10px 14px', fontSize: '11px', fontWeight: 700, color: '#64748b', letterSpacing: '0.04em', borderBottom: '1px solid #e5e7eb' }}>
                        <div>BATCH NUMBER</div>
                        <div>LOCATION</div>
                        <div>EXPIRY DATE</div>
                        <div style={{ textAlign: 'center' }}>BATCH QTY</div>
                        <div style={{ textAlign: 'right' }}>MRP / UNIT</div>
                        <div style={{ textAlign: 'right' }}>STATUS</div>
                      </div>

                      {stockView.batches.length > 0 ? (
                        stockView.batches.map((batch: any, bIdx: number) => {
                          const qty = batch.available_quantity ?? 0;
                          const status = batch.id === stockView.dispenseNextId
                            ? { label: 'Dispense next', fg: '#15803d', bg: '#f0fdf4', bd: '#bbf7d0' }
                            : qty === 0
                              ? { label: 'Depleted', fg: '#dc2626', bg: '#fef2f2', bd: '#fecaca' }
                              : batch.is_counter_stock
                                ? { label: 'On counter', fg: '#1d4ed8', bg: '#eff6ff', bd: '#bfdbfe' }
                                : { label: 'Central store', fg: '#64748b', bg: '#f1f5f9', bd: '#e2e8f0' };
                          return (
                            <div
                              key={batch.id || bIdx}
                              style={{
                                display: 'grid',
                                gridTemplateColumns: 'minmax(130px, 1.1fr) minmax(150px, 1.3fr) 100px 110px 100px 130px',
                                padding: '12px 14px',
                                alignItems: 'center',
                                fontSize: '13px',
                                borderBottom: '1px solid #f1f5f9',
                              }}
                            >
                              <div style={{ fontFamily: MONO_FONT, fontWeight: 600, color: '#1e40af' }}>{batch.batch_number}</div>
                              <div style={{ color: '#475569', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={batch.storage_location}>
                                <span style={{ fontWeight: 600, color: batch.is_counter_stock ? '#1d4ed8' : '#475569' }}>
                                  {batch.is_counter_stock ? 'Counter' : 'Central'}
                                </span>
                                {batch.storage_location ? ` · ${batch.storage_location}` : ''}
                              </div>
                              <div style={{ color: '#475569' }}>{batch.expiry_date}</div>
                              <div style={{ textAlign: 'center', fontWeight: 700, color: qty === 0 ? '#dc2626' : '#111827' }}>{qty}</div>
                              <div style={{ textAlign: 'right', color: '#475569' }}>
                                ₹{Number(batch.mrp_price ?? activeStockItem.unit_price ?? 0).toFixed(2)}
                              </div>
                              <div style={{ textAlign: 'right' }}>
                                <span style={{ fontSize: '11px', fontWeight: 600, color: status.fg, background: status.bg, border: `1px solid ${status.bd}`, padding: '1px 6px', borderRadius: '4px', whiteSpace: 'nowrap' }}>
                                  {status.label}
                                </span>
                              </div>
                            </div>
                          );
                        })
                      ) : (
                        <div style={{ padding: '16px 14px', fontSize: '13px', color: '#64748b', borderBottom: '1px solid #f1f5f9' }}>
                          No sellable batches — every batch is expired, quarantined or depleted.
                        </div>
                      )}

                      {/* Reconciliation line: batch quantities add up to the totals above */}
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap', padding: '10px 14px', background: '#f8fafc', fontSize: '12px', color: '#475569' }}>
                        <span>
                          Counter <strong style={{ color: '#111827' }}>{stockView.counter}</strong> + Central store <strong style={{ color: '#111827' }}>{stockView.central}</strong> = Total sellable <strong style={{ color: '#111827' }}>{stockView.total}</strong> units
                        </span>
                        {stockView.batchTotal !== stockView.total && (
                          <span style={{ color: '#b45309', fontWeight: 600 }}>
                            Batch rows sum to {stockView.batchTotal} — ledger mismatch, refresh or report to inventory
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Same-generic alternatives (live rows from this stock list) */}
                  <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '16px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    <div style={{ fontSize: '12px', fontWeight: 700, color: '#475569', letterSpacing: '0.04em', textTransform: 'uppercase' }}>
                      Same-Generic Alternatives
                    </div>
                    {stockView.sameGeneric.length > 0 ? (
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '10px' }}>
                        {stockView.sameGeneric.slice(0, 4).map((alt: any) => (
                          <button
                            key={alt.id}
                            onClick={() => setSelectedStockId(alt.id)}
                            disabled={!filteredStockItems.some((x) => x.id === alt.id)}
                            title={filteredStockItems.some((x) => x.id === alt.id) ? 'Show this medicine' : 'Hidden by the current search or filter'}
                            style={{ textAlign: 'left', background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '10px 12px', cursor: 'pointer', fontFamily: 'inherit' }}
                          >
                            <div style={{ fontSize: '13px', fontWeight: 600, color: '#111827' }}>{alt.name}</div>
                            <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px', fontFamily: MONO_FONT }}>{alt.code}</div>
                            <div style={{ fontSize: '11px', fontWeight: 600, marginTop: '4px', color: (alt.counter_stock ?? 0) > 0 ? '#15803d' : '#b45309' }}>
                              Counter {alt.counter_stock ?? 0} · Total {alt.in_stock} units
                            </div>
                          </button>
                        ))}
                      </div>
                    ) : (
                      <div style={{ fontSize: '12px', color: '#64748b' }}>
                        {activeStockItem.generic
                          ? `No other ${activeStockItem.generic} products in this stock list.`
                          : 'Generic name not recorded for this medicine.'}
                      </div>
                    )}
                  </div>
                </div>

                {/* Footer note (actions live in the header only) */}
                <div
                  style={{
                    padding: '12px 24px',
                    background: '#ffffff',
                    borderTop: '1px solid #e5e7eb',
                    flexShrink: 0,
                  }}
                >
                  <span style={{ fontSize: '12px', color: '#64748b' }}>
                    Quantities exclude expired and quarantined batches · balances update on checkout and GRN intake
                  </span>
                </div>
                </>
                )}
              </div>
            </div>
          )}
    </>
  );
};
