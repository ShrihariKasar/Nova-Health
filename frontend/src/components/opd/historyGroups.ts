// Grouping of the Patient history (grouping plan, 17 Dec 2026). Pure functions, no imports at run time, so the checks
// can run them. An entry that happened during a stay sits only inside that stay (by stayId = the stay's admissionId);
// one whose stay is not in the list stands on its own. Groups: by department (default), month or year; the newest group
// first, entries newest first, a stay's own entries newest first. "Show" narrows to one department.
import type { HistoryEntry } from '../../services/patientHistoryService';

export type GroupBy = 'department' | 'month' | 'year';

export interface HistoryNode {
  entry: HistoryEntry;
  children: HistoryEntry[];
}

export interface HistoryGroup {
  key: string;
  label: string;
  /** entries in the group, a stay's own entries included */
  count: number;
  items: HistoryNode[];
}

const time = (e: HistoryEntry) => new Date(e.at).getTime();
const newestFirst = (a: HistoryEntry, b: HistoryEntry) => time(b) - time(a);

/** Top-level entries with their stay's entries nested under them */
export const nest = (entries: HistoryEntry[]): HistoryNode[] => {
  const stays = new Set(entries.filter((e) => e.kind === 'STAY' && e.extra.admissionId).map((e) => String(e.extra.admissionId)));
  const inside = (e: HistoryEntry) => e.kind !== 'STAY' && !!e.stayId && stays.has(e.stayId);
  const kids = new Map<string, HistoryEntry[]>();
  for (const e of entries) {
    if (inside(e)) kids.set(e.stayId as string, [...(kids.get(e.stayId as string) || []), e]);
  }
  return entries
    .filter((e) => !inside(e))
    .sort(newestFirst)
    .map((entry) => ({
      entry,
      children: entry.kind === 'STAY' ? (kids.get(String(entry.extra.admissionId)) || []).sort(newestFirst) : [],
    }));
};

const groupOf = (e: HistoryEntry, by: GroupBy): { key: string; label: string } => {
  if (by === 'department') return { key: e.department || 'Other', label: e.department || 'Other' };
  const d = new Date(e.at);
  if (by === 'year') return { key: String(d.getFullYear()), label: String(d.getFullYear()) };
  return { key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, label: d.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }) };
};

export const groupEntries = (entries: HistoryEntry[], by: GroupBy, show: string): HistoryGroup[] => {
  const nodes = nest(entries).filter((n) => show === 'all' || n.entry.department === show);
  const groups = new Map<string, HistoryGroup & { newest: number }>();
  for (const n of nodes) {
    const { key, label } = groupOf(n.entry, by);
    const g = groups.get(key) || { key, label, count: 0, items: [], newest: 0 };
    g.items.push(n);
    g.count += 1 + n.children.length;
    g.newest = Math.max(g.newest, time(n.entry), ...n.children.map(time));
    groups.set(key, g);
  }
  return [...groups.values()].sort((a, b) => b.newest - a.newest).map(({ newest: _newest, ...g }) => g);
};

/** The departments in this history for the Show dropdown: each with its count (a stay's entries included), newest first */
export const departmentCounts = (entries: HistoryEntry[]): { name: string; count: number }[] =>
  groupEntries(entries, 'department', 'all').map((g) => ({ name: g.label, count: g.count }));
