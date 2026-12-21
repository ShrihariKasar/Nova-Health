"""My patients (doctor-access plan, Phase 2): one list per doctor, shown in their menu wherever they work (OT, OPD, IPD).

Read-only. Four groups: today's OPD clinic, my surgeries (requested -> back on the ward), my inpatients (any admission in
hospital where I am on the care team) and, for Phase 6, notes to sign. Opening an inpatient uses the care-team access
of Phase 2 (permissions.care_team_access): that one admission only."""
from django.utils import timezone

from apps.ot.models import SurgeryBooking, SurgeryStatus as S

from . import care_team as ct
from .models import IN_HOSPITAL_STATUSES, CareTeamJob, HandoverStatus, InpatientAdmission, PrimaryConsultantChange

DOCTOR_JOBS = (CareTeamJob.PRIMARY, CareTeamJob.SURGEON, CareTeamJob.CONSULTANT, CareTeamJob.RESIDENT)
OPEN_SURGERY = (S.REQUESTED, S.SCHEDULED, S.RECEIVED_IN_OT, S.IN_SURGERY, S.IN_RECOVERY, S.RETURNED_TO_WARD)
IN_THEATRE = (S.RECEIVED_IN_OT, S.IN_SURGERY, S.IN_RECOVERY)
OPD_DONE = ('COMPLETED', 'CHECKED_OUT')
OPD_WITH_ME = ('CALLED_IN', 'IN_CONSULTATION')


def _patient(p):
    return {'id': str(p.id), 'uhid': p.uhid, 'name': f'{p.first_name} {p.last_name}'.strip()}


def _opd(user, today):
    from apps.opd.models import OpdVisit
    rows = list(OpdVisit.objects.filter(doctor__user=user, visit_date=today).select_related('patient').order_by('token_number'))
    return [{'id': str(v.id), 'visitNumber': v.visit_number, 'token': v.token_number, 'patient': _patient(v.patient),
             'status': v.status, 'statusLabel': v.get_status_display(),
             'state': 'DONE' if v.status in OPD_DONE else 'WITH_ME' if v.status in OPD_WITH_ME else 'WAITING'} for v in rows]


def _surgeries(user):
    from apps.ot.services import surgery_dict
    rows = (SurgeryBooking.objects.filter(primary_surgeon__user=user, status__in=OPEN_SURGERY)
            .select_related('patient', 'admission', 'theatre', 'primary_surgeon__user', 'procedure').prefetch_related('events'))
    out = []
    for s in rows:
        since = next((e.at for e in s.events.all() if e.to_status == s.status), s.updated_at)
        out.append({**surgery_dict(s), 'statusLabel': s.get_status_display(), 'statusSince': since.isoformat(),
                    'group': 'TODAY' if s.status in IN_THEATRE else 'TO_CLOSE' if s.status == S.RETURNED_TO_WARD else 'UPCOMING'})
    order = {'TODAY': 0, 'TO_CLOSE': 1, 'UPCOMING': 2}
    return sorted(out, key=lambda r: (order[r['group']], r['scheduledStart'] or '9999'))


def _inpatients(user, today):
    # make sure the record's own doctors are members (admitting doctor, operating surgeons) before reading the team
    mine = InpatientAdmission.objects.filter(status__in=IN_HOSPITAL_STATUSES)
    for adm in (mine.filter(admitting_doctor__user=user) | mine.filter(surgeries__primary_surgeon__user=user)).distinct():
        ct.sync(adm)
    jobs = {}
    for m in (ct.CareTeamMember.objects.filter(user=user, ended_at__isnull=True, job__in=DOCTOR_JOBS,
                                               admission__status__in=IN_HOSPITAL_STATUSES).select_related('admission')):
        jobs.setdefault(m.admission_id, []).append(m.get_job_display())
    out = []
    adms = (InpatientAdmission.objects.filter(id__in=jobs).select_related('patient', 'bed')
            .prefetch_related('care_team__user', 'surgeries__events'))
    for a in adms:
        latest = a.vitals_records.order_by('-recorded_at').first()
        primary = next((m.user for m in a.care_team.all() if m.job == CareTeamJob.PRIMARY and not m.ended_at), None)
        operated = [e.at for s in a.surgeries.all() for e in s.events.all() if e.to_status == S.IN_SURGERY]
        pod = (today - timezone.localtime(max(operated)).date()).days if operated else None
        out.append({
            'admissionId': str(a.id), 'admissionNumber': a.admission_number, 'patient': _patient(a.patient),
            'ward': a.ward_name, 'bed': a.bed.bed_number if a.bed else '', 'status': a.status, 'statusLabel': a.get_status_display(),
            'myJobs': jobs[a.id], 'primary': ct._name(primary) if primary else '',
            'dayOfStay': (today - timezone.localtime(a.admission_date).date()).days + 1 if a.admission_date else None,
            'postOpDay': pod,
            'mews': latest.mews_score if latest else None, 'vitalsAt': latest.recorded_at.isoformat() if latest else None,
            'roundToday': a.clinical_rounds.filter(round_timestamp__date=today).exists(),
            'caseToClose': any(s.status == S.RETURNED_TO_WARD and s.primary_surgeon and s.primary_surgeon.user_id == user.id
                               for s in a.surgeries.all()),
            # discharge has started while a surgery of this stay is still open: its OT charges are not on the bill
            'surgeryOpen': a.status == 'DISCHARGE_INITIATED' and any(
                s.status in (S.RECEIVED_IN_OT, S.IN_SURGERY, S.IN_RECOVERY, S.RETURNED_TO_WARD) and not s.charges_posted_at
                for s in a.surgeries.all()),
        })
    return sorted(out, key=lambda r: (-(r['mews'] or 0), r['ward'], r['bed']))


def _assistant_inpatients(user, today):
    """Phase 6: a doctor's assistant sees the inpatients of the doctors they are assigned to (they write the round
    notes for them); each row says for which doctor."""
    from apps.opd.models import AssistantAssignment
    rows = {}
    for a in AssistantAssignment.objects.filter(assistant=user, active=True).select_related('doctor__user'):
        for r in _inpatients(a.doctor.user, today):
            row = rows.setdefault(r['admissionId'], {**r, 'myJobs': []})
            row['myJobs'].append(f'For Dr. {ct._name(a.doctor.user)}')
    return sorted(rows.values(), key=lambda r: (-(r['mews'] or 0), r['ward'], r['bed']))


def my_patients(user):
    today = timezone.localdate()
    if getattr(user, 'role', None) == 'DOCTOR_ASSISTANT':
        inpatients = _assistant_inpatients(user, today)
        return {'date': today.isoformat(), 'opd': [], 'surgeries': [], 'inpatients': inpatients, 'toSign': [],
                'counts': {'opdWaiting': 0, 'opdToday': 0, 'inTheatre': 0, 'toClose': 0, 'upcoming': 0,
                           'inpatients': len(inpatients), 'alerts': sum(1 for r in inpatients if (r['mews'] or 0) >= 4),
                           'noRoundToday': sum(1 for r in inpatients if not r['roundToday']), 'handovers': 0,
                           'toSign': 0, 'toSignOverdue': 0, 'total': len(inpatients)}}
    opd = _opd(user, today)
    surgeries = _surgeries(user)
    inpatients = _inpatients(user, today)
    handovers = PrimaryConsultantChange.objects.filter(status=HandoverStatus.PENDING, to_user=user).count()
    from .cosign import queue
    to_sign = queue(user)
    return {
        'date': today.isoformat(),
        'opd': opd, 'surgeries': surgeries, 'inpatients': inpatients,
        'toSign': to_sign,   # Phase 6: notes and orders entered on my behalf, waiting for my co-sign
        'counts': {
            'opdWaiting': sum(1 for v in opd if v['state'] != 'DONE'), 'opdToday': len(opd),
            'inTheatre': sum(1 for s in surgeries if s['group'] == 'TODAY'),
            'toClose': sum(1 for s in surgeries if s['group'] == 'TO_CLOSE'),
            'upcoming': sum(1 for s in surgeries if s['group'] == 'UPCOMING'),
            'inpatients': len(inpatients), 'alerts': sum(1 for r in inpatients if (r['mews'] or 0) >= 4),
            'noRoundToday': sum(1 for r in inpatients if not r['roundToday']), 'handovers': handovers,
            'toSign': len(to_sign), 'toSignOverdue': sum(1 for x in to_sign if x['overdue']),
            'total': sum(1 for v in opd if v['state'] != 'DONE') + len(surgeries) + len(inpatients),
        },
    }
