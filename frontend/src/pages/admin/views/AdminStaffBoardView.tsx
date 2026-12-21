// Hospital Admin · Staff on duty (hospital-admin plan phase 4, HMS bible 19.6). Read-only, every department at once:
// today's duty against each department's minimum, who is on leave, leave still open, credentials expired or due, and
// new joiners waiting. Decisions happen elsewhere: leave and joiners in Approvals, people in Staff & logins, rosters
// in each department's own workspace.
import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Users } from 'lucide-react';
import {
  HmsButton, HmsDetailBody, HmsDetailHeader, HmsEmpty, HmsMasterDetail, HmsNotice, HmsRow, HmsSection, HmsStatStrip, resolveActiveKey,
} from '../../../components/hms';
import type { HmsListRow, HmsTone } from '../../../components/hms';
import { serverError, staffBoardService } from '../../../services/hospitalAdminService';
import type { BoardDept, BoardPerson, StaffBoard } from '../../../services/hospitalAdminService';
import { T } from '../../../styles/tokens';
import { useHaTag } from '../useHaTag';

const SHIFT: Record<string, string> = { M: 'Morning', E: 'Evening', N: 'Night', G: 'General', O: 'Off', L: 'Leave' };
const SHIFT_TONE: Record<string, HmsTone> = { M: 'blue', E: 'amber', N: 'dark', G: 'blue', O: 'gray', L: 'red' };

const LINK: React.CSSProperties = { background: 'none', border: 'none', color: '#1D4ED8', fontWeight: 600, cursor: 'pointer', padding: 0, font: 'inherit' };

type Tag = (tone: HmsTone, text: string) => React.ReactNode;
const personValue = (p: BoardPerson, tag: Tag, v2: boolean) => (
  <span style={{ display: 'flex', gap: '6px', alignItems: 'center', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
    {p.credential && p.credential.state !== 'ok' && tag(p.credential.state === 'expired' ? 'red' : 'amber',
      `${p.credential.kind} ${p.credential.state === 'expired' ? 'expired' : `due in ${p.credential.days} d`}`)}
    {p.shiftToday ? tag(SHIFT_TONE[p.shiftToday] || 'gray', SHIFT[p.shiftToday] || p.shiftToday) : <span style={{ color: v2 ? T['text-muted'] : '#94a3b8' }}>no shift</span>}
  </span>
);

export const AdminStaffBoardView: React.FC<{ onNavigateTab: (tab: string, filter?: string) => void }> = ({ onNavigateTab }) => {
  const { v2, tag } = useHaTag();
  const link: React.CSSProperties = v2 ? { ...LINK, color: T['primary-strong'] } : LINK;
  const [data, setData] = useState<StaffBoard | null>(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState('all');
  const [selected, setSelected] = useState<string | null>(null);
  const load = useCallback(() => staffBoardService.get().then((d) => { setData(d); setError(''); }).catch((e) => setError(serverError(e, 'The staff board could not be loaded.'))), []);
  useEffect(() => { void load(); }, [load]);

  const depts = data?.departments || [];
  const people = data?.people || [];
  const q = search.trim().toLowerCase();
  const match = (d: BoardDept) => !q || d.name.toLowerCase().includes(q) || d.code.toLowerCase().includes(q)
    || people.some((p) => p.department === d.code && p.name.toLowerCase().includes(q));
  const inPill = (d: BoardDept) => pill === 'all' || (pill === 'short' ? d.gaps.length > 0 : pill === 'creds' ? d.credentialsDue > 0 : pill === 'leave' ? d.onLeave + d.leaveOpen > 0 : !d.onRoster);
  const shown = depts.filter((d) => inPill(d) && match(d));
  const duty = (d: BoardDept) => (d.onDuty ? Object.values(d.onDuty).reduce((a, b) => a + b, 0) : null);
  const rows: HmsListRow[] = shown.map((d) => ({
    key: d.code, title: d.name,
    // new look: the short shifts in words ("Short: Morning, Night"), the rest in sentence case
    badge: d.gaps.length ? tag('red', v2 ? `Short: ${d.gaps.map((g) => SHIFT[g.shift] || g.shift).join(', ')}` : `SHORT ${d.gaps.map((g) => g.shift).join('·')}`)
      : d.credentialsDue ? tag('amber', `${d.credentialsDue} CREDENTIAL${d.credentialsDue > 1 ? 'S' : ''}`)
        : !d.onRoster ? tag('gray', 'NO ROSTER') : tag('green', 'COVERED'),
    sub: `${d.staff} staff${duty(d) != null ? ` · ${duty(d)} on duty today` : ''}`,
    metaLeft: d.onLeave || d.leaveOpen ? `${d.onLeave} on leave · ${d.leaveOpen} request${d.leaveOpen === 1 ? '' : 's'} open` : undefined,
  }));
  const activeKey = resolveActiveKey(rows, selected);
  const d = shown.find((x) => x.code === activeKey) || null;
  const c = data?.counts;
  const count = (fn: (x: BoardDept) => boolean) => depts.filter(fn).length;
  if (error && !data) return <HmsNotice tone="red">{error}</HmsNotice>;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {c && (c.credentialsExpired > 0 || c.leaveOpen > 0 || c.joining > 0) && (
        <HmsNotice tone={c.credentialsExpired ? 'red' : 'amber'}>
          {[c.credentialsExpired && `${c.credentialsExpired} credential${c.credentialsExpired > 1 ? 's' : ''} expired`, c.credentialsDue && `${c.credentialsDue} due within 30 days`,
            c.leaveOpen && `${c.leaveOpen} leave request${c.leaveOpen > 1 ? 's' : ''} open`, c.joining && `${c.joining} new joiner${c.joining > 1 ? 's' : ''} waiting`].filter(Boolean).join(' · ')}.{' '}
          {(c.leaveOpen > 0 || c.joining > 0) && <button type="button" style={link} onClick={() => onNavigateTab('approvals')}>Open Approvals</button>}
        </HmsNotice>
      )}
      <HmsMasterDetail
        listId="ha-staff-board" title="Staff on duty" total={depts.length} rows={rows} search={search} onSearch={setSearch}
        description={data ? `Today, ${new Date(`${data.date}T00:00:00`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}: every department's staff against its minimum, from the published rosters.` : 'Every department\'s staff today.'}
        searchPlaceholder="Search department or person"
        headerAction={v2 ? undefined : <HmsButton size="sm" icon={RefreshCw} onClick={() => void load()}>Refresh</HmsButton>}
        {...(v2 ? { layout: 'table' as const, tableHeaders: { title: 'Department', metaLeft: 'Leave', badge: 'Status' } } : {})}
        pills={[
          { key: 'all', label: 'All', count: depts.length },
          { key: 'short', label: 'Short-staffed', count: count((x) => x.gaps.length > 0), tone: count((x) => x.gaps.length > 0) ? 'red' : undefined },
          { key: 'creds', label: 'Credentials', count: count((x) => x.credentialsDue > 0), tone: count((x) => x.credentialsDue > 0) ? 'amber' : undefined },
          { key: 'leave', label: 'Leave', count: count((x) => x.onLeave + x.leaveOpen > 0) },
          { key: 'noroster', label: 'No roster', count: count((x) => !x.onRoster) },
        ]}
        activePill={pill} onPill={(k) => { setPill(k); setSelected(null); }} selectedKey={activeKey} onSelect={setSelected}
        primaryLabel="open" onPrimary={setSelected} detailLabel="Department staff" emptyText={data === null ? 'Loading…' : 'No department here.'}
        renderDetail={() => {
          if (!d) return <HmsEmpty>{data === null ? 'Loading…' : 'Select a department.'}</HmsEmpty>;
          const mine = people.filter((p) => p.department === d.code && (!q || p.name.toLowerCase().includes(q) || d.name.toLowerCase().includes(q)));
          const shifts = Object.keys(d.minimum);
          return (
            <>
              <HmsDetailHeader icon={Users} title={d.name} subtitle={`${d.code} · ${d.staff} staff`}
                badge={d.gaps.length ? tag('red', 'SHORT-STAFFED') : d.onRoster ? tag('green', 'COVERED') : tag('gray', 'NO ROSTER THIS WEEK')} />
              <HmsStatStrip items={[
                { label: 'On duty today', value: duty(d) ?? '—', note: d.onRoster ? undefined : 'No published roster' },
                { label: 'On leave today', value: d.onLeave },
                { label: 'Leave requests open', value: d.leaveOpen, tone: d.leaveOpen ? 'amber' : 'default' },
                { label: 'Credentials due', value: d.credentialsDue, tone: d.credentialsDue ? 'amber' : 'default' },
              ]} />
              <HmsDetailBody>
                {!d.exists && <HmsNotice tone="amber">There is no {d.name} department on the server yet. Add it in Departments (code {d.code}) so its staff can be posted there.</HmsNotice>}
                {!d.onRoster && d.exists && <HmsNotice tone="blue">No roster published for this week{['OPD', 'LAB', 'PHARMACY'].includes(d.code) ? ': this department keeps its schedule in its own workspace' : ''}.</HmsNotice>}
                {d.gaps.map((g) => <HmsNotice key={g.shift} tone="red">{SHIFT[g.shift]} shift: {g.have} on duty, minimum {g.need}.</HmsNotice>)}
                {d.onRoster && (
                  <HmsSection title="Today against the minimum (provisional)">
                    {shifts.map((s, i) => <HmsRow key={s} label={SHIFT[s] || s} value={<strong>{d.onDuty?.[s] ?? 0} / {d.minimum[s]}</strong>} last={i === shifts.length - 1} />)}
                  </HmsSection>
                )}
                <HmsSection title={`People (${mine.length})`}>
                  {mine.length ? mine.map((p, i) => <HmsRow key={p.id} label={`${p.name} · ${p.roleLabel}`} value={personValue(p, tag, v2)} last={i === mine.length - 1} />)
                    : <HmsRow label="No staff" value="—" last />}
                </HmsSection>
                <HmsNotice tone="blue">
                  Read-only. Logins in{' '}<button type="button" style={link} onClick={() => onNavigateTab('accounts')}>Staff & logins</button>; leave and new joiners in{' '}
                  <button type="button" style={link} onClick={() => onNavigateTab('approvals')}>Approvals</button>; rosters in the department's own workspace.
                </HmsNotice>
              </HmsDetailBody>
            </>
          );
        }}
      />
    </div>
  );
};

export default AdminStaffBoardView;
