// Pharmacy · admin · AdmOverview (split from PharmacyAdminWorkspace.tsx with no change in behaviour; docs/HEALTHRAY_GAP.md section 21, phase P0).
import React from 'react';
import { FileText, AlertTriangle, XCircle, Clock } from 'lucide-react';
import type { PharmacyAdmin } from './usePharmacyAdmin';

export const AdmOverview: React.FC<{ w: PharmacyAdmin }> = ({ w }) => {
  const { activeTab, activityScope, handleNav, metrics, renderBadge, setActivityScope } = w;
  return (
    <>
      {activeTab === 'overview' && (
            <>
              {/* Overview Row 1: Hourly Activity + Alerts Feed */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 420px), 1fr))', gap: '16px' }}>
                {/* Hourly Activity Bar Chart */}
                <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: '12px', padding: '20px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', flexWrap: 'wrap' }}>
                    <div>
                      <h2 style={{ fontSize: '18px', fontWeight: 600, color: '#111827', margin: 0 }}>Prescription activity</h2>
                      <p style={{ fontSize: '13px', color: '#4b5563', margin: '2px 0 0' }}>Prescriptions received per hour · today</p>
                    </div>
                    <div style={{ display: 'flex', gap: '6px' }}>
                      {['All', 'OPD', 'IPD', 'OTC'].map(scope => (
                        <button
                          key={scope}
                          onClick={() => setActivityScope(scope)}
                          style={{
                            height: '30px',
                            padding: '0 10px',
                            borderRadius: '9999px',
                            fontSize: '12px',
                            fontWeight: 600,
                            cursor: 'pointer',
                            background: activityScope === scope ? '#eff6ff' : '#fff',
                            color: activityScope === scope ? '#2563eb' : '#374151',
                            border: `1px solid ${activityScope === scope ? '#bfdbfe' : '#e5e7eb'}`
                          }}
                        >
                          {scope}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* 8 Columns Bar Chart */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(8, 1fr)', gap: '10px', alignItems: 'end', height: '180px', paddingTop: '8px', borderBottom: '1px solid #e5e7eb' }}>
                    {(metrics?.hourly_activity?.bars || [
                      { hour: '07:00', value: 8, height: '24px', color: '#2563eb' },
                      { hour: '08:00', value: 24, height: '72px', color: '#2563eb' },
                      { hour: '09:00', value: 38, height: '114px', color: '#2563eb' },
                      { hour: '10:00', value: 44, height: '130px', color: '#2563eb' },
                      { hour: '11:00', value: '~40', height: '120px', color: '#dbeafe' },
                      { hour: '12:00', value: '~32', height: '96px', color: '#dbeafe' },
                      { hour: '13:00', value: '~18', height: '54px', color: '#dbeafe' },
                      { hour: '14:00', value: '~10', height: '30px', color: '#dbeafe' }
                    ]).map((b, i) => (
                      <div key={i} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', gap: '4px', height: '100%' }}>
                        <span style={{ fontSize: '12px', fontWeight: 600, color: '#111827' }}>{b.value}</span>
                        <div style={{ width: '100%', maxWidth: '36px', height: b.height, background: b.color, borderRadius: '6px 6px 0 0' }} />
                      </div>
                    ))}
                  </div>

                  {/* Hours Labels */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(8, 1fr)', gap: '10px', marginTop: '-8px' }}>
                    {['07:00', '08:00', '09:00', '10:00', '11:00', '12:00', '13:00', '14:00'].map((h, i) => (
                      <span key={i} style={{ fontSize: '12px', color: '#6b7280', textAlign: 'center' }}>{h}</span>
                    ))}
                  </div>

                  {/* 4 Bottom Stats */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '8px', padding: '12px', background: '#f9fafb', borderRadius: '10px' }}>
                    <div>
                      <div style={{ fontSize: '12px', color: '#6b7280' }}>Received</div>
                      <div style={{ fontSize: '18px', fontWeight: 700, color: '#111827' }}>{metrics?.hourly_activity?.stats?.received ?? 114}</div>
                    </div>
                    <div>
                      <div style={{ fontSize: '12px', color: '#6b7280' }}>Peak hour</div>
                      <div style={{ fontSize: '18px', fontWeight: 700, color: '#111827' }}>{metrics?.hourly_activity?.stats?.peak_hour ?? '10:00'}</div>
                    </div>
                    <div>
                      <div style={{ fontSize: '12px', color: '#6b7280' }}>Avg / hour</div>
                      <div style={{ fontSize: '18px', fontWeight: 700, color: '#111827' }}>{metrics?.hourly_activity?.stats?.avg_per_hour ?? 28}</div>
                    </div>
                    <div>
                      <div style={{ fontSize: '12px', color: '#6b7280' }}>Forecast today</div>
                      <div style={{ fontSize: '18px', fontWeight: 700, color: '#111827' }}>{metrics?.hourly_activity?.stats?.forecast_today ?? 214}</div>
                    </div>
                  </div>
                </div>

                {/* Alerts Feed */}
                <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: '12px', padding: '20px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <h2 style={{ fontSize: '18px', fontWeight: 600, color: '#111827', margin: 0 }}>Alerts</h2>
                    <span style={{ fontSize: '12px', fontWeight: 600, color: '#dc2626', background: '#fef2f2', borderRadius: '4px', padding: '2px 6px' }}>
                      {(metrics?.alerts || []).length} open
                    </span>
                  </div>

                  {(metrics?.alerts || []).map(a => {
                    const isRed = a.type === 'red';
                    const isAmber = a.type === 'amber';
                    return (
                      <div
                        key={a.id}
                        onClick={() => handleNav(a.link_tab)}
                        style={{
                          display: 'flex',
                          gap: '10px',
                          alignItems: 'flex-start',
                          padding: '12px',
                          borderRadius: '10px',
                          background: isRed ? '#fef2f2' : isAmber ? '#fffbeb' : '#eff6ff',
                          border: `1px solid ${isRed ? '#fecaca' : isAmber ? '#fde68a' : '#bfdbfe'}`,
                          cursor: 'pointer'
                        }}
                      >
                        {isRed ? <XCircle size={18} color="#dc2626" /> : isAmber ? <AlertTriangle size={18} color="#b45309" /> : <Clock size={18} color="#1d4ed8" />}
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: '14px', fontWeight: 600, color: isRed ? '#dc2626' : isAmber ? '#b45309' : '#1d4ed8' }}>
                            {a.title}
                          </div>
                          <div style={{ fontSize: '12px', color: '#4b5563', marginTop: '2px' }}>{a.subtitle}</div>
                        </div>
                        <span style={{ fontSize: '12px', color: '#6b7280', whiteSpace: 'nowrap' }}>{a.time}</span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Overview Row 2: Inventory Health + Staff Performance */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 420px), 1fr))', gap: '16px' }}>
                {/* Inventory Health Progress Meter */}
                <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: '12px', padding: '20px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
                  <div>
                    <h2 style={{ fontSize: '18px', fontWeight: 600, color: '#111827', margin: 0 }}>Inventory health</h2>
                    <p style={{ fontSize: '13px', color: '#4b5563', margin: '2px 0 0' }}>Share of SKUs by stock status · central store</p>
                  </div>

                  {/* Segmented Bar */}
                  <div style={{ display: 'flex', height: '12px', borderRadius: '9999px', overflow: 'hidden', gap: '2px' }}>
                    {(metrics?.inventory_segments || []).map((seg, i) => (
                      <div key={i} style={{ width: seg.width_pct, background: seg.color }} />
                    ))}
                  </div>

                  {/* Legend Rows */}
                  <div style={{ display: 'flex', flexDirection: 'column' }}>
                    {(metrics?.inventory_segments || []).map((seg, i) => (
                      <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', padding: '10px 0', borderBottom: '1px solid #f3f4f6' }}>
                        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                          <span style={{ width: '10px', height: '10px', borderRadius: '3px', background: seg.color }} />
                          <span style={{ fontSize: '14px', color: '#111827' }}>{seg.label}</span>
                        </div>
                        <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
                          <span style={{ fontSize: '13px', color: '#6b7280' }}>{seg.pct_formatted}</span>
                          <span style={{ fontSize: '14px', fontWeight: 600, color: '#111827', minWidth: '28px', textAlign: 'right' }}>
                            {seg.count}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* 3 Summary Stats */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px', padding: '12px', background: '#f9fafb', borderRadius: '10px' }}>
                    <div>
                      <div style={{ fontSize: '12px', color: '#6b7280' }}>Stock value</div>
                      <div style={{ fontSize: '18px', fontWeight: 700, color: '#111827' }}>{metrics?.inventory_stats?.stock_value ?? '₹6.2L'}</div>
                    </div>
                    <div>
                      <div style={{ fontSize: '12px', color: '#6b7280' }}>Pending GRNs</div>
                      <div style={{ fontSize: '18px', fontWeight: 700, color: '#111827' }}>{metrics?.inventory_stats?.pending_grns ?? 2}</div>
                    </div>
                    <div>
                      <div style={{ fontSize: '12px', color: '#6b7280' }}>Turnover (30 d)</div>
                      <div style={{ fontSize: '18px', fontWeight: 700, color: '#111827' }}>{metrics?.inventory_stats?.turnover_30d ?? '2.4×'}</div>
                    </div>
                  </div>
                </div>

                {/* Staff Performance Widget */}
                <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: '12px', padding: '20px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                    <div>
                      <h2 style={{ fontSize: '18px', fontWeight: 600, color: '#111827', margin: 0 }}>Staff performance</h2>
                      <p style={{ fontSize: '13px', color: '#4b5563', margin: '2px 0 0' }}>Items processed this shift vs target</p>
                    </div>
                    <button
                      onClick={() => handleNav('staff')}
                      style={{ fontSize: '13px', fontWeight: 600, color: '#2563eb', background: 'none', border: 'none', cursor: 'pointer' }}
                    >
                      View staff
                    </button>
                  </div>

                  {(metrics?.staff_performance || []).map(perf => (
                    <div key={perf.id} style={{ display: 'flex', flexDirection: 'column', gap: '6px', padding: '8px 0', borderBottom: '1px solid #f3f4f6' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', alignItems: 'center' }}>
                        <div style={{ display: 'flex', gap: '10px', alignItems: 'center', minWidth: 0 }}>
                          <div style={{ width: '32px', height: '32px', borderRadius: '50%', background: '#f3f4f6', color: '#374151', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '12px', fontWeight: 600, flexShrink: 0 }}>
                            {perf.initials}
                          </div>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: '14px', fontWeight: 600, color: '#111827' }}>{perf.name}</div>
                            <div style={{ fontSize: '12px', color: '#6b7280' }}>{perf.role}</div>
                          </div>
                        </div>
                        <div style={{ textAlign: 'right' }}>
                          <div style={{ fontSize: '14px', fontWeight: 600, color: '#111827' }}>{perf.done} / {perf.target}</div>
                          <div style={{ fontSize: '12px', color: '#6b7280' }}>{perf.tat}</div>
                        </div>
                      </div>
                      <div style={{ height: '6px', borderRadius: '9999px', background: '#f3f4f6', overflow: 'hidden' }}>
                        <div style={{ height: '100%', width: `${Math.min(100, perf.progress_pct)}%`, background: perf.bar_color, borderRadius: '9999px' }} />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Overview Row 3: Recent Activity Feed */}
              <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: '12px', overflow: 'hidden' }}>
                <div style={{ padding: '20px 20px 12px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                  <div>
                    <h2 style={{ fontSize: '18px', fontWeight: 600, color: '#111827', margin: 0 }}>Recent activity</h2>
                    <p style={{ fontSize: '13px', color: '#4b5563', margin: '2px 0 0' }}>Live feed across OPD, IPD and the store</p>
                  </div>
                  <button
                    onClick={() => handleNav('audit')}
                    style={{ fontSize: '13px', fontWeight: 600, color: '#2563eb', background: 'none', border: 'none', cursor: 'pointer' }}
                  >
                    Full audit log
                  </button>
                </div>

                {(metrics?.recent_activity_feed || []).map((feed, i) => (
                  <div key={i} style={{ display: 'grid', gridTemplateColumns: '60px 32px 1fr auto', gap: '12px', alignItems: 'center', minHeight: '56px', padding: '8px 20px', borderTop: '1px solid #f3f4f6' }}>
                    <span style={{ fontSize: '13px', color: '#6b7280' }}>{feed.time}</span>
                    <div style={{ width: '32px', height: '32px', borderRadius: '50%', background: '#f9fafb', border: '1px solid #e5e7eb', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <FileText size={16} color="#4b5563" />
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: '14px', color: '#111827' }}>{feed.title}</div>
                      <div style={{ fontSize: '12px', color: '#6b7280', marginTop: '2px' }}>{feed.subtitle}</div>
                    </div>
                    {renderBadge(feed.badge.bg, feed.badge.fg, feed.badge.bd, feed.badge.text)}
                  </div>
                ))}
              </div>
            </>
          )}
    </>
  );
};
