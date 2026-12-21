// Accounts redesign (docs/HEALTHRAY_GAP.md section 23). Phase A1: shared rules for every accounts screen in the new look:
// one chip group for the voucher (All · Draft · Pending approval · Posted), a sentence-case status pill for every
// journal, vendor-bill and expense status, and a sentence-case tag that keeps accounting acronyms (GST, TDS …).
function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`FAILED: ${message}`);
    process.exit(1);
  } else {
    console.log(`PASSED: ${message}`);
  }
}

console.log('ACCOUNTS REDESIGN\n');

/* ---------- A1: voucher stages, status pills, tags ---------- */
const a = await import('../src/pages/accounts/accRules');
const { voucherChips, voucherStage, voucherInChip, voucherChipCounts, voucherPill, accTag } = a;

assert(voucherChips('journal').map((c) => c.label).join(' · ') === 'All · Draft · Pending approval · Posted', 'journals: one chip group All · Draft · Pending approval · Posted');
assert(voucherChips('bill').map((c) => c.label).join(' · ') === 'All · Draft · Pending approval · Posted', 'vendor bills: the same chip group');
assert(voucherChips('expense').map((c) => c.label).join(' · ') === 'All · Draft · Pending approval · Approved',
  'expenses: the last chip says Approved (approving an expense does not post to the ledger)');

const J = ['draft', 'returned', 'submitted', 'in_approval', 'approved', 'posted', 'rejected', 'reversed'];
assert(J.map((s) => voucherStage('journal', s) || '-').join(',') === 'draft,draft,pending,pending,pending,posted,-,-',
  'journal stages: draft and returned are Draft; submitted, in approval and approved-not-posted wait; only posted is Posted; rejected and reversed have no chip');
const B = ['draft', 'returned', 'submitted', 'in_approval', 'approved', 'on_hold', 'scheduled', 'paid', 'rejected', 'cancelled'];
assert(B.map((s) => voucherStage('bill', s) || '-').join(',') === 'draft,draft,pending,pending,posted,posted,posted,posted,-,-',
  'vendor bill stages: approval posts the bill, so approved, on hold, scheduled and paid are Posted');
const E = ['draft', 'returned', 'submitted', 'in_approval', 'approved', 'rejected'];
assert(E.map((s) => voucherStage('expense', s) || '-').join(',') === 'draft,draft,pending,pending,posted,-', 'expense stages: approved is the last stage');
assert(voucherStage('journal', 'mystery') === null && voucherInChip('journal', 'mystery', 'all') && !voucherInChip('journal', 'mystery', 'draft'),
  'an unknown status shows only under All');
assert(voucherInChip('journal', 'returned', 'draft') && voucherInChip('bill', 'paid', 'posted') && !voucherInChip('bill', 'paid', 'pending'), 'chip filter follows the stage');

const counts = voucherChipCounts('journal', [{ status: 'draft' }, { status: 'returned' }, { status: 'in_approval' }, { status: 'posted' }, { status: 'rejected' }]);
assert(counts.all === 5 && counts.draft === 2 && counts.pending === 1 && counts.posted === 1, 'chip counts: rejected counts only under All');

assert(voucherPill('journal', 'returned').label === 'Returned to maker' && voucherPill('journal', 'returned').state === 'waiting', 'returned is amber "Returned to maker"');
assert(voucherPill('journal', 'approved').label === 'Approved · to post' && voucherPill('journal', 'posted').state === 'done', 'an approved journal waits to be posted; posted is green');
assert(voucherPill('bill', 'scheduled').label === 'Payment scheduled' && voucherPill('bill', 'paid').label === 'Paid' && voucherPill('bill', 'on_hold').label === 'On hold',
  'bill pills: on hold, payment scheduled, paid');
assert(voucherPill('expense', 'approved').label === 'Approved' && voucherPill('expense', 'in_approval').label === 'In approval', 'expense pills');
assert(voucherPill('journal', 'rejected').state === 'danger' && voucherPill('journal', 'reversed').state === 'neutral', 'rejected red, reversed grey');
assert(voucherPill('journal', 'weird_state').label === 'Weird state' && voucherPill('journal', 'weird_state').state === 'neutral', 'unknown status: the server word in sentence case, grey');

assert(accTag('red', 'FOLLOW UP').label === 'Follow up' && accTag('red', 'FOLLOW UP').state === 'danger', 'uppercase badge word becomes a sentence-case pill with the same colour');
assert(accTag('amber', 'GST DUE').label === 'GST due' && accTag('blue', 'TDS · PO MATCH').label === 'TDS · PO match' && accTag('gray', 'DOFA LIMIT').label === 'DoFA limit',
  'accounting acronyms keep their capitals (GST, TDS, PO, DoFA)');
assert(accTag('green', 'ON TRACK').state === 'done' && accTag('amber', 'UNMATCHED').state === 'waiting' && accTag('gray', 'CLEAR').state === 'neutral', 'tones map to pill states');

/* ---------- A2: executive (rail pages, sub-tabs, attention, home queue) ---------- */
const ex = await import('../src/pages/accounts/executive/execRules');
const { EXEC_PAGES, EXEC_PAGE_TITLE, execPageOf, execFirstTab, execSubTabs, execPageCount, execAttention, execRow } = ex;

assert(EXEC_PAGES.map((p) => EXEC_PAGE_TITLE[p]).join(' · ') === 'Today · Ledger · Receivables · Compliance · Requests & activity · Masters',
  'six rail pages (the 14-item menu fits the icon rail)');
assert(execPageOf('bills') === 'ledger' && execPageOf('bank') === 'ledger' && execPageOf('collections') === 'receivables' && execPageOf('docs') === 'compliance'
  && execPageOf('activity') === 'trace' && execPageOf('overview') === 'today' && execPageOf('nonsense') === 'today', 'every old page sits under one rail page; unknown opens Today');
assert(execPageOf('coa') === 'masters' && execPageOf('masters') === 'masters', 'the masters belong to the Masters page');
assert(execFirstTab('ledger') === 'events' && execFirstTab('receivables') === 'receivables' && execFirstTab('masters') === 'masters', 'a rail page opens on its first section');

const todo = { events: 3, journals: 2, bills: 4, billsAlert: true, bank: 5, expenses: 0, receivables: 2, collections: 1, gst: 1, docs: 0, returned: 1, integrityBroken: false };
const led = execSubTabs('ledger', todo);
assert(led.map((s) => s.label).join(',') === 'Event inbox,Journal entries,Vendor bills,Bank reconciliation,Expense requests', 'Ledger sub-tabs keep the old menu names');
assert(led[2].count === 4 && led[2].alert === true && led[4].count === undefined, 'sub-tabs carry the old menu counts; red only where the old menu was red');
assert(execSubTabs('today', todo).length === 0 && execSubTabs('masters', todo).length === 0, 'a page with one section has no sub-tabs');
assert(execPageCount('ledger', todo).count === 14 && execPageCount('ledger', todo).alert === true && execPageCount('compliance', { ...todo, gst: 0 }).count === undefined,
  'rail page count = its sub-tabs added up; nothing shows when nothing waits');

const att = execAttention({ duplicates: 2, returned: 1, overdue90: 3, integrityBroken: true, casesDue: 2 });
assert(att.map((x) => x.tone).join(',') === 'red,red,red,red,amber', 'attention: duplicate bills, returned work, 90+ day receivables and a broken audit chain (red); collection follow-ups (amber)');
assert(att[0].text === '2 vendor bills look like duplicates' && att[1].text === '1 entry returned to you' && att[2].text === '3 receivables over 90 days'
  && att[3].text === 'The audit hash chain does not verify' && att[4].text === '2 collection follow-ups due', 'attention wording');
assert(att[0].go.tab === 'bills' && att[0].go.filter === 'duplicates' && att[1].go.tab === 'requests' && att[1].go.filter === 'returned' && att[2].go.filter === '90_plus'
  && att[3].go.tab === 'activity' && att[4].go.tab === 'collections', 'each attention item opens the right page and filter');
assert(execAttention({ duplicates: 0, returned: 0, overdue90: 0, integrityBroken: false, casesDue: 0 }).length === 0, 'nothing wrong: no chip');

const w = (tab: string, status: string, tone = 'gray', title = 'X') => ({ key: `${tab}:1`, tab, section: tab, id: '1', title, ref: 'R-1', status, amount: 10, todo: '', tone: tone as 'gray' });
assert(execRow(w('journals', 'returned')).pill.label === 'Returned to maker' && execRow(w('journals', 'returned')).action === 'Correct and resubmit', 'returned journal: amber pill, correct and resubmit');
assert(execRow(w('journals', 'draft')).pill.label === 'Draft' && execRow(w('journals', 'draft')).action === 'Submit for approval', 'draft journal: submit for approval');
assert(execRow(w('bills', 'draft', 'red', 'Apex · duplicate risk')).pill.label === 'Duplicate risk' && execRow(w('bills', 'draft', 'red')).pill.state === 'danger'
  && execRow(w('bills', 'draft', 'red')).action === 'Check the original', 'duplicate-risk bill: red pill, check the original');
assert(execRow(w('events', 'pending_validation')).pill.label === 'To validate' && execRow(w('events', 'pending_validation')).action === 'Validate or reject', 'department event: validate or reject');
assert(execRow(w('bank', 'unmatched')).action === 'Match' && execRow(w('receivables', 'open', 'red')).pill.label === 'Over 90 days' && execRow(w('receivables', 'open', 'red')).action === 'Log follow-up',
  'bank line to match; overdue receivable to follow up');
assert(execRow(w('requests', 'returned')).action === 'Correct and resubmit' && execRow(w('gst', 'draft')).action === 'Review and submit' && execRow(w('expenses', 'draft')).action === 'Submit for approval',
  'returned request, GST draft batch, draft expense');

/* ---------- A3: executive pages: an old page filter opens the right stage chip ---------- */
const { voucherChipOf } = await import('../src/pages/accounts/accRules');
assert(voucherChipOf('journal', 'open') === 'draft' && voucherChipOf('bill', 'open') === 'draft' && voucherChipOf('expense', 'returned') === 'draft', 'old "Drafts & returned" link opens Draft');
assert(voucherChipOf('journal', 'review') === 'pending' && voucherChipOf('expense', 'in_approval') === 'pending' && voucherChipOf('bill', 'submitted') === 'pending', 'old "In approval" link opens Pending approval');
assert(voucherChipOf('journal', 'posted') === 'posted' && voucherChipOf('bill', 'approved') === 'posted' && voucherChipOf('expense', 'approved') === 'posted', 'old "Posted" / "Approved" link opens the last chip');
assert(voucherChipOf('bill', 'duplicates') === 'duplicates', 'vendor bills keep the Duplicate risk chip');
assert(voucherChipOf('journal', 'duplicates') === 'all' && voucherChipOf('journal', undefined) === 'all' && voucherChipOf('expense', 'closed') === 'all' && voucherChipOf('expense', 'rejected') === 'all',
  'no filter, or rejected / reversed (shown only under All): All');
assert(accTag('red', '95% duplicate risk').label === '95% duplicate risk' && accTag('red', '90+ DAYS').label === '90+ days' && accTag('amber', '2 RISK FLAGS').label === '2 risk flags',
  'a tag that starts with a number keeps the words after it in lower case');

/* ---------- A4: supervisor (rail pages, sub-tabs, attention, Review queue button) ---------- */
const sv = await import('../src/pages/accounts/supervisor/supRules');
const { SUP_PAGES, SUP_PAGE_TITLE, supPageOf, supFirstTab, supSubTabs, supPageCount, supAttention, supNextReview } = sv;

assert(SUP_PAGES.map((p) => SUP_PAGE_TITLE[p]).join(' · ') === 'Review queue · Approvals · Collections & compliance · Daily close · Team & escalations · Masters',
  'six rail pages (the 15-item menu fits the icon rail)');
assert(supPageOf('overview') === 'queue' && supPageOf('bills') === 'approvals' && supPageOf('recon') === 'approvals' && supPageOf('gst') === 'oversight'
  && supPageOf('collections') === 'oversight' && supPageOf('close') === 'close' && supPageOf('escalations') === 'tracking' && supPageOf('audit') === 'tracking'
  && supPageOf('nonsense') === 'queue', 'every old page sits under one rail page; unknown opens the review queue');
assert(supPageOf('coa') === 'masters' && supPageOf('auditchain') === 'masters' && supPageOf('masters') === 'masters', 'the masters belong to the Masters page');
assert(supFirstTab('approvals') === 'journals' && supFirstTab('oversight') === 'collections' && supFirstTab('tracking') === 'team' && supFirstTab('queue') === 'overview',
  'a rail page opens on its first section');

const st = { pending: 6, critical: 1, journals: 3, bills: 2, billsAlert: true, expenses: 1, recon: 2, collections: 1, collectionsAlert: false, gst: 0, docs: 4, closeBlockers: 2, team: 0, escalations: 1 };
const ap = supSubTabs('approvals', st);
assert(ap.map((s) => s.label).join(',') === 'Journal approvals,Vendor bill approvals,Expense approvals,Reconciliation reviews', 'Approvals sub-tabs keep the old menu names');
assert(ap[1].count === 2 && ap[1].alert === true && ap[0].alert === false && supSubTabs('oversight', st)[1].count === undefined, 'sub-tabs carry the old counts; red only where the old menu was red');
assert(supSubTabs('queue', st).length === 0 && supSubTabs('close', st).length === 0, 'a page with one section has no sub-tabs');
assert(supPageCount('approvals', st).count === 8 && supPageCount('approvals', st).alert === true, 'rail count = the page sections added up, red when one is red');
assert(supPageCount('queue', st).count === 6 && supPageCount('queue', st).alert === true && supPageCount('close', st).count === 2 && supPageCount('close', st).alert === true,
  'one-section pages still show their count on the rail (review queue, daily close blockers)');
assert(supPageCount('masters', st).count === undefined && supPageCount('tracking', { ...st, escalations: 0 }).count === undefined, 'nothing shows when nothing waits');

const sa = supAttention({ critical: 1, overdue: 2, closeBlockers: 3, openEscalations: 1, escalatedCases: 2 });
assert(sa.map((x) => x.tone).join(',') === 'red,red,red,amber,amber', 'attention: critical risk, overdue reviews, close blockers (red); escalations to forward, escalated cases (amber)');
assert(sa[0].text === '1 submission carries a critical risk flag' && sa[1].text === '2 reviews waiting over 24 hours' && sa[2].text === "3 blockers on today's close"
  && sa[3].text === '1 escalation to forward to the Accounts Manager' && sa[4].text === '2 collection cases escalated', 'attention wording');
assert(sa[0].go.tab === 'overview' && sa[0].go.filter === 'critical' && sa[1].go.filter === 'overdue' && sa[2].go.tab === 'close' && sa[2].go.filter === 'open'
  && sa[3].go.tab === 'escalations' && sa[3].go.filter === 'open' && sa[4].go.tab === 'collections' && sa[4].go.filter === 'escalated', 'each attention item opens the right page and filter');
assert(supAttention({ critical: 0, overdue: 0, closeBlockers: 0, openEscalations: 0, escalatedCases: 0 }).length === 0, 'nothing wrong: no chip');

assert(supNextReview([{ id: 'b', submitted_at: '2026-12-05T10:00:00Z' }, { id: 'a', submitted_at: '2026-12-04T09:00:00Z' }, { id: 'c', submitted_at: '2026-12-05T11:00:00Z' }]) === 'a',
  'Review queue button opens the oldest submission waiting');
assert(supNextReview([]) === null, 'nothing waiting: the button just opens the queue');

/* ---------- A5: manager (rail pages, sub-tabs, attention, Escalated approvals button) ---------- */
assert(accTag('green', 'OK').label === 'OK', 'OK stays in capitals');
const mg = await import('../src/pages/accounts/manager/mgrRules');
const { MGR_PAGES, MGR_PAGE_TITLE, MGR_HOME_TAB, mgrPageOf, mgrFirstTab, mgrSubTabs, mgrPageCount, mgrAttention, mgrNextDecision } = mg;

assert(MGR_PAGES.map((p) => MGR_PAGE_TITLE[p]).join(' · ') === 'Approvals · Money in & out · Budget & compliance · Reviews & close · Team & tracking · Masters',
  'six rail pages (the 22-item menu fits the icon rail)');
assert(MGR_HOME_TAB === 'escalated' && mgrPageOf('escalated') === 'approvals' && mgrPageOf('highvalue') === 'approvals', 'home is the escalated approvals queue');
assert(mgrPageOf('overview') === 'reviews' && mgrPageOf('weekly') === 'reviews' && mgrPageOf('monthend') === 'reviews', 'the command centre sits with the weekly review and month-end');
assert(mgrPageOf('cash') === 'money' && mgrPageOf('payables') === 'money' && mgrPageOf('gst') === 'budget' && mgrPageOf('exceptions') === 'budget'
  && mgrPageOf('staff') === 'people' && mgrPageOf('audit') === 'people' && mgrPageOf('nonsense') === 'approvals', 'every old page sits under one rail page; unknown opens Approvals');
assert(mgrPageOf('coa') === 'masters' && mgrPageOf('auditchain') === 'masters' && mgrPageOf('stocklink') === 'masters' && mgrPageOf('masters') === 'masters',
  'masters and the stock postings link belong to Masters');
assert(mgrFirstTab('money') === 'receivables' && mgrFirstTab('reviews') === 'overview' && mgrFirstTab('masters') === 'masters', 'a rail page opens on its first section');

const mt = { escalated: 3, highvalue: 2, receivables: 4, receivablesAlert: true, payables: 1, cashAlert: true, budgets: 2, gst: 0, exceptions: 1, exceptionsAlert: false,
  overview: 5, overviewAlert: true, monthend: 1, team: 0, escalations: 2 };
const mny = mgrSubTabs('money', mt);
assert(mny.map((s) => s.label).join(',') === 'Receivables control,Payables control,Cash flow monitor', 'Money sub-tabs keep the old menu names');
assert(mny[0].count === 4 && mny[0].alert === true && mny[2].count === undefined && mny[2].alert === true, 'sub-tabs carry the old counts; cash shows red with no count when below the buffer');
assert(mgrSubTabs('masters', mt).map((s) => s.label).join(',') === 'Masters,Stock postings link', 'Masters page: the masters list and the stock postings link');
assert(mgrPageCount('approvals', mt).count === 5 && mgrPageCount('approvals', mt).alert === true, 'rail count = the page sections added up; escalated approvals are red when any wait');
assert(mgrPageCount('money', mt).count === 5 && mgrPageCount('money', mt).alert === true && mgrPageCount('people', { ...mt, escalations: 0 }).count === undefined,
  'red when any section is red; nothing shows when nothing waits');
assert(mgrPageCount('masters', mt).count === undefined, 'masters never show a count');

const ma = mgrAttention({ cashBreach: true, missedPromises: 2, msmeOverdue: 1, overBudget: 1, delayed: 3, openEscalations: 2, unassigned: 1, overloaded: 1 });
assert(ma.map((x) => x.tone).join(',') === 'red,red,red,red,red,amber,amber,amber', 'attention: cash, promises, MSME bills, budgets, month-end (red); escalations, owners, capacity (amber)');
assert(ma[0].text === 'Cash falls below the buffer in the next 30 days' && ma[1].text === '2 payers missed a payment promise' && ma[2].text === '1 MSME vendor bill overdue'
  && ma[3].text === '1 department over budget' && ma[4].text === '3 month-end tasks delayed' && ma[5].text === '2 escalations open'
  && ma[6].text === '1 exception without an owner' && ma[7].text === '1 supervisor over capacity', 'attention wording');
assert(ma[0].go.tab === 'cash' && ma[1].go.tab === 'receivables' && ma[1].go.filter === 'risk' && ma[2].go.tab === 'payables' && ma[2].go.filter === 'overdue'
  && ma[3].go.filter === 'Over Budget' && ma[4].go.filter === 'Delayed' && ma[5].go.filter === 'open' && ma[6].go.filter === 'unassigned' && ma[7].go.tab === 'team',
  'each attention item opens the right page and filter');
assert(mgrAttention({ cashBreach: false, missedPromises: 0, msmeOverdue: 0, overBudget: 0, delayed: 0, openEscalations: 0, unassigned: 0, overloaded: 0 }).length === 0, 'nothing wrong: no chip');

assert(mgrNextDecision([{ id: 'a', status: 'approved', amount: '900000' }, { id: 'b', status: 'pending', amount: '20000' }, { id: 'c', status: 'escalated', amount: '75000' }]) === 'c',
  'Escalated approvals button opens the top case of the queue (waiting, largest amount)');
assert(mgrNextDecision([{ id: 'a', status: 'approved', amount: '900000' }]) === null, 'nothing waiting: the button just opens the queue');

/* ---------- A6: finance controller (rail pages, sub-tabs, attention) ---------- */
const fc = await import('../src/pages/accounts/controller/ctlRules');
const { CTL_PAGES, CTL_PAGE_TITLE, ctlPageOf, ctlFirstTab, ctlSubTabs, ctlPageCount, ctlAttention } = fc;

assert(CTL_PAGES.map((p) => CTL_PAGE_TITLE[p]).join(' · ') === 'Overview · Period close · Treasury & reporting · Compliance & audit · Governance · Masters & staff',
  'six rail pages (the 24-item menu fits the icon rail)');
assert(ctlPageOf('overview') === 'overview' && ctlPageOf('dashboard') === 'overview' && ctlPageOf('monthend') === 'close' && ctlPageOf('locks') === 'close'
  && ctlPageOf('payments') === 'treasury' && ctlPageOf('statements') === 'treasury' && ctlPageOf('auditors') === 'compliance' && ctlPageOf('audit') === 'compliance'
  && ctlPageOf('highrisk') === 'governance' && ctlPageOf('limits') === 'admin' && ctlPageOf('nonsense') === 'overview', 'every old page sits under one rail page; unknown opens the overview');
assert(ctlPageOf('coa') === 'admin' && ctlPageOf('auditchain') === 'admin' && ctlPageOf('masters') === 'admin' && ctlPageOf('stocklink') === 'admin', 'masters, stock link, limits and staff sit under Masters & staff');
assert(ctlFirstTab('close') === 'monthend' && ctlFirstTab('treasury') === 'payments' && ctlFirstTab('admin') === 'masters', 'a rail page opens on its first section');

const ft = { overview: { count: 3, alert: true }, monthend: { count: 2, alert: true }, quarterend: { count: 1 }, locks: { count: 0, alert: false },
  payments: { count: 4, alert: false }, bank: { count: 1, alert: true }, statements: { count: 0 }, controls: { count: 2, alert: false } };
const cl = ctlSubTabs('close', ft);
assert(cl.map((s) => s.label).join(',') === 'Month-end close,Quarter-end close,Year-end close,Period locks', 'Period close sub-tabs keep the old menu names');
assert(cl[0].count === 2 && cl[0].alert === true && cl[1].count === 1 && !cl[1].alert && cl[3].count === undefined, 'sub-tabs carry the old counts and red flags');
assert(ctlSubTabs('overview', ft).length === 0, 'a page with one section has no sub-tabs');
assert(ctlPageCount('overview', ft).count === 3 && ctlPageCount('overview', ft).alert === true, 'the overview shows its own count on the rail');
assert(ctlPageCount('treasury', ft).count === 5 && ctlPageCount('treasury', ft).alert === true && ctlPageCount('governance', ft).alert === false, 'rail count = sections added up, red when any is red');
assert(ctlPageCount('admin', ft).count === undefined && ctlPageCount('compliance', ft).count === undefined, 'nothing shows when nothing waits');

const fa = ctlAttention({ closeBlockers: 2, failingBatches: 1, unexplained: 1, criticalControls: 3, frozen: 1, reopenRequests: 1, unassigned: 2, pbcGaps: 1 });
assert(fa.map((x) => x.tone).join(',') === 'red,red,red,red,amber,amber,amber,amber', 'attention: close, payment checks, bank differences, critical controls (red); frozen, reopen, owners, PBC gaps (amber)');
assert(fa[0].text === "2 blockers on the month-end close" && fa[1].text === '1 payment batch fails its checks' && fa[2].text === '1 bank reconciliation has an unexplained difference'
  && fa[3].text === '3 critical control violations open' && fa[4].text === '1 bank account frozen' && fa[5].text === '1 period reopen request'
  && fa[6].text === '2 exceptions without an owner' && fa[7].text === '1 audit request with gaps', 'attention wording');
assert(fa[0].go.tab === 'monthend' && fa[0].go.filter === 'open' && fa[1].go.filter === 'blocked' && fa[2].go.tab === 'bank' && fa[2].go.filter === 'open'
  && fa[3].go.filter === 'critical' && fa[4].go.filter === 'accounts' && fa[5].go.tab === 'locks' && fa[5].go.filter === 'requests' && fa[6].go.filter === 'unassigned'
  && fa[7].go.tab === 'auditready' && fa[7].go.filter === 'gaps', 'each attention item opens the right page and filter');
assert(ctlAttention({ closeBlockers: 0, failingBatches: 0, unexplained: 0, criticalControls: 0, frozen: 0, reopenRequests: 0, unassigned: 0, pbcGaps: 0 }).length === 0, 'nothing wrong: no chip');

/* ---------- A7: CFO (rail pages, sub-tabs, attention, Strategic approvals button) ---------- */
const cf = await import('../src/pages/accounts/cfo/cfoRules');
const { CFO_PAGES, CFO_PAGE_TITLE, cfoPageOf, cfoFirstTab, cfoSubTabs, cfoPageCount, cfoAttention, cfoNextApproval } = cf;

assert(CFO_PAGES.map((p) => CFO_PAGE_TITLE[p]).join(' · ') === 'Overview · Financial health · Performance & planning · Investments & approvals · Board & growth · Risk & audit · Masters',
  'seven rail pages (the 21-item menu fits the icon rail)');
assert(cfoPageOf('overview') === 'overview' && cfoPageOf('dashboard') === 'overview' && cfoPageOf('departments') === 'performance' && cfoPageOf('dept') === 'performance'
  && cfoPageOf('cash') === 'health' && cfoPageOf('forecast') === 'performance' && cfoPageOf('approvals') === 'investments' && cfoPageOf('limits') === 'investments'
  && cfoPageOf('decisions') === 'executive' && cfoPageOf('auditors') === 'risk' && cfoPageOf('nonsense') === 'overview', 'every old page (and the server\'s old links) sits under one rail page');
assert(cfoPageOf('coa') === 'masters' && cfoPageOf('auditchain') === 'masters' && cfoPageOf('masters') === 'masters' && cfoPageOf('stocklink') === 'masters', 'masters and the stock link sit under Masters');
assert(cfoFirstTab('investments') === 'approvals' && cfoFirstTab('health') === 'pl' && cfoFirstTab('executive') === 'board', 'Investments & approvals opens on Strategic approvals');

const ct = { overview: { count: 2 }, capex: { count: 3 }, approvals: { count: 1 }, budget: { count: 1 }, risks: { count: 2, alert: true }, alerts: { count: 4, alert: false }, cash: { alert: true } };
const inv = cfoSubTabs('investments', ct);
assert(inv.map((s) => s.label).join(',') === 'Strategic approvals,CapEx planning,Approval limits', 'Investments sub-tabs keep the old menu names, Strategic approvals first');
assert(inv[0].count === 1 && inv[1].count === 3 && inv[2].count === undefined && !inv[0].alert, 'sub-tabs carry the old counts');
assert(cfoSubTabs('health', ct)[1].alert === true && cfoSubTabs('overview', ct).length === 0, 'cash keeps its red flag; one-section pages have no sub-tabs');
assert(cfoPageCount('investments', ct).count === 4 && cfoPageCount('investments', ct).alert === false && cfoPageCount('risk', ct).count === 6 && cfoPageCount('risk', ct).alert === true,
  'rail count = sections added up, red when any is red');
assert(cfoPageCount('masters', ct).count === undefined && cfoPageCount('executive', ct).count === undefined, 'nothing shows when nothing waits');

const ca = cfoAttention({ criticalAlerts: 2, criticalRisks: 1, capexAwaiting: 3, budgetAwaiting: true, boardDraft: true, risingRisks: 2 });
assert(ca.map((x) => x.tone).join(',') === 'red,red,amber,amber,amber,amber', 'attention: critical alerts and risks (red); CapEx, budget, board pack, rising risks (amber)');
assert(ca[0].text === '2 critical financial alerts open' && ca[1].text === '1 critical strategic risk' && ca[2].text === '3 CapEx requests awaiting your decision'
  && ca[3].text === 'Budget proposal awaiting your decision' && ca[4].text === 'Board pack not approved yet' && ca[5].text === '2 strategic risks rising', 'attention wording');
assert(ca[0].go.tab === 'alerts' && ca[0].go.filter === 'critical' && ca[1].go.tab === 'risks' && ca[1].go.filter === 'Critical' && ca[2].go.tab === 'capex' && ca[2].go.filter === 'awaiting'
  && ca[3].go.tab === 'budget' && ca[4].go.tab === 'board' && ca[5].go.filter === 'rising', 'each attention item opens the right page and filter');
assert(cfoAttention({ criticalAlerts: 1, criticalRisks: 0, capexAwaiting: 1, budgetAwaiting: false, boardDraft: false, risingRisks: 1 }).map((x) => x.text).join('|')
  === '1 critical financial alert open|1 CapEx request awaiting your decision|1 strategic risk rising', 'singular wording');
assert(cfoAttention({ criticalAlerts: 0, criticalRisks: 0, capexAwaiting: 0, budgetAwaiting: false, boardDraft: false, risingRisks: 0 }).length === 0, 'nothing wrong: no chip');

assert(cfoNextApproval([
  { id: 'a', status: 'Approved', risk_level: 'Critical', annual_impact: '900' },
  { id: 'b', status: 'Awaiting CFO', risk_level: 'Medium', annual_impact: '500' },
  { id: 'c', status: 'Awaiting CFO', risk_level: 'High', annual_impact: '100' },
  { id: 'd', status: 'Awaiting CFO', risk_level: 'High', annual_impact: '300' },
]) === 'd', 'Strategic approvals button opens the waiting approval with the highest risk, then the largest yearly impact');
assert(cfoNextApproval([{ id: 'a', status: 'Rejected', risk_level: 'High', annual_impact: '1' }]) === null, 'nothing waiting: the button just opens the list');

const { accValue } = await import('../src/pages/accounts/accRules');
assert(typeof accValue === 'function', 'accRules has a value pill');
assert(accValue('amber', '₹ 288 Cr revenue').label === '₹ 288 Cr revenue' && accValue('gray', 'Nov vs Oct').label === 'Nov vs Oct' && accValue('gray', 'CapEx').label === 'CapEx',
  'a value pill (amount, period, name) keeps the server\'s text as sent');
assert(accValue('amber', 'x').state === 'waiting' && accValue('blue', 'x').state === 'new', 'a value pill keeps the badge colour');

/* ---------- A8: auditor (rail pages, ledger home, attention) ---------- */
const au = await import('../src/pages/accounts/auditor/audRules');
const { AUD_PAGES, AUD_PAGE_TITLE, AUD_HOME_TAB, audPageOf, audFirstTab, audSubTabs, audPageCount, audAttention } = au;

assert(AUD_PAGES.map((p) => AUD_PAGE_TITLE[p]).join(' · ') === 'Ledger · Evidence · Trail & integrity · Masters', 'four rail pages (the auditor\'s 9-item menu)');
assert(AUD_HOME_TAB === 'ledger' && audFirstTab('ledger') === 'ledger', 'the new look opens on the general ledger (read-only ledger tables)');
assert(audPageOf('ledger') === 'ledger' && audPageOf('trace') === 'ledger' && audPageOf('pbc') === 'evidence' && audPageOf('controls') === 'evidence'
  && audPageOf('logs') === 'integrity' && audPageOf('overview') === 'integrity' && audPageOf('nonsense') === 'ledger', 'every old page sits under one rail page; unknown opens the ledger');
assert(audPageOf('coa') === 'masters' && audPageOf('dofa') === 'masters' && audPageOf('auditchain') === 'masters' && audPageOf('masters') === 'masters', 'the masters sit under Masters');
assert(audFirstTab('evidence') === 'pbc' && audFirstTab('integrity') === 'logs', 'a rail page opens on its first section');

const at = { pbc: { count: 3 }, controls: { count: 2, alert: true }, logs: { count: 0, alert: false }, overview: { alert: true } };
const ev = audSubTabs('evidence', at);
assert(ev.map((s) => s.label).join(',') === 'Audit readiness,Internal controls' && ev[0].count === 3 && !ev[0].alert && ev[1].count === 2 && ev[1].alert === true, 'Evidence sub-tabs keep the old names, counts and red flags');
assert(audSubTabs('integrity', at)[1].alert === true && audSubTabs('integrity', at)[0].count === undefined, 'a broken chain keeps its red flag on Engagement & integrity');
assert(audSubTabs('masters', at).length === 0, 'Masters has no sub-tabs');
assert(audPageCount('evidence', at).count === 5 && audPageCount('evidence', at).alert === true && audPageCount('ledger', at).count === undefined, 'rail count = sections added up, red when any is red');

const aa = audAttention({ chainBroken: true, brokenLogs: 2, accessInactive: true, criticalViolations: 1, accessDaysLeft: null, uncovered: 3 });
assert(aa.map((x) => x.tone).join(',') === 'red,red,red,red,amber', 'attention: chain, broken entries, access, critical violations (red); controls not run (amber)');
assert(aa[0].text === 'The audit hash chain is broken' && aa[1].text === '2 audit entries fail the hash check' && aa[2].text === 'Your engagement access is not active'
  && aa[3].text === '1 critical control violation open' && aa[4].text === '3 controls not yet run', 'attention wording');
assert(audAttention({ chainBroken: false, brokenLogs: 0, accessInactive: false, criticalViolations: 0, accessDaysLeft: 2, uncovered: 0 }).map((x) => `${x.tone}:${x.text}:${x.go.tab}`).join('|') === 'amber:Access ends in 2 days:overview',
  'access ending within 3 days is amber and opens the engagement page');
assert(aa[0].go.tab === 'overview' && aa[1].go.tab === 'logs' && aa[1].go.filter === 'broken' && aa[2].go.tab === 'overview' && aa[3].go.tab === 'controls' && aa[3].go.filter === 'open'
  && aa[4].go.tab === 'controls' && aa[4].go.filter === 'coverage', 'each attention item opens the right page and filter');
assert(audAttention({ chainBroken: false, brokenLogs: 1, accessInactive: false, criticalViolations: 0, accessDaysLeft: 0, uncovered: 1 }).map((x) => x.text).join('|')
  === '1 audit entry fails the hash check|Access ends today|1 control not yet run', 'singular wording; access ending today');
assert(audAttention({ chainBroken: false, brokenLogs: 0, accessInactive: false, criticalViolations: 0, accessDaysLeft: 9, uncovered: 0 }).length === 0
  && audAttention({ chainBroken: false, brokenLogs: 0, accessInactive: false, criticalViolations: 0, accessDaysLeft: null, uncovered: 0 }).length === 0, 'nothing wrong (or no access window): no chip');
assert(audAttention({ chainBroken: false, brokenLogs: 0, accessInactive: true, criticalViolations: 0, accessDaysLeft: -4, uncovered: 0 }).length === 1, 'expired access shows once (not also as ending)');

/* ---------- Integration §30.9: no invented facts on the accounts forms ---------- */
{
  const { readFileSync } = await import('node:fs');
  const src = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
  const forms = src('pages/accounts/executive/ExecutiveForms.tsx');
  const svc = src('services/accountsService.ts');
  const mgr = src('pages/accounts/manager/ManagerControlViews.tsx');
  const ctl = src('pages/accounts/controller/ControllerGovernanceViews.tsx');
  const ledger = src('pages/accounts/executive/ExecutiveLedgerViews.tsx');
  const sup = src('pages/accounts/supervisor/SupervisorApprovalsView.tsx');
  assert(forms.includes("const [invoiceDate, setInvoiceDate] = useState('');") && forms.includes("const [dueDate, setDueDate] = useState('');"),
    'A1: a vendor bill starts with no invoice or due date (they come from the invoice, not today + 30)');
  assert(forms.includes('useState<number | null>(null)') && forms.includes('Choose the GST rate on the invoice.') && !forms.includes('useState(18)'),
    'A1: the GST rate is chosen from the invoice (no 18% default)');
  assert(forms.includes('department_id: deptCode') && forms.includes('Choose the department this bill is for.'), 'A1: a vendor bill says its department');
  assert(forms.includes('if (terms && d) setDueDate(addDaysIso(d, terms));'), 'A1: the due date follows the vendor terms once the invoice date is known');
  assert(forms.includes("const [dept, setDept] = useState('');") && forms.includes("const [type, setType] = useState('');") && !forms.includes("useState('opd')")
    && !forms.includes("useState('medical_consumables')"), 'A2: an expense starts with no department or category chosen');
  assert(forms.includes('getHospitalDepartments()') && svc.includes("('/organization/departments')") && !forms.includes("['opd', 'Outpatient (OPD)']"),
    "A2: departments are the hospital's own list from the server, not a fixed five");
  assert(ledger.includes('budget_available_at_submit == null ? null') && sup.includes("'No budget set for this department'"),
    'A2: no budget set shows as such, never as a figure');
  assert(!svc.includes("'FY2026-27'") && svc.includes('params: fy ? { fy } : {}'), 'budgets: no fixed year; the server answers for this financial year');
  assert(mgr.includes('requestBudgetExplanation(b.id, c)') && mgr.includes('escalateBudgetOverrun(b.id, c)') && !mgr.includes('(b.dept, c)'),
    'B5: budget actions address the budget row by its id');
  assert(mgr.includes("b.head || '—'"), "B5: no named head shows a dash (never 'HOD')");
  assert(ctl.includes('flagStatementVariance(st, line.line_key, c, s.period)') && ctl.includes("approveFinancialStatement(st, acks.includes('confirmed'), s.period)")
    && svc.includes('{ ack: acknowledged, period }'), 'B4: flag and approve act on the statement for the period on screen');
}

/* ---------- D9c (13 Dec 2026): a vendor bill's category is chosen, never assumed ---------- */
{
  const { readFileSync } = await import('node:fs');
  const forms = readFileSync(new URL('../src/pages/accounts/executive/ExecutiveForms.tsx', import.meta.url), 'utf8');
  assert(forms.includes("const [category, setCategory] = useState('');"), 'D9c: vendor bill category starts empty');
  assert(forms.includes("if (!category) return setError('Choose the bill category.');"), 'D9c: no category, no bill ("Choose the bill category.")');
  assert(/BILL_CATEGORIES\.map/.test(forms) && /value=\{category\}[\s\S]{0,200}<option value="">Choose category…<\/option>/.test(forms), 'D9c: category select starts at "Choose category…"');
  assert(/department_id: deptCode,\s*category,/.test(forms), 'D9c: the chosen category is sent');
  for (const k of ['pharmacy_supplies', 'medical_consumables', 'lab_supplies', 'equipment', 'maintenance', 'utilities', 'professional_services', 'other'])
    assert(forms.includes(`['${k}', `), `D9c: category ${k} matches the server's list`);
}

/* ---------- Plan A task 2 (17 Dec 2026): the patient who paid, on Journals and the General ledger (new look) ---------- */
{
  const { readFileSync } = await import('node:fs');
  const svc = readFileSync(new URL('../src/services/accountsService.ts', import.meta.url), 'utf8');
  const jv = readFileSync(new URL('../src/pages/accounts/executive/ExecutiveLedgerViews.tsx', import.meta.url), 'utf8');
  const aud = readFileSync(new URL('../src/pages/accounts/auditor/AuditorViews.tsx', import.meta.url), 'utf8');
  assert(/export interface JournalVoucher \{[^}]*?patient\?: \{ uhid: string; name: string \} \| null;/.test(svc),
    'plan A: a journal carries patient?: { uhid, name } | null');
  assert(/export interface AuditorLedgerEntry \{[^}]*?patient_uhid\?: string;\s*patient_name\?: string;/.test(svc),
    'plan A: a ledger entry carries patient_uhid and patient_name');
  assert(jv.includes('matches(q, [j.reference_no, j.description, j.external_reference, ...(v2 ? [j.patient?.name, j.patient?.uhid] : [])])'),
    'plan A: Journals search finds the patient by name or UHID (new look; the old look searches as before)');
  assert(jv.includes("searchPlaceholder={v2 ? 'Search reference, narration or patient' : 'Search reference or narration'}"),
    'plan A: the Journals search says it finds patients (new look; old look wording unchanged)');
  assert(jv.includes("{v2 && j.patient && <> · {j.patient.name || 'Patient'} · {j.patient.uhid}</>}"), 'plan A: a Journals row shows the patient (new look)');
  assert(jv.includes('{v2 && j.patient && <HmsRow label="Patient" value={patientLabel(j.patient.name, j.patient.uhid)} />}'),
    'plan A: the journal detail has a Patient row (new look)');
  assert(jv.includes("const patientLabel = (name: string, uhid: string) => (name ? `${name} · ${uhid}` : uhid);"),
    'plan A: a blank name shows just the UHID');
  assert(aud.includes('has(q, [g.journal, g.account, g.cost_center, g.department, ...(v2 ? [g.patient_name, g.patient_uhid] : [])])'),
    'plan A: General ledger search finds the patient by name or UHID (new look; the old look searches as before)');
  assert(aud.includes("const v2 = useUiPrefs().theme === 'v2';") && aud.includes("${v2 && g.patient_uhid ? ` · ${g.patient_name || 'Patient'} (${g.patient_uhid})` : ''}"),
    'plan A: a General ledger row shows the patient (new look only; the old look shares this view)');
  assert(aud.includes('{v2 && g.patient_uhid && <HmsRow label="Patient" value={g.patient_name ? `${g.patient_name} · ${g.patient_uhid}` : g.patient_uhid} />}'),
    'plan A: the ledger entry detail has a Patient row (new look)');
}

console.log('\naccounts redesign OK');
