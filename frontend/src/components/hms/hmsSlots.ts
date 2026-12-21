// What the shell hands to the page header in the icon-rail layout (no top bar): the department's status chips.
import { createContext, useContext } from 'react';
import type React from 'react';

export interface HmsShellSlots {
  /** Set only when the shell has no top bar (icon rail): the page header shows them instead. */
  statusChips: React.ReactNode | null;
}

export const HmsShellSlotsContext = createContext<HmsShellSlots>({ statusChips: null });
export const useHmsShellSlots = () => useContext(HmsShellSlotsContext);
