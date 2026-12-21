// Pharmacy · OTC sale · shared helpers (split from NewOTCSalePage.tsx with no change in behaviour; docs/HEALTHRAY_GAP.md section 21, phase P0).

// client onboarding: print only the receipt (not the whole page), in its own small window
export const printReceiptOnly = () => {
  const el = document.getElementById('printable-receipt');
  if (!el) return window.print();
  const w = window.open('', '_blank', 'width=420,height=640');
  if (!w) return window.print();
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Receipt</title><style>body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;margin:16px;color:#0f172a}#printable-receipt{border:none!important;box-shadow:none!important;padding:0!important}@page{margin:10mm}</style></head><body>${el.outerHTML}</body></html>`);
  w.document.close();
  w.focus();
  w.onafterprint = () => w.close();
  setTimeout(() => w.print(), 200);
};

export const MONO_FONT = 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';

export const formatINR = (n: number) =>
  '₹' + (Math.round(n * 100) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export interface MedicineResult {
  id: string;
  item_code: string;
  name: string;
  generic_name: string;
  category: string;
  strength: string;
  unit_price: number | string;
  schedule: string;
  requires_prescription: boolean;
  is_narcotic: boolean;
  is_cold_chain: boolean;
  available_stock: number;
}

export interface CartItem {
  medicine_id: string;
  item_code: string;
  name: string;
  generic_name: string;
  schedule: string;
  requires_prescription: boolean;
  is_narcotic: boolean;
  available_stock: number;
  unit_price: number;
  quantity: number;
  discount_percent: number;
  line_total: number;
  prescription_verified: boolean;
}

export interface RegisteredPatient {
  id: string;
  uhid: string;
  first_name: string;
  last_name: string;
  phone: string;
  date_of_birth?: string;
  gender?: string;
  blood_group?: string;
  allergies?: string[];
}

export interface NewOTCSalePageProps {
  embedded?: boolean;
  onClose?: () => void;
  onComplete?: () => void;
}
