// Pharmacy · admin · AdmDetailsGovernance (split from PharmacyAdminWorkspace.tsx with no change in behaviour; docs/HEALTHRAY_GAP.md section 21, phase P0).
import React from 'react';
import { Store, AlertTriangle, Clock, Info } from 'lucide-react';
import type { PharmacyAdmin } from './usePharmacyAdmin';

export const AdmDetailSupp: React.FC<{ w: PharmacyAdmin }> = ({ w }) => {
  const { activeTab, getStatusBadge, handleDispatchPO, handleReviewPR, mdActiveKey, supsList } = w;
  return (
    <>
      {activeTab === 'supp' && (() => {
                      const sup = supsList.find(s => s.name === mdActiveKey);
                      if (!sup) return null;
                      return (
                        <>
                          <div style={{ padding: '20px 20px 16px', borderBottom: '1px solid #f3f4f6', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                            <div>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                                <h3 style={{ fontSize: '20px', fontWeight: 600, color: '#111827', margin: 0 }}>{sup.name}</h3>
                                {getStatusBadge(sup.status)}
                              </div>
                              <div style={{ fontSize: '13px', color: '#6b7280', marginTop: '2px' }}>{sup.cat}</div>
                            </div>
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px', padding: '12px', background: '#f9fafb', borderRadius: '10px' }}>
                              <div>
                                <div style={{ fontSize: '12px', color: '#6b7280' }}>Lead time</div>
                                <div style={{ fontSize: '20px', fontWeight: 700, color: '#111827' }}>{sup.lead}</div>
                              </div>
                              <div>
                                <div style={{ fontSize: '12px', color: '#6b7280' }}>On-time</div>
                                <div style={{ fontSize: '20px', fontWeight: 700, color: sup.ontime < 80 ? '#dc2626' : '#111827' }}>{sup.ontime}%</div>
                              </div>
                              <div>
                                <div style={{ fontSize: '12px', color: '#6b7280' }}>Open PO</div>
                                <div style={{ fontSize: '20px', fontWeight: 700, color: '#111827' }}>{sup.po === '—' ? 0 : 1}</div>
                              </div>
                            </div>
                          </div>

                          <div style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 0', borderBottom: '1px solid #f3f4f6' }}>
                              <div>
                                <div style={{ fontSize: '13px', fontWeight: 500, color: '#111827' }}>Purchase Order: {sup.po}</div>
                                <div style={{ fontSize: '12px', color: '#6b7280' }}>Raised from the Central Store</div>
                              </div>
                              {getStatusBadge(sup.status)}
                            </div>

                            {sup.status === 'Awaiting approval' && (
                              <button
                                onClick={() => handleReviewPR(sup, 'APPROVE')}
                                style={{ height: '40px', borderRadius: '10px', background: '#2563eb', color: '#fff', border: 'none', fontWeight: 600, fontSize: '14px', cursor: 'pointer' }}
                              >
                                Approve procurement budget
                              </button>
                            )}

                            {sup.status === 'Approved' && (
                              <button
                                onClick={() => handleDispatchPO(sup)}
                                style={{ height: '40px', borderRadius: '10px', background: '#15803d', color: '#fff', border: 'none', fontWeight: 600, fontSize: '14px', cursor: 'pointer' }}
                              >
                                Formal PO dispatch to vendor
                              </button>
                            )}
                          </div>
                        </>
                      );
                    })()}
    </>
  );
};

export const AdmDetailAudit: React.FC<{ w: PharmacyAdmin }> = ({ w }) => {
  const { activeTab, auditList, getSeverityBadge, mdActiveKey, renderBadge } = w;
  return (
    <>
      {activeTab === 'audit' && (() => {
                      const log = auditList.find(a => a.id === mdActiveKey);
                      if (!log) return null;
                      return (
                        <>
                          <div style={{ padding: '20px 20px 16px', borderBottom: '1px solid #f3f4f6', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                            <div>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                                <h3 style={{ fontSize: '20px', fontWeight: 600, color: '#111827', margin: 0 }}>{log.act}</h3>
                                {getSeverityBadge(log.sev)}
                              </div>
                              <div style={{ fontSize: '13px', color: '#6b7280', marginTop: '2px' }}>
                                {log.time} · {log.user} · terminal {log.ip}
                              </div>
                            </div>
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px', padding: '12px', background: '#f9fafb', borderRadius: '10px' }}>
                              <div>
                                <div style={{ fontSize: '12px', color: '#6b7280' }}>Time</div>
                                <div style={{ fontSize: '18px', fontWeight: 700, color: '#111827' }}>{log.time}</div>
                              </div>
                              <div>
                                <div style={{ fontSize: '12px', color: '#6b7280' }}>Terminal</div>
                                <div style={{ fontSize: '14px', fontWeight: 600, color: '#111827' }}>{log.ip}</div>
                              </div>
                              <div>
                                <div style={{ fontSize: '12px', color: '#6b7280' }}>Type</div>
                                <div style={{ fontSize: '18px', fontWeight: 700, color: '#111827' }}>{log.sev}</div>
                              </div>
                            </div>
                          </div>

                          <div style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
                            <div>
                              <div style={{ fontSize: '12px', fontWeight: 600, letterSpacing: '0.06em', color: '#6b7280', marginBottom: '8px' }}>
                                DETAIL
                              </div>
                              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 0', borderBottom: '1px solid #f3f4f6' }}>
                                <div>
                                  <div style={{ fontSize: '13px', fontWeight: 500, color: '#111827' }}>Entity Reference</div>
                                  <div style={{ fontSize: '13px', fontFamily: 'monospace', color: '#2563eb' }}>{log.ent}</div>
                                </div>
                                {renderBadge('#eff6ff', '#1d4ed8', '#bfdbfe', 'Linked')}
                              </div>
                              <div style={{ padding: '10px 0', borderBottom: '1px solid #f3f4f6' }}>
                                <div style={{ fontSize: '12px', color: '#6b7280' }}>Recorded Audit Message</div>
                                <div style={{ fontSize: '13px', color: '#111827', marginTop: '4px' }}>{log.det}</div>
                              </div>
                            </div>

                            {(log.sev === 'Override' || log.sev === 'Discrepancy') && (
                              <div style={{ padding: '12px', borderRadius: '10px', background: log.sev === 'Override' ? '#fffbeb' : '#fef2f2', border: `1px solid ${log.sev === 'Override' ? '#fde68a' : '#fecaca'}` }}>
                                <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                                  <AlertTriangle size={16} color={log.sev === 'Override' ? '#b45309' : '#dc2626'} />
                                  <span style={{ fontSize: '13px', fontWeight: 600, color: log.sev === 'Override' ? '#b45309' : '#dc2626' }}>
                                    {log.sev === 'Override' ? 'Admin review recommended' : 'Investigation open'}
                                  </span>
                                </div>
                                <div style={{ fontSize: '12px', color: '#4b5563', marginTop: '4px' }}>
                                  Visible in the weekly governance compliance report.
                                </div>
                              </div>
                            )}
                          </div>
                        </>
                      );
                    })()}
    </>
  );
};

export const AdmDetailSettings: React.FC<{ w: PharmacyAdmin }> = ({ w }) => {
  const { activeTab, mdActiveKey, renderBadge, settingsList } = w;
  return (
    <>
      {activeTab === 'settings' && (() => {
                      const sett = settingsList.find(s => s.key === mdActiveKey);
                      if (!sett) return null;
                      return (
                        <>
                          <div style={{ padding: '20px 20px 16px', borderBottom: '1px solid #f3f4f6', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                            <div>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                                <h3 style={{ fontSize: '20px', fontWeight: 600, color: '#111827', margin: 0 }}>{sett.name}</h3>
                                {typeof sett.value === 'boolean'
                                  ? renderBadge(sett.value ? '#f0fdf4' : '#f3f4f6', sett.value ? '#15803d' : '#4b5563', sett.value ? '#bbf7d0' : '#e5e7eb', sett.value ? 'On' : 'Off')
                                  : renderBadge('#eff6ff', '#1d4ed8', '#bfdbfe', String(sett.value))}
                              </div>
                              <div style={{ fontSize: '13px', color: '#6b7280', marginTop: '2px' }}>
                                {sett.scope} · {sett.by ? `last changed ${sett.by}` : 'not changed yet'}
                              </div>
                            </div>
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px', padding: '12px', background: '#f9fafb', borderRadius: '10px' }}>
                              <div>
                                <div style={{ fontSize: '12px', color: '#6b7280' }}>Value</div>
                                <div style={{ fontSize: '20px', fontWeight: 700, color: '#111827' }}>
                                  {typeof sett.value === 'boolean' ? (sett.value ? 'On' : 'Off') : sett.value}
                                </div>
                              </div>
                              <div>
                                <div style={{ fontSize: '12px', color: '#6b7280' }}>Scope</div>
                                <div style={{ fontSize: '20px', fontWeight: 700, color: '#111827' }}>{sett.scope.split(' · ').length} areas</div>
                              </div>
                              <div>
                                <div style={{ fontSize: '12px', color: '#6b7280' }}>Audited</div>
                                <div style={{ fontSize: '20px', fontWeight: 700, color: '#111827' }}>Yes</div>
                              </div>
                            </div>
                          </div>

                          <div style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
                            <div style={{ padding: '12px', borderRadius: '10px', background: '#eff6ff', border: '1px solid #bfdbfe' }}>
                              <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                                <Info size={16} color="#1d4ed8" />
                                <span style={{ fontSize: '13px', fontWeight: 600, color: '#1d4ed8' }}>{sett.inUse === false ? 'Not in use yet' : 'Policy Impact'}</span>
                              </div>
                              <div style={{ fontSize: '12px', color: '#4b5563', marginTop: '4px' }}>
                                {sett.inUse === false
                                  ? `${sett.description}. This setting is saved, but nothing in the system acts on it yet.`
                                  : `${sett.description}. Changes take effect at next shift rotation and are logged immutably.`}
                              </div>
                            </div>
                          </div>
                        </>
                      );
                    })()}
    </>
  );
};

export const AdmDetailReports: React.FC<{ w: PharmacyAdmin }> = ({ w }) => {
  const { activeTab, getStatusBadge, mdActiveKey, renderBadge, reportsList } = w;
  return (
    <>
      {activeTab === 'reports' && (() => {
                      const rep = reportsList.find(r => r.id === mdActiveKey);
                      if (!rep) return null;
                      return (
                        <>
                          <div style={{ padding: '20px 20px 16px', borderBottom: '1px solid #f3f4f6', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                            <div>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                                <h3 style={{ fontSize: '20px', fontWeight: 600, color: '#111827', margin: 0 }}>{rep.name}</h3>
                                {getStatusBadge(rep.status)}
                              </div>
                              <div style={{ fontSize: '13px', color: '#6b7280', marginTop: '2px' }}>
                                {rep.period} · generated {rep.gen} · {rep.owner}
                              </div>
                            </div>
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px', padding: '12px', background: '#f9fafb', borderRadius: '10px' }}>
                              <div>
                                <div style={{ fontSize: '12px', color: '#6b7280' }}>Period</div>
                                <div style={{ fontSize: '16px', fontWeight: 700, color: '#111827' }}>{rep.period}</div>
                              </div>
                              <div>
                                <div style={{ fontSize: '12px', color: '#6b7280' }}>Format</div>
                                <div style={{ fontSize: '16px', fontWeight: 700, color: '#111827' }}>{rep.fmt.split(' · ')[0]}</div>
                              </div>
                              <div>
                                <div style={{ fontSize: '12px', color: '#6b7280' }}>Metrics</div>
                                <div style={{ fontSize: '16px', fontWeight: 700, color: '#111827' }}>{rep.kv.length}</div>
                              </div>
                            </div>
                          </div>

                          <div style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
                            <div>
                              <div style={{ fontSize: '12px', fontWeight: 600, letterSpacing: '0.06em', color: '#6b7280', marginBottom: '8px' }}>
                                KEY FIGURES
                              </div>
                              {rep.kv.map(([k, v], idx) => (
                                <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid #f3f4f6' }}>
                                  <span style={{ fontSize: '13px', color: '#111827' }}>{k}</span>
                                  {renderBadge('#f3f4f6', '#111827', '#e5e7eb', String(v))}
                                </div>
                              ))}
                            </div>

                            {rep.status !== 'Ready' && (
                              <div style={{ padding: '12px', borderRadius: '10px', background: '#fffbeb', border: '1px solid #fde68a' }}>
                                <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                                  <Clock size={16} color="#b45309" />
                                  <span style={{ fontSize: '13px', fontWeight: 600, color: '#b45309' }}>Weekly sign-off pending</span>
                                </div>
                                <div style={{ fontSize: '12px', color: '#4b5563', marginTop: '4px' }}>
                                  Review the open discrepancy before signing.
                                </div>
                              </div>
                            )}
                          </div>
                        </>
                      );
                    })()}
    </>
  );
};
