// HMS workspace standard — master-detail (HMS design bible, Section 19.6).
// Left box (~30%, never narrower than 340px) lists only the important information;
// right box (~70%) shows the details of the active row. Keyboard-first (19.8).
import React, { useEffect, useRef } from 'react';
import { Search, X } from 'lucide-react';
import { HMS, HmsProgress, PANEL, HmsEmpty, HmsButton } from './HmsPrimitives';
import { HmsTable, HmsCountChips } from './HmsParts';
import type { HmsColumn } from './HmsParts';
import { T } from '../../styles/tokens';
import { useUiPrefs } from '../../styles/useUiPrefs';

export interface HmsListRow {
  key: string;
  title: string;
  /** v2 only: a short code shown as a big mono box on the card (e.g. the token T-007). In v1 put it in the title. */
  lead?: string;
  badge?: React.ReactNode;
  sub?: React.ReactNode;
  metaLeft?: React.ReactNode;
  metaRight?: React.ReactNode;
  /** Completion bar — hidden and replaced by "✓ doneLabel" once complete. */
  progress?: { pct: number; doneLabel: string; tone?: 'blue' | 'amber' | 'red' };
}

export interface HmsPill {
  key: string;
  label: string;
  count: number;
  tone?: 'red' | 'amber';
}

export interface HmsMasterDetailProps {
  listId: string;
  title: string;
  description: string;
  total: number;
  rows: HmsListRow[];
  search: string;
  onSearch: (q: string) => void;
  searchPlaceholder: string;
  pills?: HmsPill[];
  activePill?: string;
  onPill?: (key: string) => void;
  selectedKey: string | null;
  onSelect: (key: string) => void;
  /** Footer hint, e.g. "edit profile". */
  primaryLabel: string;
  /** Enter / double-click on a row. Without it Enter moves focus into the right box. */
  onPrimary?: (key: string) => void;
  headerAction?: React.ReactNode;
  leftExtra?: React.ReactNode;
  detailLabel: string;
  emptyText?: string;
  renderDetail: (activeKey: string | null) => React.ReactNode;
  /** New look only: 'table' shows the rows as a full-width table; choosing a row opens the detail beside it. */
  layout?: 'list' | 'table';
  /** Column names for the table layout; a field without a name is not shown as a column. */
  tableHeaders?: { lead?: string; title: string; metaLeft?: string; metaRight?: string; badge?: string };
}

const domId = (listId: string, key: string) => `${listId}-${key}`.replace(/[^A-Za-z0-9_-]/g, '_');

/** The highlighted row and the right box always resolve to the same visible row (19.6 selection rules). */
export const resolveActiveKey = (rows: { key: string }[], selected: string | null) =>
  rows.find((r) => r.key === selected)?.key ?? rows[0]?.key ?? null;

export const HmsMasterDetail: React.FC<HmsMasterDetailProps> = ({
  listId,
  title,
  description,
  total,
  rows,
  search,
  onSearch,
  searchPlaceholder,
  pills,
  activePill,
  onPill,
  selectedKey,
  onSelect,
  primaryLabel,
  onPrimary,
  headerAction,
  leftExtra,
  detailLabel,
  emptyText = 'Nothing matches this search or filter.',
  renderDetail,
  layout = 'list',
  tableHeaders,
}) => {
  const searchRef = useRef<HTMLInputElement>(null);
  const detailRef = useRef<HTMLDivElement>(null);
  const activeKey = resolveActiveKey(rows, selectedKey);
  const v2 = useUiPrefs().theme === 'v2';

  // Motion: fade the right box when the selection changes (no remount, keeps focus and scroll)
  useEffect(() => {
    const el = detailRef.current;
    if (!el || !activeKey || typeof el.animate !== 'function') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    el.animate([{ opacity: 0.55, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }], { duration: 160, easing: 'ease-out' });
  }, [activeKey, listId]);

  const runPrimary = (key: string) => {
    if (onPrimary) onPrimary(key);
    else detailRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent, fromSearch = false) => {
    if (fromSearch && e.key === 'Escape') {
      if (search) onSearch('');
      else (e.currentTarget as HTMLElement).blur();
      return;
    }
    if (e.key === 'Enter' && activeKey) {
      e.preventDefault();
      runPrimary(activeKey);
      return;
    }
    const step: Record<string, number | 'first' | 'last'> = { ArrowDown: 1, ArrowUp: -1, PageDown: 5, PageUp: -5 };
    if (!fromSearch) Object.assign(step, { Home: 'first', End: 'last' });
    if (!(e.key in step) || !rows.length) return;
    e.preventDefault();
    const idx = Math.max(0, rows.findIndex((r) => r.key === activeKey));
    const d = step[e.key];
    const next = d === 'first' ? 0 : d === 'last' ? rows.length - 1 : Math.min(rows.length - 1, Math.max(0, idx + (d as number)));
    const key = rows[next].key;
    onSelect(key);
    requestAnimationFrame(() => {
      const el = document.getElementById(domId(listId, key));
      el?.scrollIntoView({ block: 'nearest' });
      if (!fromSearch) el?.focus();
    });
  };

  if (v2 && layout === 'table') {
    const chosen = rows.find((r) => r.key === selectedKey)?.key ?? null;
    const hd = tableHeaders || { title: title };
    const cols: HmsColumn<HmsListRow>[] = [];
    if (rows.some((r) => r.lead)) cols.push({ key: 'lead', header: hd.lead || 'No.', width: '80px', mono: true, render: (r) => <strong style={{ color: T['primary-strong'] }}>{r.lead}</strong> });
    cols.push({ key: 'title', header: hd.title, render: (r) => (
      <div style={{ minWidth: 0 }}>
        <div style={{ fontWeight: 700, color: T.text }}>{r.title}</div>
        {r.sub && <div style={{ fontSize: '12px', color: T['text-secondary'] }}>{r.sub}</div>}
      </div>
    ) });
    // panel open: the list keeps only who and status, the panel gets the room
    if (hd.metaLeft && !chosen) cols.push({ key: 'metaLeft', header: hd.metaLeft, render: (r) => <span style={{ color: T['text-secondary'] }}>{r.metaLeft ?? '—'}</span> });
    if (hd.metaRight && !chosen) cols.push({ key: 'metaRight', header: hd.metaRight, align: 'right', render: (r) => <span style={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{r.metaRight ?? '—'}</span> });
    if (hd.badge) cols.push({ key: 'badge', header: hd.badge, width: '160px', render: (r) => r.badge ?? null });
    return (
      <div style={{ display: 'grid', gridTemplateColumns: chosen ? 'minmax(0, 1fr) minmax(460px, 1.1fr)' : 'minmax(0, 1fr)', gap: '16px', alignItems: 'start' }}>
        <section aria-label={title} style={{ ...PANEL, padding: '14px', display: 'flex', flexDirection: 'column', gap: '12px', minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <h2 title={description} style={{ fontSize: '16px', fontWeight: 700, color: T.text, margin: 0 }}>{title}</h2>
            <span style={{ fontSize: '12px', fontWeight: 700, padding: '0 8px', borderRadius: T['r-pill'], background: T['primary-tint'], color: T['primary-strong'] }}>{rows.length === total ? total : `${rows.length} of ${total}`}</span>
            <span style={{ flex: 1 }} />
            <label style={{ position: 'relative', flex: '0 1 300px', minWidth: '200px' }}>
              <Search size={16} aria-hidden="true" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: T['text-muted'] }} />
              <input ref={searchRef} data-hms-search value={search} onChange={(e) => onSearch(e.target.value)} placeholder={searchPlaceholder} aria-label={searchPlaceholder}
                style={{ width: '100%', height: T['control-h'], padding: '0 12px 0 36px', border: `1px solid ${T['border-field']}`, borderRadius: T['r-control'], fontSize: '14px', boxSizing: 'border-box' }} />
            </label>
            {headerAction}
          </div>
          {pills && pills.length > 0 && (
            <HmsCountChips label="Filters" value={activePill || ''} onChange={(k) => onPill?.(k)}
              items={pills.map((p) => ({ key: p.key, label: p.label, count: p.count, state: p.tone === 'red' ? 'danger' : p.tone === 'amber' ? 'waiting' : undefined }))} />
          )}
          {leftExtra}
          <HmsTable<HmsListRow> caption={title} columns={cols} rows={rows} rowKey={(r) => r.key} selectedKey={chosen} onRowClick={(r) => onSelect(r.key)} empty={emptyText} />
        </section>
        {chosen && (
          <aside aria-label={`${detailLabel} panel`} style={{ ...PANEL, position: 'sticky', top: '16px', maxHeight: 'calc(100vh - 120px)', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '6px 6px 0' }}>
              <HmsButton size="sm" variant="ghost" icon={X} aria-label={`Close ${detailLabel} panel`} onClick={() => onSelect('')}>Close</HmsButton>
            </div>
            {renderDetail(chosen)}
          </aside>
        )}
      </div>
    );
  }

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(340px, 1fr) minmax(0, 2.3fr)', gap: '16px', alignItems: 'start' }}>
      {/* Left box */}
      <div style={{ ...PANEL, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
        <div style={{ padding: '20px 20px 16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
              <h2 title={v2 ? description : undefined} style={{ fontSize: '16px', fontWeight: 600, color: HMS.text, margin: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{title}</h2>
              <span style={{ fontSize: '12px', fontWeight: 600, color: HMS.primary, background: HMS.primaryTint, border: `1px solid ${HMS.primaryBorder}`, padding: '0 8px', borderRadius: T['r-full'], whiteSpace: 'nowrap' }}>
                {rows.length === total ? total : `${rows.length} of ${total}`}
              </span>
            </div>
            {headerAction}
          </div>
          {!v2 && <p style={{ fontSize: '13px', color: HMS.textSecondary, margin: 0 }}>{description}</p>}

          <div style={{ position: 'relative' }}>
            <Search size={18} color={HMS.primary} style={{ position: 'absolute', left: '12px', top: '11px', pointerEvents: 'none' }} />
            <input
              ref={searchRef}
              data-hms-search
              value={search}
              onChange={(e) => onSearch(e.target.value)}
              onKeyDown={(e) => handleKeyDown(e, true)}
              placeholder={`${searchPlaceholder}…`}
              aria-label={searchPlaceholder}
              aria-keyshortcuts="/"
              aria-controls={listId}
              aria-activedescendant={activeKey ? domId(listId, activeKey) : undefined}
              style={{ width: '100%', height: T['control-h'], padding: '0 64px 0 40px', border: '1px solid var(--border-field)', borderRadius: T['r-control'], fontSize: '14px', outline: 'none', boxSizing: 'border-box' }}
              onFocus={(e) => {
                e.currentTarget.style.borderColor = HMS.primary;
                e.currentTarget.style.boxShadow = '0 0 0 3px var(--focus-glow)';
              }}
              onBlur={(e) => {
                e.currentTarget.style.borderColor = T['border-field'];
                e.currentTarget.style.boxShadow = 'none';
              }}
            />
            {search ? (
              <button
                type="button"
                onClick={() => {
                  onSearch('');
                  searchRef.current?.focus();
                }}
                aria-label="Clear search"
                style={{ position: 'absolute', right: '10px', top: '10px', width: '20px', height: '20px', borderRadius: '50%', border: 'none', background: T.divider, color: T['text-muted'], cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0 }}
              >
                <X size={13} />
              </button>
            ) : (
              <span className="hms-kbd" style={{ position: 'absolute', right: '10px', top: '11px' }}>/</span>
            )}
          </div>

          {pills && pills.length > 0 && (
            <div role="group" aria-label="Filters" style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              {pills.map((p) => {
                const on = activePill === p.key;
                const toneFg = p.tone === 'red' ? T['st-danger-solid'] : p.tone === 'amber' ? T['st-waiting-text'] : T['text-muted'];
                const toneBg = p.tone === 'red' ? T['st-danger-bg'] : p.tone === 'amber' ? T['st-waiting-bg'] : T.divider;
                return (
                  <button
                    key={p.key}
                    type="button"
                    onClick={() => onPill?.(p.key)}
                    aria-pressed={on}
                    style={{ height: '32px', padding: '0 12px', borderRadius: T['r-full'], fontSize: '13px', fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap', display: 'flex', alignItems: 'center', gap: '6px', background: on ? T['chip-on-bg'] : T.surface, color: on ? T['on-primary'] : T['text-secondary'], border: `1px solid ${on ? T['chip-on-bg'] : HMS.border}`, boxShadow: on ? T['sh-chip-on'] : 'none' }}
                  >
                    <span>{p.label}</span>
                    <span style={{ fontSize: '12px', fontWeight: 600, padding: '0 6px', borderRadius: T['r-pill'], background: on ? T['on-primary-chip-bg'] : toneBg, color: on ? T['on-primary'] : toneFg }}>{p.count}</span>
                  </button>
                );
              })}
            </div>
          )}
          {leftExtra}
        </div>

        <div
          id={listId}
          role="listbox"
          aria-label={title}
          onKeyDown={(e) => handleKeyDown(e)}
          style={{ maxHeight: 'calc(100vh - 320px)', minHeight: '120px', overflowY: 'auto', borderTop: '1px solid var(--st-neutral-bg)', display: 'flex', flexDirection: 'column', background: v2 ? T['surface-subtle'] : undefined, paddingBottom: v2 ? '6px' : undefined }}
        >
          {rows.length === 0 ? (
            <HmsEmpty>{emptyText}</HmsEmpty>
          ) : (
            rows.map((row) => {
              const isSel = row.key === activeKey;
              if (v2) return (
                <div
                  key={row.key}
                  id={domId(listId, row.key)}
                  role="option"
                  aria-selected={isSel}
                  tabIndex={isSel ? 0 : -1}
                  data-look="v2"
                  className="hms-row hms-card-row"
                  onClick={() => onSelect(row.key)}
                  onFocus={() => onSelect(row.key)}
                  onDoubleClick={() => runPrimary(row.key)}
                  style={{ margin: '6px 10px', padding: '10px 12px', borderRadius: T['r-md'], border: `1px solid ${isSel ? T['selected-border'] : T['border-card']}`, boxShadow: isSel ? `0 0 0 1px ${T['selected-border']}` : T['sh-1'], background: isSel ? T['selected-bg'] : T.surface, cursor: 'pointer', display: 'flex', gap: '12px', alignItems: 'flex-start' }}
                >
                  {row.lead && (
                    <span style={{ fontFamily: T['font-mono'], fontVariantNumeric: 'tabular-nums', fontSize: '13px', fontWeight: 700, color: isSel ? T['on-primary'] : T['primary-strong'], background: isSel ? T.primary : T['primary-tint'], borderRadius: T['r-sm'], padding: '6px 8px', flexShrink: 0, minWidth: '56px', textAlign: 'center' }}>{row.lead}</span>
                  )}
                  <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                      <span title={row.title} style={{ flex: 1, minWidth: 0, fontSize: '14px', fontWeight: 700, color: HMS.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{row.title}</span>
                      {row.badge && <span style={{ flexShrink: 0 }}>{row.badge}</span>}
                    </div>
                    {row.sub && <div style={{ fontSize: '12px', color: T['text-secondary'], overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{row.sub}</div>}
                    {(row.metaLeft || row.metaRight) && (
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', fontSize: '12px', color: T['text-muted'] }}>
                        <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{row.metaLeft}</span>
                        <span style={{ flexShrink: 0, whiteSpace: 'nowrap', fontWeight: 600, color: T['text-secondary'] }}>{row.metaRight}</span>
                      </div>
                    )}
                    {row.progress && <HmsProgress pct={row.progress.pct} doneLabel={row.progress.doneLabel} tone={row.progress.tone} />}
                  </div>
                </div>
              );
              return (
                <div
                  key={row.key}
                  id={domId(listId, row.key)}
                  role="option"
                  aria-selected={isSel}
                  tabIndex={isSel ? 0 : -1}
                  className="hms-row"
                  onClick={() => onSelect(row.key)}
                  onFocus={() => onSelect(row.key)}
                  onDoubleClick={() => runPrimary(row.key)}
                  style={{ padding: '12px 16px', borderBottom: `1px solid ${HMS.divider}`, borderLeft: `3px solid ${isSel ? HMS.primary : 'transparent'}`, background: isSel ? HMS.primaryTint : T.surface, cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: '6px' }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                    <span title={row.title} style={{ flex: 1, minWidth: 0, fontSize: '14px', fontWeight: 600, color: isSel ? HMS.primaryStrong : HMS.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{row.title}</span>
                    {row.badge && <span style={{ flexShrink: 0 }}>{row.badge}</span>}
                  </div>
                  {row.sub && <div style={{ fontSize: '12px', color: T['text-muted'], overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{row.sub}</div>}
                  {(row.metaLeft || row.metaRight) && (
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', fontSize: '12px', color: HMS.label }}>
                      <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{row.metaLeft}</span>
                      <span style={{ flexShrink: 0, whiteSpace: 'nowrap' }}>{row.metaRight}</span>
                    </div>
                  )}
                  {row.progress && (
                    <span style={{ alignSelf: row.progress.pct >= 100 ? 'flex-start' : 'stretch' }}>
                      <HmsProgress pct={row.progress.pct} doneLabel={row.progress.doneLabel} tone={row.progress.tone} />
                    </span>
                  )}
                </div>
              );
            })
          )}
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', padding: '12px 16px', fontSize: '12px', color: HMS.textSecondary, borderTop: `1px solid ${HMS.border}` }}>
          <span>
            {rows.length} of {total} shown
          </span>
          <span>↑ ↓ move · Enter {primaryLabel}</span>
        </div>
      </div>

      {/* Right box */}
      <div
        ref={detailRef}
        tabIndex={-1}
        aria-label={`${detailLabel} details`}
        style={{ ...PANEL, position: 'sticky', top: '76px', maxHeight: 'calc(100vh - 100px)', display: 'flex', flexDirection: 'column', overflow: 'hidden', outline: 'none' }}
      >
        {renderDetail(activeKey)}
      </div>
    </div>
  );
};
