// Pharmacy · controlled-drug register · CdRegisterList (split from ControlledDrugRegisterWorkspace.tsx with no change in behaviour; docs/HEALTHRAY_GAP.md section 21, phase P0).
import React from 'react';
import { Search, Filter, X } from 'lucide-react';
import type { CdRegister } from './useCdRegister';

export const CdRegisterList: React.FC<{ w: CdRegister }> = ({ w }) => {
  const { activePill, entries, searchQuery, selectedEntry, setActivePill, setSearchQuery, setSelectedEntry } = w;
  return (
    <>
      <div
              style={{
                gridColumn: 'span 1',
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
              {/* Header with Title and Count Badge */}
              <div style={{ padding: '16px 16px 14px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                  <h2 style={{ fontSize: '15px', fontWeight: 600, color: '#111827', margin: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    Statutory Register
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
                    {entries.length} Entries
                  </span>
                </div>
                <p style={{ fontSize: '12px', color: '#6b7280', margin: 0 }}>
                  Schedule X &amp; H1 immutable audit records
                </p>

                {/* 36px Search Bar */}
                <div style={{ position: 'relative', width: '100%' }}>
                  <Search size={15} style={{ position: 'absolute', left: '11px', top: '11px', color: '#9ca3af' }} />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search medicine, UHID, prescriber..."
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
                    { key: 'all', label: 'All' },
                    { key: 'X', label: 'Sched X' },
                    { key: 'H1', label: 'Sched H1' },
                    { key: 'disc', label: 'Discrepancies' },
                  ].map((p) => {
                    const isActive = activePill === p.key;
                    return (
                      <button
                        key={p.key}
                        onClick={() => setActivePill(p.key as any)}
                        style={{
                          height: '26px',
                          padding: '0 10px',
                          borderRadius: '6px',
                          fontSize: '11px',
                          fontWeight: 600,
                          cursor: 'pointer',
                          whiteSpace: 'nowrap',
                          background: isActive ? '#2563eb' : '#ffffff',
                          color: isActive ? '#ffffff' : '#4b5563',
                          border: `1px solid ${isActive ? '#2563eb' : '#e5e7eb'}`,
                          flexShrink: 0,
                        }}
                      >
                        {p.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Scrollable Entry Cards */}
              <div
                style={{
                  maxHeight: 'calc(100vh - 290px)',
                  overflowY: 'auto',
                  borderTop: '1px solid #f3f4f6',
                  display: 'flex',
                  flexDirection: 'column',
                }}
              >
                {entries.length === 0 ? (
                  <div style={{ padding: '36px 16px', textAlign: 'center', color: '#6b7280', fontSize: '13px' }}>
                    No statutory controlled drug records found
                  </div>
                ) : (
                  entries.map((entry) => {
                    const isSelected = selectedEntry?.id === entry.id;
                    const isScheduleX =
                      entry.medicine_schedule === 'Schedule X' || entry.medicine_schedule === 'X';

                    return (
                      <div
                        key={entry.id}
                        onClick={() => setSelectedEntry(entry)}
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
                            {entry.medicine_name}
                          </span>
                          <span
                            style={{
                              fontSize: '10px',
                              fontWeight: 700,
                              color: '#ffffff',
                              background: isScheduleX ? '#111827' : '#0369a1',
                              padding: '1px 6px',
                              borderRadius: '4px',
                            }}
                          >
                            {isScheduleX ? 'Sched X' : 'Sched H1'}
                          </span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12px', color: '#64748b' }}>
                          <span style={{ fontFamily: 'monospace', fontSize: '11px', color: '#475569' }}>
                            {entry.entry_number}
                          </span>
                          <span style={{ fontSize: '11px', color: '#64748b' }}>
                            {entry.vault_location || 'Vault Safe'} · {entry.batch_number}
                          </span>
                        </div>
                        <div style={{ fontSize: '12px', color: '#334155', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          Pt: <strong>{entry.patient_name}</strong> ({entry.patient_uhid})
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '2px' }}>
                          <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                            <span style={{ fontSize: '12px', fontWeight: 700, color: '#dc2626' }}>
                              −{entry.quantity_dispensed}
                            </span>
                            <span style={{ fontSize: '11px', color: '#15803d', fontWeight: 600 }}>
                              Bal: {entry.balance_stock_after}
                            </span>
                          </div>
                          {entry.discrepancy_noted ? (
                            <span
                              style={{
                                fontSize: '10px',
                                fontWeight: 700,
                                color: '#b91c1c',
                                background: '#fef2f2',
                                border: '1px solid #fecaca',
                                padding: '1px 6px',
                                borderRadius: '4px',
                              }}
                            >
                              DISCREPANCY
                            </span>
                          ) : (
                            <span
                              style={{
                                fontSize: '10px',
                                fontWeight: 700,
                                color: '#15803d',
                                background: '#f0fdf4',
                                border: '1px solid #bbf7d0',
                                padding: '1px 6px',
                                borderRadius: '4px',
                              }}
                            >
                              DUAL VERIFIED
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
    </>
  );
};
