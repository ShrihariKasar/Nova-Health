// Audit trail: the latest recorded actions across the hospital (left), the full entry (right). HMS bible 19.6.
import React, { useMemo, useState } from 'react';
import { ScrollText } from 'lucide-react';
import {
  HmsMasterDetail,
  HmsListRow,
  HmsBadge,
  HmsDetailHeader,
  HmsStatStrip,
  HmsDetailBody,
  HmsSection,
  HmsRow,
  HmsNotice,
  HmsEmpty,
  resolveActiveKey,
} from '../../../components/hms';
import type { AdminActivity, AdminOverview } from '../../../services/hospitalAdminService';

const when = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
};
const pretty = (s: string) => s.replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase());

export const AdminAuditView: React.FC<{ data: AdminOverview | null; loading: boolean }> = ({ data, loading }) => {
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState('all');
  const [selected, setSelected] = useState<string | null>(null);
  const items: AdminActivity[] = useMemo(() => data?.recentActivity || [], [data]);

  const entities = useMemo(() => Array.from(new Set(items.map((a) => a.entity))).slice(0, 4), [items]);
  const q = search.trim().toLowerCase();
  const filtered = items.filter(
    (a) => (pill === 'all' || a.entity === pill) && (!q || `${a.action} ${a.entity} ${a.by} ${a.entityId}`.toLowerCase().includes(q)),
  );
  const rows: HmsListRow[] = filtered.map((a) => ({
    key: a.id,
    title: pretty(a.action),
    badge: <HmsBadge tone="gray">{a.entity || 'Record'}</HmsBadge>,
    sub: `${a.by}${a.byRole ? ` · ${pretty(a.byRole)}` : ''}`,
    metaLeft: when(a.at),
  }));
  const activeKey = resolveActiveKey(rows, selected);
  const active = items.find((a) => a.id === activeKey) || null;

  return (
    <HmsMasterDetail
      listId="admin-audit"
      title="Audit trail"
      description="The latest actions recorded across the hospital, newest first."
      total={items.length}
      rows={rows}
      search={search}
      onSearch={setSearch}
      searchPlaceholder="Search action, person or record"
      pills={[{ key: 'all', label: 'All', count: items.length }, ...entities.map((e) => ({ key: e, label: e, count: items.filter((a) => a.entity === e).length }))]}
      activePill={pill}
      onPill={setPill}
      selectedKey={activeKey}
      onSelect={setSelected}
      primaryLabel="view entry"
      detailLabel="Audit entry"
      emptyText={loading ? 'Loading the audit trail…' : 'No recorded actions match this search or filter.'}
      leftExtra={
        <div style={{ padding: '0 20px 12px' }}>
          <HmsNotice tone="blue">Shows the latest 15 actions. A full, searchable hospital audit log is on the plan.</HmsNotice>
        </div>
      }
      renderDetail={() =>
        !active ? (
          <HmsEmpty>Select an item from the list to see its details.</HmsEmpty>
        ) : (
          <>
            <HmsDetailHeader icon={ScrollText} title={pretty(active.action)} badge={<HmsBadge tone="gray">{active.entity}</HmsBadge>} subtitle={when(active.at)} />
            <HmsStatStrip
              items={[
                { label: 'Done by', value: active.by },
                { label: 'Role', value: active.byRole ? pretty(active.byRole) : '—' },
                { label: 'Record', value: active.entity || '—' },
              ]}
            />
            <HmsDetailBody>
              <HmsSection title="Details">
                {Object.keys(active.details).length ? (
                  Object.entries(active.details).map(([k, v], i, arr) => (
                    <HmsRow key={k} label={pretty(k)} value={typeof v === 'object' ? JSON.stringify(v) : String(v)} last={i === arr.length - 1} />
                  ))
                ) : (
                  <HmsRow label="Details" value="None recorded" last />
                )}
              </HmsSection>
              <HmsSection title="Reference">
                <HmsRow label="Record ID" value={<span style={{ fontFamily: 'monospace', fontSize: '12px' }}>{active.entityId || '—'}</span>} last />
              </HmsSection>
            </HmsDetailBody>
          </>
        )
      }
    />
  );
};
