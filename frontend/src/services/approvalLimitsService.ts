// Approval limits register (hospital-admin plan, phase 5): every money limit in the hospital with its approval state.
// Hospital management or Finance proposes; only Finance approves (never the proposer). Unapproved amounts are provisional.
import api from './api';

type Raw = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface LimitDecision {
  id: string; value: Raw; previousValue: Raw | null; status: string; reason: string; proposedBy: string; proposedById: string; proposedAt: string;
  decidedBy: string | null; decidedAt: string | null; decisionNote: string; consultedWith: string;
}
export interface LimitRow {
  source: string; key: string; department: string; departmentName: string; label: string; value: Raw; display: string; shape: string;
  status: 'provisional' | 'proposed' | 'approved'; changedSinceApproval: boolean; approved: LimitDecision | null; proposal: LimitDecision | null; canDecide: boolean;
}
export interface Authority { key: string; label: string; note: string; roles: { role: string; label: string }[]; holders: { id: string; name: string; role: string }[] }
export interface LimitsRegister {
  rows: LimitRow[]; rulesInCode: { label: string; where: string; note: string }[];
  counts: { provisional: number; proposed: number; approved: number; all: number }; canPropose: boolean; canApprove: boolean; authorities: Authority[];
}

const dec = (d: Raw | null): LimitDecision | null => (d ? {
  id: d.id, value: d.value, previousValue: d.previous_value, status: d.status, reason: d.reason, proposedBy: d.proposed_by, proposedById: d.proposed_by_id,
  proposedAt: d.proposed_at, decidedBy: d.decided_by, decidedAt: d.decided_at, decisionNote: d.decision_note, consultedWith: d.consulted_with,
} : null);

const map = (d: Raw): LimitsRegister => ({
  rows: (d.rows || []).map((r: Raw) => ({
    source: r.source, key: r.key, department: r.department, departmentName: r.department_name, label: r.label, value: r.value, display: r.display,
    shape: r.shape, status: r.status, changedSinceApproval: !!r.changed_since_approval, approved: dec(r.approved), proposal: dec(r.proposal), canDecide: !!r.can_decide,
  })),
  rulesInCode: d.rules_in_code || [], counts: d.counts, canPropose: !!d.can_propose, canApprove: !!d.can_approve, authorities: d.authorities || [],
});

const post = async (body: Raw) => map((await api.post('/organization/approval-limits', body)).data);

export const approvalLimitsService = {
  async get(): Promise<LimitsRegister> { return map((await api.get('/organization/approval-limits')).data); },
  propose: (row: LimitRow, value: Raw | null, reason: string) => post({ action: 'propose', source: row.source, key: row.key, value, reason }),
  decide: (id: string, approve: boolean, note: string, consultedWith: string) => post({ action: approve ? 'approve' : 'reject', id, note, consulted_with: consultedWith }),
  withdraw: (id: string) => post({ action: 'withdraw', id }),
};
