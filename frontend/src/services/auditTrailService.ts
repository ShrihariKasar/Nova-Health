// Hospital Admin audit trail (hospital-admin plan, phase 6): one search over every audit log, read-only.
import api from './api';

type Raw = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface AuditEvent {
  source: string; sourceName: string; id: string; at: string; department: string; departmentName: string; action: string; title: string;
  detail: string; actor: string; actorRole: string; reference: string; severity: string; sensitive: boolean;
}
export interface AuditFilters { from: string; to: string; department: string; actor: string; q: string; sensitive: boolean }
export interface AuditResult {
  from: string; to: string; total: number; totalAll: number; shown: number; sensitive: number; byDepartment: Record<string, number>; unavailable: string[]; capped: string[];
  rows: AuditEvent[]; departments: { code: string; name: string }[];
  integrity?: { accounts: { valid: boolean; checked: number; brokenAt: number | null } | null; billing: { valid: boolean; checked: number; brokenAt: number | null } | null };
}

const params = (f: AuditFilters) => ({ from: f.from, to: f.to, department: f.department || undefined, actor: f.actor || undefined, q: f.q || undefined, sensitive: f.sensitive ? '1' : undefined });
const chain = (c: Raw | null) => (c ? { valid: !!c.valid, checked: Number(c.checked || 0), brokenAt: c.broken_at ?? null } : null);

export const auditTrailService = {
  async search(f: AuditFilters, integrity = false): Promise<AuditResult> {
    const d = (await api.get('/organization/audit-trail', { params: { ...params(f), integrity: integrity ? '1' : undefined } })).data;
    return {
      from: d.from, to: d.to, total: d.total, totalAll: d.total_all, shown: d.shown, sensitive: d.sensitive, byDepartment: d.by_department || {}, unavailable: d.unavailable || [],
      capped: d.capped || [], departments: d.departments || [],
      rows: (d.rows || []).map((r: Raw) => ({
        source: r.source, sourceName: r.source_name, id: r.id, at: r.at, department: r.department, departmentName: r.department_name, action: r.action,
        title: r.title, detail: r.detail || '', actor: r.actor || 'System', actorRole: r.actor_role || '', reference: r.reference || '', severity: r.severity || '', sensitive: !!r.sensitive,
      })),
      integrity: d.integrity ? { accounts: chain(d.integrity.accounts), billing: chain(d.integrity.billing) } : undefined,
    };
  },
  /** Downloads the CSV (the server records the export in the audit log). */
  async exportCsv(f: AuditFilters): Promise<void> {
    const res = await api.get('/organization/audit-trail', { params: { ...params(f), export: 'csv' }, responseType: 'blob' });
    const url = URL.createObjectURL(res.data as Blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `audit-${f.from}-to-${f.to}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  },
};
