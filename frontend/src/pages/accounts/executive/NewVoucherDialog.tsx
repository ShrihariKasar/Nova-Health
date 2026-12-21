// Accounts · executive · new look (docs/HEALTHRAY_GAP.md section 23, phase A2): the one "New voucher" button opens this
// small chooser; each choice opens the same form the old header buttons opened (New journal, Record vendor bill,
// Raise expense). Nothing is saved here.
import React from 'react';
import { NotebookTabs, ReceiptText, WalletCards } from 'lucide-react';
import { HMS, HmsButton, HmsModal } from '../../../components/hms';
import { T } from '../../../styles/tokens';

type Kind = 'journal' | 'bill' | 'expense';
const CHOICES: { kind: Kind; icon: typeof NotebookTabs; title: string; text: string; keys: string }[] = [
  { kind: 'journal', icon: NotebookTabs, title: 'Journal entry', text: 'Accruals, adjustments and reclassifications. Debits must equal credits.', keys: 'Alt+J' },
  { kind: 'bill', icon: ReceiptText, title: 'Vendor bill', text: 'A supplier invoice to pay, with GST and TDS.', keys: 'Alt+B' },
  { kind: 'expense', icon: WalletCards, title: 'Expense request', text: 'Petty cash, reimbursements and other spends that need approval.', keys: 'Alt+X' },
];

export const NewVoucherDialog: React.FC<{ onPick: (kind: Kind) => void; onClose: () => void }> = ({ onPick, onClose }) => (
  <HmsModal title="New voucher" description="Pick what to raise. It goes to the Accounts Supervisor when you submit it." onClose={onClose} width={520}
    footer={<HmsButton onClick={onClose}>Cancel</HmsButton>}>
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
      {CHOICES.map((c, i) => (
        <button key={c.kind} type="button" data-autofocus={i === 0 ? true : undefined} onClick={() => onPick(c.kind)}
          style={{ display: 'flex', alignItems: 'center', gap: '14px', width: '100%', minHeight: '64px', padding: '12px 14px', textAlign: 'left',
            background: T.surface, border: `1px solid ${HMS.border}`, borderRadius: '12px', cursor: 'pointer' }}>
          <c.icon size={22} aria-hidden="true" style={{ color: T['primary-strong'], flexShrink: 0 }} />
          <span style={{ flex: 1, minWidth: 0 }}>
            <span style={{ display: 'block', fontSize: '15px', fontWeight: 700, color: HMS.text }}>{c.title}</span>
            <span style={{ display: 'block', fontSize: '13px', color: HMS.textMuted }}>{c.text}</span>
          </span>
          <span style={{ fontSize: '12px', color: HMS.textMuted, whiteSpace: 'nowrap' }}>{c.keys}</span>
        </button>
      ))}
    </div>
  </HmsModal>
);
