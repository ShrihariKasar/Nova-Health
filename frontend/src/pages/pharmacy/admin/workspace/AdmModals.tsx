// Pharmacy · admin · AdmModals (split from PharmacyAdminWorkspace.tsx with no change in behaviour; docs/HEALTHRAY_GAP.md section 21, phase P0).
import React from 'react';
import { Search, Check, X } from 'lucide-react';
import type { PharmacyAdmin } from './usePharmacyAdmin';

export const AdmAssignShiftModal: React.FC<{ w: PharmacyAdmin }> = ({ w }) => {
  const { assigningShift, handleSaveShiftAssignment, isAssignModalOpen, selectedStaffToAssign, setIsAssignModalOpen, setSelectedStaffToAssign, setShiftAssignNote, shiftAssignNote, staffList } = w;
  return (
    <>
      {isAssignModalOpen && assigningShift && (
        <div
          onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setIsAssignModalOpen(false); } }}
          className="pa-backdrop"
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}
        >
          <div className="pa-pop" role="dialog" aria-modal="true" aria-label="Assign shift coverage" style={{ background: '#fff', borderRadius: '14px', width: '480px', maxWidth: '90%', padding: '24px', boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <div>
                <h3 style={{ fontSize: '18px', fontWeight: 700, color: '#111827', margin: 0 }}>Assign Shift Coverage</h3>
                <p style={{ fontSize: '13px', color: '#6b7280', margin: '2px 0 0' }}>
                  {assigningShift.area} · {assigningShift.slot} ({assigningShift.day})
                </p>
              </div>
              <button onClick={() => setIsAssignModalOpen(false)} aria-label="Close" style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#9ca3af' }}>
                <X size={20} />
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#374151', marginBottom: '6px' }}>
                  Select Staff Members (Required: {assigningShift.need})
                </label>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '160px', overflowY: 'auto', border: '1px solid #e5e7eb', borderRadius: '8px', padding: '8px' }}>
                  {staffList.map((s, sIdx) => {
                    const isSelected = selectedStaffToAssign.includes(s.name);
                    return (
                      <button
                        type="button"
                        key={s.id}
                        role="checkbox"
                        aria-checked={isSelected}
                        autoFocus={sIdx === 0}
                        onClick={() => {
                          if (isSelected) {
                            setSelectedStaffToAssign(selectedStaffToAssign.filter(name => name !== s.name));
                          } else {
                            setSelectedStaffToAssign([...selectedStaffToAssign, s.name]);
                          }
                        }}
                        style={{ width: '100%', textAlign: 'left', display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 10px', borderRadius: '6px', cursor: 'pointer', border: 'none', background: isSelected ? '#eff6ff' : 'transparent' }}
                      >
                        <span>
                          <span style={{ display: 'block', fontSize: '14px', fontWeight: 600, color: '#111827' }}>{s.name}</span>
                          <span style={{ display: 'block', fontSize: '12px', color: '#6b7280' }}>{s.role} · {s.status}</span>
                        </span>
                        {isSelected && <Check size={16} color="#2563eb" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#374151', marginBottom: '6px' }}>
                  Governance / Handover Notes
                </label>
                <input
                  type="text"
                  value={shiftAssignNote}
                  onChange={e => setShiftAssignNote(e.target.value)}
                  placeholder="e.g. Assigned by the Pharmacy Admin"
                  style={{ width: '100%', height: '38px', padding: '0 12px', border: '1px solid #e5e7eb', borderRadius: '8px', fontSize: '13px', outline: 'none' }}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '12px' }}>
                <button
                  onClick={() => setIsAssignModalOpen(false)}
                  style={{ height: '40px', padding: '0 16px', borderRadius: '10px', background: '#fff', border: '1px solid #d1d5db', fontSize: '14px', fontWeight: 600, cursor: 'pointer' }}
                >
                  Cancel
                </button>
                <button
                  onClick={handleSaveShiftAssignment}
                  style={{ height: '40px', padding: '0 16px', borderRadius: '10px', background: '#2563eb', color: '#fff', border: 'none', fontSize: '14px', fontWeight: 600, cursor: 'pointer' }}
                >
                  Save Assignment
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export const AdmShortcutsModal: React.FC<{ w: PharmacyAdmin }> = ({ w }) => {
  const { isShortcutsOpen, setIsShortcutsOpen } = w;
  return (
    <>
      {isShortcutsOpen && (
        <div
          onClick={() => setIsShortcutsOpen(false)}
          onKeyDown={e => { if (e.key === 'Escape') setIsShortcutsOpen(false); }}
          className="pa-backdrop"
          style={{ position: 'fixed', inset: 0, background: 'rgba(17,24,39,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}
        >
          <div className="pa-pop" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts" onClick={e => e.stopPropagation()} style={{ background: '#ffffff', borderRadius: '12px', width: '520px', maxWidth: '92%', padding: '24px', boxShadow: '0 20px 25px -5px rgba(0,0,0,0.1)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h3 style={{ fontSize: '20px', fontWeight: 600, color: '#111827', margin: 0 }}>Keyboard shortcuts</h3>
              <button type="button" autoFocus onClick={() => setIsShortcutsOpen(false)} aria-label="Close" style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#6b7280', padding: '4px' }}>
                <X size={20} />
              </button>
            </div>
            {[
              ['Alt+1 … Alt+8', 'Open a sidebar section (Overview … Department settings)'],
              ['/', 'Search the current list'],
              ['↑ ↓  ·  Home End', 'Move through the list'],
              ['Enter', 'Edit profile (Staff) · Assign staff (Duty scheduling) · Open details'],
              ['Esc', 'Clear search · close dialogs and menus'],
              ['Alt+N', 'Add staff (Staff & roster)'],
              ['Alt+L', 'Audit logs'],
              ['Alt+P', 'Account menu'],
              ['?', 'Show this list'],
            ].map(([k, d]) => (
              <div key={k} style={{ display: 'flex', justifyContent: 'space-between', gap: '16px', padding: '10px 0', borderBottom: '1px solid #f3f4f6', fontSize: '14px' }}>
                <span style={{ color: '#374151' }}>{d}</span>
                <span className="pa-kbd" style={{ fontSize: '12px', alignSelf: 'center' }}>{k}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
};
