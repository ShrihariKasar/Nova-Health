"""Radiology phase 8 (optional): images from a DICOM PACS.

Off unless PACS_URL is set (settings / environment). Written for Orthanc's REST API (free, open source); another PACS
needs only `find_study` and `viewer_url` adapted. Images are matched to an order by its accession number, which the
machine (or the modality worklist, later) writes into the DICOM study. Uploaded PDFs and key images stay attached to
the order either way; with no PACS, or no study found, Radiology works from those files.

The browser never talks to the PACS through the HMS: the HMS only looks the study up (permission-checked, audited) and
hands back the viewer address, so images are not copied through the HMS server."""
import base64
import json
import urllib.error
import urllib.parse
import urllib.request

from django.conf import settings

from apps.audit.models import AuditLog

TIMEOUT = 5


def enabled():
    return bool(getattr(settings, 'PACS_URL', ''))


def _request(path, body=None):
    url = f'{settings.PACS_URL}{path}'
    req = urllib.request.Request(url, data=json.dumps(body).encode() if body is not None else None,
                                 headers={'Content-Type': 'application/json', 'Accept': 'application/json'})
    if getattr(settings, 'PACS_USER', ''):
        token = base64.b64encode(f'{settings.PACS_USER}:{settings.PACS_PASSWORD}'.encode()).decode()
        req.add_header('Authorization', f'Basic {token}')
    with urllib.request.urlopen(req, timeout=TIMEOUT) as r:   # noqa: S310 — the address is the hospital's own setting
        return json.loads(r.read().decode() or 'null')


def find_study(accession):
    """The PACS study for this accession number, or None. Raises ConnectionError when the PACS cannot be reached."""
    try:
        found = _request('/tools/find', {'Level': 'Study', 'Query': {'AccessionNumber': accession}, 'Expand': True})
    except (urllib.error.URLError, TimeoutError, OSError, ValueError) as e:
        raise ConnectionError(f'The PACS did not answer ({e.__class__.__name__}).')
    if not found:
        return None
    s = found[0]
    tags = s.get('MainDicomTags') or {}
    return {'pacsId': s.get('ID'), 'studyInstanceUid': tags.get('StudyInstanceUID'), 'studyDate': tags.get('StudyDate'),
            'description': tags.get('StudyDescription', ''), 'series': len(s.get('Series') or []), 'matches': len(found)}


def viewer_url(study):
    """Orthanc's Stone Web Viewer by default; PACS_VIEWER_URL changes the host a browser uses."""
    base = getattr(settings, 'PACS_VIEWER_URL', '') or settings.PACS_URL
    return f"{base}/stone-webviewer/index.html?study={urllib.parse.quote(study['studyInstanceUid'] or '')}"


def images_for(user, order):
    """What the order's screen shows: not configured · not found · unreachable · the study and its viewer link."""
    if not enabled():
        return {'enabled': False}
    try:
        study = find_study(order.accession_number)
    except ConnectionError as e:
        return {'enabled': True, 'reachable': False, 'message': str(e)}
    if not study:
        return {'enabled': True, 'reachable': True, 'found': False}
    AuditLog.objects.create(action='RADIOLOGY_PACS_OPENED', entity_name='RadiologyOrder', entity_id=str(order.id), performed_by=user,
                            details={'department': 'RADIOLOGY', 'accession': order.accession_number, 'patient': order.patient.uhid,
                                     'study_uid': study['studyInstanceUid']})
    return {'enabled': True, 'reachable': True, 'found': True, 'study': study, 'viewerUrl': viewer_url(study),
            'warning': 'More than one PACS study has this accession number: check the patient.' if study['matches'] > 1 else None}


def status():
    """For the Radiology settings screen."""
    if not enabled():
        return {'enabled': False}
    try:
        info = _request('/system')
        return {'enabled': True, 'reachable': True, 'name': (info or {}).get('Name', ''), 'version': (info or {}).get('Version', '')}
    except (urllib.error.URLError, TimeoutError, OSError, ValueError) as e:
        return {'enabled': True, 'reachable': False, 'message': f'The PACS did not answer ({e.__class__.__name__}).'}
