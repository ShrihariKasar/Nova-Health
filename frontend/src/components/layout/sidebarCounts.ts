// Old-look sidebar counts (Job A Task 6, 7 Dec 2026): from today's queue, lab orders and beds as the server gives
// them; a doctor counts their own patients (matched by name). Replaces the demo-doctor filter and the demo rounds and
// observation beds kept in the browser. Pure, so it can be tested without a browser.
import { sameDoctor } from '../../pages/reception/stages';

export interface SidebarInput {
  me: string;
  queue: Array<{ doctor: string; status: string }>;
  labOrders: Array<{ stage: string; doctor?: string }>;
  beds: Array<{ occupied: boolean; daycare: boolean; primaryDoctor?: string }>;
  /** Signed-in chamber desk: the doctors this assistant works with (server /opd/my-doctors/). null: every doctor. */
  myDoctors?: string[] | null;
}

const WAITING_FOR_DOCTOR = new Set(['WAITING', 'TRIAGED', 'READY_FOR_DOCTOR', 'SCHEDULED']);

export const sidebarCounts = ({ me, queue, labOrders, beds, myDoctors = null }: SidebarInput) => {
  const mine = queue.filter((t) => sameDoctor(t.doctor, me));
  // step 3 OPD (9 Dec 2026): the chamber desk counts only its own doctors, as the assistant's workspace does
  const deskDoctor = (d?: string) => !myDoctors || myDoctors.some((n) => sameDoctor(d, n));
  const deskQueue = queue.filter((t) => deskDoctor(t.doctor));
  return {
    // doctor
    queueCount: mine.length,
    inpatientCount: beds.filter((b) => b.occupied && sameDoctor(b.primaryDoctor, me)).length,
    // chamber desk
    waitingCount: deskQueue.filter((t) => WAITING_FOR_DOCTOR.has(t.status)).length,
    labCount: labOrders.filter((o) => deskDoctor(o.doctor)).length,
    completedCount: deskQueue.filter((t) => t.status === 'COMPLETED').length,
    // nurse
    waitingTriage: queue.filter((t) => t.status === 'WAITING' || t.status === 'IN_TRIAGE').length,
    activeBeds: beds.filter((b) => b.occupied && b.daycare).length,
    pendingSamples: labOrders.filter((o) => o.stage === 'ORDERED').length,
  };
};
