// Hospital Admin · new look (docs/HEALTHRAY_GAP.md section 25, phase HA1): six rail pages in place of the 16-item
// sidebar (Home, Approvals, People & access, Hospital setup, Finance & reports, Governance); the old menu pages sit under
// each as sub-tabs. Also the one main button (Approvals), the "Today's work" rows on Home, the "needs attention" items,
// sentence-case pills, the building pill and the bed cards on Campus & beds. Pure rules, no React.
import type { HmsBedState } from '../../components/hms/HmsParts';

export type HaPage = 'home' | 'approvals' | 'people' | 'setup' | 'finance' | 'governance';
/** Rail order. */
export const HA_PAGES: HaPage[] = ['home', 'approvals', 'people', 'setup', 'finance', 'governance'];

export const HA_PAGE_TITLE: Record<HaPage, string> = {
  home: 'Home',
  approvals: 'Approvals',
  people: 'People & access',
  setup: 'Hospital setup',
  finance: 'Finance & reports',
  governance: 'Governance',
};

export const HA_PAGE_DESCRIPTION: Record<HaPage, string> = {
  home: "What waits for you today, and today's activity across every department.",
  approvals: 'Requests from every department that need a decision, with the ones sent up to you first.',
  people: 'Staff logins, joining requests, roles, approval limits and inventory permissions.',
  setup: 'Onboarding, the hospital profile and licences, buildings, wards and beds, departments and who is on duty.',
  finance: "The hospital's money at a glance and the monthly report. Approvals stay with Accounts.",
  governance: 'Who did what and when, and the notifications sent to patients and staff.',
};

/** The old menu pages (tab values) under each rail page, in today's order, with the old names. */
const SECTIONS: Record<HaPage, { key: string; label: string }[]> = {
  home: [{ key: 'overview', label: 'Hospital overview' }],
  approvals: [{ key: 'approvals', label: 'Approvals' }],
  people: [
    { key: 'accounts', label: 'Staff & logins' },
    { key: 'joining', label: 'Joining requests' },
    { key: 'access', label: 'Roles & permissions' },
    { key: 'limits', label: 'Approval limits' },
    { key: 'invperm', label: 'Inventory permissions' },
  ],
  setup: [
    { key: 'onboarding', label: 'Onboarding' },
    { key: 'profile', label: 'Hospital profile' },
    { key: 'campus', label: 'Campus & beds' },
    { key: 'departments', label: 'Departments' },
    { key: 'staff', label: 'Staff on duty' },
  ],
  finance: [{ key: 'finance', label: 'Finance summary' }, { key: 'reports', label: 'Monthly report' }],
  governance: [{ key: 'audit', label: 'Audit trail' }, { key: 'messaging', label: 'Notifications & messaging' }],
};

/** The rail page an old page belongs to; anything unknown opens Home. */
export const haPageOf = (tab: string): HaPage => HA_PAGES.find((p) => SECTIONS[p].some((s) => s.key === tab)) || 'home';

/** The section a rail page opens on. */
export const haFirstTab = (page: HaPage): string => SECTIONS[page][0].key;

/** A section's name as on its sub-tab; anything unknown is the hospital overview. */
export const haSectionLabel = (tab: string): string => SECTIONS[haPageOf(tab)].find((s) => s.key === tab)?.label || 'Hospital overview';

/** What waits per section (tab value): a count and a red flag. */
export type HaTodo = Partial<Record<string, { count?: number; alert?: boolean }>>;
type SubTab = { key: string; label: string; count?: number; alert?: boolean };

const withCounts = (page: HaPage, t: HaTodo): SubTab[] =>
  SECTIONS[page].map((s) => {
    const c = t[s.key];
    const out: SubTab = { ...s };
    if (c?.count) out.count = c.count;
    if (c?.alert) out.alert = true;
    return out;
  });

/** Sub-tabs for a rail page (only when it has more than one section), with what waits in each. */
export const haSubTabs = (page: HaPage, t: HaTodo): SubTab[] => {
  const tabs = withCounts(page, t);
  return tabs.length < 2 ? [] : tabs;
};

/** Count on a rail page: its sections' counts added up, red when any is red. Nothing when nothing waits. */
export const haPageCount = (page: HaPage, t: HaTodo): { count?: number; alert?: boolean } => {
  const tabs = withCounts(page, t);
  const count = tabs.reduce((sum, s) => sum + (s.count || 0), 0);
  return count ? { count, alert: tabs.some((s) => !!s.alert) } : {};
};

/** The header's one main button on every page: Approvals, with what waits for this person; red when one is overdue. */
export interface HaMainAction { key: string; label: string; count?: number; alert: boolean; tab: string; filter: string }
export const haMainAction = (c: { forYou: number; overdue: number }): HaMainAction => ({
  key: 'approvals', label: 'Approvals', count: c.forYou || undefined, alert: c.overdue > 0, tab: 'approvals', filter: 'escalated',
});

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Counts for Home's work table, from calls the screen already makes. */
export interface HaWorkCounts {
  approvalsForYou: number; approvalsOverdue: number; joiningPending: number; criticalUnread: number;
  licencesExpired: number; licencesExpiring: number; fireNocNotApproved: number; bedsNotInWard: number;
  /** Sources whose call failed (gap §30.11 HA1): their counts are unknown, never 0. */
  notLoaded?: HaWorkSource[];
}
export type HaWorkSource = 'approvals' | 'joining' | 'licences' | 'campus';
const NOT_LOADED: Record<HaWorkSource, { label: string; tab: string }> = {
  approvals: { label: 'Approvals could not be loaded', tab: 'approvals' },
  joining: { label: 'Joining requests could not be loaded', tab: 'joining' },
  licences: { label: 'Licences could not be loaded', tab: 'profile' },
  campus: { label: 'Campus (Fire NOC, beds to place) could not be loaded', tab: 'campus' },
};
export interface HaWorkRow { key: string; tone: 'red' | 'amber' | 'blue'; status: string; count: number; label: string; go: { tab: string; filter?: string } }

/** "Today's work": one row per kind of waiting work, left out at zero. Red (patient safety, overdue, expired) first,
 *  then decisions for this person, then setup to finish. */
export const haWorkRows = (c: HaWorkCounts): HaWorkRow[] => {
  const rows: HaWorkRow[] = [
    { key: 'critical', count: c.criticalUnread, tone: 'red', status: 'Not read back', label: plural(c.criticalUnread, 'critical result not read back', 'critical results not read back'), go: { tab: 'overview', filter: 'lab' } },
    { key: 'overdue', count: c.approvalsOverdue, tone: 'red', status: 'Overdue', label: plural(c.approvalsOverdue, 'approval overdue', 'approvals overdue'), go: { tab: 'approvals', filter: 'overdue' } },
    { key: 'licExpired', count: c.licencesExpired, tone: 'red', status: 'Expired', label: plural(c.licencesExpired, 'licence expired', 'licences expired'), go: { tab: 'profile' } },
    { key: 'forYou', count: c.approvalsForYou, tone: 'amber', status: 'To do', label: plural(c.approvalsForYou, 'approval waiting for you', 'approvals waiting for you'), go: { tab: 'approvals', filter: 'escalated' } },
    { key: 'joining', count: c.joiningPending, tone: 'amber', status: 'To do', label: plural(c.joiningPending, 'joining request to review', 'joining requests to review'), go: { tab: 'joining', filter: 'PENDING' } },
    { key: 'licExpiring', count: c.licencesExpiring, tone: 'amber', status: 'Due soon', label: `${plural(c.licencesExpiring, 'licence expires', 'licences expire')} within 30 days`, go: { tab: 'profile' } },
    { key: 'fireNoc', count: c.fireNocNotApproved, tone: 'amber', status: 'Not approved', label: plural(c.fireNocNotApproved, 'building without an approved Fire NOC', 'buildings without an approved Fire NOC'), go: { tab: 'campus', filter: 'noc' } },
    { key: 'unplaced', count: c.bedsNotInWard, tone: 'blue', status: 'To place', label: plural(c.bedsNotInWard, 'bed not in a ward', 'beds not in a ward'), go: { tab: 'campus' } },
  ];
  const failed: HaWorkRow[] = (c.notLoaded || []).map((s) => ({
    key: `nl-${s}`, count: 0, tone: 'amber', status: 'Not loaded', label: NOT_LOADED[s].label, go: { tab: NOT_LOADED[s].tab },
  }));
  return [...rows.filter((r) => r.count > 0), ...failed];
};

/** Rail and sub-tab counts from the work rows: what waits per section, red when a red row points there. Overdue
 *  approvals are already among the open approvals, so they only turn the count red. */
export const haTodoFromRows = (rows: HaWorkRow[]): HaTodo => {
  const t: HaTodo = {};
  for (const r of rows) {
    const c = t[r.go.tab] || {};
    if (r.key !== 'overdue') c.count = (c.count || 0) + r.count;
    if (r.tone === 'red') c.alert = true;
    t[r.go.tab] = c;
  }
  return t;
};

export interface HaAttentionItem { key: string; tone: 'red' | 'amber'; text: string; go: { tab: string; filter?: string } }

/** The header's "needs attention" chip: what is wrong in the hospital, red first (critical results, expired licences,
 *  overdue approvals), then amber (licences expiring, Fire NOC not approved, beds not in a ward). */
export const haAttention = (c: HaWorkCounts): HaAttentionItem[] => {
  const items: HaAttentionItem[] = [];
  const add = (n: number, item: HaAttentionItem) => { if (n > 0) items.push(item); };
  add(c.criticalUnread, { key: 'critical', tone: 'red', text: plural(c.criticalUnread, 'critical result not read back', 'critical results not read back'), go: { tab: 'overview', filter: 'lab' } });
  add(c.licencesExpired, { key: 'licExpired', tone: 'red', text: plural(c.licencesExpired, 'licence expired', 'licences expired'), go: { tab: 'profile' } });
  add(c.approvalsOverdue, { key: 'overdue', tone: 'red', text: plural(c.approvalsOverdue, 'approval overdue', 'approvals overdue'), go: { tab: 'approvals', filter: 'overdue' } });
  add(c.licencesExpiring, { key: 'licExpiring', tone: 'amber', text: `${plural(c.licencesExpiring, 'licence expires', 'licences expire')} within 30 days`, go: { tab: 'profile' } });
  add(c.fireNocNotApproved, { key: 'fireNoc', tone: 'amber', text: plural(c.fireNocNotApproved, 'building without an approved Fire NOC', 'buildings without an approved Fire NOC'), go: { tab: 'campus', filter: 'noc' } });
  add(c.bedsNotInWard, { key: 'unplaced', tone: 'amber', text: plural(c.bedsNotInWard, 'bed not in a ward', 'beds not in a ward'), go: { tab: 'campus' } });
  return items;
};

export type HaPillState = 'neutral' | 'done' | 'waiting' | 'danger' | 'new' | 'occupied' | 'blocked';
/** Pill colour per old badge tone (the HMS status table). */
const TONE_STATE: Record<string, HaPillState> = {
  gray: 'neutral', green: 'done', amber: 'waiting', red: 'danger', blue: 'new', dark: 'occupied', orange: 'blocked',
};
/** Short forms that stay in capitals. */
const KEEP = new Set(['HR', 'ID', 'PAN', 'GST', 'ICU', 'HDU', 'NICU', 'OPD', 'IPD', 'OT', 'ED', 'NOC', 'GL', 'PO', 'MLC', 'NABH', 'CME', 'SMS', 'MD', 'CFO', 'IT', 'UPI', 'NEFT', 'RTGS', 'IMPS']);
/** Old badge words that were cut short. */
const SPELLED: Record<string, string> = { DEPT: 'Department level' };

/** The new look's status pill for an old badge word: sentence case ("FOR YOU" → "For you"), short forms kept
 *  ("OPD" stays), short words spelled out ("DEPT" → "Department level"). Mixed-case text is kept as sent. */
export const haTag = (tone: string, text: string): { label: string; state: HaPillState } => {
  const state = TONE_STATE[tone] || 'neutral';
  const t = (text || '').replace(/_/g, ' ');
  if (SPELLED[t]) return { label: SPELLED[t], state };
  if (/[a-z]/.test(t)) return { label: t, state };
  // only the opening word takes a capital: "3 WAITING" → "3 waiting"
  const label = t.trim().replace(/[A-Za-z]+/g, (w, at: number) =>
    KEEP.has(w) ? w : at === 0 ? w.charAt(0) + w.slice(1).toLowerCase() : w.toLowerCase());
  return { label, state };
};

const NOC_WORDS: Record<string, string> = { RENEWAL_DUE: 'renewal due', INSPECTION_PENDING: 'inspection pending' };
/** A building's pill: inactive first, then a Fire NOC that is not approved, else active. */
export const haBuildingPill = (b: { active: boolean; fireNocStatus: string }): { label: string; state: HaPillState } => {
  if (!b.active) return { label: 'Inactive', state: 'neutral' };
  if (b.fireNocStatus !== 'APPROVED') {
    const w = NOC_WORDS[b.fireNocStatus] || (b.fireNocStatus || 'not approved').replace(/_/g, ' ').toLowerCase();
    return { label: `Fire NOC ${w}`, state: 'waiting' };
  }
  return { label: 'Active', state: 'done' };
};

/** A bed card from the server's bed status (organization BedStatus): only a free bed may be removed. */
export const haBedCard = (status: string): { state: HmsBedState; note?: string; removable: boolean } => {
  switch (status) {
    case 'AVAILABLE': return { state: 'vacant', removable: true };
    case 'OCCUPIED': return { state: 'occupied', removable: false };
    case 'RESERVED': return { state: 'reserved', removable: false };
    case 'DIRTY_CLEANING': return { state: 'cleaning', removable: false };
    case 'MAINTENANCE': return { state: 'blocked', note: 'Maintenance', removable: false };
    default: {
      const w = (status || 'unknown').replace(/_/g, ' ').toLowerCase();
      return { state: 'blocked', note: w.charAt(0).toUpperCase() + w.slice(1), removable: false };
    }
  }
};

/* ---------- Finance summary, Monthly report, Audit trail (HA6) ---------- */

/** A server code in plain words: "PHARMACY" → "Pharmacy", "bank_transfer" → "Bank transfer"; short forms kept. */
export const haWords = (code: string): string => {
  const t = (code || '').replace(/_/g, ' ').trim();
  if (!t) return '—';
  return t.replace(/[A-Za-z]+/g, (w, at: number) => {
    const up = w.toUpperCase();
    if (KEEP.has(up)) return up;
    return at === 0 ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase() : w.toLowerCase();
  });
};

/** A department budget's pill, on the old badge's thresholds: red from 100%, amber from 90%, else green. */
export const haBudgetPill = (pct: number | null | undefined): { label: string; state: HaPillState } => {
  if (pct == null) return { label: 'No figure', state: 'neutral' };
  return { label: `${pct}% used`, state: pct >= 100 ? 'danger' : pct >= 90 ? 'waiting' : 'done' };
};

/** One tamper-evident log in plain words ("Billing log broken at entry 12"). */
export const haChainText = (name: string, c: { valid: boolean; checked: number; brokenAt?: number | null } | null | undefined): string => {
  if (!c) return `${name} log could not be checked`;
  return c.valid ? `${name} log intact (${c.checked} entries checked)` : `${name} log broken at entry ${c.brokenAt ?? '?'}`;
};

/** Sign-in plan Task 7 (docs/HEALTHRAY_GAP.md section 27): a joining request the person raised themselves from the
 *  sign-in page ("Request access") gets a pill; a department admin's request shows as before (null). */
export const haJoiningSource = (source: string | undefined): { state: HaPillState; label: string } | null =>
  source === 'SELF' ? { state: 'new', label: 'Asked by themselves' } : null;

/** The roles a self-asked joiner can be given in a department: a template department's switched-on roles, else every
 *  role that can hold one of the department's jobs, else (no job list) `staffRoles`, as Add login offers. Nothing until
 *  an active department is chosen. */
export const haJoinRoles = (
  departments: { code: string; active: boolean; roles: string[] | null; jobs: { roles: string[] }[] }[],
  code: string,
  staffRoles: string[],
): string[] => {
  const d = departments.find((x) => x.code === code && x.active);
  if (!d) return [];
  if (d.roles) return [...d.roles];
  const out: string[] = [];
  for (const j of d.jobs) for (const r of j.roles) if (!out.includes(r)) out.push(r);
  return out.length ? out : [...staffRoles];
};
