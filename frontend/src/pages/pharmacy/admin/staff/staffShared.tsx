// Pharmacy · admin · staff pop-up · shared helpers (split from PharmacyStaffModal.tsx with no change in behaviour; docs/HEALTHRAY_GAP.md section 21, phase P0).
import { PharmacyStaffMember } from '../../../../services/pharmacyAdminService';
export interface PharmacyStaffModalProps {
  isOpen: boolean;
  onClose: () => void;
  onStaffSaved: (staff: PharmacyStaffMember) => void;
  editingStaff?: PharmacyStaffMember | null;
}
