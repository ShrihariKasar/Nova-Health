"""Emergency demo data for `seed_demo` (local SQLite only; never Supabase): a believable board for today, built through
the ED services so every record is one the screens would have made. Needs `seed_emergency_logins` first. Runs once a
day: visits whose complaint starts with "Demo:" mark it as done."""
from django.utils import timezone

from apps.accounts.models import User

from . import disposition, legal, services
from .models import EdOrderSet, EdVisit

LOGINS = {k: f'{k}.ed@northhospital.com' for k in ('reception', 'triage', 'nurse', 'doctor', 'admin')}


def seed():
    users = {k: User.objects.filter(email=e).first() for k, e in LOGINS.items()}
    if not all(users.values()):
        return 'skipped: run seed_emergency_logins first'
    today = timezone.localdate()
    if EdVisit.objects.filter(arrived_at__date=today, chief_complaint__startswith='Demo:').exists():
        return 'already there today'
    rec, nurse, doc = users['reception'], users['triage'], users['doctor']
    made = []

    def visit(complaint, category=None, **kw):
        v = services.arrive(rec, chief_complaint=f'Demo: {complaint}', **kw)
        if category:
            v = services.triage(v, nurse, category, pulse='96', bp_systolic='128', bp_diastolic='82', spo2='97')
        made.append(v)
        return v

    visit('fever and body ache')                                                     # waiting for triage
    visit('ankle twisted on stairs', 'STANDARD')                                     # waiting for a doctor
    chest = visit('central chest pain, sweating', 'VERY_URGENT', mode='AMBULANCE', ambulance_provider='108',
                  ambulance_vehicle='KA-01-G-1234', handover_note='Aspirin 300 mg given en route')
    services.take_patient(chest, doc)
    cp = EdOrderSet.objects.filter(code='CHEST_PAIN').first()
    if cp:
        services.apply_order_set(chest, doc, cp)
    rta = visit('road traffic accident, head injury', 'IMMEDIATE', mode='POLICE')
    services.take_patient(rta, doc)
    legal.mark_mlc(rta, rec, {'incidentType': 'RTA', 'incidentLocation': 'Ring road junction'})
    gast = visit('vomiting since morning', 'URGENT')
    services.take_patient(gast, doc)
    disposition.decide(gast, doc, 'DISCHARGED', 'Acute gastritis', 'Oral fluids, antacid, review in OPD if not better')
    disposition.close(gast, nurse)                                                   # left with the bill unpaid
    return f'{len(made)} ED visits (waiting, triaged, chest pain with order set, MLC trauma, discharged with a bill due)'
