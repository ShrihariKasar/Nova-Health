// Pharmacy · OTC sale · state, loading and actions (split from NewOTCSalePage.tsx with no change in behaviour; docs/HEALTHRAY_GAP.md section 21, phase P0).
import { useState, useEffect, useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../../../context/AuthContext';
import { Check, Search } from 'lucide-react';
import api from '../../../../services/api';
import { patientJourneyService, SharedPatient } from '../../../../services/patientJourneyService';
import { pharmacyOpdService, OTCSale } from '../../../../services/pharmacyOpdService';
import type { NewOTCSalePageProps } from './otcShared';
import { formatINR, MedicineResult, CartItem, RegisteredPatient } from './otcShared';

export function useOtcSale(props: NewOTCSalePageProps) {
  const {
  embedded = false,
  onClose,
  onComplete,
} = props;

  const navigate = useNavigate();
  const { user } = useAuth();
  const pharmacistName = user ? `${user.firstName || ''} ${user.lastName || ''}`.trim() || user.username : 'Arjun Varma';

  // 5-step stepper
  const [currentStep, setCurrentStep] = useState<1 | 2 | 3 | 4 | 5>(1);

  // STEP 1: Customer Information
  const [customerType, setCustomerType] = useState<'walkin' | 'patient'>('walkin');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerAge, setCustomerAge] = useState('');
  const [customerGender, setCustomerGender] = useState<'Male' | 'Female' | 'Other'>('Male');
  const [customerNotes, setCustomerNotes] = useState('');

  // Registered Patient Lookup
  const [patientSearchQuery, setPatientSearchQuery] = useState('');
  const [patientSearchResults, setPatientSearchResults] = useState<RegisteredPatient[]>([]);
  const [patientSearchLoading, setPatientSearchLoading] = useState(false);
  const [selectedPatient, setSelectedPatient] = useState<RegisteredPatient | null>(null);

  // Frontdesk Patient Registration Wizard Modal State
  const [showCreatePatientModal, setShowCreatePatientModal] = useState(false);
  const [prefillPatientName, setPrefillPatientName] = useState('');

  // STEP 2: Medicine Selection & Cart
  const [medSearchQuery, setMedSearchQuery] = useState('');
  const [medSearchResults, setMedSearchResults] = useState<MedicineResult[]>([]);
  const [medSearchLoading, setMedSearchLoading] = useState(false);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartFlash, setCartFlash] = useState<{ id: string | number; kind: 'new' | 'up' } | null>(null);

  // STEP 3: Compliance Check
  const [rxNumber, setRxNumber] = useState('');
  const [prescriberName, setPrescriberName] = useState('');
  const [prescriberRegNo, setPrescriberRegNo] = useState('');
  const [rxConfirmed, setRxConfirmed] = useState(false);

  // STEP 4: Payment
  const [paymentMode, setPaymentMode] = useState<'CASH' | 'CARD' | 'UPI'>('CASH');
  const [cashTendered, setCashTendered] = useState('');
  const [paymentReference, setPaymentReference] = useState('');
  const [isProcessingPayment, setIsProcessingPayment] = useState(false);

  // F59: discount policy (limits are pharmacy settings); above the pharmacist's limit someone else approves
  const [discPolicy, setDiscPolicy] = useState<{ pharmacist_limit: number; pharmacy_admin_limit: number; approvers: { id: string; name: string; tier: string }[] } | null>(null);
  const [discountReason, setDiscountReason] = useState('');
  const [discApproverId, setDiscApproverId] = useState('');
  const [discApproverPassword, setDiscApproverPassword] = useState('');
  useEffect(() => {
    api.get('/pharmacy/otc-discount-policy/').then((r) => setDiscPolicy(r.data)).catch(() => setDiscPolicy(null));
  }, []);

  // STEP 5: Completed Sale Result
  const [completedSale, setCompletedSale] = useState<OTCSale | null>(null);
  const [notification, setNotification] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  const showNotice = (message: string, type: 'success' | 'error' = 'success') => {
    setNotification({ message, type });
    setTimeout(() => setNotification(null), 4500);
  };

  // Search Patients across Database & Reception Local Store
  const handleSearchPatients = useCallback(async (query: string) => {
    const qClean = query.trim().toLowerCase();
    if (!qClean) {
      setPatientSearchResults([]);
      setPatientSearchLoading(false);
      return;
    }

    setPatientSearchLoading(true);
    try {
      // 1. Fetch from Django Backend DB
      let dbList: any[] = [];
      try {
        const res = await api.get('/patients/', { params: { q: qClean } });
        dbList = Array.isArray(res.data) ? res.data : res.data.results || [];
      } catch (e) {
        console.warn('DB patient search failed, fallback to local storage:', e);
      }

      // 2. Fetch from local reception patientJourneyService
      let localList: any[] = [];
      try {
        const stored = patientJourneyService.getPatients();
        localList = stored.filter((lp) => {
          const text = `${lp.firstName} ${lp.lastName} ${lp.uhid} ${lp.phone}`.toLowerCase();
          return text.includes(qClean);
        });
      } catch (e) {
        console.warn('Local patient search failed:', e);
      }

      // 3. Normalize into RegisteredPatient format
      const mapPatient = (p: any): RegisteredPatient => ({
        id: String(p.id || p.uhid),
        uhid: p.uhid || 'UHID-PENDING',
        first_name: p.firstName || p.first_name || '',
        last_name: p.lastName || p.last_name || '',
        phone: p.phoneNumber || p.phone || '',
        date_of_birth: p.dateOfBirth || p.date_of_birth || p.dob || '',
        gender: p.gender || 'Male',
        blood_group: p.bloodGroup || p.blood_group || '',
        allergies: Array.isArray(p.allergies) ? p.allergies : [],
      });

      const combined = [...dbList.map(mapPatient), ...localList.map(mapPatient)];
      const seen = new Set<string>();
      const unique = combined.filter((p) => {
        if (!p.uhid || seen.has(p.uhid)) return false;
        seen.add(p.uhid);
        return true;
      });

      setPatientSearchResults(unique.slice(0, 10));
    } catch (err) {
      console.error('Patient search failed:', err);
    } finally {
      setPatientSearchLoading(false);
    }
  }, []);

  const handleSelectPatient = (p: RegisteredPatient) => {
    setSelectedPatient(p);
    setCustomerType('patient');
    const fullName = `${p.first_name} ${p.last_name}`.trim() || 'Patient';
    setCustomerName(fullName);
    setCustomerPhone(p.phone || '');
    const g = p.gender ? String(p.gender).toLowerCase() : '';
    setCustomerGender(g.includes('female') ? 'Female' : g.includes('other') ? 'Other' : 'Male');

    // Calculate age if date_of_birth is present
    if (p.date_of_birth) {
      const birthYear = new Date(p.date_of_birth).getFullYear();
      if (!isNaN(birthYear)) {
        const age = Math.max(1, new Date().getFullYear() - birthYear);
        setCustomerAge(String(age));
      }
    }
    setPatientSearchResults([]);
    setPatientSearchQuery('');
    showNotice(`Linked patient record: ${fullName} (${p.uhid})`, 'success');
  };

  const handleUnlinkPatient = () => {
    setSelectedPatient(null);
    setCustomerType('walkin');
    setPatientSearchQuery('');
    setPatientSearchResults([]);
    showNotice('Unlinked patient. You may search again or proceed as walk-in.', 'success');
  };

  const handleOpenCreatePatient = (initialQuery?: string) => {
    const raw = (initialQuery !== undefined ? initialQuery : patientSearchQuery).trim();
    setPrefillPatientName(raw || customerName || '');
    setShowCreatePatientModal(true);
  };

  const handleFrontdeskPatientRegistered = (newP: SharedPatient) => {
    const registeredObj: RegisteredPatient = {
      id: newP.uhid,
      uhid: newP.uhid,
      first_name: newP.firstName,
      last_name: newP.lastName,
      phone: newP.phone,
      date_of_birth: newP.dob,
      gender: String(newP.gender || 'Male'),
      blood_group: newP.bloodGroup,
      allergies: newP.allergies || [],
    };
    handleSelectPatient(registeredObj);
    setShowCreatePatientModal(false);
    showNotice(`✓ Patient ${newP.firstName} ${newP.lastName} (${newP.uhid}) registered & linked!`, 'success');
  };

  const handleUseAsWalkIn = (name?: string) => {
    const finalName = (name || patientSearchQuery).trim();
    if (finalName) {
      setCustomerName(finalName);
    }
    setCustomerType('walkin');
    setSelectedPatient(null);
    setPatientSearchResults([]);
    setPatientSearchQuery('');
    showNotice(`Proceeding as Walk-in Customer: ${finalName || 'General Walk-in'}`, 'success');
  };

  // Debounced real-time live search as user types
  useEffect(() => {
    if (selectedPatient) return;
    const q = patientSearchQuery.trim();
    if (!q) {
      setPatientSearchResults([]);
      setPatientSearchLoading(false);
      return;
    }
    const timer = setTimeout(() => {
      handleSearchPatients(q);
    }, 150);
    return () => clearTimeout(timer);
  }, [patientSearchQuery, selectedPatient, handleSearchPatients]);

  // Search Medicines
  const handleSearchMedicines = useCallback(async (query: string) => {
    setMedSearchLoading(true);
    try {
      const res = await api.get('/pharmacy/medicines/', {
        params: { q: query.trim() },
      });
      const list = Array.isArray(res.data) ? res.data : res.data.results || [];
      setMedSearchResults(list.slice(0, 15));
    } catch (err) {
      console.error('Medicine search failed:', err);
    } finally {
      setMedSearchLoading(false);
    }
  }, []);

  useEffect(() => {
    if (currentStep === 2) {
      handleSearchMedicines(medSearchQuery);
    }
  }, [currentStep, medSearchQuery, handleSearchMedicines]);

  // Cart operations
  const addToCart = (med: MedicineResult) => {
    const existingIndex = cart.findIndex((item) => item.medicine_id === med.id);
    const unitPrice = Number(med.unit_price || 0);

    if (existingIndex > -1) {
      const updated = [...cart];
      const cur = updated[existingIndex];
      const newQty = cur.quantity + 1;
      const lineSub = unitPrice * newQty;
      const lineTotal = cur.discount_percent > 0 ? lineSub * (1 - cur.discount_percent / 100) : lineSub;
      updated[existingIndex] = {
        ...cur,
        quantity: newQty,
        line_total: lineTotal,
      };
      setCart(updated);
      setCartFlash({ id: cur.medicine_id, kind: 'up' });
      window.setTimeout(() => setCartFlash(null), 1100);
    } else {
      const newItem: CartItem = {
        medicine_id: med.id,
        item_code: med.item_code,
        name: med.name,
        generic_name: med.generic_name,
        schedule: med.schedule,
        requires_prescription: med.requires_prescription,
        is_narcotic: med.is_narcotic,
        available_stock: med.available_stock,
        unit_price: unitPrice,
        quantity: 1,
        discount_percent: 0,
        line_total: unitPrice,
        prescription_verified: !med.requires_prescription,
      };
      setCart([...cart, newItem]);
      setCartFlash({ id: med.id, kind: 'new' });
      window.setTimeout(() => setCartFlash(null), 1100);
    }
  };

  const updateCartQty = (medicineId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((item) => {
          if (item.medicine_id === medicineId) {
            const newQty = Math.max(1, item.quantity + delta);
            const lineSub = item.unit_price * newQty;
            const lineTotal = item.discount_percent > 0 ? lineSub * (1 - item.discount_percent / 100) : lineSub;
            return { ...item, quantity: newQty, line_total: lineTotal };
          }
          return item;
        })
        .filter((item) => item.quantity > 0)
    );
  };

  const updateCartDiscount = (medicineId: string, disc: number) => {
    setCart((prev) =>
      prev.map((item) => {
        if (item.medicine_id === medicineId) {
          const lineSub = item.unit_price * item.quantity;
          const lineTotal = disc > 0 ? lineSub * (1 - disc / 100) : lineSub;
          return { ...item, discount_percent: disc, line_total: lineTotal };
        }
        return item;
      })
    );
  };

  const removeFromCart = (medicineId: string) => {
    setCart((prev) => prev.filter((item) => item.medicine_id !== medicineId));
  };

  // Cart financial totals
  const cartTotals = useMemo(() => {
    const grossSubtotal = cart.reduce((acc, it) => acc + it.unit_price * it.quantity, 0);
    const netTotal = cart.reduce((acc, it) => acc + it.line_total, 0);
    const totalDiscount = grossSubtotal - netTotal;
    const gstIncluded = netTotal * (12 / 112); // 12% GST included in MRP
    const totalUnits = cart.reduce((acc, it) => acc + it.quantity, 0);
    return {
      grossSubtotal,
      totalDiscount,
      gstIncluded,
      netTotal,
      totalUnits,
    };
  }, [cart]);

  // Compliance checks
  const restrictedItems = useMemo(() => {
    return cart.filter((item) => item.requires_prescription || item.schedule !== 'OTC' || item.is_narcotic);
  }, [cart]);

  const hasRestrictedItems = restrictedItems.length > 0;
  const maxDiscount = cart.reduce((m, it) => Math.max(m, Number(it.discount_percent) || 0), 0);
  const discountNeeds = !maxDiscount || !discPolicy || maxDiscount <= discPolicy.pharmacist_limit
    ? 'PHARMACIST'
    : maxDiscount <= discPolicy.pharmacy_admin_limit ? 'PHARMACY_ADMIN' : 'HOSPITAL_ADMIN';
  const eligibleApprovers = (discPolicy?.approvers || []).filter((a) => discountNeeds === 'PHARMACY_ADMIN' || a.tier === 'HOSPITAL_ADMIN');
  const isCompliancePassed = !hasRestrictedItems || (rxConfirmed && rxNumber.trim().length > 0 && prescriberName.trim().length > 0);

  // Cash change due
  const changeDue = useMemo(() => {
    const tendered = Number(cashTendered || 0);
    return Math.max(0, tendered - cartTotals.netTotal);
  }, [cashTendered, cartTotals.netTotal]);

  // Execution: Submit Sale at Step 4
  const handleExecuteSale = async () => {
    if (cart.length === 0) {
      showNotice('Cart is empty. Please add items.', 'error');
      return;
    }
    if (paymentMode === 'CASH') {
      const tendered = Number(cashTendered || cartTotals.netTotal);
      if (tendered < cartTotals.netTotal) {
        showNotice(`Insufficient cash tendered. Total is ${formatINR(cartTotals.netTotal)}`, 'error');
        return;
      }
    } else if (paymentReference.trim().length < 4) {
      // F32: the sale is a Billing payment; card / UPI need the real transaction reference
      showNotice('Enter the card approval code or UPI reference.', 'error');
      return;
    }
    if (maxDiscount > 0 && discountReason.trim().length < 5) {
      showNotice('Give the reason for the discount.', 'error');
      return;
    }
    if (discountNeeds !== 'PHARMACIST' && (!discApproverId || !discApproverPassword)) {
      showNotice(`This discount needs approval by ${discountNeeds === 'HOSPITAL_ADMIN' ? 'a hospital admin' : 'a pharmacy admin'}.`, 'error');
      return;
    }

    setIsProcessingPayment(true);
    try {
      const payload = {
        customer_name: customerName.trim() || 'Walk-in Customer',
        customer_phone: customerPhone.trim(),
        patient_id: selectedPatient?.id,
        payment_mode: paymentMode,
        payment_reference: paymentMode === 'CASH' ? '' : paymentReference.trim(),
        discount_reason: maxDiscount > 0 ? discountReason.trim() : undefined,
        discount_approver_id: discountNeeds !== 'PHARMACIST' ? discApproverId : undefined,
        discount_approver_password: discountNeeds !== 'PHARMACIST' ? discApproverPassword : undefined,
        rx_number: hasRestrictedItems ? rxNumber.trim() : '',
        prescriber_name: hasRestrictedItems ? prescriberName.trim() : '',
        items: cart.map((item) => ({
          medicine_id: item.medicine_id,
          quantity: item.quantity,
          discount_percent: item.discount_percent,
          prescription_verified: !item.requires_prescription || rxConfirmed,
        })),
      };

      const result = await pharmacyOpdService.createOTCSale(payload);
      setCompletedSale(result);
      setCurrentStep(5);
      showNotice(`OTC Sale ${result.sale_number} completed & invoice posted! Stock updated by FEFO.`, 'success');
      if (onComplete) {
        onComplete();
      }
    } catch (err: any) {
      console.error('Sale error:', err);
      showNotice(err.response?.data?.error || err.message || 'Failed to complete OTC sale.', 'error');
    } finally {
      setIsProcessingPayment(false);
    }
  };

  const handleSendWhatsApp = async () => {
    if (!completedSale) return;
    const phone = customerPhone.trim() || completedSale.customer_phone;
    if (!phone) {
      showNotice('No mobile number available for WhatsApp invoice.', 'error');
      return;
    }
    try {
      await pharmacyOpdService.sendWhatsAppInvoice(completedSale.id, phone);
      showNotice(`Invoice sent to WhatsApp (+91 ${phone})`, 'success');
    } catch (err) {
      showNotice('WhatsApp notification service error.', 'error');
    }
  };

  const resetForNewSale = () => {
    setCurrentStep(1);
    setCustomerType('walkin');
    setCustomerName('');
    setCustomerPhone('');
    setCustomerAge('');
    setSelectedPatient(null);
    setCart([]);
    setRxNumber('');
    setPrescriberName('');
    setPrescriberRegNo('');
    setRxConfirmed(false);
    setCashTendered('');
    setPaymentReference('');
    setCompletedSale(null);
  };
  return {
    embedded,
    onClose,
    onComplete,
    navigate,
    user,
    pharmacistName,
    currentStep,
    setCurrentStep,
    customerType,
    setCustomerType,
    customerName,
    setCustomerName,
    customerPhone,
    setCustomerPhone,
    customerAge,
    setCustomerAge,
    customerGender,
    setCustomerGender,
    customerNotes,
    setCustomerNotes,
    patientSearchQuery,
    setPatientSearchQuery,
    patientSearchResults,
    setPatientSearchResults,
    patientSearchLoading,
    setPatientSearchLoading,
    selectedPatient,
    setSelectedPatient,
    showCreatePatientModal,
    setShowCreatePatientModal,
    prefillPatientName,
    setPrefillPatientName,
    medSearchQuery,
    setMedSearchQuery,
    medSearchResults,
    setMedSearchResults,
    medSearchLoading,
    setMedSearchLoading,
    cart,
    setCart,
    cartFlash,
    setCartFlash,
    rxNumber,
    setRxNumber,
    prescriberName,
    setPrescriberName,
    prescriberRegNo,
    setPrescriberRegNo,
    rxConfirmed,
    setRxConfirmed,
    paymentMode,
    setPaymentMode,
    cashTendered,
    setCashTendered,
    paymentReference,
    setPaymentReference,
    isProcessingPayment,
    setIsProcessingPayment,
    discPolicy,
    setDiscPolicy,
    discountReason,
    setDiscountReason,
    discApproverId,
    setDiscApproverId,
    discApproverPassword,
    setDiscApproverPassword,
    completedSale,
    setCompletedSale,
    notification,
    setNotification,
    showNotice,
    handleSearchPatients,
    handleSelectPatient,
    handleUnlinkPatient,
    handleOpenCreatePatient,
    handleFrontdeskPatientRegistered,
    handleUseAsWalkIn,
    handleSearchMedicines,
    addToCart,
    updateCartQty,
    updateCartDiscount,
    removeFromCart,
    cartTotals,
    restrictedItems,
    hasRestrictedItems,
    maxDiscount,
    discountNeeds,
    eligibleApprovers,
    isCompliancePassed,
    changeDue,
    handleExecuteSale,
    handleSendWhatsApp,
    resetForNewSale,
  };
}

export type OtcSale = ReturnType<typeof useOtcSale>;
