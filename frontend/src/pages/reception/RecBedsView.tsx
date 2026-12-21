// Front Desk — day-care and observation beds (or the whole hospital). Allocate a clean bed to an OPD patient,
// move them, discharge (the bed goes to housekeeping) and mark a bed cleaned when housekeeping is done.
import React, { useState } from 'react';
import { BedDouble, UserPlus, ArrowRightLeft, LogOut, Sparkles, Search, X } from 'lucide-react';
import { HmsMasterDetail, HmsListRow, HmsBadge, HmsButton, HmsDetailHeader, HmsStatStrip, HmsDetailBody, HmsDetailFooter, HmsSection, HmsRow, HmsNotice, HmsEmpty, HmsField, HmsTone, INPUT, PANEL, HmsBedCard, HmsCountTiles } from '../../components/hms';
import type { HmsBedState } from '../../components/hms';
import { useUiPrefs } from '../../styles/useUiPrefs';
import { T } from '../../styles/tokens';
import { FlatCampusBed } from '../../services/patientJourneyService';
import { opdActions } from '../../services/opdActions';
import { useCurrency } from '../../config/currency';
import { AllocateBedModal, TransferBedModal, ReasonModal } from './ReceptionModals';
import { DeskActions, ReceptionData, MONO, bedState, isDaycareBed } from './receptionData';
import { IpdAdmissionIntakeModal } from '../ipd/IpdAdmissionIntakeModal';

export interface RecBedsViewProps {
  data: ReceptionData;
  act: DeskActions;
  initialFilter?: string;
}

const STATE: Record<ReturnType<typeof bedState>, { label: string; tone: HmsTone }> = {
  available: { label: 'Available', tone: 'green' },
  occupied: { label: 'Occupied', tone: 'blue' },
  cleaning: { label: 'Needs cleaning', tone: 'amber' },
  reserved: { label: 'Reserved', tone: 'dark' },
  maintenance: { label: 'Maintenance', tone: 'gray' },
};
/** Stored as an ISO time by housekeeping, or as plain text by older records: show whichever is there. */
const cleanedAt = (v?: string) => {
  if (!v) return '—';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? v : d.toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
};
const PILLS = ['all', 'available', 'occupied', 'cleaning', 'reserved'];
const CARD: Record<ReturnType<typeof bedState>, HmsBedState> = { available: 'vacant', occupied: 'occupied', cleaning: 'cleaning', reserved: 'reserved', maintenance: 'blocked' };

export const RecBedsView: React.FC<RecBedsViewProps> = ({ data, act, initialFilter }) => {
  const { format } = useCurrency();
  const v2 = useUiPrefs().theme === 'v2';
  const [scope, setScope] = useState<'daycare' | 'all'>('daycare');
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState(initialFilter && PILLS.includes(initialFilter) ? initialFilter : 'all');
  const [selected, setSelected] = useState<string | null>(null);
  const [allocate, setAllocate] = useState<FlatCampusBed | null>(null);
  const [transfer, setTransfer] = useState<FlatCampusBed | null>(null);
  const [discharge, setDischarge] = useState<FlatCampusBed | null>(null);
  const [showIpdAdmit, setShowIpdAdmit] = useState(false);

  const beds = data.beds.filter((b) => (scope === 'daycare' ? isDaycareBed(b) : true));
  const q = search.trim().toLowerCase();
  const list = beds.filter((b) => (pill === 'all' || bedState(b) === pill) && (!q || [b.bed.bedNumber, b.roomNumber, b.wardName, b.buildingName, b.bed.inpatientDetails?.patientName, b.bed.inpatientDetails?.uhid].some((v) => (v || '').toLowerCase().includes(q))));
  const rows: HmsListRow[] = list.map((b) => {
    const s = STATE[bedState(b)];
    const occ = b.bed.inpatientDetails;
    return {
      key: `b:${b.bed.id}`,
      title: `${b.bed.bedNumber}${occ ? ` · ${occ.patientName}` : ''}`,
      badge: <HmsBadge tone={s.tone}>{s.label}</HmsBadge>,
      sub: `${b.wardName} · ${b.roomNumber || 'bay'}`,
      metaLeft: occ ? `Since ${occ.admissionDate?.slice(11) || occ.admissionDate}` : b.bed.bedType,
      metaRight: b.bed.dailyTariff ? `${format(b.bed.dailyTariff)}/day` : undefined,
    };
  });

  const done = (msg: string) => {
    setAllocate(null);
    setTransfer(null);
    setDischarge(null);
    data.reload();
    act.notify(msg);
  };

  const renderDetail = (key: string | null) => {
    const b = data.beds.find((x) => `b:${x.bed.id}` === key);
    if (!b) return <HmsEmpty>{beds.length ? 'Select a bed from the list.' : scope === 'daycare' ? 'No day-care or observation beds are set up. Show all hospital beds, or ask Admin to add a day-care ward.' : 'No beds are set up.'}</HmsEmpty>;
    const st = bedState(b);
    const occ = b.bed.inpatientDetails;
    return (
      <>
        <HmsDetailHeader icon={BedDouble} title={`${b.bed.bedNumber}${occ ? ` · ${occ.patientName}` : ''}`} badge={<HmsBadge tone={STATE[st].tone}>{STATE[st].label}</HmsBadge>} subtitle={[b.buildingName, b.floorName, b.wardName, b.roomNumber || 'bay'].filter(Boolean).join(' · ')} />
        <HmsStatStrip
          items={[
            { label: 'Bed type', value: b.bed.bedType },
            { label: 'Rate', value: b.bed.dailyTariff ? `${format(b.bed.dailyTariff)}/day` : '—' },
            { label: 'Cleanliness', value: (b.bed.cleanlinessStatus || 'SANITIZED').replace(/_/g, ' ').toLowerCase(), tone: st === 'cleaning' ? 'amber' : 'default' },
            { label: 'Last cleaned', value: cleanedAt(b.bed.lastCleanedAt), note: b.bed.assignedCleaner },
          ]}
        />
        <HmsDetailBody>
          {st === 'cleaning' && <HmsNotice tone="amber">Waiting for housekeeping. Mark it cleaned once the bed is ready, then it can be allocated.</HmsNotice>}
          {occ ? (
            <HmsSection title="Patient">
              <HmsRow label="UHID" value={<span style={MONO}>{occ.uhid}</span>} />
              <HmsRow label="Admission no." value={<span style={MONO}>{occ.ipdAdmissionNo}</span>} hint={occ.admissionDate} />
              <HmsRow label="Reason" value={occ.diagnosis || '—'} />
              <HmsRow label="Doctor" value={occ.primaryDoctor?.name || '—'} />
              <HmsRow label="Nurse" value={occ.primaryNurse?.name || '—'} last />
            </HmsSection>
          ) : (
            <HmsSection title="Bed">
              <HmsRow label="Ward" value={b.wardName} hint={b.wardType} />
              <HmsRow label="Note" value={b.bed.notes || '—'} last />
            </HmsSection>
          )}
        </HmsDetailBody>
        <HmsDetailFooter>
          {st === 'available' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', width: '100%' }}>
              <HmsButton variant="primary" icon={BedDouble} block onClick={() => setShowIpdAdmit(true)}>
                Admit Inpatient (IPD Desk)
              </HmsButton>
              <HmsButton variant="secondary" icon={UserPlus} block onClick={() => setAllocate(b)}>
                Allocate for Day-Care / OPD Observation
              </HmsButton>
            </div>
          )}
          {st === 'occupied' && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '10px', width: '100%' }}>
              <HmsButton icon={ArrowRightLeft} block onClick={() => setTransfer(b)}>
                Move to another bed
              </HmsButton>
              <HmsButton variant="primary" icon={LogOut} block onClick={() => setDischarge(b)}>
                Discharge
              </HmsButton>
            </div>
          )}
          {st === 'cleaning' && (
            <HmsButton
              variant="primary"
              icon={Sparkles}
              block
              onClick={() => {
                void opdActions.bedCleaned(b, act.userName).then((ok) => ok && done(`${b.bed.bedNumber} is clean and available`));
              }}
            >
              Mark cleaned
            </HmsButton>
          )}
        </HmsDetailFooter>
      </>
    );
  };

  return (
    <>
      {v2 ? (
        <div style={{ display: 'grid', gridTemplateColumns: selected ? 'minmax(0, 1fr) minmax(360px, 440px)' : 'minmax(0, 1fr)', gap: '16px', alignItems: 'start' }}>
          <section aria-label="Day-care beds" style={{ ...PANEL, padding: '14px', display: 'flex', flexDirection: 'column', gap: '12px', minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <select aria-label="Which beds" value={scope} onChange={(e) => { setScope(e.target.value as 'daycare' | 'all'); setSelected(null); }} style={{ ...INPUT, width: 'auto', minWidth: '220px' }}>
                <option value="daycare">Day-care & observation beds</option>
                <option value="all">All hospital beds</option>
              </select>
              <label style={{ position: 'relative', flex: '0 1 280px', minWidth: '200px' }}>
                <Search size={16} aria-hidden="true" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: T['text-muted'] }} />
                <input data-hms-search value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search bed, room, ward or patient" aria-label="Search beds" style={{ ...INPUT, paddingLeft: '36px' }} />
              </label>
              <span style={{ flex: 1 }} />
              <HmsButton icon={BedDouble} onClick={() => setShowIpdAdmit(true)}>Admit inpatient (IPD)</HmsButton>
            </div>
            <HmsCountTiles
              label="Beds by state"
              value={pill}
              onChange={(k) => { setPill(k); setSelected(null); }}
              items={[
                { key: 'all', label: 'All', count: beds.length },
                { key: 'available', label: 'Free', count: beds.filter((b) => bedState(b) === 'available').length, state: 'done' },
                { key: 'occupied', label: 'Occupied', count: beds.filter((b) => bedState(b) === 'occupied').length, state: 'occupied' },
                { key: 'cleaning', label: 'Cleaning', count: beds.filter((b) => bedState(b) === 'cleaning').length, state: 'blocked' },
                { key: 'reserved', label: 'Reserved', count: beds.filter((b) => bedState(b) === 'reserved').length, state: 'new' },
              ]}
            />
            {list.length === 0 ? (
              <HmsEmpty>{beds.length ? 'No beds match this search or filter.' : scope === 'daycare' ? 'No day-care or observation beds are set up. Show all hospital beds, or ask Admin to add a day-care ward.' : 'No beds are set up.'}</HmsEmpty>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: '10px' }}>
                {list.map((b) => {
                  const occ = b.bed.inpatientDetails;
                  return (
                    <HmsBedCard key={b.bed.id} bed={b.bed.bedNumber} state={CARD[bedState(b)]} patient={occ?.patientName}
                      meta={occ ? `${b.wardName} · since ${occ.admissionDate?.slice(11) || occ.admissionDate}` : `${b.wardName}${b.bed.dailyTariff ? ` · ${format(b.bed.dailyTariff)}/day` : ''}`}
                      selected={selected === `b:${b.bed.id}`} onClick={() => setSelected(`b:${b.bed.id}`)} />
                  );
                })}
              </div>
            )}
          </section>
          {selected && (
            <aside aria-label="Bed panel" style={{ ...PANEL, position: 'sticky', top: '16px', maxHeight: 'calc(100vh - 120px)', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
              <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '6px 6px 0' }}>
                <HmsButton size="sm" variant="ghost" icon={X} aria-label="Close bed panel" onClick={() => setSelected(null)}>Close</HmsButton>
              </div>
              {renderDetail(selected)}
            </aside>
          )}
        </div>
      ) : (
        <HmsMasterDetail
          listId="rec-beds"
          title="Day-care beds"
          description="Observation and day-care beds for OPD patients."
          total={beds.length}
          rows={rows}
          search={search}
          onSearch={setSearch}
          searchPlaceholder="Search bed, room, ward or patient"
          pills={[
            { key: 'all', label: 'All', count: beds.length },
            { key: 'available', label: 'Available', count: beds.filter((b) => bedState(b) === 'available').length },
            { key: 'occupied', label: 'Occupied', count: beds.filter((b) => bedState(b) === 'occupied').length },
            { key: 'cleaning', label: 'Cleaning', count: beds.filter((b) => bedState(b) === 'cleaning').length, tone: 'amber' },
            { key: 'reserved', label: 'Reserved', count: beds.filter((b) => bedState(b) === 'reserved').length },
          ]}
          activePill={pill}
          onPill={(k) => {
            setPill(k);
            setSelected(null);
          }}
          leftExtra={
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <HmsField label="Show" htmlFor="bed-scope">
                <select id="bed-scope" style={INPUT} value={scope} onChange={(e) => { setScope(e.target.value as 'daycare' | 'all'); setSelected(null); }}>
                  <option value="daycare">Day-care & observation beds</option>
                  <option value="all">All hospital beds</option>
                </select>
              </HmsField>
              <HmsButton variant="primary" icon={BedDouble} block onClick={() => setShowIpdAdmit(true)}>
                Admit Inpatient (IPD)
              </HmsButton>
            </div>
          }
          selectedKey={selected}
          onSelect={setSelected}
          primaryLabel="open bed"
          detailLabel="Bed"
          emptyText="No beds match this search or filter."
          renderDetail={renderDetail}
        />
      )}
      {allocate && <AllocateBedModal bed={allocate} data={data} onClose={() => setAllocate(null)} onDone={(p) => done(`${allocate.bed.bedNumber} allocated to ${p}`)} />}
      {transfer && <TransferBedModal bed={transfer} data={data} onClose={() => setTransfer(null)} onDone={(to) => done(`Moved to ${to}`)} />}
      {discharge && (
        <ReasonModal
          title={`Discharge ${discharge.bed.inpatientDetails?.patientName || 'patient'} from ${discharge.bed.bedNumber}?`}
          description="The bed goes to housekeeping for cleaning. Bed charges are settled by Billing."
          label="Discharge outcome"
          confirm="Discharge"
          options={['Treatment completed — home', 'Referred for admission (IPD)', 'Left against medical advice', 'Transferred out']}
          onClose={() => setDischarge(null)}
          onConfirm={(reason) => {
            const b = discharge;
            setDischarge(null);
            void opdActions.dischargeBed(b, reason).then((ok) => ok && done(`${b.bed.bedNumber} discharged · ${reason.toLowerCase()}`));
          }}
        />
      )}
      {showIpdAdmit && (
        <IpdAdmissionIntakeModal
          onClose={() => setShowIpdAdmit(false)}
          onSuccess={(adm) => {
            setShowIpdAdmit(false);
            data.reload();
            act.notify(`Inpatient ${adm.patientName} admitted to Bed ${adm.bedNumber} (${adm.admissionNumber})`);
          }}
        />
      )}
    </>
  );
};
