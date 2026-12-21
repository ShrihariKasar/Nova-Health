// Pure, no imports: scripts/ipdRedesign.test.ts loads it outside the browser.
type NsType = 'LAMA' | 'DAMA' | 'ABSCONDED' | 'EXPIRED' | 'TRANSFERRED_OUT';

// Non-standard discharge: the screens use their own type names and field names; the server
// (ipd/services.py record_non_standard_discharge) uses LAMA_DAMA / DECEASED / TRANSFER_OUT and
// its own keys. LAMA and DAMA share one server type; againstAdvice keeps them apart.
const NS_TYPE_TO_SERVER: Record<string, string> = { LAMA: 'LAMA_DAMA', DAMA: 'LAMA_DAMA', ABSCONDED: 'ABSCONDED', EXPIRED: 'DECEASED', TRANSFERRED_OUT: 'TRANSFER_OUT' };
const NS_TYPE_FROM_SERVER: Record<string, NsType> = { LAMA_DAMA: 'LAMA', ABSCONDED: 'ABSCONDED', DECEASED: 'EXPIRED', TRANSFER_OUT: 'TRANSFERRED_OUT' };
const NS_KEYS: Record<string, string> = {
  lamaReason: 'lamaReason', lamaAttendantName: 'attendantName', lamaAttendantPhone: 'attendantContact',
  lamaAttendantRelationship: 'attendantRelationship', lamaClinicalRisksExplained: 'clinicalRisksExplained',
  abscondedLastSeenLocation: 'lastSeenLocation', abscondedPoliceDdNumber: 'policeDdNumber', abscondedBelongingsInventory: 'belongingsInventory',
  expiredImmediateCause: 'immediateCause', expiredAntecedentCause: 'antecedentCause', expiredUnderlyingCause: 'underlyingCause',
  expiredMccdNumber: 'mccdFormNumber', expiredMortuaryColdRoomNumber: 'mortuaryFreezer',
  expiredPronouncedBy: 'pronouncedBy', expiredMccdIssued: 'mccdIssued', expiredBodyHandedOverTo: 'bodyHandedOverTo',
  transferReceivingHospital: 'receivingHospital', transferAcceptingDoctor: 'receivingDoctorContact',
  transferAmbulanceTier: 'ambulanceType', transferParamedicHandover: 'paramedicInCharge',
};

export function toServerNonStandard(payload: Record<string, unknown>): Record<string, unknown> {
  const type = String(payload.dischargeType || '');
  const out: Record<string, unknown> = { dischargeType: NS_TYPE_TO_SERVER[type] || type };
  if (type === 'LAMA' || type === 'DAMA') out.againstAdvice = type;
  if (payload.notes !== undefined) out.notes = payload.notes;
  for (const [from, to] of Object.entries(NS_KEYS)) if (payload[from] !== undefined) out[to] = payload[from];
  // the server keeps who was told as text; the screen only has a tick
  if (payload.abscondedSecurityInformed === true) out.securityOfficerNotified = 'Security informed';
  return out;
}

type ServerRow = { dischargeType?: string; against_advice?: string; incidentTimestamp?: string; departureTimestamp?: string } & Record<string, unknown>;

export function fromServerNonStandard<T>(row: ServerRow): T {
  return {
    ...row,
    dischargeType: row?.dischargeType === 'LAMA_DAMA' && row?.against_advice === 'DAMA' ? 'DAMA' : NS_TYPE_FROM_SERVER[String(row?.dischargeType)] || row?.dischargeType,
    departureTimestamp: row?.incidentTimestamp ?? row?.departureTimestamp,
  } as T;
}
