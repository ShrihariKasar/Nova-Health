// Inventory · department admin · new look (docs/HEALTHRAY_GAP.md section 22, phase I7): the Approvals desk table (every
// decision waiting, overdue first) and the "needs attention" chip (the old red ledger banner moves into it).
// Pure rules, no React, no server calls.
import type { HmsState } from '../../../components/hms/HmsParts';
import type { Approval, ApprovalKind } from './useDeptAdminData';

/** The kind of document, as a pill: same colours as the old badges (requisition blue, purchase amber, emergency red, count grey). */
const KIND_PILL: Record<ApprovalKind, { label: string; state: HmsState }> = {
  requisition: { label: 'Requisition', state: 'new' },
  purchase: { label: 'Purchase request', state: 'waiting' },
  emergency: { label: 'Emergency purchase', state: 'danger' },
  count: { label: 'Count', state: 'neutral' },
};

export interface AdminWork extends Approval {
  pill: { label: string; state: HmsState };
  action: string;
}

/** Every decision waiting: overdue first, then the queue's own order (oldest first). */
export const adminQueue = (approvals: Approval[] | null): AdminWork[] =>
  (approvals || [])
    .map((a, i) => ({ a, i }))
    .sort((x, y) => Number(y.a.overdue) - Number(x.a.overdue) || x.i - y.i)
    .map(({ a }) => ({
      ...a,
      pill: a.overdue ? { label: 'Overdue', state: 'danger' as HmsState } : KIND_PILL[a.kind],
      action: a.needsFinance ? 'Finance decides' : 'Decide',
    }));

export interface AdminAttentionItem {
  key: string;
  tone: 'red' | 'amber';
  text: string;
  go: { tab: string; filter?: string };
}
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The header's "needs attention" chip. */
export const adminAttention = (t: { ledgerProblems: number; overdue: number; overBudget: number; splits: number; belowMin: number }): AdminAttentionItem[] => {
  const items: AdminAttentionItem[] = [];
  if (t.ledgerProblems) items.push({ key: 'ledger', tone: 'red', text: `Stock ledger disagrees (${plural(t.ledgerProblems, 'problem', 'problems')})`, go: { tab: 'performance' } });
  if (t.overdue) items.push({ key: 'overdue', tone: 'red', text: `${plural(t.overdue, 'approval', 'approvals')} overdue`, go: { tab: 'approvals' } });
  if (t.overBudget) items.push({ key: 'budget', tone: 'red', text: `${plural(t.overBudget, 'department', 'departments')} over budget`, go: { tab: 'budgets' } });
  if (t.splits) items.push({ key: 'splits', tone: 'amber', text: `${plural(t.splits, 'requisition', 'requisitions')} flagged as a possible split`, go: { tab: 'approvals', filter: 'requisition' } });
  if (t.belowMin) items.push({ key: 'rules', tone: 'amber', text: `${plural(t.belowMin, 'reorder rule', 'reorder rules')} below minimum`, go: { tab: 'rules' } });
  return items;
};
