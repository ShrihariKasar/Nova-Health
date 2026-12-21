// Pharmacy · admin · staff pop-up · StaffFormTop (split from PharmacyStaffModal.tsx with no change in behaviour; docs/HEALTHRAY_GAP.md section 21, phase P0).
import React from 'react';
import { Users, Check, Sparkles, AlertTriangle, ShieldCheck, Award, MapPin, ChevronRight, ChevronLeft } from 'lucide-react';
import type { StaffForm } from './useStaffForm';

export const StaffFormTop: React.FC<{ w: StaffForm }> = ({ w }) => {
  const { candidateStaffPool, creationMode, editingStaff, errorMessage, noticeMessage, handleSelectPoolStaff, liveCompletion, modalTab, selectedPoolStaffId, setCreationMode, setModalTab, setSelectedPoolStaffId } = w;
  return (
    <>
      <div
            style={{
              flexShrink: 0,
              padding: '16px 24px 0',
              backgroundColor: '#ffffff',
              borderBottom: '1px solid #e5e7eb'
            }}
          >
            {errorMessage && (
              <div
                style={{
                  marginBottom: '12px',
                  padding: '10px 14px',
                  backgroundColor: '#fef2f2',
                  border: '1px solid #fecaca',
                  borderRadius: '10px',
                  color: '#dc2626',
                  fontSize: '13px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px'
                }}
              >
                <AlertTriangle size={16} />
                <span>{errorMessage}</span>
              </div>
            )}
            {noticeMessage && (
              <div
                role="status"
                style={{
                  marginBottom: '12px',
                  padding: '10px 14px',
                  backgroundColor: 'var(--green-50)',
                  border: '1px solid var(--green-200)',
                  borderRadius: '10px',
                  color: 'var(--green-700)',
                  fontSize: '13px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px'
                }}
              >
                <Check size={16} />
                <span>{noticeMessage}</span>
              </div>
            )}

            {/* Mode Selector (When creating new, allows picking partial records from hospital pool) */}
            {!editingStaff && (
              <div
                style={{
                  marginBottom: '12px',
                  padding: '10px 14px',
                  background: '#f8fafc',
                  border: '1px solid #e2e8f0',
                  borderRadius: '10px'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                  <span style={{ fontSize: '13px', fontWeight: 600, color: '#334155' }}>
                    Source Record:
                  </span>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <button
                      type="button"
                      onClick={() => setCreationMode('select')}
                      style={{
                        height: '28px',
                        padding: '0 12px',
                        borderRadius: '6px',
                        fontSize: '12px',
                        fontWeight: 600,
                        cursor: 'pointer',
                        border: creationMode === 'select' ? '1px solid #2563eb' : '1px solid #cbd5e1',
                        background: creationMode === 'select' ? '#eff6ff' : '#fff',
                        color: creationMode === 'select' ? '#2563eb' : '#64748b'
                      }}
                    >
                      Select From Hospital Pool ({candidateStaffPool.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCreationMode('new');
                        setSelectedPoolStaffId('');
                      }}
                      style={{
                        height: '28px',
                        padding: '0 12px',
                        borderRadius: '6px',
                        fontSize: '12px',
                        fontWeight: 600,
                        cursor: 'pointer',
                        border: creationMode === 'new' ? '1px solid #2563eb' : '1px solid #cbd5e1',
                        background: creationMode === 'new' ? '#eff6ff' : '#fff',
                        color: creationMode === 'new' ? '#2563eb' : '#64748b'
                      }}
                    >
                      + Create Brand New
                    </button>
                  </div>
                </div>

                {creationMode === 'select' && (
                  <div>
                    <select
                      value={selectedPoolStaffId}
                      onChange={e => handleSelectPoolStaff(e.target.value)}
                      style={{
                        width: '100%',
                        height: '36px',
                        padding: '0 10px',
                        border: '1px solid #cbd5e1',
                        borderRadius: '8px',
                        fontSize: '13px',
                        backgroundColor: '#ffffff',
                        color: '#1e293b',
                        outline: 'none'
                      }}
                    >
                      <option value="">-- Choose Existing Onboarding Record / Incomplete Staff --</option>
                      {candidateStaffPool.map(staff => (
                        <option key={staff.id} value={staff.id}>
                          {staff.fullName} ({staff.employeeCode}) · {staff.designation || staff.role} — {staff.profileCompletion ?? 35}% Complete
                        </option>
                      ))}
                    </select>

                    {selectedPoolStaffId && (
                      <div
                        style={{
                          marginTop: '8px',
                          padding: '8px 12px',
                          backgroundColor: '#fffbeb',
                          border: '1px solid #fde68a',
                          borderRadius: '8px',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '8px',
                          fontSize: '12px',
                          color: '#92400e'
                        }}
                      >
                        <Sparkles size={15} color="#d97706" />
                        <span>
                          Hospital Admin basic record loaded. Complete professional license, dispensary counter & duty shift below to reach 100% completion.
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Live Profile Completion Status Gauge */}
            <div
              style={{
                padding: '10px 14px',
                backgroundColor: liveCompletion >= 90 ? '#f0fdf4' : liveCompletion >= 60 ? '#eff6ff' : '#fffbeb',
                borderRadius: '10px',
                border: `1px solid ${liveCompletion >= 90 ? '#bbf7d0' : liveCompletion >= 60 ? '#bfdbfe' : '#fde68a'}`,
                marginBottom: '14px',
                display: 'flex',
                flexDirection: 'column',
                gap: '6px'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span
                    style={{
                      fontSize: '13px',
                      fontWeight: 700,
                      color: liveCompletion >= 90 ? '#15803d' : liveCompletion >= 60 ? '#1d4ed8' : '#b45309'
                    }}
                  >
                    Profile Completion: {liveCompletion}%
                  </span>
                  <span
                    style={{
                      fontSize: '11px',
                      fontWeight: 600,
                      padding: '2px 8px',
                      borderRadius: '999px',
                      backgroundColor: liveCompletion >= 90 ? '#dcfce7' : liveCompletion >= 60 ? '#dbeafe' : '#fef3c7',
                      color: liveCompletion >= 90 ? '#166534' : liveCompletion >= 60 ? '#1e40af' : '#92400e',
                      border: `1px solid ${liveCompletion >= 90 ? '#86efac' : liveCompletion >= 60 ? '#93c5fd' : '#fcd34d'}`
                    }}
                  >
                    {liveCompletion >= 90
                      ? '100% Fully Certified & Stationed'
                      : liveCompletion >= 60
                      ? 'In Progress · Pending Statutory Clearance'
                      : 'Basic Created (~35%) · Hospital Admin Phase'}
                  </span>
                </div>
                <span style={{ fontSize: '12px', color: '#64748b' }}>
                  {liveCompletion >= 90 ? 'Ready for clinical operations' : 'Fill remaining tabs to certify'}
                </span>
              </div>
              {/* Progress track */}
              <div style={{ width: '100%', height: '5px', backgroundColor: '#e2e8f0', borderRadius: '999px', overflow: 'hidden' }}>
                <div
                  style={{
                    width: `${liveCompletion}%`,
                    height: '100%',
                    backgroundColor: liveCompletion >= 90 ? '#16a34a' : liveCompletion >= 60 ? '#2563eb' : '#f59e0b',
                    borderRadius: '999px',
                    transition: 'width 0.3s ease'
                  }}
                />
              </div>
            </div>

            {/* 4 Section Tabs */}
            <div style={{ display: 'flex', gap: '4px', marginBottom: '-1px' }}>
              {[
                { id: 'personal', label: '1. Personal & Contact', icon: Users },
                { id: 'professional', label: '2. Role & Credentials', icon: Award },
                { id: 'stationing', label: '3. Stationing & Shift', icon: MapPin },
                { id: 'documents', label: '4. Compliance & Statutory', icon: ShieldCheck }
              ].map(tab => {
                const Icon = tab.icon;
                const isActive = modalTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setModalTab(tab.id as any)}
                    style={{
                      padding: '10px 16px',
                      fontSize: '13px',
                      fontWeight: 600,
                      color: isActive ? '#2563eb' : '#6b7280',
                      borderBottom: isActive ? '2px solid #2563eb' : '2px solid transparent',
                      background: 'none',
                      borderTop: 'none',
                      borderLeft: 'none',
                      borderRight: 'none',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px'
                    }}
                  >
                    <Icon size={16} />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
    </>
  );
};

export const StaffFormFooter: React.FC<{ w: StaffForm }> = ({ w }) => {
  const { isSubmitting, modalTab, onClose, setModalTab } = w;
  return (
    <>
      <div
            style={{
              flexShrink: 0,
              padding: '14px 24px',
              borderTop: '1px solid #e5e7eb',
              backgroundColor: '#ffffff',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              boxShadow: '0 -2px 10px rgba(0, 0, 0, 0.03)'
            }}
          >
            <div>
              {modalTab !== 'personal' && (
                <button
                  type="button"
                  onClick={() => {
                    if (modalTab === 'documents') setModalTab('stationing');
                    else if (modalTab === 'stationing') setModalTab('professional');
                    else setModalTab('personal');
                  }}
                  style={{
                    height: '38px',
                    padding: '0 16px',
                    borderRadius: '8px',
                    border: '1px solid #d1d5db',
                    background: '#ffffff',
                    color: '#374151',
                    fontSize: '13px',
                    fontWeight: 600,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px'
                  }}
                >
                  <ChevronLeft size={16} /> Back
                </button>
              )}
            </div>

            <div style={{ display: 'flex', gap: '10px' }}>
              <button
                type="button"
                onClick={onClose}
                style={{
                  height: '38px',
                  padding: '0 16px',
                  borderRadius: '8px',
                  border: '1px solid #d1d5db',
                  background: '#ffffff',
                  color: '#4b5563',
                  fontSize: '13px',
                  fontWeight: 600,
                  cursor: 'pointer'
                }}
              >
                Cancel
              </button>

              {modalTab !== 'documents' ? (
                <button
                  type="button"
                  onClick={() => {
                    if (modalTab === 'personal') setModalTab('professional');
                    else if (modalTab === 'professional') setModalTab('stationing');
                    else if (modalTab === 'stationing') setModalTab('documents');
                  }}
                  style={{
                    height: '38px',
                    padding: '0 18px',
                    borderRadius: '8px',
                    border: 'none',
                    background: '#2563eb',
                    color: '#ffffff',
                    fontSize: '13px',
                    fontWeight: 600,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px'
                  }}
                >
                  Next Tab <ChevronRight size={16} />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={isSubmitting}
                  style={{
                    height: '38px',
                    padding: '0 20px',
                    borderRadius: '8px',
                    border: 'none',
                    background: isSubmitting ? '#93c5fd' : '#16a34a',
                    color: '#ffffff',
                    fontSize: '13px',
                    fontWeight: 700,
                    cursor: isSubmitting ? 'not-allowed' : 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    boxShadow: '0 1px 2px rgba(0,0,0,0.1)'
                  }}
                >
                  <Check size={16} />
                  <span>{isSubmitting ? 'Saving...' : 'Save & Assign to Pharmacy'}</span>
                </button>
              )}
            </div>
          </div>
    </>
  );
};
