// Hospital overview: one row per service line (left), its live figures (right). HMS bible 19.6.
import React, { useMemo, useState } from 'react';
import { Activity, Siren, Stethoscope, Receipt, FlaskConical, Pill, BedDouble, Users, UserPlus, Package, Landmark, ConciergeBell, Scissors, ScanLine, Briefcase, ShieldCheck, Building2, LucideIcon } from 'lucide-react';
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
  HmsStat,
  HmsStatusPill,
  resolveActiveKey,
} from '../../../components/hms';
import type { HmsTone } from '../../../components/hms';
import { useUiPrefs } from '../../../styles/useUiPrefs';
import { T } from '../../../styles/tokens';
import { haTag } from '../haRules';
import { useCurrency } from '../../../config/currency';
import type { AdminOverview } from '../../../services/hospitalAdminService';

interface Line {
  key: string;
  title: string;
  icon: LucideIcon;
  sub: string;
  attention: string | null; // why it needs attention, or null
  badge: React.ReactNode;
  stats: HmsStat[];
  rows: [string, React.ReactNode][];
  note?: string;
}

export const AdminOverviewView: React.FC<{
  data: AdminOverview | null;
  loading: boolean;
  failed: boolean;
  initialFilter?: string;
  onNavigateTab: (tab: string, filter?: string) => void;
}> = ({ data, loading, failed, initialFilter, onNavigateTab }) => {
  const { format: money } = useCurrency();
  const v2 = useUiPrefs().theme === 'v2';
  const [search, setSearch] = useState('');
  const [pill, setPill] = useState<string>(initialFilter === 'attention' ? 'attention' : 'all');
  const [selected, setSelected] = useState<string | null>(initialFilter && initialFilter !== 'attention' ? initialFilter : null);

  const lines: Line[] = useMemo(() => {
    if (!data) return [];
    const out: Line[] = [];
    // a department's status: the old badge, or in the new look a sentence-case pill ("3 WAITING" → "3 waiting")
    const tag = (tone: HmsTone, text: string) => (v2 ? <HmsStatusPill {...haTag(tone, text)} /> : <HmsBadge tone={tone}>{text}</HmsBadge>);
    const na = tag('gray', 'UNAVAILABLE');
    const { opd, billing, lab, pharmacy, ipd, beds, staff, patients, reception, accounts, inventory, emergency, ot, hr, radiology, auditors, clinics } = data;
    out.push(
      reception
        ? {
            key: 'reception',
            title: 'Reception & front desk',
            icon: ConciergeBell,
            sub: `${reception.appointmentsToday} appointments today · ${reception.registeredToday} new patients`,
            attention: null,
            badge: tag(reception.waiting ? 'blue' : 'gray', `${reception.waiting} WAITING`),
            stats: [
              { label: 'Appointments today', value: reception.appointmentsToday },
              { label: 'Waiting', value: reception.waiting },
              { label: 'New patients', value: reception.registeredToday, tone: 'green' },
              { label: 'Cancelled', value: reception.cancelled },
            ],
            rows: [
              ['Appointments booked for today', reception.appointmentsToday],
              ['Waiting or triaged, not yet seen', reception.waiting],
              ['New patients registered today', reception.registeredToday],
              ['Cancelled today', reception.cancelled],
            ],
          }
        : { key: 'reception', title: 'Reception & front desk', icon: ConciergeBell, sub: 'Figures unavailable', attention: null, badge: na, stats: [], rows: [] },
      opd
        ? {
            key: 'opd',
            title: 'Outpatients (OPD)',
            icon: Stethoscope,
            sub: `${opd.visitsToday} visits today`,
            attention: null,
            badge: tag(opd.inQueue ? 'blue' : 'gray', `${opd.inQueue} IN QUEUE`),
            stats: [
              { label: 'Visits today', value: opd.visitsToday },
              { label: 'In queue', value: opd.inQueue },
              { label: 'Completed', value: opd.completed, tone: 'green' },
              { label: 'No-show / cancelled', value: opd.noShowOrCancelled },
            ],
            rows: [
              ['Visits registered today', opd.visitsToday],
              ['Still in the queue (waiting, triage, with the doctor, awaiting reports)', opd.inQueue],
              ['Completed or checked out', opd.completed],
            ],
          }
        : { key: 'opd', title: 'Outpatients (OPD)', icon: Stethoscope, sub: 'Figures unavailable', attention: null, badge: na, stats: [], rows: [] },
      billing
        ? {
            key: 'billing',
            title: 'Billing & collections',
            icon: Receipt,
            sub: `${money(billing.collectedToday)} collected today`,
            attention: billing.unpaidInvoices ? `${billing.unpaidInvoices} invoices unpaid` : null,
            badge: billing.unpaidInvoices ? tag('amber', `${billing.unpaidInvoices} UNPAID`) : tag('green', 'CLEAR'),
            stats: [
              { label: 'Collected today', value: money(billing.collectedToday), tone: 'green' },
              { label: 'Payments today', value: billing.paymentsToday },
              { label: 'Unpaid invoices', value: billing.unpaidInvoices, tone: billing.unpaidInvoices ? 'amber' : 'default' },
            ],
            rows: [
              ['Money received today (successful payments)', money(billing.collectedToday)],
              ['Payments taken today', billing.paymentsToday],
              ['Invoices unpaid or part-paid (all dates)', billing.unpaidInvoices],
            ],
          }
        : { key: 'billing', title: 'Billing & collections', icon: Receipt, sub: 'Figures unavailable', attention: null, badge: na, stats: [], rows: [] },
      lab
        ? {
            key: 'lab',
            title: 'Laboratory',
            icon: FlaskConical,
            sub: `${lab.ordersToday} orders today`,
            attention: lab.criticalUnacknowledged ? `${lab.criticalUnacknowledged} critical result(s) not read back` : null,
            badge: lab.criticalUnacknowledged ? tag('red', `${lab.criticalUnacknowledged} CRITICAL`) : tag('green', 'CLEAR'),
            stats: [
              { label: 'Orders today', value: lab.ordersToday },
              { label: 'Awaiting sign-off', value: lab.awaitingSignoff, tone: lab.awaitingSignoff ? 'amber' : 'default' },
              { label: 'Critical open', value: lab.criticalUnacknowledged, tone: lab.criticalUnacknowledged ? 'red' : 'green' },
            ],
            rows: [
              ['Orders placed today', lab.ordersToday],
              ['Results entered, waiting for the pathologist (all dates)', lab.awaitingSignoff],
              ['Critical values not yet read back by a doctor', lab.criticalUnacknowledged],
            ],
            note: lab.criticalUnacknowledged
              ? 'A critical value is open. The lab escalation ladder (lab in-charge → department admin → medical superintendent) handles it once its timer is scheduled.'
              : undefined,
          }
        : { key: 'lab', title: 'Laboratory', icon: FlaskConical, sub: 'Figures unavailable', attention: null, badge: na, stats: [], rows: [] },
      pharmacy
        ? {
            key: 'pharmacy',
            title: 'Pharmacy',
            icon: Pill,
            sub: `${pharmacy.dispensedToday} dispensed today`,
            attention: null,
            badge: tag(pharmacy.openOrders ? 'blue' : 'gray', `${pharmacy.openOrders} OPEN`),
            stats: [
              { label: 'Dispensed today', value: pharmacy.dispensedToday, tone: 'green' },
              { label: 'Open orders', value: pharmacy.openOrders },
            ],
            rows: [
              ['Orders dispensed today', pharmacy.dispensedToday],
              ['Orders not yet fully dispensed (all dates)', pharmacy.openOrders],
            ],
          }
        : { key: 'pharmacy', title: 'Pharmacy', icon: Pill, sub: 'Figures unavailable', attention: null, badge: na, stats: [], rows: [] },
      inventory
        ? {
            key: 'inventory',
            title: 'Central Inventory & Stores',
            icon: Package,
            sub: `${money(inventory.stockValue)} in stock · ${inventory.batches} batches`,
            attention: inventory.expiredBatches
              ? `${inventory.expiredBatches} expired batch(es) still on the shelf (${money(inventory.expiredValue)})`
              : inventory.latePurchaseOrders
                ? `${inventory.latePurchaseOrders} purchase order(s) past their delivery date`
                : inventory.belowMinimum
                  ? `${inventory.belowMinimum} item(s) below their minimum`
                  : null,
            badge: inventory.expiredBatches ? tag('red', `${inventory.expiredBatches} EXPIRED`)
              : inventory.belowMinimum ? tag('amber', `${inventory.belowMinimum} LOW`) : tag('green', 'OK'),
            stats: [
              { label: 'Stock value', value: money(inventory.stockValue) },
              { label: 'Expiring ≤ 90 days', value: inventory.expiring90d, tone: inventory.expiring90d ? 'amber' : 'default' },
              { label: 'Below minimum', value: inventory.belowMinimum, tone: inventory.belowMinimum ? 'amber' : 'green' },
              { label: 'Open POs', value: inventory.openPurchaseOrders, tone: inventory.latePurchaseOrders ? 'red' : 'default' },
            ],
            rows: [
              ['Stock value at cost, every store and item', money(inventory.stockValue)],
              ['Batches in stock', inventory.batches],
              ['Expired batches still holding stock', `${inventory.expiredBatches} · ${money(inventory.expiredValue)}`],
              ['Batches expiring within 90 days', inventory.expiring90d],
              ['Items below their minimum at a location', inventory.belowMinimum],
              ['Purchase orders open · past their delivery date', `${inventory.openPurchaseOrders} · ${inventory.latePurchaseOrders}`],
              ['Stock requisitions waiting for approval', inventory.requisitionsWaiting],
            ],
          }
        : { key: 'inventory', title: 'Central Inventory & Stores', icon: Package, sub: 'Figures unavailable', attention: null, badge: na, stats: [], rows: [] },
      accounts
        ? {
            key: 'accounts',
            title: 'Accounts & finance',
            icon: Landmark,
            sub: `${money(accounts.receivablesOutstanding)} owed to the hospital · ${accounts.lastMonth} ${accounts.lastMonthStatus === 'locked' ? 'closed' : 'not closed'}`,
            attention: accounts.billsOverdue
              ? `${accounts.billsOverdue} vendor bill(s) overdue (${money(accounts.billsOverdueAmount)})`
              : accounts.exceptionsCritical
                ? `${accounts.exceptionsCritical} critical financial exception(s) open`
                : accounts.lastMonthStatus !== 'locked' && new Date().getDate() > 10
                  ? `${accounts.lastMonth} is not closed yet`
                  : null,
            badge: accounts.billsOverdue ? tag('red', `${accounts.billsOverdue} OVERDUE`)
              : accounts.exceptionsOpen ? tag('amber', `${accounts.exceptionsOpen} EXCEPTIONS`) : tag('green', 'CLEAR'),
            stats: [
              { label: 'Owed to hospital', value: money(accounts.receivablesOutstanding) },
              { label: 'Bills due ≤ 7 days', value: money(accounts.billsDue7dAmount), note: `${accounts.billsDue7d} bill(s)` },
              { label: 'Journals waiting', value: accounts.journalsWaiting, tone: accounts.journalsWaiting ? 'amber' : 'default' },
              { label: `${accounts.lastMonth} close`, value: accounts.lastMonthStatus.replace(/_/g, ' '), tone: accounts.lastMonthStatus === 'locked' ? 'green' : 'amber' },
            ],
            rows: [
              ['Money owed to the hospital (insurance, corporate, patient credit)', money(accounts.receivablesOutstanding)],
              ['Of which older than 90 days', money(accounts.receivables90Plus)],
              ['Vendor bills overdue', `${accounts.billsOverdue} · ${money(accounts.billsOverdueAmount)}`],
              ['Vendor bills due in the next 7 days', `${accounts.billsDue7d} · ${money(accounts.billsDue7dAmount)}`],
              ['Journals waiting for approval', accounts.journalsWaiting],
              ['Financial exceptions open · critical', `${accounts.exceptionsOpen} · ${accounts.exceptionsCritical}`],
              [`Month-end close for ${accounts.lastMonth}`, accounts.lastMonthStatus.replace(/_/g, ' ')],
            ],
            note: 'Read-only. Accounts approves and posts these in its own workspace.',
          }
        : { key: 'accounts', title: 'Accounts & finance', icon: Landmark, sub: 'Figures unavailable', attention: null, badge: na, stats: [], rows: [] },
      beds && ipd
        ? {
            key: 'ipd',
            title: 'Inpatients & beds',
            icon: BedDouble,
            sub: `${beds.occupied}/${beds.total} beds occupied · ${ipd.admittedNow} admitted`,
            attention:
              ipd.admittedNow > beds.occupied
                ? `${ipd.admittedNow} patients admitted but only ${beds.occupied} beds marked occupied`
                : beds.total > 0 && beds.available === 0
                  ? 'No free beds'
                  : null,
            badge:
              ipd.admittedNow > beds.occupied ? (
                tag('amber', 'MISMATCH')
              ) : (
                tag(beds.available ? 'green' : 'red', `${beds.available} FREE`)
              ),
            stats: [
              { label: 'Admitted now', value: ipd.admittedNow },
              { label: 'Beds occupied', value: `${beds.occupied}/${beds.total}` },
              { label: 'Free', value: beds.available, tone: beds.available ? 'green' : 'red' },
              { label: 'Maintenance', value: beds.maintenance },
            ],
            rows: [
              ['Patients in hospital (incl. theatre and discharge in progress)', ipd.admittedNow],
              ['In theatre or recovery', ipd.inTheatreOrRecovery],
              ['Discharge in progress', ipd.dischargeInProgress],
              ['Admitted today · discharged today', `${ipd.admittedToday} · ${ipd.dischargedToday}`],
              ['Admission advice waiting for a bed', ipd.referralsWaiting],
              ['Discharge checks overridden (last 7 days)', ipd.gateOverrides7d],
              ['Beds: occupied · free · reserved · maintenance', `${beds.occupied} · ${beds.available} · ${beds.reserved} · ${beds.maintenance}`],
            ],
            note: ipd.gateOverrides7d ? 'Each override names who skipped a discharge check and why: see Audit trail.' : undefined,
          }
        : { key: 'ipd', title: 'Inpatients & beds', icon: BedDouble, sub: 'Figures unavailable', attention: null, badge: na, stats: [], rows: [] },
      emergency
        ? {
            key: 'emergency',
            title: 'Emergency',
            icon: Siren,
            sub: `${emergency.openNow} in ED now · ${emergency.arrivalsToday} arrivals today`,
            attention: emergency.massCasualty
              ? `Mass-casualty incident ${emergency.massCasualty.code}: ${emergency.massCasualty.title} (${emergency.massCasualty.registered} registered)`
              : emergency.divert
                ? `Ambulances diverted: ${emergency.divert.reason}`
                : emergency.breachesNow > 0
                ? `${emergency.breachesNow} patient${emergency.breachesNow > 1 ? 's' : ''} past the time to be seen`
                : emergency.mlcPending > 0
                  ? `${emergency.mlcPending} MLC case${emergency.mlcPending > 1 ? 's' : ''} without a police intimation`
                  : null,
            badge: emergency.massCasualty ? tag('red', 'MASS CASUALTY') : emergency.divert ? tag('amber', 'DIVERT') : emergency.breachesNow > 0 ? tag('red', `${emergency.breachesNow} BREACH`) : tag('green', 'ON TIME'),
            stats: [
              { label: 'In ED now', value: emergency.openNow },
              { label: 'Waiting for doctor', value: emergency.waitingDoctor, tone: emergency.waitingDoctor ? 'amber' : undefined },
              { label: 'Bays free', value: `${emergency.bedsFree}/${emergency.bedsTotal}` },
              { label: 'Awaiting IPD bed', value: emergency.awaitingBed },
            ],
            rows: [
              ['Arrivals today', emergency.arrivalsToday],
              ['Admitted today · died today', `${emergency.admittedToday} · ${emergency.deathsToday}`],
              ['Median door-to-doctor today', emergency.doorToDoctorMedian == null ? '—' : `${emergency.doorToDoctorMedian} min`],
              ['MLC without police intimation', emergency.mlcPending],
            ],
          }
        : { key: 'emergency', title: 'Emergency', icon: Siren, sub: 'Figures unavailable', attention: null, badge: na, stats: [], rows: [] },
      ot
        ? {
            key: 'ot',
            title: 'Operation theatres',
            icon: Scissors,
            sub: `${ot.onListToday} on today's list · ${ot.inTheatreNow} in theatre now`,
            attention: ot.lateStarts > 0 ? `${ot.lateStarts} case${ot.lateStarts > 1 ? 's' : ''} past the scheduled start`
              : ot.emergencyTheatreReleased > 0 ? 'The emergency theatre is released for planned cases' : null,
            badge: ot.lateStarts > 0 ? tag('amber', `${ot.lateStarts} LATE`) : tag('green', `${ot.onListToday} TODAY`),
            stats: [
              { label: 'On the list today', value: ot.onListToday },
              { label: 'In theatre now', value: ot.inTheatreNow },
              { label: 'In recovery', value: ot.inRecovery },
              { label: 'Requests waiting', value: ot.requestsWaiting, tone: ot.requestsWaiting ? 'amber' : undefined },
            ],
            rows: [
              ['Surgery requests waiting to be scheduled', ot.requestsWaiting],
              ['Late starts today', ot.lateStarts],
              ['Cancelled today', ot.cancelledToday],
              ['Emergency theatre released now', ot.emergencyTheatreReleased ? 'Yes' : 'No'],
            ],
          }
        : { key: 'ot', title: 'Operation theatres', icon: Scissors, sub: 'Figures unavailable', attention: null, badge: na, stats: [], rows: [] },
      radiology
        ? {
            key: 'radiology',
            title: 'Radiology',
            icon: ScanLine,
            sub: `${radiology.waitingScan} waiting for a scan · ${radiology.waitingReport} waiting for a report`,
            attention: radiology.criticalToday > 0 ? `${radiology.criticalToday} critical finding${radiology.criticalToday > 1 ? 's' : ''} reported today` : null,
            badge: radiology.criticalToday > 0 ? tag('red', `${radiology.criticalToday} CRITICAL`) : tag('blue', `${radiology.reportedToday} REPORTED`),
            stats: [
              { label: 'Ordered today', value: radiology.orderedToday },
              { label: 'Waiting scan', value: radiology.waitingScan },
              { label: 'Waiting report', value: radiology.waitingReport, tone: radiology.waitingReport ? 'amber' : undefined },
              { label: 'Reported today', value: radiology.reportedToday },
            ],
            rows: [['Critical findings today', radiology.criticalToday]],
          }
        : { key: 'radiology', title: 'Radiology', icon: ScanLine, sub: 'Figures unavailable', attention: null, badge: na, stats: [], rows: [] },
      hr
        ? {
            key: 'hr',
            title: 'Workforce (HR)',
            icon: Briefcase,
            sub: `${hr.onLeaveToday} on leave today · ${hr.leaveRequestsWaiting} leave requests waiting`,
            attention: hr.joiningRequestsWaiting > 0 ? `${hr.joiningRequestsWaiting} joining request${hr.joiningRequestsWaiting > 1 ? 's' : ''} waiting` : null,
            badge: tag('blue', `${hr.presentToday} PRESENT`),
            stats: [
              { label: 'Present today', value: hr.presentToday },
              { label: 'On leave', value: hr.onLeaveToday },
              { label: 'Absent', value: hr.absentToday, tone: hr.absentToday ? 'amber' : undefined },
              { label: 'Exits in progress', value: hr.exitsInProgress },
            ],
            rows: [
              ['Leave requests waiting', hr.leaveRequestsWaiting],
              ['Joining requests waiting', hr.joiningRequestsWaiting],
              ['Missed check-outs today', hr.missedCheckout],
              ['Latest payroll run', hr.payrollStatus || 'None yet'],
            ],
            note: 'Payroll amounts and salaries stay with HR and Accounts: the Hospital Admin sees status only.',
          }
        : { key: 'hr', title: 'Workforce (HR)', icon: Briefcase, sub: 'Figures unavailable', attention: null, badge: na, stats: [], rows: [] },
      {
        key: 'auditors',
        title: 'Auditors with access',
        icon: ShieldCheck,
        sub: auditors.length ? `${auditors.length} auditor${auditors.length > 1 ? 's' : ''} can read the books now` : 'No auditor has access now',
        attention: null,
        badge: tag(auditors.length ? 'amber' : 'gray', `${auditors.length} ACTIVE`),
        stats: [{ label: 'Active grants', value: auditors.length }],
        rows: auditors.map((a) => [`${a.auditor} · ${a.engagement}`, `until ${new Date(a.until).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })} · by ${a.grantedBy}`] as [string, React.ReactNode]),
        note: 'Granted for 1, 7, 15 or 30 days by the Finance Controller or CFO in Accounts → Auditors. Read-only, and every page they open is logged.',
      },
      ...(clinics.length
        ? [{
            key: 'clinics',
            title: 'New departments (OPD template)',
            icon: Building2,
            sub: `${clinics.length} department${clinics.length > 1 ? 's' : ''} · ${clinics.reduce((n, c) => n + c.visitsToday, 0)} patients today`,
            attention: clinics.some((c) => c.pricesWaiting) ? 'Prices waiting for Billing approval' : null,
            badge: clinics.some((c) => c.pricesWaiting) ? tag('amber', 'PRICES WAITING') : tag('green', `${clinics.length} ACTIVE`),
            stats: [
              { label: 'Departments', value: clinics.length },
              { label: 'Patients today', value: clinics.reduce((n, c) => n + c.visitsToday, 0) },
              { label: 'Staff posted', value: clinics.reduce((n, c) => n + c.staff, 0) },
              { label: 'Prices waiting', value: clinics.reduce((n, c) => n + c.pricesWaiting, 0) },
            ],
            rows: clinics.map((c) => [`${c.name}${c.surgical ? ' (surgical)' : ''}`, `${c.visitsToday} today · ${c.done} seen · ${c.staff} staff${c.pricesWaiting ? ` · ${c.pricesWaiting} price(s) waiting` : ''}`] as [string, React.ReactNode]),
          } as Line]
        : []),
      staff
        ? {
            key: 'staff',
            title: 'Staff accounts',
            icon: Users,
            sub: `${staff.activeAccounts} active logins · ${staff.departmentAssignments} department assignments`,
            attention: null,
            badge: tag('blue', `${staff.activeAccounts} ACTIVE`),
            stats: [
              { label: 'Active logins', value: staff.activeAccounts },
              { label: 'Deactivated', value: staff.inactiveAccounts },
              { label: 'Dept. assignments', value: staff.departmentAssignments },
              { label: 'Roles in use', value: staff.byRole.length },
            ],
            rows: staff.byRole.map((r) => [r.label, r.count] as [string, React.ReactNode]),
          }
        : { key: 'staff', title: 'Staff accounts', icon: Users, sub: 'Figures unavailable', attention: null, badge: na, stats: [], rows: [] },
      patients
        ? {
            key: 'patients',
            title: 'Patient register',
            icon: UserPlus,
            sub: `${patients.total} patients registered`,
            attention: null,
            badge: tag('gray', `${patients.registeredToday} TODAY`),
            stats: [
              { label: 'Registered', value: patients.total },
              { label: 'New today', value: patients.registeredToday },
            ],
            rows: [
              ['Patients on the register', patients.total],
              ['Registered today', patients.registeredToday],
            ],
          }
        : { key: 'patients', title: 'Patient register', icon: UserPlus, sub: 'Figures unavailable', attention: null, badge: na, stats: [], rows: [] },
    );
    return out;
  }, [data, money, v2]);

  const q = search.trim().toLowerCase();
  const attentionCount = lines.filter((l) => l.attention).length;
  const filtered = lines.filter((l) => (pill !== 'attention' || l.attention) && (!q || `${l.title} ${l.sub}`.toLowerCase().includes(q)));
  const rows: HmsListRow[] = filtered.map((l) => ({
    key: l.key,
    title: l.title,
    badge: l.badge,
    sub: l.sub,
    metaLeft: l.attention ? <span style={{ color: v2 ? T['st-waiting-text'] : '#B45309' }}>{l.attention}</span> : undefined,
  }));
  const activeKey = resolveActiveKey(rows, selected);
  const active = lines.find((l) => l.key === activeKey) || null;

  return (
    <HmsMasterDetail
      listId="admin-overview"
      title="Hospital overview"
      description={data ? `Live figures for ${new Date(data.date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}, read from each department's records.` : 'Live figures from each department.'}
      total={lines.length}
      rows={rows}
      search={search}
      onSearch={setSearch}
      searchPlaceholder="Search departments"
      pills={[
        { key: 'all', label: 'All', count: lines.length },
        { key: 'attention', label: 'Needs attention', count: attentionCount, tone: attentionCount ? 'amber' : undefined },
      ]}
      activePill={pill}
      onPill={setPill}
      selectedKey={activeKey}
      onSelect={setSelected}
      primaryLabel="view details"
      detailLabel="Department figures"
      {...(v2 ? { layout: 'table' as const, tableHeaders: { title: 'Department', metaLeft: 'Needs attention', badge: 'Status' } } : {})}
      emptyText={loading ? 'Loading hospital figures…' : failed ? 'Hospital figures could not be loaded.' : 'Nothing matches this search or filter.'}
      renderDetail={() =>
        !active ? (
          <HmsEmpty>{loading ? 'Loading…' : 'Select an item from the list to see its details.'}</HmsEmpty>
        ) : (
          <>
            <HmsDetailHeader icon={active.icon || Activity} title={active.title} badge={active.badge} subtitle={active.sub} />
            {active.stats.length > 0 && <HmsStatStrip items={active.stats} />}
            <HmsDetailBody>
              {active.attention && <HmsNotice tone="amber">{active.attention}</HmsNotice>}
              {active.note && <HmsNotice tone="blue">{active.note}</HmsNotice>}
              {active.rows.length ? (
                <HmsSection title={active.key === 'staff' ? 'Active logins by role' : 'Figures'}>
                  {active.rows.map(([label, value], i) => (
                    <HmsRow key={label} label={label} value={<strong>{value}</strong>} last={i === active.rows.length - 1} />
                  ))}
                </HmsSection>
              ) : (
                <HmsEmpty>These figures could not be read from the server.</HmsEmpty>
              )}
              {active.key === 'staff' && (
                <HmsNotice tone="blue">
                  These are real login accounts on the server. Manage them in Staff & logins.{' '}
                  <button type="button" onClick={() => onNavigateTab('accounts')} style={{ background: 'none', border: 'none', color: '#1D4ED8', fontWeight: 600, cursor: 'pointer', padding: 0, font: 'inherit' }}>
                    Open Staff & logins
                  </button>
                </HmsNotice>
              )}
            </HmsDetailBody>
          </>
        )
      }
    />
  );
};
