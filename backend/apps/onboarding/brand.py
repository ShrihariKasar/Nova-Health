"""The hospital's own name and details for server-made documents (receipts, reports, certificates) — client onboarding,
Phase 7 dry run. On the demo copy every caller gets its own original wording back unchanged; on a client copy the details
come from Hospital profile (organization.HospitalProfile + onboarding HospitalSetup). Never North Hospital's GSTIN,
address or phone on a client's document."""
from django.conf import settings


def is_client():
    """A real (client) hospital, not the demo. Job 3: with one backend for every hospital this is the current hospital's
    own setting (demo data on = the demo); otherwise, and outside a hospital, exactly as before (HMS_INSTANCE)."""
    if getattr(settings, 'HMS_MULTI_HOSPITAL', False):
        from apps.tenancy.db import current_hospital
        h = current_hospital()
        if h is not None:
            return not h.demo_data
    return getattr(settings, 'HMS_INSTANCE', 'demo') == 'client'


def instance():
    """'client' or 'demo' for the current hospital (the sign-in page shows it)."""
    return 'client' if is_client() else 'demo'


def show_demo_logins():
    """The demo logins list on the sign-in page: only ever for the demo, never for a real hospital. Job 3: per hospital
    (the demo hospital shows it unless HMS_DEMO_LOGINS=0); otherwise exactly as before (SHOW_DEMO_LOGINS)."""
    import os
    if getattr(settings, 'HMS_MULTI_HOSPITAL', False):
        from apps.tenancy.db import current_hospital
        if current_hospital() is not None:
            return not is_client() and os.environ.get('HMS_DEMO_LOGINS', '1') == '1'
    return bool(getattr(settings, 'SHOW_DEMO_LOGINS', False))


def name(demo='North Hospital'):
    if not is_client():
        return demo
    from apps.organization.models import HospitalProfile
    p = HospitalProfile.objects.order_by('created_at').first()
    return p.name if p else demo


def doc_code():
    """The hospital code from onboarding (e.g. HRH-01 -> HRH01): letters and digits only, at most 5, so a tax invoice
    number stays within GST's 16 characters. Empty on the demo copy or when no code was set."""
    if not is_client():
        return ''
    import re
    from apps.onboarding.models import HospitalSetup
    s = HospitalSetup.objects.order_by('pk').first()
    return re.sub(r'[^A-Z0-9]', '', (s.hospital_code if s else '').upper())[:5]


def receipt_header(demo):
    """The header block printed on bills and receipts. `demo` is the demo's own block, returned as it is on the demo."""
    if not is_client():
        return demo
    from apps.organization.models import HospitalProfile
    p = HospitalProfile.objects.order_by('created_at').first()
    if not p:
        return {k: '' for k in demo}
    s = getattr(p, 'setup', None)
    place = ', '.join(x for x in [p.address, p.city, f'{p.state} {p.postal_code}'.strip()] if x)
    return {
        'name': p.name.upper(),
        'address': place,
        'gstin': p.tax_id or '',
        'cin': '',
        'phone': p.phone or '',
        'email': (s.billing_email if s and s.billing_email else '') or p.email or '',
        'emergency': p.emergency_phone or '',
        'website': (s.website if s else '') or '',
        'legal_name': (s.legal_name if s else '') or '',
        'letterhead': (s.letterhead if s else '') or '',
        'code': (s.hospital_code if s else '') or '',
    }
