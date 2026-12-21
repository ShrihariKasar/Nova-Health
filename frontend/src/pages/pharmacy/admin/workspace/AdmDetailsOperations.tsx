// Pharmacy · admin · AdmDetailsOperations (split from PharmacyAdminWorkspace.tsx with no change in behaviour; docs/HEALTHRAY_GAP.md section 21, phase P0).
import React from 'react';
import { Users, Lock, AlertTriangle, XCircle } from 'lucide-react';
import type { PharmacyAdmin } from './usePharmacyAdmin';
import { invKey } from './adminShared';

export const AdmDetailOps: React.FC<{ w: PharmacyAdmin }> = ({ w }) => {
  const { activeTab, getStatusBadge, mdActiveKey, pointsList } = w;
  return (
    <>
      {activeTab === 'ops' && (() => {
                      const pt = pointsList.find(x => x.id === mdActiveKey);
                      if (!pt) return null;
                      return (
                        <>
                          <div style={{ padding: '20px 20px 16px', borderBottom: '1px solid #f3f4f6', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                            <div>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                                <h3 style={{ fontSize: '20px', fontWeight: 600, color: '#111827', margin: 0 }}>{pt.name}</h3>
                                {getStatusBadge(pt.status)}
                              </div>
                              <div style={{ fontSize: '13px', color: '#6b7280', marginTop: '2px' }}>{pt.type} · Lead {pt.lead}</div>
                            </div>
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '8px', padding: '12px', background: '#f9fafb', borderRadius: '10px' }}>
                              {[['Queue', String(pt.queue)], ['Turnaround', pt.tat], ['SLA', pt.sla], ['Handled today', String(pt.today)]].map(([l, v]) => (
                                <div key={l}>
                                  <div style={{ fontSize: '12px', color: '#6b7280' }}>{l}</div>
                                  <div style={{ fontSize: '20px', fontWeight: 700, color: l === 'Queue' && pt.queue > 6 ? '#b45309' : '#111827' }}>{v}</div>
                                </div>
                              ))}
                            </div>
                          </div>
                          {pt.status !== 'Normal' && (
                            <div style={{ padding: '16px 20px' }}>
                              <div style={{ padding: '12px', borderRadius: '10px', background: pt.status === 'Busy' ? '#fffbeb' : '#fef2f2', border: `1px solid ${pt.status === 'Busy' ? '#fde68a' : '#fecaca'}` }}>
                                <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                                  <AlertTriangle size={16} color={pt.status === 'Busy' ? '#b45309' : '#dc2626'} />
                                  <span style={{ fontSize: '14px', fontWeight: 600, color: pt.status === 'Busy' ? '#b45309' : '#dc2626' }}>
                                    {pt.status === 'Busy' ? 'Queue above normal load' : 'No cover for the night shift'}
                                  </span>
                                </div>
                                <div style={{ fontSize: '13px', color: '#4b5563', marginTop: '4px' }}>
                                  {pt.status === 'Busy' ? 'Consider moving staff from a quieter service point.' : 'Assign staff in Duty scheduling (Alt+3).'}
                                </div>
                              </div>
                            </div>
                          )}
                        </>
                      );
                    })()}
    </>
  );
};

export const AdmDetailSchedule: React.FC<{ w: PharmacyAdmin }> = ({ w }) => {
  const { activeTab, getStatusBadge, handleOpenAssignShift, mdActiveKey, renderBadge, shiftsList } = w;
  return (
    <>
      {activeTab === 'schedule' && (() => {
                      const sh = shiftsList.find(s => s.id === mdActiveKey);
                      if (!sh) return null;
                      return (
                        <>
                          <div style={{ padding: '20px 20px 16px', borderBottom: '1px solid #f3f4f6', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                            <div>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                                <h3 style={{ fontSize: '20px', fontWeight: 600, color: '#111827', margin: 0 }}>{sh.area}</h3>
                                {getStatusBadge(sh.status)}
                              </div>
                              <div style={{ fontSize: '13px', color: '#6b7280', marginTop: '2px' }}>
                                {sh.day} · {sh.slot}
                              </div>
                            </div>
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px', padding: '12px', background: '#f9fafb', borderRadius: '10px' }}>
                              <div>
                                <div style={{ fontSize: '12px', color: '#6b7280' }}>Required</div>
                                <div style={{ fontSize: '20px', fontWeight: 700, color: '#111827' }}>{sh.need}</div>
                              </div>
                              <div>
                                <div style={{ fontSize: '12px', color: '#6b7280' }}>Assigned</div>
                                <div style={{ fontSize: '20px', fontWeight: 700, color: sh.staff.length < sh.need ? '#dc2626' : '#111827' }}>{sh.staff.length}</div>
                              </div>
                              <div>
                                <div style={{ fontSize: '12px', color: '#6b7280' }}>Gap</div>
                                <div style={{ fontSize: '20px', fontWeight: 700, color: '#111827' }}>{Math.max(0, sh.need - sh.staff.length)}</div>
                              </div>
                            </div>
                          </div>

                          <div style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
                            <div>
                              <div style={{ fontSize: '12px', fontWeight: 600, letterSpacing: '0.06em', color: '#6b7280', marginBottom: '8px' }}>
                                ASSIGNED STAFF
                              </div>
                              {sh.staff.length ? sh.staff.map((name, idx) => (
                                <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', gap: '10px', alignItems: 'center', padding: '8px 0', borderBottom: '1px solid #f3f4f6' }}>
                                  <div>
                                    <div style={{ fontSize: '13px', fontWeight: 500, color: '#111827' }}>{name}</div>
                                    <div style={{ fontSize: '12px', color: '#6b7280' }}>Confirmed</div>
                                  </div>
                                  {renderBadge('#f0fdf4', '#15803d', '#bbf7d0', 'On roster')}
                                </div>
                              )) : (
                                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '10px', alignItems: 'center', padding: '8px 0', borderBottom: '1px solid #f3f4f6' }}>
                                  <div>
                                    <div style={{ fontSize: '13px', fontWeight: 500, color: '#dc2626' }}>No one assigned</div>
                                    <div style={{ fontSize: '12px', color: '#6b7280' }}>Minimum staffing not met</div>
                                  </div>
                                  {renderBadge('#fef2f2', '#dc2626', '#fecaca', 'Gap')}
                                </div>
                              )}
                            </div>

                            {sh.status !== 'Covered' && (
                              <div style={{ padding: '12px', borderRadius: '10px', background: '#fffbeb', border: '1px solid #fde68a' }}>
                                <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                                  <Users size={16} color="#b45309" />
                                  <span style={{ fontSize: '13px', fontWeight: 600, color: '#b45309' }}>Suggested cover</span>
                                </div>
                                <div style={{ fontSize: '12px', color: '#4b5563', marginTop: '4px' }}>
                                  Pick an available pharmacist from Staff &amp; roster to cover this shift.
                                </div>
                              </div>
                            )}

                            <button
                              onClick={() => handleOpenAssignShift(sh)}
                              style={{ height: '40px', borderRadius: '10px', background: '#2563eb', color: '#fff', border: 'none', fontWeight: 600, fontSize: '14px', cursor: 'pointer' }}
                            >
                              Edit shift assignment
                            </button>
                          </div>
                        </>
                      );
                    })()}
    </>
  );
};

export const AdmDetailCd: React.FC<{ w: PharmacyAdmin }> = ({ w }) => {
  const { activeTab, cdmList, mdActiveKey, navigate, renderBadge } = w;
  return (
    <>
      {activeTab === 'cd' && (() => {
                      const cd = cdmList.find(c => c.code === mdActiveKey);
                      if (!cd) return null;
                      const isDisc = cd.shelf !== cd.bal;
                      return (
                        <>
                          <div style={{ padding: '20px 20px 16px', borderBottom: '1px solid #f3f4f6', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                            <div>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                                <h3 style={{ fontSize: '20px', fontWeight: 600, color: '#111827', margin: 0 }}>{cd.name}</h3>
                                {!isDisc ? renderBadge('#f0fdf4', '#15803d', '#bbf7d0', 'Reconciled') : renderBadge('#fef2f2', '#dc2626', '#fecaca', 'Discrepancy')}
                              </div>
                              <div style={{ fontSize: '13px', color: '#6b7280', marginTop: '2px' }}>
                                {cd.code} · Schedule {cd.sched} · last count {cd.last}
                              </div>
                            </div>
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px', padding: '12px', background: '#f9fafb', borderRadius: '10px' }}>
                              <div>
                                <div style={{ fontSize: '12px', color: '#6b7280' }}>Register</div>
                                <div style={{ fontSize: '20px', fontWeight: 700, color: '#111827' }}>{cd.bal}</div>
                              </div>
                              <div>
                                <div style={{ fontSize: '12px', color: '#6b7280' }}>Shelf count</div>
                                <div style={{ fontSize: '20px', fontWeight: 700, color: isDisc ? '#dc2626' : '#111827' }}>{cd.shelf}</div>
                              </div>
                              <div>
                                <div style={{ fontSize: '12px', color: '#6b7280' }}>Issued today</div>
                                <div style={{ fontSize: '20px', fontWeight: 700, color: '#111827' }}>{cd.iss}</div>
                              </div>
                            </div>
                          </div>

                          <div style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
                            {isDisc && (
                              <div style={{ padding: '12px', borderRadius: '10px', background: '#fef2f2', border: '1px solid #fecaca' }}>
                                <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                                  <XCircle size={16} color="#dc2626" />
                                  <span style={{ fontSize: '13px', fontWeight: 600, color: '#dc2626' }}>Variance of {cd.shelf - cd.bal} unit</span>
                                </div>
                                <div style={{ fontSize: '12px', color: '#4b5563', marginTop: '4px' }}>
                                  Batch locked · Inventory Manager and issuing pharmacist notified · statement required within 24 h.
                                </div>
                              </div>
                            )}

                            <div>
                              <div style={{ fontSize: '12px', fontWeight: 600, letterSpacing: '0.06em', color: '#6b7280', marginBottom: '8px' }}>
                                MOVEMENT TODAY
                              </div>
                              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid #f3f4f6' }}>
                                <span style={{ fontSize: '13px', color: '#111827' }}>Opening balance (07:00)</span>
                                {renderBadge('#f3f4f6', '#4b5563', '#e5e7eb', String(cd.open))}
                              </div>
                              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid #f3f4f6' }}>
                                <span style={{ fontSize: '13px', color: '#111827' }}>Received receipts</span>
                                {renderBadge('#f0fdf4', '#15803d', '#bbf7d0', `+${cd.rec}`)}
                              </div>
                              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid #f3f4f6' }}>
                                <span style={{ fontSize: '13px', color: '#111827' }}>Returned from wards</span>
                                {renderBadge('#eff6ff', '#1d4ed8', '#bfdbfe', `+${cd.ret}`)}
                              </div>
                              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid #f3f4f6' }}>
                                <span style={{ fontSize: '13px', color: '#111827' }}>Issued / dispensed</span>
                                {renderBadge('#f3f4f6', '#4b5563', '#e5e7eb', `−${cd.iss}`)}
                              </div>
                            </div>

                            <button
                              onClick={() => navigate('/pharmacy/controlled-drugs')}
                              style={{ height: '40px', borderRadius: '10px', background: '#111827', color: '#fff', border: 'none', fontWeight: 600, fontSize: '13px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
                            >
                              <Lock size={14} /> Open controlled drug register
                            </button>
                          </div>
                        </>
                      );
                    })()}
    </>
  );
};

export const AdmDetailInv: React.FC<{ w: PharmacyAdmin }> = ({ w }) => {
  const { activeTab, invhList, mdActiveKey, renderBadge } = w;
  return (
    <>
      {activeTab === 'inv' && (() => {
                      const item = invhList.find((i, idx) => invKey(i, idx) === mdActiveKey);
                      if (!item) return null;
                      return (
                        <>
                          <div style={{ padding: '20px 20px 16px', borderBottom: '1px solid #f3f4f6', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                            <div>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                                <h3 style={{ fontSize: '20px', fontWeight: 600, color: '#111827', margin: 0 }}>{item.name}</h3>
                                {renderBadge(item.c === 'red' ? '#fef2f2' : '#fffbeb', item.c === 'red' ? '#dc2626' : '#b45309', item.c === 'red' ? '#fecaca' : '#fde68a', item.issue)}
                              </div>
                              <div style={{ fontSize: '13px', color: '#6b7280', marginTop: '2px' }}>{item.cat}</div>
                            </div>
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px', padding: '12px', background: '#f9fafb', borderRadius: '10px' }}>
                              <div>
                                <div style={{ fontSize: '12px', color: '#6b7280' }}>In stock</div>
                                <div style={{ fontSize: '20px', fontWeight: 700, color: item.stock === 0 ? '#dc2626' : '#111827' }}>{item.stock}</div>
                              </div>
                              <div>
                                <div style={{ fontSize: '12px', color: '#6b7280' }}>Reorder</div>
                                <div style={{ fontSize: '20px', fontWeight: 700, color: '#111827' }}>{item.par}</div>
                              </div>
                              <div>
                                <div style={{ fontSize: '12px', color: '#6b7280' }}>Health</div>
                                <div style={{ fontSize: '20px', fontWeight: 700, color: '#111827' }}>{item.c === 'red' ? 'Critical' : 'At risk'}</div>
                              </div>
                            </div>
                          </div>

                          <div style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
                            <div style={{ padding: '12px', borderRadius: '10px', background: item.c === 'red' ? '#fef2f2' : '#fffbeb', border: `1px solid ${item.c === 'red' ? '#fecaca' : '#fde68a'}` }}>
                              <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                                <AlertTriangle size={16} color={item.c === 'red' ? '#dc2626' : '#b45309'} />
                                <span style={{ fontSize: '13px', fontWeight: 600, color: item.c === 'red' ? '#dc2626' : '#b45309' }}>Patient Impact</span>
                              </div>
                              <div style={{ fontSize: '12px', color: '#4b5563', marginTop: '4px' }}>
                                {item.impact}
                              </div>
                            </div>

                            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 0', borderBottom: '1px solid #f3f4f6' }}>
                              <div>
                                <div style={{ fontSize: '13px', fontWeight: 500, color: '#111827' }}>Inventory Manager</div>
                                <div style={{ fontSize: '12px', color: '#6b7280' }}>Action in the store workspace</div>
                              </div>
                              {renderBadge('#f3f4f6', '#4b5563', '#e5e7eb', 'Assigned')}
                            </div>
                          </div>
                        </>
                      );
                    })()}
    </>
  );
};
