// Stock postings link (central inventory plan §10, phase 5) — the Accounts side of /inventory/accounts-link.
// Mappings and cost centres are set and approved here; the posting switches are shown, never changed, from the screen.
import api from './api';

export { serverMessage } from './inventoryService';

export interface SpAccount { id: string; code: string; name: string; type: string; active: boolean; test: boolean }
export interface SpCostCenter { id: string; code: string; name: string; active: boolean }
export type SpStatus = 'READY' | 'PENDING' | 'ERROR';

export interface SpRole {
  role: string; label: string; category: string; categoryLabel: string; allowedTypes: string[]; purpose: string;
  postedByRules: boolean; account: SpAccount | null; costCenter: SpCostCenter | null; approval: string;
  setBy: string | null; setAt: string | null; approvedBy: string | null; status: SpStatus; issues: string[];
}
export interface SpDepartment {
  id: string; code: string; name: string; costCenter: SpCostCenter | null; approval: string; setBy: string | null;
  approvedBy: string | null; status: SpStatus; issues: string[];
}
export interface SpIssue { kind: string; key: string; severity: 'error' | 'pending'; message: string }
export interface SpPosting {
  id: string; day: string; status: string; debit: string; credit: string; test: boolean; journal: string | null; error: string;
  reversal: string | null; reversalReason: string; runBy: string | null; runAt: string;
}
export interface SpChange {
  id: string; kind: string; key: string; action: string; previous: Record<string, string | null>; new: Record<string, string | null>;
  reason: string; by: string | null; at: string;
}
export interface SpLink {
  switches: { postingsEnabled: boolean; productionApproved: boolean };
  canConfigure: boolean; canApprove: boolean;
  roles: SpRole[]; departments: SpDepartment[]; issues: SpIssue[];
  decisions: { id: string; label: string; status: string }[];
  accounts: SpAccount[]; costCenters: SpCostCenter[];
  postings: SpPosting[]; history: SpChange[];
}
export interface SpReport {
  period: { from: string; to: string };
  status: 'RECONCILED' | 'DISCREPANCY' | 'NOT_STARTED';
  ledger: { opening: string; movements: Record<string, string>; expected_closing: string; closing: string; roll_forward_difference: string };
  gl_stock: string | null; difference: string | null; unposted_days: string[]; unposted_stock_value: string;
  blocked: { day: string; error: string }[]; duplicates: { day: string; journals: string[] }[];
  invalid_journals: { day: string; journal: string; problems: string[] }[]; configuration_errors: SpIssue[];
  days: { day: string; status: string; error: string; journal: string | null }[]; causes: string[];
}

const BASE = '/inventory/accounts-link';

export const stockPostingsService = {
  load: async (): Promise<SpLink> => (await api.get(BASE)).data,
  report: async (from: string, to: string): Promise<SpReport> => (await api.get(`${BASE}/reconciliation`, { params: { from, to } })).data,
  setMapping: async (role: string, accountId: string | null, costCenterId: string | null, reason: string) =>
    (await api.post(`${BASE}/mappings`, { role, accountId, costCenterId, reason })).data,
  setCostCentre: async (departmentId: string, costCenterId: string | null, reason: string) =>
    (await api.post(`${BASE}/cost-centres`, { departmentId, costCenterId, reason })).data,
  approve: async (kind: 'ROLE_MAP' | 'DEPT_COST_CENTER', key: string, reason: string) =>
    (await api.post(`${BASE}/approve`, { kind, key, reason })).data,
};
