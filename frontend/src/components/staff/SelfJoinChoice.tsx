// Step 19 B1/B2: the department, role and (for a doctor) licence number an approver gives a self-asked joiner. Shared by
// the Hospital Admin's and HR's joining dialogs; the lists come from the server (selfJoin.ts).
import React from 'react';
import { HmsField, INPUT } from '../hms';
import { rolesFor } from './selfJoin';
import type { SelfJoinPick, SelfRoleChoice } from './selfJoin';

export const SelfJoinChoice: React.FC<{
  choices: SelfRoleChoice[];
  value: SelfJoinPick;
  onChange: (next: SelfJoinPick) => void;
  /** what the person said they do, shown as a hint */
  designation?: string;
  idPrefix: string;
}> = ({ choices, value, onChange, designation, idPrefix }) => {
  const roles = rolesFor(choices, value.departmentCode);
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px', marginBottom: '12px' }}>
      <HmsField label="Department" htmlFor={`${idPrefix}-dept`} required hint={designation ? `They said: ${designation}` : undefined}>
        <select id={`${idPrefix}-dept`} style={INPUT} value={value.departmentCode}
          onChange={(e) => onChange({ departmentCode: e.target.value, role: '', licenseNumber: value.licenseNumber })}>
          <option value="">Choose…</option>
          {choices.map((d) => <option key={d.department} value={d.department}>{d.departmentName}</option>)}
        </select>
      </HmsField>
      <HmsField label="Role" htmlFor={`${idPrefix}-role`} required hint={value.departmentCode ? undefined : 'Choose the department first'}>
        <select id={`${idPrefix}-role`} style={INPUT} value={value.role} disabled={!value.departmentCode}
          onChange={(e) => onChange({ ...value, role: e.target.value })}>
          <option value="">Choose…</option>
          {roles.map((r) => <option key={r.role} value={r.role}>{r.label}</option>)}
        </select>
      </HmsField>
      {value.role === 'DOCTOR' && (
        <HmsField label="Medical licence number" htmlFor={`${idPrefix}-licence`} required hint="A doctor's login needs it">
          <input id={`${idPrefix}-licence`} style={INPUT} value={value.licenseNumber} maxLength={80}
            onChange={(e) => onChange({ ...value, licenseNumber: e.target.value })} />
        </HmsField>
      )}
    </div>
  );
};
