// Pharmacy · admin · AdmDetailPanel (split from PharmacyAdminWorkspace.tsx with no change in behaviour; docs/HEALTHRAY_GAP.md section 21, phase P0).
import React from 'react';
import { CheckCircle2, Edit2 } from 'lucide-react';
import type { PharmacyAdmin } from './usePharmacyAdmin';
import { PANEL } from './adminShared';
import { AdmDetailOps } from './AdmDetailsOperations';
import { AdmDetailSchedule } from './AdmDetailsOperations';
import { AdmDetailCd } from './AdmDetailsOperations';
import { AdmDetailInv } from './AdmDetailsOperations';
import { AdmDetailSupp } from './AdmDetailsGovernance';
import { AdmDetailAudit } from './AdmDetailsGovernance';
import { AdmDetailSettings } from './AdmDetailsGovernance';
import { AdmDetailReports } from './AdmDetailsGovernance';

export const AdmDetailPanel: React.FC<{ w: PharmacyAdmin }> = ({ w }) => {
  const { activeStaff, activeTab, detailRef, drawerNote, getStatusBadge, handleOpenEditStaff, md, mdActiveKey, renderBadge, setDrawerNote } = w;
  return (
    <>
      <div
                ref={detailRef}
                tabIndex={-1}
                aria-label={`${md.detail} details`}
                style={{ ...PANEL, position: 'sticky', top: '76px', maxHeight: 'calc(100vh - 100px)', display: 'flex', flexDirection: 'column', overflow: 'hidden', outline: 'none' }}
              >
                {activeTab === 'staff' ? (
                <>{!activeStaff ? (
                  <div style={{ padding: '48px 24px', textAlign: 'center', color: '#6b7280', fontSize: '13px' }}>Select a staff member to see their shift, productivity and compliance.</div>
                ) : (() => {
                  const staff = activeStaff;
                  const pct = staff.target ? Math.round((staff.done / staff.target) * 100) : 0;
                  return (
                    <>
                      <div style={{ padding: '16px 24px', borderBottom: '1px solid #e5e7eb', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexShrink: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                          <span style={{ width: '40px', height: '40px', borderRadius: '50%', background: '#eff6ff', color: '#1d4ed8', border: '1.5px solid #bfdbfe', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '13px', fontWeight: 700, flexShrink: 0 }}>
                            {staff.name.split(/\s+/).map(n => n[0]).join('').slice(0, 2).toUpperCase()}
                          </span>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                              <h3 aria-live="polite" style={{ fontSize: '18px', fontWeight: 700, color: '#111827', margin: 0 }}>{staff.name}</h3>
                              {getStatusBadge(staff.status)}
                            </div>
                            <p style={{ fontSize: '12px', color: '#64748b', margin: '2px 0 0' }}>{staff.role} · {staff.id} · {staff.area}</p>
                          </div>
                        </div>
                        <button
                          type="button"
                          className="pa-focus"
                          onClick={() => handleOpenEditStaff(staff)}
                          title="Edit profile (Enter on the selected row)"
                          style={{ height: '40px', padding: '0 16px', borderRadius: '10px', border: '1px solid #d1d5db', background: '#ffffff', color: '#111827', fontSize: '14px', fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}
                        >
                          <Edit2 size={16} />
                          Complete / Edit Profile
                        </button>
                      </div>

                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '12px', padding: '16px 24px', background: '#f8fafc', borderBottom: '1px solid #e5e7eb', flexShrink: 0 }}>
                        {[
                          { l: 'Shift', v: staff.shift, n: staff.status === 'On duty' ? 'Currently on duty' : staff.status },
                          { l: 'Processed', v: String(staff.done), n: `Target ${staff.target}` },
                          { l: 'Of Target', v: `${pct}%`, n: pct >= 80 ? 'On pace' : pct >= 50 ? 'Below pace' : 'Well below pace', c: pct >= 80 ? '#16a34a' : pct >= 50 ? '#111827' : '#b45309' },
                          { l: 'Turnaround', v: staff.tat, n: 'Average per order' },
                        ].map(b => (
                          <div key={b.l} style={{ minWidth: 0 }}>
                            <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', letterSpacing: '0.04em', textTransform: 'uppercase' }}>{b.l}</div>
                            <div style={{ fontSize: '18px', fontWeight: 700, color: b.c || '#111827', marginTop: '2px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{b.v}</div>
                            <div style={{ fontSize: '11px', color: '#64748b', marginTop: '1px' }}>{b.n}</div>
                          </div>
                        ))}
                      </div>

                      <div style={{ flex: 1, overflowY: 'auto', padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: '18px' }}>
                        <div>
                          <div style={{ fontSize: '12px', fontWeight: 700, color: '#475569', letterSpacing: '0.04em', textTransform: 'uppercase', marginBottom: '8px' }}>Staff performance</div>
                          {pct >= 100 ? (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '14px', fontWeight: 600, color: '#15803d' }}>
                              <CheckCircle2 size={18} /> Target met · {staff.done} of {staff.target} processed
                            </div>
                          ) : (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                              <span role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Progress to target" style={{ flex: 1, height: '8px', borderRadius: '4px', background: '#f1f5f9', overflow: 'hidden' }}>
                                <span className="pa-bar" style={{ display: 'block', height: '8px', width: `${pct}%`, borderRadius: '4px', background: '#2563eb' }} />
                              </span>
                              <span style={{ fontSize: '14px', fontWeight: 600, color: '#111827', whiteSpace: 'nowrap' }}>{staff.done} of {staff.target} processed</span>
                            </div>
                          )}
                        </div>

                        <div style={{ border: '1px solid #e5e7eb', borderRadius: '10px', overflow: 'hidden' }}>
                          <div style={{ padding: '10px 14px', background: '#f8fafc', borderBottom: '1px solid #e5e7eb', fontSize: '12px', fontWeight: 700, color: '#475569', letterSpacing: '0.04em', textTransform: 'uppercase' }}>Safety &amp; compliance</div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', gap: '10px', alignItems: 'center', padding: '12px 14px', borderBottom: '1px solid #f1f5f9' }}>
                            <div>
                              <div style={{ fontSize: '13px', fontWeight: 500, color: '#111827' }}>Allergy overrides today</div>
                              <div style={{ fontSize: '12px', color: '#6b7280' }}>Each logged with reason</div>
                            </div>
                            {staff.ovr > 0 ? renderBadge('#fef2f2', '#dc2626', '#fecaca', String(staff.ovr)) : renderBadge('#f0fdf4', '#15803d', '#bbf7d0', '0')}
                          </div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', gap: '10px', alignItems: 'center', padding: '12px 14px' }}>
                            <div>
                              <div style={{ fontSize: '13px', fontWeight: 500, color: '#111827' }}>Controlled drug entries</div>
                              <div style={{ fontSize: '12px', color: '#6b7280' }}>Dispensed or witnessed</div>
                            </div>
                            {renderBadge('#111827', '#ffffff', '#111827', String(staff.cd))}
                          </div>
                        </div>

                        <div style={{ border: '1px solid #e5e7eb', borderRadius: '10px', overflow: 'hidden' }}>
                          <div style={{ padding: '10px 14px', background: '#f8fafc', borderBottom: '1px solid #e5e7eb', fontSize: '12px', fontWeight: 700, color: '#475569', letterSpacing: '0.04em', textTransform: 'uppercase' }}>Recent actions</div>
                          {staff.recent.length === 0 ? (
                            <div style={{ padding: '12px 14px', fontSize: '13px', color: '#6b7280' }}>No actions recorded this shift.</div>
                          ) : (
                            staff.recent.map((rec, rIdx) => (
                              <div key={rIdx} style={{ display: 'flex', justifyContent: 'space-between', gap: '10px', alignItems: 'center', padding: '10px 14px', borderBottom: rIdx < staff.recent.length - 1 ? '1px solid #f1f5f9' : 'none' }}>
                                <div style={{ fontSize: '13px', color: '#111827' }}>{rec}</div>
                                {renderBadge('#f3f4f6', '#4b5563', '#e5e7eb', 'Logged')}
                              </div>
                            ))
                          )}
                        </div>
                      </div>
                    </>
                  );
                })()}</>
                ) : (
                  <>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 20px', borderBottom: '1px solid #f3f4f6', flexShrink: 0 }}>
                      <span style={{ fontSize: '12px', fontWeight: 700, letterSpacing: '0.05em', textTransform: 'uppercase', color: '#64748b' }}>{md.detail}</span>
                      <span style={{ fontSize: '12px', fontWeight: 600, color: '#374151', background: '#f3f4f6', border: '1px solid #e5e7eb', borderRadius: '6px', padding: '1px 8px' }}>Read-only</span>
                    </div>
                    {!mdActiveKey ? (
                      <div style={{ padding: '48px 24px', textAlign: 'center', color: '#6b7280', fontSize: '14px' }}>Select an item from the list to see its details.</div>
                    ) : (
                      <div style={{ overflowY: 'auto', flex: 1, minHeight: 0 }}>
                    {/* PHARMACY OPERATIONS DRAWER CONTENT */}
                    <AdmDetailOps w={w} />

                    {/* DUTY SCHEDULING DRAWER CONTENT */}
                    <AdmDetailSchedule w={w} />

                    {/* CONTROLLED DRUG DRAWER CONTENT */}
                    <AdmDetailCd w={w} />

                    {/* INVENTORY HEALTH DRAWER CONTENT */}
                    <AdmDetailInv w={w} />

                    {/* SUPPLIER DRAWER CONTENT */}
                    <AdmDetailSupp w={w} />

                    {/* AUDIT DRAWER CONTENT */}
                    <AdmDetailAudit w={w} />

                    {/* SETTINGS DRAWER CONTENT */}
                    <AdmDetailSettings w={w} />

                    {/* REPORTS DRAWER CONTENT */}
                    <AdmDetailReports w={w} />
                      </div>
                    )}
                  {/* Drawer Export Buttons */}
                  <div style={{ padding: '16px 20px', borderTop: '1px solid #e5e7eb', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {drawerNote && (
                      <div style={{ fontSize: '12px', color: '#15803d', fontWeight: 500 }}>
                        {drawerNote}
                      </div>
                    )}
                    <div style={{ display: 'flex', gap: '8px' }}>
                      <button
                        onClick={() => setDrawerNote('CSV export queued · download link sent to your email')}
                        style={{ flex: 1, height: '40px', borderRadius: '10px', background: '#fff', color: '#111827', border: '1px solid #d1d5db', fontSize: '14px', fontWeight: 600, cursor: 'pointer' }}
                      >
                        Export CSV
                      </button>
                      <button
                        onClick={() => setDrawerNote('PDF generated · audit trail records the export')}
                        style={{ flex: 1, height: '40px', borderRadius: '10px', background: '#fff', color: '#111827', border: '1px solid #d1d5db', fontSize: '14px', fontWeight: 600, cursor: 'pointer' }}
                      >
                        Export PDF
                      </button>
                    </div>
                  </div>
                  </>
                )}
              </div>
    </>
  );
};
