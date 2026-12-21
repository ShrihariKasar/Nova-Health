// Pharmacy · OTC sale · OtcPatientPicker (split from NewOTCSalePage.tsx with no change in behaviour; docs/HEALTHRAY_GAP.md section 21, phase P0).
import React from 'react';
import { CheckCircle2, TriangleAlert, Search, UserPlus, RefreshCw, Phone, X } from 'lucide-react';
import { brandName } from '../../../../components/onboarding/useHospitalBrand';
import type { OtcSale } from './useOtcSale';
import { MONO_FONT } from './otcShared';

export const OtcPatientPicker: React.FC<{ w: OtcSale }> = ({ w }) => {
  const { customerAge, handleOpenCreatePatient, handleSelectPatient, handleUnlinkPatient, handleUseAsWalkIn, patientSearchLoading, patientSearchQuery, patientSearchResults, selectedPatient, setPatientSearchQuery, setPatientSearchResults } = w;
  return (
    <>
      {!selectedPatient ? (
                <div
                  style={{
                    padding: '20px 22px',
                    background: '#f8fafc',
                    borderRadius: '12px',
                    border: '1.5px solid #e2e8f0',
                    boxShadow: '0 1px 3px rgba(0,0,0,0.03)',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      marginBottom: '12px',
                      flexWrap: 'wrap',
                      gap: '10px',
                    }}
                  >
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span style={{ fontSize: '14px', fontWeight: 700, color: '#0f172a' }}>
                          Search Registered Patient Database
                        </span>
                        <span
                          style={{
                            fontSize: '11px',
                            fontWeight: 600,
                            color: '#0369a1',
                            background: '#e0f2fe',
                            borderRadius: '4px',
                            padding: '1px 8px',
                          }}
                        >
                          Live Query
                        </span>
                      </div>
                      <p style={{ fontSize: '12px', color: '#64748b', margin: '2px 0 0' }}>
                        Type patient name, mobile number, or UHID. Matches will auto-populate EHR records.
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleOpenCreatePatient()}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                        height: '40px',
                        padding: '0 14px',
                        borderRadius: '10px',
                        border: '1px solid #bfdbfe',
                        background: '#eff6ff',
                        color: '#2563eb',
                        fontSize: '14px',
                        fontWeight: 700,
                        cursor: 'pointer',
                        transition: 'all 0.15s ease',
                      }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.background = '#2563eb';
                        e.currentTarget.style.color = '#fff';
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.background = '#eff6ff';
                        e.currentTarget.style.color = '#2563eb';
                      }}
                    >
                      <UserPlus size={16} />
                      + Create New Patient
                    </button>
                  </div>

                  <div style={{ position: 'relative' }}>
                    <div
                      style={{
                        position: 'absolute',
                        left: '14px',
                        top: '50%',
                        transform: 'translateY(-50%)',
                        color: '#64748b',
                        display: 'flex',
                        alignItems: 'center',
                        pointerEvents: 'none',
                      }}
                    >
                      <Search size={18} />
                    </div>

                    <input
                      id="otc-patient-search-input"
                      value={patientSearchQuery}
                      onChange={(e) => setPatientSearchQuery(e.target.value)}
                      placeholder="Type patient name, UHID, or mobile number to search database..."
                      style={{
                        width: '100%',
                        height: '46px',
                        padding: '0 110px 0 44px',
                        border: '1.5px solid #cbd5e1',
                        borderRadius: '8px',
                        fontSize: '14px',
                        outline: 'none',
                        background: '#fff',
                        boxShadow: '0 1px 2px rgba(0, 0, 0, 0.04)',
                        transition: 'border-color 0.15s ease',
                      }}
                      onFocus={(e) => (e.currentTarget.style.borderColor = '#2563eb')}
                      onBlur={(e) => (e.currentTarget.style.borderColor = '#cbd5e1')}
                    />

                    <div
                      style={{
                        position: 'absolute',
                        right: '12px',
                        top: '50%',
                        transform: 'translateY(-50%)',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                      }}
                    >
                      {patientSearchLoading && (
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '5px',
                            fontSize: '12px',
                            color: '#0284c7',
                            fontWeight: 600,
                          }}
                        >
                          <RefreshCw size={13} className="animate-spin" /> Searching...
                        </div>
                      )}
                      {patientSearchQuery && !patientSearchLoading && (
                        <button
                          type="button"
                          onClick={() => {
                            setPatientSearchQuery('');
                            setPatientSearchResults([]);
                          }}
                          style={{
                            background: '#f1f5f9',
                            border: 'none',
                            borderRadius: '50%',
                            width: '22px',
                            height: '22px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            color: '#64748b',
                            cursor: 'pointer',
                          }}
                          title="Clear search"
                        >
                          <X size={13} />
                        </button>
                      )}
                    </div>

                    {/* Live Results Dropdown */}
                    {patientSearchQuery.trim().length > 0 && (
                      <div
                        style={{
                          position: 'absolute',
                          top: 'calc(100% + 6px)',
                          left: 0,
                          right: 0,
                          zIndex: 100,
                          background: '#fff',
                          border: '1.5px solid #bfdbfe',
                          borderRadius: '10px',
                          maxHeight: '320px',
                          overflowY: 'auto',
                          boxShadow: '0 12px 28px -4px rgba(15, 23, 42, 0.18), 0 4px 10px rgba(0, 0, 0, 0.06)',
                        }}
                      >
                        {patientSearchResults.length > 0 ? (
                          <>
                            <div
                              style={{
                                padding: '9px 14px',
                                background: '#f8fafc',
                                borderBottom: '1px solid #e2e8f0',
                                fontSize: '11px',
                                fontWeight: 700,
                                color: '#64748b',
                                letterSpacing: '0.04em',
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                position: 'sticky',
                                top: 0,
                                zIndex: 2,
                              }}
                            >
                              <span>MATCHING REGISTERED PATIENTS ({patientSearchResults.length})</span>
                              <span style={{ color: '#2563eb', fontWeight: 600 }}>Click patient to select &amp; link</span>
                            </div>
                            {patientSearchResults.map((p) => {
                              const fullName = `${p.first_name} ${p.last_name}`.trim() || 'Patient';
                              const hasAllergy = p.allergies && p.allergies.length > 0 && p.allergies[0] !== 'None';
                              return (
                                <div
                                  key={p.uhid || p.id}
                                  onClick={() => handleSelectPatient(p)}
                                  style={{
                                    padding: '12px 14px',
                                    borderBottom: '1px solid #f1f5f9',
                                    cursor: 'pointer',
                                    display: 'flex',
                                    justifyContent: 'space-between',
                                    alignItems: 'center',
                                    transition: 'background 0.12s ease',
                                  }}
                                  onMouseEnter={(e) => (e.currentTarget.style.background = '#f0f9ff')}
                                  onMouseLeave={(e) => (e.currentTarget.style.background = '#fff')}
                                >
                                  <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                      <span style={{ fontSize: '14px', fontWeight: 700, color: '#0f172a' }}>
                                        {fullName}
                                      </span>
                                      <span
                                        style={{
                                          fontSize: '11px',
                                          fontWeight: 600,
                                          color: '#0369a1',
                                          background: '#e0f2fe',
                                          borderRadius: '4px',
                                          padding: '1px 6px',
                                          fontFamily: MONO_FONT,
                                        }}
                                      >
                                        {p.uhid}
                                      </span>
                                      <span style={{ fontSize: '11px', color: '#64748b' }}>
                                        {p.gender} {p.blood_group ? `· ${p.blood_group}` : ''}
                                      </span>
                                    </div>
                                    {hasAllergy && (
                                      <div
                                        style={{
                                          display: 'flex',
                                          alignItems: 'center',
                                          gap: '4px',
                                          fontSize: '11px',
                                          fontWeight: 600,
                                          color: '#dc2626',
                                        }}
                                      >
                                        <TriangleAlert size={12} /> Allergy alert: {p.allergies?.join(', ')}
                                      </div>
                                    )}
                                  </div>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                    <span style={{ fontSize: '12px', fontWeight: 600, color: '#334155' }}>
                                      📞 {p.phone || 'No phone'}
                                    </span>
                                    <span
                                      style={{
                                        fontSize: '12px',
                                        fontWeight: 700,
                                        color: '#2563eb',
                                        background: '#eff6ff',
                                        borderRadius: '6px',
                                        padding: '5px 12px',
                                        border: '1px solid #bfdbfe',
                                      }}
                                    >
                                      Select &amp; Link →
                                    </span>
                                  </div>
                                </div>
                              );
                            })}
                            <div
                              style={{
                                padding: '10px 14px',
                                background: '#f8fafc',
                                borderTop: '1px solid #e2e8f0',
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                              }}
                            >
                              <span style={{ fontSize: '12px', color: '#64748b' }}>
                                Looking for someone else?
                              </span>
                              <div style={{ display: 'flex', gap: '8px' }}>
                                <button
                                  type="button"
                                  onClick={() => handleUseAsWalkIn(patientSearchQuery)}
                                  style={{
                                    fontSize: '12px',
                                    fontWeight: 600,
                                    color: '#475569',
                                    background: '#fff',
                                    border: '1px solid #cbd5e1',
                                    borderRadius: '6px',
                                    padding: '4px 10px',
                                    cursor: 'pointer',
                                  }}
                                >
                                  Use as Walk-in
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleOpenCreatePatient(patientSearchQuery)}
                                  style={{
                                    fontSize: '12px',
                                    fontWeight: 700,
                                    color: '#2563eb',
                                    background: '#eff6ff',
                                    border: '1px solid #bfdbfe',
                                    borderRadius: '6px',
                                    padding: '4px 10px',
                                    cursor: 'pointer',
                                  }}
                                >
                                  + Create New Patient
                                </button>
                              </div>
                            </div>
                          </>
                        ) : !patientSearchLoading ? (
                          <div style={{ padding: '20px', textAlign: 'center' }}>
                            <div style={{ fontSize: '14px', fontWeight: 700, color: '#1e293b', marginBottom: '4px' }}>
                              No registered patient found matching "{patientSearchQuery}"
                            </div>
                            <div style={{ fontSize: '12px', color: '#64748b', marginBottom: '16px' }}>
                              You can register them in {brandName('North Hospital')} directory right now, or proceed as an OTC walk-in sale.
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'center', gap: '10px', flexWrap: 'wrap' }}>
                              <button
                                type="button"
                                onClick={() => handleOpenCreatePatient(patientSearchQuery)}
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: '6px',
                                  height: '40px',
                                  padding: '0 16px',
                                  borderRadius: '10px',
                                  background: '#2563eb',
                                  color: '#fff',
                                  border: 'none',
                                  fontSize: '14px',
                                  fontWeight: 700,
                                  cursor: 'pointer',
                                  boxShadow: '0 2px 4px rgba(37,99,235,0.2)',
                                }}
                              >
                                <UserPlus size={15} />
                                + Register New Patient "{patientSearchQuery}"
                              </button>
                              <button
                                type="button"
                                onClick={() => handleUseAsWalkIn(patientSearchQuery)}
                                style={{
                                  height: '40px',
                                  padding: '0 16px',
                                  borderRadius: '10px',
                                  background: '#fff',
                                  color: '#334155',
                                  border: '1px solid #cbd5e1',
                                  fontSize: '14px',
                                  fontWeight: 600,
                                  cursor: 'pointer',
                                }}
                              >
                                Continue as Walk-in Customer
                              </button>
                            </div>
                          </div>
                        ) : null}
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                /* Selected Linked Patient Card */
                <div
                  style={{
                    padding: '18px 20px',
                    background: '#f0fdf4',
                    borderRadius: '12px',
                    border: '1.5px solid #86efac',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px',
                    boxShadow: '0 2px 6px rgba(22,163,74,0.06)',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
                      <div
                        style={{
                          width: '38px',
                          height: '38px',
                          borderRadius: '50%',
                          background: '#dcfce7',
                          color: '#16a34a',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          marginTop: '2px',
                        }}
                      >
                        <CheckCircle2 size={22} />
                      </div>
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                          <span style={{ fontSize: '16px', fontWeight: 800, color: '#14532d' }}>
                            {selectedPatient.first_name} {selectedPatient.last_name}
                          </span>
                          <span
                            style={{
                              fontSize: '12px',
                              fontWeight: 700,
                              color: '#15803d',
                              background: '#dcfce7',
                              borderRadius: '4px',
                              padding: '2px 8px',
                              fontFamily: MONO_FONT,
                            }}
                          >
                            {selectedPatient.uhid}
                          </span>
                          <span
                            style={{
                              fontSize: '11px',
                              fontWeight: 700,
                              color: '#047857',
                              background: '#ecfdf5',
                              border: '1px solid #a7f3d0',
                              borderRadius: '4px',
                              padding: '1px 6px',
                            }}
                          >
                            ✓ Registered Hospital Patient
                          </span>
                        </div>
                        <div style={{ fontSize: '12px', color: '#374151', marginTop: '4px' }}>
                          Phone: <strong>+91 {selectedPatient.phone || 'N/A'}</strong> · Gender: <strong>{selectedPatient.gender}</strong>
                          {selectedPatient.blood_group ? ` · Blood Group: ${selectedPatient.blood_group}` : ''}
                          {customerAge ? ` · Age: ${customerAge} yrs` : ''}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleUnlinkPatient}
                      style={{
                        height: '32px',
                        padding: '0 12px',
                        background: '#fff',
                        border: '1px solid #cbd5e1',
                        borderRadius: '8px',
                        color: '#dc2626',
                        cursor: 'pointer',
                        fontSize: '13px',
                        fontWeight: 700,
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                      }}
                    >
                      <X size={13} /> Change / Search Another
                    </button>
                  </div>

                  {selectedPatient.allergies && selectedPatient.allergies.length > 0 && selectedPatient.allergies[0] !== 'None' && (
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                        padding: '8px 12px',
                        background: '#fef2f2',
                        border: '1px solid #fecaca',
                        borderRadius: '6px',
                        color: '#dc2626',
                        fontSize: '12px',
                        fontWeight: 600,
                      }}
                    >
                      <TriangleAlert size={15} /> Documented Patient Allergies: {selectedPatient.allergies.join(', ')} (Pharmacist warning)
                    </div>
                  )}
                </div>
              )}
    </>
  );
};
