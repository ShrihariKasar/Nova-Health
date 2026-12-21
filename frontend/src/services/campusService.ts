// Campus structure on the server (hospital-admin plan, phase 7): buildings, floors, wards, rooms and where beds are.
// Inpatient operations (admissions, ward nursing, bed cleaning, bed tariffs) wait for the IPD department.
import api from './api';

type Raw = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface BedCounts { total: number; available: number; occupied: number; reserved: number; maintenance: number }
export interface CampusRoom { id: string; number: string; type: string; capacity: number; operational: boolean; department: string | null; departmentName: string | null; wardId: string | null; beds: BedCounts }
export interface CampusBed { id: string; number: string; status: string; type: string; room: string | null }
export interface CampusWard { id: string; code: string; name: string; type: string; active: boolean; plannedBeds: number; nurseInCharge: string; department: string | null; departmentName: string | null; beds: BedCounts; bedNumbers: string[]; bedList: CampusBed[]; bedType: string; rooms: CampusRoom[] }
export interface CampusFloor { id: string; code: string; level: number; label: string; wing: string; accessZone: string; active: boolean; wards: CampusWard[]; rooms: CampusRoom[] }
export interface CampusBuilding {
  id: string; code: string; name: string; type: string; active: boolean; totalFloors: number; basements: number; fireNocStatus: string; fireNocValidUntil: string | null;
  powerBackupKva: number; centralOxygen: boolean; stretcherLifts: number; intercom: string; notes: string; floors: CampusFloor[]; beds: BedCounts; wards: number; rooms: number;
}
export interface CampusRoomChoice { id: string; number: string; type: string; place: string; ward: string | null; department: string | null; departmentName: string | null }
export interface Campus {
  rooms: CampusRoomChoice[];
  buildings: CampusBuilding[]; unplacedRooms: CampusRoom[]; unplacedBeds: { id: string; number: string; status: string; room: string | null }[]; allBeds: BedCounts;
  departments: { code: string; name: string }[]; options: { buildingTypes: string[]; wardTypes: string[]; roomTypes: string[]; noc: string[]; bedTypes: string[]; wardBedType: Record<string, string>; bedPrices: Record<string, number> }; waitsForIpd: string[];
  imported?: Record<string, number>; provisioned?: Record<string, number>;
}

const room = (r: Raw): CampusRoom => ({ id: r.id, number: r.number, type: r.type, capacity: r.capacity, operational: !!r.operational, department: r.department, departmentName: r.department_name, wardId: r.ward_id, beds: r.beds });
const map = (d: Raw): Campus => ({
  rooms: d.rooms || [],
  buildings: (d.buildings || []).map((b: Raw) => ({
    id: b.id, code: b.code, name: b.name, type: b.type, active: !!b.active, totalFloors: b.total_floors, basements: b.basements, fireNocStatus: b.fire_noc_status,
    fireNocValidUntil: b.fire_noc_valid_until, powerBackupKva: b.power_backup_kva, centralOxygen: !!b.central_oxygen, stretcherLifts: b.stretcher_lifts, intercom: b.intercom || '',
    notes: b.notes || '', beds: b.beds, wards: b.wards, rooms: b.rooms,
    floors: (b.floors || []).map((f: Raw) => ({
      id: f.id, code: f.code, level: f.level, label: f.label || '', wing: f.wing || '', accessZone: f.access_zone || '', active: !!f.active, rooms: (f.rooms || []).map(room),
      wards: (f.wards || []).map((w: Raw) => ({ id: w.id, code: w.code, name: w.name, type: w.type, active: !!w.active, plannedBeds: w.planned_beds, nurseInCharge: w.nurse_in_charge || '',
        department: w.department, departmentName: w.department_name, beds: w.beds, bedNumbers: w.bed_numbers || [], bedList: w.bed_list || [], bedType: w.bed_type || 'STANDARD',
        rooms: (w.rooms || []).map(room) })),
    })),
  })),
  unplacedRooms: (d.unplaced_rooms || []).map(room), unplacedBeds: d.unplaced_beds || [], allBeds: d.all_beds, departments: d.departments || [],
  options: { buildingTypes: d.options?.building_types || [], wardTypes: d.options?.ward_types || [], roomTypes: d.options?.room_types || [], noc: d.options?.noc || [],
    bedTypes: d.options?.bed_types || [], wardBedType: d.options?.ward_bed_type || {}, bedPrices: d.options?.bed_prices || {} },
  waitsForIpd: d.waits_for_ipd || [], imported: d.imported, provisioned: d.provisioned,
});

const post = async (body: Raw) => map((await api.post('/organization/campus', body)).data);

export const campusService = {
  async get(): Promise<Campus> { return map((await api.get('/organization/campus')).data); },
  saveBuilding: (data: Raw, id?: string) => post({ action: 'building', id, ...data }),
  saveFloor: (data: Raw, id?: string) => post({ action: 'floor', id, ...data }),
  saveWard: (data: Raw, id?: string) => post({ action: 'ward', id, ...data }),
  saveRoom: (data: Raw, id?: string) => post({ action: 'room', id, ...data }),
  addBeds: (wardId: string, count: number, roomId?: string, bedType?: string) => post({ action: 'add-beds', ward_id: wardId, count, room_id: roomId || undefined, bed_type: bedType || undefined }),
  removeBed: (bedId: string, reason: string) => post({ action: 'remove-bed', bed_id: bedId, reason }),
  /** The building wizard: building, floors, wards, rooms and beds in one go (all or nothing). */
  provision: (data: Raw) => post({ action: 'provision', ...data }),
  /** One ward on an existing floor, with its rooms and beds. */
  addWard: (floorId: string, data: Raw) => post({ action: 'ward-setup', floor_id: floorId, ...data }),
  placeBed: (bedId: string, wardId: string) => post({ action: 'place-bed', bed_id: bedId, ward_id: wardId }),
  setActive: (kind: 'building' | 'floor' | 'ward', id: string, active: boolean, reason: string) => post({ action: active ? 'reactivate' : 'deactivate', kind, id, reason }),
  importBrowser: (buildings: unknown[]) => post({ action: 'import', buildings }),
};
