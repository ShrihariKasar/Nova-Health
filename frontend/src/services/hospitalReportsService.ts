// Hospital Admin finance summary and monthly report (hospital-admin plan, phase 8). Read-only.
import api from './api';

type Raw = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export const hospitalReportsService = {
  async finance(month: string): Promise<Raw> { return (await api.get('/organization/finance-summary', { params: { month } })).data; },
  async monthly(month: string): Promise<Raw> { return (await api.get('/organization/monthly-report', { params: { month } })).data; },
  /** Downloads the month as CSV; the server records the export in the audit trail. */
  async exportMonthly(month: string): Promise<void> {
    const res = await api.get('/organization/monthly-report', { params: { month, export: 'csv' }, responseType: 'blob' });
    const url = URL.createObjectURL(res.data as Blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `north-hospital-${month}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  },
};
