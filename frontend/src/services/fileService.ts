// Shared file store (radiology plan §4): files belong to one record, are never overwritten, and open only after the
// server's permission check (no public links).
import api from './api';

export interface StoredFile {
  id: string; kind: string; name: string; contentType: string; size: number; sha256: string; note: string; version: number;
  replaces: string | null; uploadedBy: string; uploadedAt: string; withdrawn: boolean; withdrawnAt: string | null; withdrawReason: string;
}

export const fileService = {
  list: async (ownerType: string, ownerId: string) =>
    (await api.get<StoredFile[]>('/files/', { params: { owner_type: ownerType, owner_id: ownerId } })).data,
  upload: async (ownerType: string, ownerId: string, file: File, kind: string, note = '', replaces?: string) => {
    const form = new FormData();
    form.append('owner_type', ownerType);
    form.append('owner_id', ownerId);
    form.append('kind', kind);
    form.append('note', note);
    if (replaces) form.append('replaces', replaces);
    form.append('file', file);
    return (await api.post<StoredFile>('/files/', form, { headers: { 'Content-Type': 'multipart/form-data' } })).data;
  },
  withdraw: (id: string, reason: string) => api.post(`/files/${id}/withdraw/`, { reason }),
  /** Fetched with the sign-in token, then shown from memory: the file never has a public address. */
  open: async (id: string) => {
    const res = await api.get<Blob>(`/files/${id}/content/`, { responseType: 'blob' });
    const url = URL.createObjectURL(res.data);
    window.open(url, '_blank', 'noopener');
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  },
};
