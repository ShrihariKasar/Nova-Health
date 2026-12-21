// Inventory redesign (docs/HEALTHRAY_GAP.md section 22). Phase I1: shared rules for every inventory screen in the new look:
// one chip group for the requisition (All · Requested · Approved · Issued · Received), a sentence-case status pill for
// every server status, a stock pill and an expiry pill. Rules only, nothing on screen yet.
function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`❌ FAILED: ${message}`);
    process.exit(1);
  } else {
    console.log(`✓ PASSED: ${message}`);
  }
}

console.log('🧪 INVENTORY REDESIGN\n');

/* ---------- I1: requisition stages, stock and expiry pills ---------- */
const r = await import('../src/pages/inventory/invRules');
const { REQ_CHIPS, reqChip, reqInChip, reqChipCounts, reqStatus, stockPill, expiryPill, INV_EXPIRY_SOON_DAYS } = r;

assert(REQ_CHIPS.map((c) => c.label).join(' · ') === 'All · Requested · Approved · Issued · Received', 'one chip group: All · Requested · Approved · Issued · Received');
const SERVER = ['SUBMITTED', 'APPROVED', 'REJECTED', 'SENT', 'RECEIVED', 'RECEIVED_SHORT', 'CANCELLED'];
assert(reqChip('SUBMITTED') === 'requested' && reqChip('APPROVED') === 'approved' && reqChip('SENT') === 'issued', 'waiting for approval is Requested, approved is Approved, sent is Issued');
assert(reqChip('RECEIVED') === 'received' && reqChip('RECEIVED_SHORT') === 'received', 'received and received short are both Received');
assert(reqChip('REJECTED') === null && reqChip('CANCELLED') === null, 'rejected and cancelled have no stage chip (they show only under All)');
assert(SERVER.every((s) => reqInChip(s, 'all')), 'every server status shows under All');
assert(!reqInChip('REJECTED', 'requested') && reqInChip('SUBMITTED', 'requested') && !reqInChip('SUBMITTED', 'approved'), 'a chip shows only its own stage');

const counts = reqChipCounts(SERVER.map((status) => ({ status })));
assert(counts.all === 7 && counts.requested === 1 && counts.approved === 1 && counts.issued === 1 && counts.received === 2, 'chip counts: All counts everything, Received counts received and received short');

const pills = SERVER.map(reqStatus);
assert(pills.every((p) => p.label && p.label[0] === p.label[0].toUpperCase() && p.label.slice(1) !== p.label.slice(1).toUpperCase()), 'every status has a sentence-case label (no OVERDUE / TO PICK words)');
assert(reqStatus('SUBMITTED').state === 'waiting' && reqStatus('RECEIVED').state === 'done' && reqStatus('RECEIVED_SHORT').state === 'danger', 'pill colours: waiting for approval amber, received green, received short red');
assert(reqStatus('REJECTED').state === 'neutral' && reqStatus('CANCELLED').state === 'neutral', 'rejected and cancelled are grey');
assert(reqStatus('SOMETHING_NEW', 'From the server').label === 'From the server' && reqStatus('SOMETHING_NEW').state === 'neutral', 'an unknown status shows the server\'s own label in grey');

assert(stockPill(0, 50).state === 'danger' && stockPill(0, 50).label === 'Out of stock', 'stock pill: nothing usable is red "Out of stock"');
assert(stockPill(-2, 0).state === 'danger', 'stock pill: below zero is also out of stock');
assert(stockPill(12, 50).state === 'waiting' && stockPill(12, 50).label === 'Low · 12 left', 'stock pill: at or below the reorder level is amber "Low · n left"');
assert(stockPill(50, 50).state === 'waiting', 'stock pill: exactly at the reorder level counts as low');
assert(stockPill(80, 50).state === 'done' && stockPill(80, 50).label === 'In stock · 80', 'stock pill: above the reorder level is green "In stock · n"');
assert(stockPill(5, 0).state === 'done', 'stock pill: no reorder level set means anything above zero is in stock');

assert(INV_EXPIRY_SOON_DAYS === 30, 'expiry window is 30 days, as the inventory KPIs and expiry watch use');
assert(expiryPill(null) === null, 'expiry pill: no expiry date, no pill');
assert(expiryPill(-4)?.state === 'danger' && expiryPill(-4)?.label === 'Expired 4 days ago', 'expiry pill: expired is red with how long ago');
assert(expiryPill(-1)?.label === 'Expired 1 day ago', 'expiry pill: one day is singular');
assert(expiryPill(0)?.state === 'danger' && expiryPill(0)?.label === 'Expires today', 'expiry pill: expiring today is red');
assert(expiryPill(12)?.state === 'waiting' && expiryPill(12)?.label === '12 days left', 'expiry pill: inside 30 days is amber with the days left');
assert(expiryPill(30)?.state === 'waiting', 'expiry pill: day 30 is still inside the window');
assert(expiryPill(31)?.state === 'done', 'expiry pill: after 30 days is green');

/* ---------- I2: manager shell (six rail pages, sub-tabs, attention chip, home queue) ---------- */
const m = await import('../src/pages/inventory/mgrRules');
const { MGR_PAGES, MGR_PAGE_TITLE, mgrPageOf, mgrFirstTab, mgrSubTabs, mgrPageCount, mgrAttention, mgrQueue } = m;
const OLD_TABS = ['overview', 'stock', 'ledger', 'batches', 'counts', 'requisitions', 'transfers', 'purchase-requests', 'orders',
  'receipts', 'exceptions', 'items', 'suppliers', 'locations', 'reports', 'settings'];

assert(MGR_PAGES.length === 6 && MGR_PAGES.map((p) => MGR_PAGE_TITLE[p]).join(' · ') === 'Today · Stock · Requests · Purchasing · Masters · Reports & settings',
  'manager rail: six pages Today · Stock · Requests · Purchasing · Masters · Reports & settings (the shell shows the icon rail at 10 or fewer)');
const NONE = {};
const reached = OLD_TABS.filter((t) => { const p = mgrPageOf(t); return mgrFirstTab(p) === t || mgrSubTabs(p, NONE).some((s) => s.key === t); });
assert(reached.length === OLD_TABS.length, 'every one of the 16 old menu pages is still reachable as a rail page or a sub-tab');
assert(mgrPageOf('overview') === 'today' && mgrPageOf('nonsense') === 'today', 'Dashboard is Today; an unknown page opens Today (the old default)');
assert(mgrPageOf('ledger') === 'stock' && mgrPageOf('transfers') === 'requests' && mgrPageOf('exceptions') === 'purchasing' && mgrPageOf('locations') === 'masters' && mgrPageOf('settings') === 'control',
  'old pages sit under the right rail page');
assert(mgrSubTabs('today', NONE).length === 0 && mgrSubTabs('stock', NONE).map((s) => s.label).join(' · ') === 'Stock by location · Stock ledger · Batches & expiry · Counts & adjustments',
  'sub-tabs only when a page has more than one section, with the old menu names');

const T0 = { outOfStock: 2, belowReorder: 9, expiring: 4, expired: 1, countsPending: 3, reqApprove: 5, reqToSend: 2, escalated: 1, inTransit: 6,
  shortReceipts: 1, ordersOpen: 7, overdueOrders: 2, receiptsToInspect: 3, exceptions: 1, unmatchedSuppliers: 2, ledgerProblem: true };
const stockTabs = mgrSubTabs('stock', T0);
assert(stockTabs[0].count === 9 && stockTabs[0].alert === true && stockTabs[1].count === undefined && stockTabs[2].count === 4 && stockTabs[3].count === 3,
  'stock sub-tabs carry their to-do counts (below reorder, expiring, counts to approve); red when something is out or expired');
assert(mgrSubTabs('requests', T0)[0].count === 7 && mgrSubTabs('requests', T0)[0].alert === true && mgrSubTabs('requests', T0)[1].count === 6,
  'requisitions count to approve + to send (red when escalated); transfers count in transit');
assert(mgrSubTabs('masters', T0)[0].count === undefined && mgrSubTabs('masters', T0)[1].count === 2,
  'masters show no totals as to-do (only unmatched supplier names)');
assert(mgrPageCount('today', T0).count === undefined, 'Today has no rail count');
assert(mgrPageCount('stock', T0).count === 16 && mgrPageCount('stock', T0).alert === true, 'a rail page counts its sub-tabs\' to-do and is red when any is');
const EMPTY = { outOfStock: 0, belowReorder: 0, expiring: 0, expired: 0, countsPending: 0, reqApprove: 0, reqToSend: 0, escalated: 0, inTransit: 0,
  shortReceipts: 0, ordersOpen: 0, overdueOrders: 0, receiptsToInspect: 0, exceptions: 0, unmatchedSuppliers: 0, ledgerProblem: false };
assert(MGR_PAGES.every((p) => mgrPageCount(p, EMPTY).count === undefined) && mgrSubTabs('purchasing', EMPTY).every((s) => s.count === undefined),
  'nothing waiting: no counts anywhere');

const att = mgrAttention(T0);
const firstAmber = att.findIndex((a) => a.tone === 'amber');
assert(att.length === 10 && firstAmber > 0 && att.slice(firstAmber).every((a) => a.tone === 'amber'), 'attention chip: red items first, then amber');
assert(att.every((a) => OLD_TABS.includes(a.go.tab)), 'every attention item opens a real page');
assert(att.find((a) => a.key === 'grn')?.go.filter === 'Pending QC' && att.find((a) => a.key === 'out')?.go.filter === 'out',
  'attention items open the page on the right filter (deliveries to inspect, out of stock)');
assert(att.find((a) => a.key === 'out')?.text === '2 items out of stock' && mgrAttention({ ...EMPTY, countsPending: 1 })[0].text === '1 opening count to approve',
  'attention wording is plain with singular and plural');
assert(mgrAttention(EMPTY).length === 0, 'nothing wrong: no attention chip');

const R = (id: string, status: string, requestedAt: string) => ({ id, status, requestedAt });
const queue = mgrQueue([R('a', 'RECEIVED', '2026-12-01'), R('b', 'APPROVED', '2026-12-03'), R('c', 'SUBMITTED', '2026-12-02'), R('d', 'SENT', '2026-12-01'), R('e', 'REJECTED', '2026-11-01')]);
assert(queue.map((x) => x.id).join(',') === 'c,b', 'home queue: requisitions to approve or to send, oldest first');

/* ---------- I3: manager pages as tables ---------- */
const { pickedKey, statusPill, tagPill, reqChipOf } = r;
const rows3 = [{ key: 'a' }, { key: 'b' }];
assert(pickedKey(rows3, null) === null && pickedKey(rows3, '') === null, 'table: nothing chosen, no side panel (the table keeps the full width)');
assert(pickedKey(rows3, 'b') === 'b' && pickedKey(rows3, 'gone') === null, 'table: the chosen row opens; a row the filter hid closes the panel');
assert(statusPill('PENDING QC', 'TO INSPECT').label === 'To inspect' && statusPill('PENDING QC', 'TO INSPECT').state === 'waiting', 'status pill: sentence case, amber for waiting work');
assert(statusPill('POSTED').label === 'Posted' && statusPill('POSTED').state === 'done' && statusPill('REJECTED').state === 'danger' && statusPill('PO ISSUED').state === 'engaged',
  'status pill colours follow the old badge tones (green done, red problem, blue in progress)');
assert(statusPill('SOMETHING').state === 'neutral' && statusPill('AWAITING_APPROVAL').label === 'Awaiting approval', 'status pill: unknown is grey; underscores become spaces');
assert(tagPill('red', 'OVERDUE').label === 'Overdue' && tagPill('red', 'OVERDUE').state === 'danger' && tagPill('amber', 'DUPLICATE?').label === 'Duplicate?' && tagPill('gray', 'NO VENDOR').label === 'No vendor',
  'tags: OVERDUE / DUPLICATE? / NO VENDOR read as sentence-case pills');
assert(reqChipOf('SUBMITTED') === 'requested' && reqChipOf('APPROVED') === 'approved' && reqChipOf('SENT') === 'issued' && reqChipOf('RECEIVED') === 'received',
  'links into requisitions open the matching stage chip');
assert(reqChipOf('all') === 'all' && reqChipOf(undefined) === 'requested' && reqChipOf('new') === 'requested', 'no filter (or New request) opens Requested, as the old page opened To approve');
assert(stockPill(12, 0, true).state === 'waiting' && stockPill(12, 50, false).state === 'done', 'stock pill can follow the page\'s own low rule (location reorder levels)');

/* ---------- I4: storekeeper (Today's work table, attention chip, batch pill) ---------- */
const sk = await import('../src/pages/inventory/storekeeper/storeRules');
const { storeQueue, storeAttention, storeBatchPill } = sk;
const name = (c: string) => `Store ${c}`;
const work = storeQueue({
  ordersDue: [
    { id: 'o1', number: 'PO-1', supplier: 'Apex', expected: '2026-12-10', overdue: false, lines: [{ outstanding: 5 }, { outstanding: 0 }] },
    { id: 'o2', number: 'PO-2', supplier: 'Medline', expected: '2026-12-01', overdue: true, lines: [{ outstanding: 2 }] },
  ],
  toInspect: [{ id: 'g1', number: 'GRN-1', supplier: 'Apex', receivedAt: '2026-12-04T10:00:00Z', lines: [{}, {}] }],
  toIssue: [{ id: 'r1', number: 'REQ-1', to: 'PH', decidedAt: '2026-12-03T09:00:00Z', requestedAt: '2026-12-02T09:00:00Z', lines: [{}] }],
  incoming: [
    { id: 't1', number: 'TR-1', from: 'CS', status: 'IN_TRANSIT', sentAt: '2026-12-04T08:00:00Z', lines: [{}] },
    { id: 't2', number: 'TR-2', from: 'CS', status: 'RECEIVED', sentAt: '2026-12-01T08:00:00Z', lines: [{}] },
  ],
}, name);
assert(work.map((w) => w.doc).join(',') === 'PO-2,GRN-1,REQ-1,TR-1,PO-1', 'Today\'s work: overdue orders, then receipts to inspect, requisitions to send, transfers arriving, orders due');
assert(work.every((w) => w.action && w.pill.label && w.pill.label[0] === w.pill.label[0].toUpperCase()), 'every row names its job and has a sentence-case pill');
assert(work[0].pill.state === 'danger' && work[0].action === 'Record delivery' && work[1].action === 'Inspect and post' && work[2].action === 'Pick and send' && work[3].action === 'Receive',
  'the job each row opens: record the overdue delivery, inspect and post, pick and send, receive the transfer');
assert(work[2].place === 'To Store PH' && work[3].place === 'From Store CS', 'rows say where the stock goes or comes from, by store name');
assert(work[4].what === '1 line to come' && work[1].what === '2 lines', 'plain counts with singular and plural');
const shortWork = storeQueue({ ordersDue: null, toInspect: null, toIssue: [{ id: 'r1', number: 'REQ-1', to: 'PH', decidedAt: null, requestedAt: '2026-12-02', lines: [{}] }], incoming: null }, name, (id) => id === 'r1');
assert(shortWork[0].pill.label === 'Short of stock' && shortWork[0].pill.state === 'danger' && shortWork[0].action === 'Pick and send',
  'a requisition the store cannot fill shows red "Short of stock" on Today, as on the Requisitions page');
assert(storeQueue({ ordersDue: null, toInspect: null, toIssue: null, incoming: null }, name).length === 0, 'nothing loaded: an empty table, never made-up rows');

const satt = storeAttention({ expired: 2, overdue: 1, toInspect: 3 });
assert(satt.map((a) => a.tone).join(',') === 'red,red,amber' && satt[0].text === '2 expired batches still on the shelves', 'attention: expired stock and overdue orders (red), deliveries to inspect (amber)');
assert(satt[0].go.tab === 'expiry' && satt[0].go.filter === 'expired' && satt[2].go.filter === 'inspect', 'each attention item opens the right page and filter');
assert(storeAttention({ expired: 0, overdue: 0, toInspect: 0 }).length === 0 && storeAttention({ expired: 1, overdue: 0, toInspect: 0 })[0].text === '1 expired batch still on the shelves',
  'no chip when nothing is wrong; singular wording');
assert(storeBatchPill({ quarantined: true, daysToExpiry: 40 }).label === 'Quarantined' && storeBatchPill({ quarantined: false, daysToExpiry: -3 }).label === 'Expired 3 days ago'
  && storeBatchPill({ quarantined: true, daysToExpiry: -3 }).label === 'Expired 3 days ago' && storeBatchPill({ quarantined: false, daysToExpiry: 12 }).state === 'waiting',
  'store batch pill: expired first, then quarantined, then days left');

/* ---------- I5: procurement (desk table, attention chip, reorder suggestion) ---------- */
const pr = await import('../src/pages/inventory/procurement/procRules');
const { procQueue, procAttention, reorderSuggest } = pr;
const need = (id: string, total: number, extra: Partial<{ covered: boolean; controlled: boolean; onOrder: number; requested: number }> = {}) => ({
  item: { id, name: `Item ${id}`, total, reorderLevel: 50, controlled: !!extra.controlled }, onOrder: extra.onOrder || 0, requested: extra.requested || 0, covered: !!extra.covered,
});
const po = (id: string, expected: string) => ({ id, number: `PO-${id}`, supplier: 'Apex', expected, total: '1200', lines: [{ item: 'Gloves' }, { item: 'Masks' }] });
const desk = procQueue({
  toOrder: [{ id: 'p1', number: 'PR-1', department: 'PHARMACY', value: '500', approvedAt: '2026-12-03', lines: [{ item: 'ORS', quantity: 10 }] }],
  overdue: [po('o1', '2026-12-01')],
  dueSoon: [po('o2', '2026-12-08')],
  needs: [need('i1', 0), need('i2', 12), need('i3', 5, { covered: true }), need('i4', 3, { controlled: true })],
}, (d) => (d === 'PHARMACY' ? 'Pharmacy' : d));
assert(desk.map((w) => w.doc).join(',') === 'PO-o1,PR-1,Item i1,Item i2,Item i4,PO-o2', 'desk: overdue deliveries, approved requests to order, items not on order (out of stock first), then deliveries due this week; covered items are left out');
assert(desk[0].action === 'New promised date' && desk[1].action === 'Order on agreed terms' && desk[2].action === 'Raise request' && desk[5].action === 'Open order',
  'each row names its job: chase the late order, order the approved request, raise a request, open the order due');
assert(desk[4].action === 'Open' && desk[4].kind === 'need', 'a controlled item is not raised from the desk (the old page does not allow it either); the row only opens it');
assert(desk[0].pill.state === 'danger' && desk[2].pill.label === 'Out of stock' && desk[3].pill.label === 'Low · 12 left' && desk[1].pill.label === 'Approved · to order',
  'pills: overdue red, out of stock red, low amber, approved to order');
assert(desk[1].party === 'Pharmacy' && desk[1].what === 'ORS × 10' && desk[0].what === 'Gloves, Masks', 'rows say who it is for and what it is');
assert(procQueue({ toOrder: null, overdue: null, dueSoon: null, needs: null }, (d) => d).length === 0, 'nothing loaded: empty, never made-up rows');
assert(reorderSuggest(need('x', 12, { onOrder: 20, requested: 10 })) === 58 && reorderSuggest(need('y', 120)) === 0, 'suggested quantity: twice the reorder level less what is here and coming, never below zero');
assert(desk[3].suggest === reorderSuggest(need('i2', 12)), 'the desk offers the same quantity as the Reorder page');

const pa = procAttention({ overdue: 2, outNotOrdered: 1, emergency: 3, lateSuppliers: 1 });
assert(pa.map((a) => a.tone).join(',') === 'red,red,amber,amber' && pa[0].text === '2 deliveries overdue' && pa[1].text === '1 item out of stock with nothing on order',
  'attention: overdue deliveries and out-of-stock items nobody is buying (red), emergency purchases and late suppliers (amber)');
assert(pa[0].go.tab === 'orders' && pa[0].go.filter === 'overdue' && pa[1].go.filter === 'uncovered' && pa[2].go.tab === 'emergency', 'each attention item opens the right page');
assert(procAttention({ overdue: 0, outNotOrdered: 0, emergency: 0, lateSuppliers: 0 }).length === 0, 'nothing wrong: no chip');

/* ---------- I6: stock controller (control desk table, attention chip, class pill) ---------- */
const sc = await import('../src/pages/inventory/control/controlRules');
const { controlQueue, controlAttention, clsPill } = sc;
const shelf = (id: string, cls: string, days: number | null = 200) => ({ id, item: `Item ${id}`, locationName: 'Central store', cls, value: '900', countDueOn: '2026-12-01', daysToExpiry: days, quantity: 4 });
const ctl = controlQueue({
  overdue: [shelf('a1', 'A'), shelf('b1', 'B')],
  rows: [shelf('x1', 'C', -3), shelf('x2', 'C', 10), shelf('a1', 'A')],
  waiting: [{ id: 'c1', number: 'CNT-1', item: 'Gauze', locationName: 'Ward store', difference: -2, value: '40', at: '2026-12-04' }],
  differences: [{ id: 't1', number: 'TR-1', from: 'CS', to: 'PH', receivedAt: '2026-12-03', lines: [{ item: 'ORS', sent: 10, received: 8, resolution: null }, { item: 'Gloves', sent: 5, received: 5, resolution: null }] }],
}, (c) => (c === 'CS' ? 'Central store' : 'Pharmacy'));
assert(ctl.map((w) => w.doc).join(',') === 'Item a1,Item b1,Item x1,TR-1,CNT-1', 'control desk: counts due (class A first), expired stock on shelves, transfer differences, then counts waiting for an approver');
assert(ctl[0].action === 'Blind count' && ctl[2].action === 'Open expiry' && ctl[3].action === 'Investigate' && ctl[4].action === 'Open count',
  'each row names its job: count the shelf, look at the expired batch, investigate the short transfer, open the waiting count');
assert(ctl[0].pill.label === 'Count due · class A' && ctl[0].pill.state === 'danger' && ctl[1].pill.state === 'waiting' && ctl[2].pill.label === 'Expired 3 days ago'
  && ctl[3].pill.label === 'Short received' && ctl[4].pill.label === 'Waiting for approver', 'pills: class A due red, other due amber, expired red, short received, waiting for approver');
assert(ctl[3].what === 'ORS short 2' && ctl[3].place === 'Central store → Pharmacy' && ctl[4].what === 'Gauze · −2', 'rows say what is short or different and where');
assert(controlQueue({ overdue: null, rows: null, waiting: null, differences: null }, (c) => c).length === 0, 'nothing loaded: empty, never made-up rows');

const ca = controlAttention({ ledgerProblems: 2, expired: 1, overdueA: 3, differences: 1 });
assert(ca.map((a) => a.tone).join(',') === 'red,red,red,amber' && ca[0].text === 'Stock ledger disagrees in 2 places' && ca[1].text === '1 expired batch still on the shelves'
  && ca[2].text === '3 class A shelves overdue for a count', 'attention: ledger problems, expired stock and class A counts overdue (red), transfer differences (amber)');
assert(ca[0].go.tab === 'ledger' && ca[1].go.filter === 'expired' && ca[2].go.tab === 'plan' && ca[2].go.filter === 'overdue' && ca[3].go.tab === 'differences', 'each attention item opens the right page');
assert(controlAttention({ ledgerProblems: 0, expired: 0, overdueA: 0, differences: 0 }).length === 0, 'nothing wrong: no chip (the red ledger banner moves into it)');
assert(clsPill('A').label === 'Class A' && clsPill('A').state === 'danger' && clsPill('B').state === 'waiting' && clsPill('C').state === 'neutral', 'class pill keeps the capital letter: Class A red, B amber, C grey');

/* ---------- I7: inventory admin (approvals desk, attention chip) ---------- */
const ad = await import('../src/pages/inventory/deptadmin/adminRules');
const { adminQueue, adminAttention } = ad;
const appr = (key: string, kind: 'requisition' | 'purchase' | 'emergency' | 'count', extra: Partial<{ overdue: boolean; needsFinance: boolean }> = {}) => ({
  key, kind, id: key, number: key.toUpperCase(), title: `T ${key}`, sub: `S ${key}`, value: 1000, levelLabel: 'Department admin',
  needsFinance: !!extra.needsFinance, raisedBy: 'Ravi', raisedAt: '2026-12-01', overdue: !!extra.overdue, note: '',
});
const aq = adminQueue([appr('r1', 'requisition'), appr('p1', 'purchase', { needsFinance: true }), appr('e1', 'emergency', { overdue: true }), appr('c1', 'count')]);
assert(aq.map((w) => w.key).join(',') === 'e1,r1,p1,c1', 'approvals desk: overdue first, then the queue\'s own order (oldest first)');
assert(aq[0].pill.label === 'Overdue' && aq[0].pill.state === 'danger' && aq[1].pill.label === 'Requisition' && aq[2].pill.label === 'Purchase request' && aq[3].pill.label === 'Count',
  'pills: overdue red, otherwise the kind in sentence case');
assert(aq[1].action === 'Decide' && aq[2].action === 'Finance decides', 'next step: decide, or say the Finance authority decides (above the department level)');
assert(adminQueue(null).length === 0, 'nothing loaded: empty, never made-up rows');

const aa = adminAttention({ ledgerProblems: 1, overdue: 2, overBudget: 1, splits: 1, belowMin: 3 });
assert(aa.map((a) => a.tone).join(',') === 'red,red,red,amber,amber' && aa[0].text === 'Stock ledger disagrees (1 problem)' && aa[1].text === '2 approvals overdue'
  && aa[2].text === '1 department over budget' && aa[3].text === '1 requisition flagged as a possible split' && aa[4].text === '3 reorder rules below minimum',
  'attention: ledger, overdue approvals and over-budget departments (red), possible splits and rules below minimum (amber)');
assert(aa[0].go.tab === 'performance' && aa[1].go.tab === 'approvals' && aa[2].go.tab === 'budgets' && aa[3].go.tab === 'approvals' && aa[3].go.filter === 'requisition' && aa[4].go.tab === 'rules',
  'each attention item opens the right page');
assert(adminAttention({ ledgerProblems: 0, overdue: 0, overBudget: 0, splits: 0, belowMin: 0 }).length === 0, 'nothing wrong: no chip (the red ledger banner moves into it)');

/* ---------- 10 Dec 2026 (gap §30.8): staff choose every answer; nothing is filled in for them ---------- */
const fs = await import('node:fs');
const src = (f: string) => fs.readFileSync(`src/${f}`, 'utf-8');
const store = src('pages/inventory/storekeeper/StoreDialogs.tsx'), proc = src('pages/inventory/procurement/ProcDialogs.tsx');
const ctrl = src('pages/inventory/control/ControlDialogs.tsx'), adm = src('pages/inventory/deptadmin/AdminDialogs.tsx');
const reqv = src('pages/inventory/views/InvRequisitionsView.tsx'), dreq = src('components/inventory/DepartmentRequisitions.tsx');
const setv = src('pages/inventory/views/InvControlViews.tsx'), mast = src('pages/inventory/views/InvMastersViews.tsx');
const skw = src('pages/inventory/storekeeper/StorekeeperWorkspace.tsx');
assert(/\{ quantity: '', batch: '', expiry: '' \}/.test(store) && !/quantity: String\(outstanding\)/.test(store) && /orders\.length === 1 \? orders\[0\]\.id : ''/.test(store), 'delivery: quantities start blank, order chosen only when one is open');
assert(!/active\[0\]\?\.id/.test(proc) && /useState\(''\);\s+\/\/ the date the supplier promised/.test(proc) && !/setExpected\(plusDays/.test(proc) && !/: plusDays\(3\)\)/.test(proc), 'purchase order: no guessed supplier, promised date or new date');
assert(/category: '',/.test(mast) && /schedule: '',/.test(mast) && /!!f\.category && !!f\.schedule/.test(mast), 'new medicine: form and schedule must be chosen');
assert(/department: '', period/.test(setv) && /location: '', min/.test(setv) && !/PH-STORE/.test(setv), 'settings: department and store start blank');
assert(!/\[0\]\?\.(id|code) \|\| /.test(store + proc + ctrl + adm + reqv + dreq + mast), 'no form falls back to the first row');
assert(!/'CS'/.test(dreq + skw) && !/'INVENTORY'\)/.test(adm + proc), 'no made-up store code or department');
assert(/if \(firstStore && !storeKnown\) setStore\(firstStore\)/.test(skw), 'storekeeper opens on a store they work');

console.log('\n✅ inventory redesign OK');
