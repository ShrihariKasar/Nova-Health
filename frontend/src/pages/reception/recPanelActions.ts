// Reception patient panel (new look, 18 Dec 2026): which action goes where in the one-row action bar. For each stage:
// one main action, at most two quick actions, and the rest in "More ▾" (red actions last). Pure — no imports at run
// time — so the checks can run it; the panel maps each key to the same handler, rule and tooltip as before.

export type PanelActionKey =
  | 'call' | 'collect' | 'printSlip' | 'printVisitSlip' | 'casePaper' | 'reassign' | 'priority' | 'triaged'
  | 'noShow' | 'cancelToken' | 'checkout' | 'callAgain' | 'reopen';

export interface PanelAction {
  key: PanelActionKey;
  label: string;
  danger?: boolean;
  disabled?: boolean;
  title?: string;
}

export interface PanelState {
  stage: 'waiting' | 'reports' | 'withDoctor' | 'done' | 'cancelled';
  /** the nurse has triaged the patient (or no server): Call to room is open */
  ready: boolean;
  feeDue: boolean;
  /** the fee as shown, e.g. "Rs. 350" */
  feeLabel: string;
  isPriority: boolean;
  /** triage already recorded (the demo-only "Triaged" button is then disabled) */
  triaged: boolean;
  /** a demo sign-in (no hospital server): the desk marks triage itself */
  demo: boolean;
  supervisor: boolean;
}

export interface PanelActions {
  primary: PanelAction | null;
  quick: PanelAction[];
  more: PanelAction[];
}

export const panelActions = (s: PanelState): PanelActions => {
  const collect: PanelAction = { key: 'collect', label: `Collect ${s.feeLabel}` };
  const printSlip: PanelAction = { key: 'printSlip', label: 'Print slip' };
  const casePaper: PanelAction = { key: 'casePaper', label: 'Case paper' };
  const printVisitSlip: PanelAction = { key: 'printVisitSlip', label: 'Print visit slip' };
  switch (s.stage) {
    case 'waiting': {
      const more: PanelAction[] = [
        { key: 'reassign', label: 'Change doctor' },
        { key: 'priority', label: 'Priority', disabled: s.isPriority, title: s.isPriority ? 'Already a priority patient' : undefined },
      ];
      if (s.demo) more.push({ key: 'triaged', label: 'Triaged', disabled: s.triaged, title: 'When the nurse confirms vitals are done' });
      if (s.feeDue) more.push(printSlip);
      more.push({ key: 'noShow', label: 'No-show', danger: true });
      if (s.supervisor) more.push({ key: 'cancelToken', label: 'Cancel token', danger: true, title: 'Cancel a token issued in error (supervisor)' });
      return {
        primary: s.ready
          ? { key: 'call', label: 'Call to room' }
          : { key: 'call', label: 'Waiting for nurse triage', disabled: true, title: 'The nurse triages the patient first' },
        quick: [s.feeDue ? collect : printSlip, casePaper],
        more,
      };
    }
    case 'reports':
      return { primary: printSlip, quick: [casePaper], more: [] };
    case 'withDoctor':
      return {
        primary: { key: 'checkout', label: 'Check out' },
        quick: [{ key: 'callAgain', label: 'Call again' }, s.feeDue ? collect : printSlip],
        more: s.feeDue ? [casePaper, printSlip] : [casePaper],
      };
    case 'done':
      return s.feeDue
        ? { primary: collect, quick: [printVisitSlip, casePaper], more: [] }
        : { primary: printVisitSlip, quick: [casePaper], more: [] };
    case 'cancelled':
    default:
      return { primary: { key: 'reopen', label: 'Patient arrived — back to the queue' }, quick: [], more: [] };
  }
};
