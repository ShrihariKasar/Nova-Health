// Radiology phase 8 (optional): images from a DICOM PACS (e.g. Orthanc). Shows nothing until the server has a PACS
// address; then an "Open images" link to the PACS viewer when it holds a study with this order's accession number.
import React, { useEffect, useState } from 'react';
import { Images } from 'lucide-react';
import { HmsButton, HmsNotice, HmsRow, HmsSection } from '../../../components/hms';
import { radiologyPacs } from '../../../services/radiologyService';
import type { PacsImages } from '../../../services/radiologyService';

export const PacsImagesRow: React.FC<{ orderId: string }> = ({ orderId }) => {
  const [p, setP] = useState<PacsImages | null>(null);
  useEffect(() => { radiologyPacs.images(orderId).then(setP).catch(() => setP(null)); }, [orderId]);
  if (!p || !p.enabled) return null;   // no PACS configured: the uploaded files are the images
  if (!p.reachable) return <HmsNotice tone="amber">PACS not reachable: use the uploaded files for now. {p.message}</HmsNotice>;
  if (!p.found) return <HmsNotice tone="blue">No PACS images with this accession number yet.</HmsNotice>;
  return (
    <HmsSection title="Images (PACS)">
      {p.warning && <HmsNotice tone="red">{p.warning}</HmsNotice>}
      <HmsRow label={p.study?.description || 'Study'} hint={`${p.study?.series} series · ${p.study?.studyDate || ''}`}
        value={<HmsButton size="sm" icon={Images} onClick={() => window.open(p.viewerUrl, '_blank', 'noopener')}>Open images</HmsButton>} />
    </HmsSection>
  );
};

export const PacsStatusRow: React.FC = () => {
  const [s, setS] = useState<Awaited<ReturnType<typeof radiologyPacs.status>> | null>(null);
  useEffect(() => { radiologyPacs.status().then(setS).catch(() => setS(null)); }, []);
  if (!s) return null;
  return (
    <HmsRow label="PACS (images)" hint={s.enabled ? (s.reachable ? `${s.name || 'PACS'} ${s.version || ''}`.trim() : s.message) : 'Optional: set PACS_URL on the server (e.g. an Orthanc address) to show images from a PACS'}
      value={s.enabled ? (s.reachable ? 'Connected' : 'Not reachable') : 'Not connected'} last />
  );
};
