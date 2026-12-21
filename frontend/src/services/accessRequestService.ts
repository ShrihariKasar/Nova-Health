// Posting requests (doctor-access plan, Phase 5). HR raises, the Hospital Admin decides in the approvals inbox.
// Rules on the server: backend/apps/organization/access_requests.py.
import api from './api';

export type AccessRequestKind = 'ASSIGN' | 'CHANGE_JOB' | 'END';

export interface AccessRequest {
  id: string; kind: AccessRequestKind; kindLabel: string;
  user: { id: string; name: string; role: string; roleLabel: string };
  department: { code: string; name: string };
  job: string; jobLabel: string; effectiveFrom: string | null; reason: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN'; statusLabel: string;
  raisedBy: string; raisedAt: string; decidedBy: string; decidedAt: string | null; decisionNote: string;
  appliedAt: string | null; applyError: string; scheduled: boolean;
}

export interface AccessRequestOptions {
  staff: { id: string; name: string; role: string; roleLabel: string; postings: { code: string; name: string; job: string; jobLabel: string }[] }[];
  departments: { code: string; name: string; jobs: { job: string; label: string; roles: string[] }[] }[];
}

export const accessRequestService = {
  list: async () => (await api.get<{ requests: AccessRequest[]; options: AccessRequestOptions | null }>('/organization/access-requests')).data,
  raise: async (body: { kind: AccessRequestKind; userId: string; department: string; job?: string; effectiveFrom?: string; reason: string }) =>
    (await api.post<AccessRequest>('/organization/access-requests', body)).data,
  withdraw: async (id: string) => (await api.post<AccessRequest>(`/organization/access-requests/${id}/withdraw`, {})).data,
};

export const accessRequestError = (e: unknown) =>
  (e as { response?: { data?: { error?: string } } })?.response?.data?.error || 'Something went wrong. Try again.';
