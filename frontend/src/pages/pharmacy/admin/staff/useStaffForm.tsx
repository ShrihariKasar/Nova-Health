// Pharmacy · admin · staff pop-up · state, loading and actions (split from PharmacyStaffModal.tsx with no change in behaviour; docs/HEALTHRAY_GAP.md section 21, phase P0).
import React, { useState, useEffect, useMemo } from 'react';
import { getHospitalStaff, updateHospitalStaff, addHospitalStaff, StaffMember } from '../../../admin/setup/organization/hospitalStaffStore';
import { pharmacyAdminService, PharmacyStaffMember, StaffRequestResult } from '../../../../services/pharmacyAdminService';
import type { PharmacyStaffModalProps } from './staffShared';
import { opdApiMode } from '../../../../services/opdService';

// Signed in, staff are changed on the hospital server by HR or the Hospital Admin (Staff & roster); this form does not keep
// people in this browser (integration plan Task 7, 7 Dec 2026). A new pharmacist is asked for from the Hospital Admin as a
// joining request (D3, 12 Dec 2026); nobody is added to the list until it is approved. The demo sign-in keeps the old form.
export const STAFF_ON_SERVER = 'Staff are added and changed by HR or the Hospital Admin on the hospital server. Nothing was saved here.';
export const STAFF_REQUESTED = 'Request sent to Hospital Admin.';
// the form's shift choices that match the pharmacy's server shifts (Morning, Evening, Night); the day shifts have none
const SERVER_SHIFT: Record<string, string> = { '07:00–15:00': 'M', '15:00–23:00': 'E', '23:00–07:00': 'N' };

export function useStaffForm(props: PharmacyStaffModalProps) {
  const {
  isOpen,
  onClose,
  onStaffSaved,
  editingStaff = null
} = props;

  const [modalTab, setModalTab] = useState<'personal' | 'professional' | 'stationing' | 'documents'>('personal');
  const [creationMode, setCreationMode] = useState<'select' | 'new'>('select');
  const [selectedPoolStaffId, setSelectedPoolStaffId] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [noticeMessage, setNoticeMessage] = useState('');

  // 1. Personal & Contact
  const [fullName, setFullName] = useState('');
  const [employeeCode, setEmployeeCode] = useState('');
  const [gender, setGender] = useState<'Male' | 'Female' | 'Other'>('Male');
  const [dob, setDob] = useState('');
  const [bloodGroup, setBloodGroup] = useState('O+');
  const [joiningDate, setJoiningDate] = useState(new Date().toISOString().slice(0, 10));
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [emergencyContact, setEmergencyContact] = useState('');
  const [emergencyPhone, setEmergencyPhone] = useState('');
  const [addressStreet, setAddressStreet] = useState('');
  const [addressCity, setAddressCity] = useState('');
  const [addressState, setAddressState] = useState('');
  const [addressPincode, setAddressPincode] = useState('');
  const [status, setStatus] = useState<'On duty' | 'On break' | 'Off shift'>('On duty');

  // 2. Role & Credentials
  const [role, setRole] = useState('OPD Pharmacist');
  const [designation, setDesignation] = useState('Senior Dispensing Pharmacist');
  const [qualification, setQualification] = useState('B.Pharm');
  const [licenseNumber, setLicenseNumber] = useState('');
  const [experienceYears, setExperienceYears] = useState<number>(4);

  // 3. Stationing & Shift
  const [assignedArea, setAssignedArea] = useState('OPD Counter 2');
  const [assignedShift, setAssignedShift] = useState('07:00–15:00');
  const [shiftTarget, setShiftTarget] = useState<number>(60);
  const [slaTat, setSlaTat] = useState('6.2 min');

  // 4. Compliance & Documents
  const [aadhaarNumber, setAadhaarNumber] = useState('');
  const [panNumber, setPanNumber] = useState('');
  const [spcVerified, setSpcVerified] = useState(true);
  const [ndpsScheduleXClearance, setNdpsScheduleXClearance] = useState(false);
  const [coldChainCertified, setColdChainCertified] = useState(true);

  // Load hospital staff pool (signed in: none from this browser)
  const serverMode = opdApiMode();
  const hospitalStaffPool = useMemo(() => {
    try {
      return serverMode ? [] : getHospitalStaff();
    } catch {
      return [];
    }
  }, [isOpen, serverMode]);

  // Filter pool candidates: unassigned, assigned to pharmacy, or incomplete profiles
  const candidateStaffPool = useMemo(() => {
    return hospitalStaffPool.filter(s => {
      const isPharmacy = s.departmentId === 'pharmacy' || s.departmentName?.toLowerCase().includes('pharmacy') || s.role === 'pharmacist';
      const isUnassigned = !s.departmentId || s.departmentId === '';
      const isIncomplete = (s.profileCompletion ?? 100) < 95;
      return isPharmacy || isUnassigned || isIncomplete;
    });
  }, [hospitalStaffPool]);

  // Initialize or reset form
  useEffect(() => {
    if (!isOpen) return;

    setErrorMessage('');
    setNoticeMessage('');
    setModalTab('personal');

    if (editingStaff) {
      setCreationMode('new');
      setFullName(editingStaff.name || '');
      setEmployeeCode(editingStaff.id || '');
      setRole(editingStaff.role || 'OPD Pharmacist');
      setDesignation(editingStaff.role || 'Senior Dispensing Pharmacist');
      setAssignedArea(editingStaff.area || 'OPD Counter 2');
      setAssignedShift(editingStaff.shift || '07:00–15:00');
      setStatus(editingStaff.status || 'On duty');
      setShiftTarget(editingStaff.target || 60);
      setSlaTat(editingStaff.tat || '6.2 min');

      // Try finding in master store for extra fields
      const masterRecord = hospitalStaffPool.find(s => s.employeeCode === editingStaff.id || s.id === editingStaff.id || s.fullName.toLowerCase() === editingStaff.name.toLowerCase());
      if (masterRecord) {
        setPhone(masterRecord.phone || '');
        setEmail(masterRecord.email || '');
        setGender(masterRecord.gender || 'Male');
        setDob(masterRecord.dob || '');
        setBloodGroup(masterRecord.bloodGroup || 'O+');
        setQualification(masterRecord.qualification || 'B.Pharm');
        setLicenseNumber(masterRecord.licenseNumber || masterRecord.registrationNumber || '');
        setExperienceYears(Number(masterRecord.experienceYears) || 4);
        if (typeof masterRecord.address === 'string') {
          setAddressStreet(masterRecord.address);
        } else if (masterRecord.address) {
          setAddressStreet(masterRecord.address.street || '');
          setAddressCity(masterRecord.address.city || '');
          setAddressState(masterRecord.address.state || '');
          setAddressPincode(masterRecord.address.pincode || '');
        }
      }
    } else {
      // Default new creation
      setCreationMode(candidateStaffPool.length > 0 ? 'select' : 'new');
      setSelectedPoolStaffId('');
      setFullName('');
      setEmployeeCode(`PH-${Math.floor(4430 + Math.random() * 560)}`);
      setGender('Male');
      setDob('');
      setBloodGroup('O+');
      setJoiningDate(new Date().toISOString().slice(0, 10));
      setPhone('');
      setEmail('');
      setEmergencyContact('');
      setEmergencyPhone('');
      setAddressStreet('');
      setAddressCity('Northmark Central');
      setAddressState('State');
      setAddressPincode('110001');
      setStatus('On duty');

      setRole('OPD Pharmacist');
      setDesignation('Senior Dispensing Pharmacist');
      setQualification('B.Pharm');
      setLicenseNumber(`SPC-DL-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`);
      setExperienceYears(4);

      setAssignedArea('OPD Counter 2');
      setAssignedShift('07:00–15:00');
      setShiftTarget(60);
      setSlaTat('6.2 min');

      setAadhaarNumber('');
      setPanNumber('');
      setSpcVerified(true);
      setNdpsScheduleXClearance(false);
      setColdChainCertified(true);
    }
  }, [isOpen, editingStaff, hospitalStaffPool, candidateStaffPool]);

  // Handle selecting an existing staff member from the hospital pool
  const handleSelectPoolStaff = (staffId: string) => {
    setSelectedPoolStaffId(staffId);
    if (!staffId) return;

    const s = hospitalStaffPool.find(x => x.id === staffId);
    if (!s) return;

    setFullName(s.fullName || '');
    setEmployeeCode(s.employeeCode || `PH-${Math.floor(4430 + Math.random() * 560)}`);
    setPhone(s.phone || '');
    setEmail(s.email || '');
    setGender(s.gender || 'Male');
    setDob(s.dob || '');
    setBloodGroup(s.bloodGroup || 'O+');
    setJoiningDate(s.joiningDate || new Date().toISOString().slice(0, 10));

    if (s.qualification) setQualification(s.qualification);
    if (s.licenseNumber || s.registrationNumber) setLicenseNumber(s.licenseNumber || s.registrationNumber || '');
    if (s.experienceYears) setExperienceYears(Number(s.experienceYears) || 3);
    if (s.designation) setDesignation(s.designation);

    if (typeof s.address === 'string') {
      setAddressStreet(s.address);
    } else if (s.address) {
      setAddressStreet(s.address.street || '');
      setAddressCity(s.address.city || '');
      setAddressState(s.address.state || '');
      setAddressPincode(s.address.pincode || '');
    }

    if (s.emergencyContactPhone || s.emergencyContact) {
      setEmergencyPhone(s.emergencyContactPhone || s.emergencyContact || '');
    }
  };

  // Live profile completion calculation
  const liveCompletion = useMemo(() => {
    let score = 0;

    // 1. Essential Basic Info (Target 35% - Typically filled by Hospital Admin)
    if (fullName.trim()) score += 7;
    if (employeeCode.trim()) score += 7;
    if (phone.trim()) score += 7;
    if (email.trim()) score += 7;
    if (gender && status) score += 7;

    // 2. Personal & Contact (Target 20%)
    if (dob.trim()) score += 4;
    if (bloodGroup.trim()) score += 4;
    if (addressStreet.trim() || addressCity.trim()) score += 6;
    if (emergencyPhone.trim() || emergencyContact.trim()) score += 6;

    // 3. Professional Pharmacy Credentials (Target 25%)
    if (role.trim()) score += 6;
    if (designation.trim()) score += 5;
    if (qualification.trim()) score += 5;
    if (licenseNumber.trim()) score += 5;
    if (experienceYears && experienceYears > 0) score += 4;

    // 4. Stationing, Shift & Compliance (Target 20%)
    if (assignedArea.trim()) score += 5;
    if (assignedShift.trim()) score += 5;
    if (aadhaarNumber.trim() || panNumber.trim()) score += 5;
    if (spcVerified || coldChainCertified || ndpsScheduleXClearance) score += 5;

    return Math.min(100, Math.max(15, score));
  }, [
    fullName,
    employeeCode,
    phone,
    email,
    gender,
    status,
    dob,
    bloodGroup,
    addressStreet,
    addressCity,
    emergencyPhone,
    emergencyContact,
    role,
    designation,
    qualification,
    licenseNumber,
    experienceYears,
    assignedArea,
    assignedShift,
    aadhaarNumber,
    panNumber,
    spcVerified,
    coldChainCertified,
    ndpsScheduleXClearance
  ]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');
    setNoticeMessage('');

    if (serverMode) {
      if (editingStaff) {
        setErrorMessage(STAFF_ON_SERVER);
        return;
      }
      const [firstName, ...rest] = fullName.trim().split(/\s+/);
      if (!firstName) {
        setErrorMessage('Full name is required.');
        setModalTab('personal');
        return;
      }
      if (!email.trim()) {
        setErrorMessage('Email is required: the Hospital Admin sends the login to it.');
        setModalTab('personal');
        return;
      }
      setIsSubmitting(true);
      try {
        await pharmacyAdminService.addOrUpdateStaff<StaffRequestResult>({
          first_name: firstName,
          last_name: rest.join(' '),
          email: email.trim(),
          phone: phone.trim(),
          role: 'PHARMACIST',
          joining_date: joiningDate || undefined,
          default_shift: SERVER_SHIFT[assignedShift] || '',
          // Step 19 U3: what was typed on the other tabs goes with the request, so the Hospital Admin need not chase it
          designation: designation.trim(),
          employee_code: employeeCode.trim(),
          qualification: qualification.trim(),
          license_number: licenseNumber.trim(),
          work_area: assignedArea.trim(),
          emergency_contact: [emergencyContact.trim(), emergencyPhone.trim()].filter(Boolean).join(' ')
        });
        setNoticeMessage(STAFF_REQUESTED);
      } catch (err) {
        const detail = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
        setErrorMessage(detail || 'The request could not be sent. Nothing was saved.');
      } finally {
        setIsSubmitting(false);
      }
      return;
    }
    if (!fullName.trim()) {
      setErrorMessage('Full name is required.');
      setModalTab('personal');
      return;
    }
    if (!employeeCode.trim()) {
      setErrorMessage('Employee code / ID is required.');
      setModalTab('personal');
      return;
    }

    setIsSubmitting(true);

    try {
      const payload: Partial<PharmacyStaffMember> & Record<string, any> = {
        id: employeeCode.trim(),
        employeeCode: employeeCode.trim(),
        name: fullName.trim(),
        fullName: fullName.trim(),
        role: role,
        assignedRole: role,
        area: assignedArea,
        assignedArea: assignedArea,
        service_point: assignedArea,
        shift: assignedShift,
        shiftName: assignedShift,
        status: status,
        done: editingStaff?.done ?? 0,
        target: shiftTarget || 60,
        tat: slaTat || '6.2 min',
        ovr: editingStaff?.ovr ?? 0,
        cd: editingStaff?.cd ?? (ndpsScheduleXClearance ? 1 : 0),
        recent: editingStaff?.recent ?? [`Assigned to Pharmacy ${assignedArea}`],
        profileCompletion: liveCompletion,
        qualification: qualification,
        licenseNumber: licenseNumber,
        designation: designation,
        experienceYears: experienceYears,
        phone: phone,
        email: email,
        dob: dob,
        gender: gender,
        bloodGroup: bloodGroup,
        joiningDate: joiningDate,
        address: addressStreet ? { street: addressStreet, city: addressCity, state: addressState, pincode: addressPincode } : undefined,
        aadhaarNumber: aadhaarNumber,
        panNumber: panNumber,
        ndpsScheduleXClearance: ndpsScheduleXClearance,
        coldChainCertified: coldChainCertified,
        spcVerified: spcVerified
      };

      // 1. Post to backend
      let savedResult: PharmacyStaffMember;
      try {
        savedResult = await pharmacyAdminService.addOrUpdateStaff(payload);
      } catch {
        // Fallback to local structure if offline/backend network glitch
        savedResult = {
          id: employeeCode.trim(),
          name: fullName.trim(),
          role: role,
          area: assignedArea,
          shift: assignedShift,
          status: status,
          done: editingStaff?.done ?? 0,
          target: shiftTarget || 60,
          tat: slaTat || '6.2 min',
          ovr: editingStaff?.ovr ?? 0,
          cd: editingStaff?.cd ?? (ndpsScheduleXClearance ? 1 : 0),
          recent: editingStaff?.recent ?? [`Assigned to Pharmacy ${assignedArea}`]
        };
      }

      // 2. Synchronize with Master Hospital Staff Store
      try {
        const existingMaster = hospitalStaffPool.find(
          s => s.id === selectedPoolStaffId || s.employeeCode === employeeCode || s.id === employeeCode
        );

        const staffRecord: StaffMember = {
          id: existingMaster?.id || selectedPoolStaffId || `stf-pharm-${Date.now()}`,
          employeeCode: employeeCode.trim(),
          fullName: fullName.trim(),
          role: 'pharmacist',
          designation: designation || role,
          departmentId: 'pharmacy',
          departmentName: 'Pharmacy Department & Central Stores',
          departmentIds: ['pharmacy'],
          departmentNames: ['Pharmacy Department & Central Stores'],
          shiftId: existingMaster?.shiftId || 'shift-general',
          shiftName: assignedShift,
          shiftHours: existingMaster?.shiftHours || '09:00 - 17:00',
          email: email || `${employeeCode.toLowerCase()}@staff.local`,
          phone: phone || '+91 98765 43210',
          status: 'ACTIVE',
          dob: dob,
          gender: gender,
          bloodGroup: bloodGroup,
          joiningDate: joiningDate,
          qualification: qualification,
          licenseNumber: licenseNumber,
          registrationNumber: licenseNumber,
          experienceYears: experienceYears,
          profileCompletion: liveCompletion,
          onboardingStage: liveCompletion >= 90 ? 'FULLY_CERTIFIED' : 'STATIONED_ACTIVE',
          address: addressStreet ? { street: addressStreet, city: addressCity, state: addressState, pincode: addressPincode } : undefined
        };

        if (existingMaster) {
          updateHospitalStaff(staffRecord);
        } else {
          addHospitalStaff(staffRecord);
        }
      } catch (err) {
        console.warn('Could not sync to hospitalStaffStore:', err);
      }

      // 3. Callback to parent workspace
      onStaffSaved(savedResult);
      onClose();
    } catch (err: any) {
      setErrorMessage(err.message || 'Failed to save pharmacy staff member.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return {
    isOpen,
    onClose,
    onStaffSaved,
    editingStaff,
    modalTab,
    setModalTab,
    creationMode,
    setCreationMode,
    selectedPoolStaffId,
    setSelectedPoolStaffId,
    isSubmitting,
    setIsSubmitting,
    errorMessage,
    setErrorMessage,
    noticeMessage,
    fullName,
    setFullName,
    employeeCode,
    setEmployeeCode,
    gender,
    setGender,
    dob,
    setDob,
    bloodGroup,
    setBloodGroup,
    joiningDate,
    setJoiningDate,
    phone,
    setPhone,
    email,
    setEmail,
    emergencyContact,
    setEmergencyContact,
    emergencyPhone,
    setEmergencyPhone,
    addressStreet,
    setAddressStreet,
    addressCity,
    setAddressCity,
    addressState,
    setAddressState,
    addressPincode,
    setAddressPincode,
    status,
    setStatus,
    role,
    setRole,
    designation,
    setDesignation,
    qualification,
    setQualification,
    licenseNumber,
    setLicenseNumber,
    experienceYears,
    setExperienceYears,
    assignedArea,
    setAssignedArea,
    assignedShift,
    setAssignedShift,
    shiftTarget,
    setShiftTarget,
    slaTat,
    setSlaTat,
    aadhaarNumber,
    setAadhaarNumber,
    panNumber,
    setPanNumber,
    spcVerified,
    setSpcVerified,
    ndpsScheduleXClearance,
    setNdpsScheduleXClearance,
    coldChainCertified,
    setColdChainCertified,
    hospitalStaffPool,
    candidateStaffPool,
    handleSelectPoolStaff,
    liveCompletion,
    handleSave,
  };
}

export type StaffForm = ReturnType<typeof useStaffForm>;
