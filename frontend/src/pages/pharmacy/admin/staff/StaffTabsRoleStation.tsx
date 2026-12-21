// Pharmacy · admin · staff pop-up · StaffTabsRoleStation (split from PharmacyStaffModal.tsx with no change in behaviour; docs/HEALTHRAY_GAP.md section 21, phase P0).
import React from 'react';
import { Award, Clock } from 'lucide-react';
import type { StaffForm } from './useStaffForm';

export const StaffTabProfessional: React.FC<{ w: StaffForm }> = ({ w }) => {
  const { designation, experienceYears, licenseNumber, modalTab, qualification, role, setDesignation, setExperienceYears, setLicenseNumber, setQualification, setRole } = w;
  return (
    <>
      {modalTab === 'professional' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '16px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#374151', marginBottom: '6px' }}>
                      Pharmacy Role / Cadre *
                    </label>
                    <select
                      value={role}
                      onChange={e => setRole(e.target.value)}
                      style={{ width: '100%', height: '38px', padding: '0 12px', border: '1px solid #d1d5db', borderRadius: '8px', fontSize: '13px', outline: 'none', backgroundColor: '#fff' }}
                    >
                      <option value="OPD Pharmacist">OPD Pharmacist (Outpatient Dispensing)</option>
                      <option value="IPD Pharmacist">IPD Pharmacist (Inpatient Ward Supply)</option>
                      <option value="Inventory Manager">Inventory Manager (Central Medical Store & PR/GRN)</option>
                      <option value="Clinical Pharmacist">Clinical Pharmacist / Narcotics Vault Custodian</option>
                      <option value="Pharmacy Tech">Pharmacy Technician (Staging & Assembly)</option>
                      <option value="Pharmacy Admin">Pharmacy Department Admin (Chief Pharmacist)</option>
                    </select>
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#374151', marginBottom: '6px' }}>
                      Designation
                    </label>
                    <input
                      type="text"
                      value={designation}
                      onChange={e => setDesignation(e.target.value)}
                      placeholder="e.g. Senior Dispensing Pharmacist"
                      style={{ width: '100%', height: '38px', padding: '0 12px', border: '1px solid #d1d5db', borderRadius: '8px', fontSize: '13px', outline: 'none' }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#374151', marginBottom: '6px' }}>
                      Qualification
                    </label>
                    <select
                      value={qualification}
                      onChange={e => setQualification(e.target.value)}
                      style={{ width: '100%', height: '38px', padding: '0 12px', border: '1px solid #d1d5db', borderRadius: '8px', fontSize: '13px', outline: 'none', backgroundColor: '#fff' }}
                    >
                      <option value="Pharm.D">Pharm.D (Doctor of Pharmacy)</option>
                      <option value="M.Pharm">M.Pharm (Pharmacology / Clinical)</option>
                      <option value="B.Pharm">B.Pharm (Bachelor of Pharmacy)</option>
                      <option value="D.Pharm">D.Pharm (Diploma in Pharmacy)</option>
                    </select>
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#374151', marginBottom: '6px' }}>
                      State Pharmacy Council License Number *
                    </label>
                    <input
                      type="text"
                      value={licenseNumber}
                      onChange={e => setLicenseNumber(e.target.value)}
                      placeholder="e.g. SPC-MH-2022-8821"
                      style={{ width: '100%', height: '38px', padding: '0 12px', border: '1px solid #d1d5db', borderRadius: '8px', fontSize: '13px', outline: 'none' }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#374151', marginBottom: '6px' }}>
                      Hospital Pharmacy Experience (Years)
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="40"
                      value={experienceYears}
                      onChange={e => setExperienceYears(parseInt(e.target.value, 10) || 0)}
                      style={{ width: '100%', height: '38px', padding: '0 12px', border: '1px solid #d1d5db', borderRadius: '8px', fontSize: '13px', outline: 'none' }}
                    />
                  </div>
                </div>

                <div
                  style={{
                    padding: '12px 16px',
                    backgroundColor: '#f8fafc',
                    border: '1px solid #e2e8f0',
                    borderRadius: '10px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px'
                  }}
                >
                  <Award size={18} color="#2563eb" />
                  <span style={{ fontSize: '13px', color: '#475569' }}>
                    Registration details are verified against the State Drugs Control Administration registry.
                  </span>
                </div>
              </div>
            )}
    </>
  );
};

export const StaffTabStationing: React.FC<{ w: StaffForm }> = ({ w }) => {
  const { assignedArea, assignedShift, modalTab, setAssignedArea, setAssignedShift, setShiftTarget, setSlaTat, shiftTarget, slaTat } = w;
  return (
    <>
      {modalTab === 'stationing' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '16px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#374151', marginBottom: '6px' }}>
                      Primary Physical Service Point / Area *
                    </label>
                    <select
                      value={assignedArea}
                      onChange={e => setAssignedArea(e.target.value)}
                      style={{ width: '100%', height: '38px', padding: '0 12px', border: '1px solid #d1d5db', borderRadius: '8px', fontSize: '13px', outline: 'none', backgroundColor: '#fff' }}
                    >
                      <option value="OPD Counter 1">OPD Counter 1 (High-Velocity Walk-in)</option>
                      <option value="OPD Counter 2">OPD Counter 2 (Consultation Dispensing)</option>
                      <option value="Central IPD store">Central IPD Store (Ward Supply Requisitions)</option>
                      <option value="Central store">Central Store / Warehouse (Procurement & Staging)</option>
                      <option value="Emergency Satellite">Emergency Satellite (Trauma & STAT Orders)</option>
                      <option value="Narcotics Vault Safe">Vault Safe A / B (Controlled Drugs Section)</option>
                    </select>
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#374151', marginBottom: '6px' }}>
                      Assigned Shift Window *
                    </label>
                    <select
                      value={assignedShift}
                      onChange={e => setAssignedShift(e.target.value)}
                      style={{ width: '100%', height: '38px', padding: '0 12px', border: '1px solid #d1d5db', borderRadius: '8px', fontSize: '13px', outline: 'none', backgroundColor: '#fff' }}
                    >
                      <option value="07:00–15:00">Morning Shift (07:00 – 15:00)</option>
                      <option value="08:00–16:00">General Day Shift (08:00 – 16:00)</option>
                      <option value="09:00–17:00">Store Day Shift (09:00 – 17:00)</option>
                      <option value="15:00–23:00">Evening Shift (15:00 – 23:00)</option>
                      <option value="23:00–07:00">Night Emergency Shift (23:00 – 07:00)</option>
                    </select>
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#374151', marginBottom: '6px' }}>
                      Shift Target (Prescriptions / Tasks)
                    </label>
                    <input
                      type="number"
                      min="10"
                      max="200"
                      value={shiftTarget}
                      onChange={e => setShiftTarget(parseInt(e.target.value, 10) || 60)}
                      style={{ width: '100%', height: '38px', padding: '0 12px', border: '1px solid #d1d5db', borderRadius: '8px', fontSize: '13px', outline: 'none' }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#374151', marginBottom: '6px' }}>
                      Target Turnaround SLA
                    </label>
                    <input
                      type="text"
                      value={slaTat}
                      onChange={e => setSlaTat(e.target.value)}
                      placeholder="e.g. 6.2 min"
                      style={{ width: '100%', height: '38px', padding: '0 12px', border: '1px solid #d1d5db', borderRadius: '8px', fontSize: '13px', outline: 'none' }}
                    />
                  </div>
                </div>

                <div
                  style={{
                    padding: '12px 16px',
                    backgroundColor: '#eff6ff',
                    border: '1px solid #bfdbfe',
                    borderRadius: '10px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px'
                  }}
                >
                  <Clock size={18} color="#2563eb" />
                  <span style={{ fontSize: '13px', color: '#1e40af' }}>
                    Assigning a service point immediately updates the live duty schedule at /department/pharmacy?tab=schedule.
                  </span>
                </div>
              </div>
            )}
    </>
  );
};
