// Pharmacy · admin · AdmList (split from PharmacyAdminWorkspace.tsx with no change in behaviour; docs/HEALTHRAY_GAP.md section 21, phase P0).
import React from 'react';
import { CheckCircle2, Search, X, Plus } from 'lucide-react';
import type { PharmacyAdmin } from './usePharmacyAdmin';
import { PANEL, domId } from './adminShared';

export const AdmList: React.FC<{ w: PharmacyAdmin }> = ({ w }) => {
  const { activeTab, filterPill, handleListKeyDown, handleOpenAddStaff, listSearchRef, md, mdActiveKey, mdSelect, metrics, runPrimaryAction, searchQuery, setFilterPill, setSearchQuery } = w;
  return (
    <>
      <div style={{ ...PANEL, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
                <div style={{ padding: '20px 20px 16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                      <h2 style={{ fontSize: '16px', fontWeight: 600, color: '#111827', margin: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{md.title}</h2>
                      <span style={{ fontSize: '12px', fontWeight: 600, color: '#2563eb', background: '#eff6ff', border: '1px solid #bfdbfe', padding: '1px 8px', borderRadius: '9999px', whiteSpace: 'nowrap' }}>
                        {md.rows.length === md.total ? md.total : `${md.rows.length} of ${md.total}`}
                      </span>
                    </div>
                    {activeTab === 'staff' && (
                      <button
                        type="button"
                        onClick={handleOpenAddStaff}
                        aria-keyshortcuts="Alt+N"
                        title="Add staff (Alt+N)"
                        style={{ whiteSpace: 'nowrap', height: '40px', padding: '0 14px', borderRadius: '10px', border: '1px solid #2563eb', backgroundColor: '#2563eb', fontSize: '14px', fontWeight: 600, color: '#ffffff', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}
                      >
                        <Plus size={18} />
                        Add Staff
                      </button>
                    )}
                  </div>
                  <p style={{ fontSize: '13px', color: '#6b7280', margin: 0 }}>{md.desc}</p>

                  <div style={{ position: 'relative' }}>
                    <Search size={18} color="#2563eb" style={{ position: 'absolute', left: '12px', top: '11px', pointerEvents: 'none' }} />
                    <input
                      ref={listSearchRef}
                      value={searchQuery}
                      onChange={e => setSearchQuery(e.target.value)}
                      onKeyDown={e => handleListKeyDown(e, true)}
                      placeholder={`${md.searchPh}…`}
                      aria-label={md.searchPh}
                      aria-keyshortcuts="/"
                      aria-controls="pa-md-list"
                      aria-activedescendant={mdActiveKey ? domId(mdActiveKey) : undefined}
                      style={{ width: '100%', height: '40px', padding: '0 64px 0 40px', border: '1px solid #d1d5db', borderRadius: '10px', fontSize: '14px', outline: 'none', boxSizing: 'border-box' }}
                      onFocus={e => { e.currentTarget.style.borderColor = '#2563eb'; e.currentTarget.style.boxShadow = '0 0 0 3px rgba(37,99,235,0.12)'; }}
                      onBlur={e => { e.currentTarget.style.borderColor = '#d1d5db'; e.currentTarget.style.boxShadow = 'none'; }}
                    />
                    {searchQuery ? (
                      <button type="button" onClick={() => { setSearchQuery(''); listSearchRef.current?.focus(); }} aria-label="Clear search" style={{ position: 'absolute', right: '10px', top: '10px', width: '20px', height: '20px', borderRadius: '50%', border: 'none', background: '#f1f5f9', color: '#64748b', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0 }}>
                        <X size={13} />
                      </button>
                    ) : (
                      <span className="pa-kbd" style={{ position: 'absolute', right: '10px', top: '11px' }}>/</span>
                    )}
                  </div>

                  <div role="group" aria-label="Filters" style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                    {md.pillCounts.map(([k, label, count]) => {
                      const on = filterPill === k;
                      return (
                        <button
                          key={k}
                          type="button"
                          onClick={() => setFilterPill(k)}
                          aria-pressed={on}
                          style={{ height: '32px', padding: '0 12px', borderRadius: '9999px', fontSize: '13px', fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap', display: 'flex', alignItems: 'center', gap: '6px', background: on ? '#2563eb' : '#ffffff', color: on ? '#ffffff' : '#4b5563', border: `1px solid ${on ? '#2563eb' : '#e5e7eb'}`, boxShadow: on ? '0 1px 3px rgba(37,99,235,0.25)' : 'none' }}
                        >
                          <span>{label}</span>
                          <span style={{ fontSize: '12px', fontWeight: 600, padding: '0 6px', borderRadius: '4px', background: on ? 'rgba(255,255,255,0.22)' : '#f1f5f9', color: on ? '#ffffff' : '#64748b' }}>{count}</span>
                        </button>
                      );
                    })}
                  </div>

                  {activeTab === 'reports' && (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '12px', padding: '12px 14px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px' }}>
                      <div>
                        <div style={{ fontSize: '12px', fontWeight: 700, color: '#64748b', letterSpacing: '0.04em', textTransform: 'uppercase' }}>Revenue today</div>
                        <div style={{ fontSize: '20px', fontWeight: 700, color: '#111827', marginTop: '2px' }}>{metrics ? metrics.kpis.revenue_today_inr : '—'}</div>
                      </div>
                      <div>
                        <div style={{ fontSize: '12px', fontWeight: 700, color: '#64748b', letterSpacing: '0.04em', textTransform: 'uppercase' }}>OTC revenue</div>
                        <div style={{ fontSize: '20px', fontWeight: 700, color: '#111827', marginTop: '2px' }}>{metrics ? metrics.kpis.revenue_otc_inr : '—'}</div>
                      </div>
                    </div>
                  )}
                </div>

                <div
                  id="pa-md-list"
                  role="listbox"
                  aria-label={md.title}
                  onKeyDown={e => handleListKeyDown(e)}
                  style={{ maxHeight: 'calc(100vh - 320px)', overflowY: 'auto', borderTop: '1px solid #f3f4f6', display: 'flex', flexDirection: 'column' }}
                >
                  {md.rows.length === 0 ? (
                    <div style={{ padding: '36px 16px', textAlign: 'center', color: '#6b7280', fontSize: '14px' }}>Nothing matches this search or filter.</div>
                  ) : (
                    md.rows.map(row => {
                      const isSel = row.key === mdActiveKey;
                      const done = row.progress && row.progress.pct >= 100;
                      return (
                        <div
                          key={row.key}
                          id={domId(row.key)}
                          role="option"
                          aria-selected={isSel}
                          tabIndex={isSel ? 0 : -1}
                          className="pa-row"
                          onClick={() => mdSelect(row.key)}
                          onFocus={() => mdSelect(row.key)}
                          onDoubleClick={() => runPrimaryAction(row.key)}
                          style={{ padding: '12px 16px', borderBottom: '1px solid #f1f5f9', borderLeft: `3px solid ${isSel ? '#2563eb' : 'transparent'}`, background: isSel ? '#eff6ff' : '#ffffff', cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: '6px', }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                            <span title={row.title} style={{ flex: 1, minWidth: 0, fontSize: '14px', fontWeight: 600, color: isSel ? '#1d4ed8' : '#111827', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{row.title}</span>
                            <span style={{ flexShrink: 0 }}>{row.badge}</span>
                          </div>
                          <div style={{ fontSize: '12px', color: '#64748b', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{row.sub}</div>
                          {(row.metaLeft || row.metaRight) && (
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', fontSize: '12px', color: '#475569' }}>
                              <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{row.metaLeft}</span>
                              <span style={{ flexShrink: 0, whiteSpace: 'nowrap' }}>{row.metaRight}</span>
                            </div>
                          )}
                          {row.progress && (done ? (
                            <span className="pa-fade-in" style={{ alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '12px', fontWeight: 600, color: '#15803d' }}>
                              <CheckCircle2 size={14} /> {row.progress.doneLabel}
                            </span>
                          ) : (
                            <span
                              role="progressbar"
                              aria-valuenow={row.progress.pct}
                              aria-valuemin={0}
                              aria-valuemax={100}
                              aria-label={`${row.progress.pct}% complete`}
                              style={{ display: 'block', height: '6px', borderRadius: '3px', background: '#f1f5f9', overflow: 'hidden' }}
                            >
                              <span className="pa-bar" style={{ display: 'block', height: '6px', width: `${row.progress.pct}%`, borderRadius: '3px', background: '#2563eb' }} />
                            </span>
                          ))}
                        </div>
                      );
                    })
                  )}
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', padding: '12px 16px', fontSize: '12px', color: '#6b7280', borderTop: '1px solid #e5e7eb' }}>
                  <span>{md.rows.length} of {md.total} shown</span>
                  <span>↑ ↓ move · Enter {md.primary}</span>
                </div>
              </div>
    </>
  );
};
