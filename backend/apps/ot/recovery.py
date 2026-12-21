"""OT Phase 5 — recovery and hand-off (ot-plan.md Phase 5; spec §2.1 IN_RECOVERY -> RETURNED_TO_WARD -> CLOSED).

Recorded on the same case card (IntraOpEntry, never edited):
- ALDRETE (activity, respiration, circulation, consciousness, oxygen saturation, 0-2 each) and PAIN (0-10), by the
  recovery nurse or the anaesthetist; vitals as in theatre.
- FIT_FOR_WARD by the anaesthetist, only when the latest Aldrete is 9 or more (ot-plan §3), with the destination.
- OP_NOTE by the surgeon and ANAES_NOTE by the anaesthetist; a later note is an amendment with a reason.
Moves: hand-over to the ward (recovery nurse, SBAR, the receiving ward nurse named; admission -> POST_OP; ICU / HDU is
flagged for the IPD bed transfer) and close (surgeon, both notes signed). Charges post at close (apps/ot/charges.py, Phase 7)."""
from datetime import timedelta

from django.db import transaction
from django.utils import timezone

from apps.accounts.models import RoleType
from apps.audit.models import AuditLog

from .models import IntraOpEntry, IntraOpKind, SurgeryBooking, SurgeryStatus
from .permissions import can_manage_masters, is_ot_member, ot_role
from .services import OtDenied, OtError, _event, _get, _name, _reason

K = IntraOpKind
S = SurgeryStatus
KINDS = (K.ALDRETE, K.PAIN, K.FIT_FOR_WARD, K.OP_NOTE, K.ANAES_NOTE)
RECORDERS = {
    K.ALDRETE: {RoleType.NURSE, RoleType.ANESTHETIST},
    K.PAIN: {RoleType.NURSE, RoleType.ANESTHETIST},
    K.FIT_FOR_WARD: {RoleType.ANESTHETIST},
    K.HANDOVER: {RoleType.NURSE},
    K.OP_NOTE: {RoleType.SURGEON},
    K.ANAES_NOTE: {RoleType.ANESTHETIST},
}
ALDRETE = ('activity', 'respiration', 'circulation', 'consciousness', 'spo2')
ALDRETE_MIN = 9
DESTINATIONS = ('WARD', 'HDU', 'ICU')
RECOVERY_LIMIT = timedelta(hours=2)   # in recovery longer than this without a handover: flagged on the board
NOTE_GRACE = timedelta(hours=24)       # notes due within 24 h of leaving recovery (ot-plan §3); overdue after
NOTE_WINDOW = (S.IN_SURGERY, S.IN_RECOVERY, S.RETURNED_TO_WARD)
OP_NOTE_FIELDS = {'procedurePerformed': 'the procedure performed', 'findings': 'the findings', 'complications': 'the complications (or "none")',
                  'postOpOrders': 'the post-op orders'}
ANAES_NOTE_FIELDS = {'technique': 'the anaesthesia technique', 'complications': 'the anaesthesia events / complications (or "none")'}
SBAR = {'situation': 'situation', 'background': 'background', 'assessment': 'assessment', 'recommendation': 'recommendation',
        'receivedBy': 'the ward nurse receiving the patient'}


def _text(d, key, what, n=2, required=True, size=2000):
    v = str(d.get(key) or '').strip()
    if required and len(v) < n:
        raise OtError(f'Give {what}.')
    return v[:size]


def _latest(entries, kind):
    xs = [e for e in entries if e.kind == kind and not e.voided_at]
    return xs[-1] if xs else None


def _fit(entries):
    """The fit-for-ward entry, if it still stands: given after the latest Aldrete, which was 9 or more."""
    fit, score = _latest(entries, K.FIT_FOR_WARD), _latest(entries, K.ALDRETE)
    if not fit or not score or score.value['total'] < ALDRETE_MIN or score.created_at > fit.created_at:
        return None
    return fit


def notes_missing(s, entries):
    gone = [] if _latest(entries, K.OP_NOTE) else ['operation note']
    if s.anaesthesia_type != 'LOCAL' and not _latest(entries, K.ANAES_NOTE):
        gone.append('anaesthesia note')
    return gone


def state(s, entries):
    from .theatre import entry_dict
    score, fit = _latest(entries, K.ALDRETE), _fit(entries)
    hand = _latest(entries, K.HANDOVER)
    by_kind = lambda k: [entry_dict(e) for e in entries if e.kind == k]
    return {
        'aldrete': by_kind(K.ALDRETE), 'pain': by_kind(K.PAIN), 'latestAldrete': score.value['total'] if score else None,
        'fitForWard': entry_dict(fit) if fit else None, 'handover': entry_dict(hand) if hand else None,
        'opNotes': by_kind(K.OP_NOTE), 'anaesNotes': by_kind(K.ANAES_NOTE), 'notesMissing': notes_missing(s, entries),
        'aldreteMin': ALDRETE_MIN, 'destinations': DESTINATIONS,
        'handoverBlockers': (([] if fit else [f'the anaesthetist\'s fit for ward (Aldrete ≥ {ALDRETE_MIN})'])
                             + ([] if s.admission_id else ['the IPD admission (bed requested at fit for ward)'])) if s.status == S.IN_RECOVERY else [],
        'bedRequest': ({'status': s.postop_referral.status, 'ward': s.postop_referral.recommended_ward_type}
                       if s.postop_referral_id else None),
    }


def _value(s, kind, d, entries):
    if kind == K.ALDRETE:
        if s.status != S.IN_RECOVERY:
            raise OtError('The Aldrete score is taken in recovery.')
        v = {}
        for k in ALDRETE:
            x = d.get(k)
            if x not in (0, 1, 2, '0', '1', '2'):
                raise OtError(f'Score {k} as 0, 1 or 2.')
            v[k] = int(x)
        v['total'] = sum(v.values())
        return v
    if kind == K.PAIN:
        if s.status != S.IN_RECOVERY:
            raise OtError('The pain score is taken in recovery.')
        try:
            n = int(d.get('score'))
        except (TypeError, ValueError):
            raise OtError('Give the pain score (0-10).')
        if not 0 <= n <= 10:
            raise OtError('The pain score is 0 to 10.')
        return {'score': n, **({'action': _text(d, 'action', '', required=False, size=300)} if d.get('action') else {})}
    if kind == K.FIT_FOR_WARD:
        if s.status != S.IN_RECOVERY:
            raise OtError('Fit for ward is given in recovery.')
        score = _latest(entries, K.ALDRETE)
        if not score or score.value['total'] < ALDRETE_MIN:
            raise OtError(f'Fit for ward needs a latest Aldrete score of {ALDRETE_MIN} or more.')
        dest = str(d.get('destination') or 'WARD').upper()
        if dest not in DESTINATIONS:
            raise OtError('Choose the destination: ward, HDU or ICU.')
        return {'destination': dest, 'aldrete': score.value['total'], 'notes': _text(d, 'notes', '', required=False, size=500)}
    # the notes
    if s.status not in NOTE_WINDOW:
        raise OtError('Notes are written from the end of surgery until the case is closed.')
    if s.status == S.IN_SURGERY and not IntraOpEntry.objects.filter(surgery=s, kind=K.TIME, value__mark='CLOSURE', voided_at__isnull=True).exists():
        raise OtError('The notes are written after the closure.')
    fields = OP_NOTE_FIELDS if kind == K.OP_NOTE else ANAES_NOTE_FIELDS
    v = {k: _text(d, k, what) for k, what in fields.items()}
    if kind == K.OP_NOTE:
        try:
            v['bloodLossMl'] = int(d.get('bloodLossMl'))
        except (TypeError, ValueError):
            raise OtError('Give the estimated blood loss in ml.')
        if not 0 <= v['bloodLossMl'] <= 20000:
            raise OtError('The blood loss must be between 0 and 20000 ml.')
        for k in ('specimens', 'assistants', 'closure'):
            if d.get(k):
                v[k] = _text(d, k, k, required=False, size=500)
    else:
        for k in ('airway', 'fluids', 'recoveryPlan'):
            if d.get(k):
                v[k] = _text(d, k, k, required=False, size=500)
    if _latest(entries, kind):
        v['amendmentReason'] = _reason(d)            # a second note amends the first; say why
    return v


def record(actor, s, kind, d, entries):
    """Called by theatre.record for the Phase 5 kinds (the surgery is already locked)."""
    if not is_ot_member(actor) or ot_role(actor) not in RECORDERS[kind]:
        who = ', '.join(r.replace('_', ' ').lower() for r in sorted(RECORDERS[kind]))
        raise OtDenied(f'{IntraOpKind(kind).label} is recorded by the {who}.')
    value = _value(s, kind, d, entries)
    e = IntraOpEntry.objects.create(surgery=s, kind=kind, value=value, at=timezone.now(), by=actor)
    if kind == K.FIT_FOR_WARD and not s.admission_id:
        from .links import request_postop_bed
        request_postop_bed(s, actor, value['destination'])     # Phase 6: an ED case asks IPD for the bed now
    AuditLog.objects.create(action='OT_RECOVERY_RECORDED', entity_name='SurgeryBooking', entity_id=str(s.id), performed_by=actor,
                            details={'kind': kind, 'entry': str(e.id)})
    return e


# ---------------------------------------------------------------- the two moves

@transaction.atomic
def to_ward(actor, sid, d):
    """IN_RECOVERY -> RETURNED_TO_WARD by the recovery nurse: fit for ward stands, SBAR given, the receiving ward nurse
    named. The admission goes to POST_OP; an ICU / HDU destination is flagged for the IPD bed transfer."""
    from apps.ipd.models import AdmissionStatus, InpatientAdmission
    from .theatre import _live
    if not is_ot_member(actor) or ot_role(actor) not in RECORDERS[K.HANDOVER]:
        raise OtDenied('The recovery nurse hands the patient over to the ward.')
    s = _get(sid)
    if s.status != S.IN_RECOVERY:
        raise OtError('Only a patient in recovery is handed over.')
    entries = _live(s)
    fit = _fit(entries)
    if not fit:
        raise OtError(f'The anaesthetist gives fit for ward (latest Aldrete ≥ {ALDRETE_MIN}) before the handover.')
    if not s.admission_id:
        raise OtError('Waiting for IPD to admit the patient from the bed request; hand over once the bed is given.')
    sbar = {k: _text(d, k, what, size=1000) for k, what in SBAR.items()}
    dest = fit.value['destination']
    IntraOpEntry.objects.create(surgery=s, kind=K.HANDOVER, value={**sbar, 'destination': dest}, at=timezone.now(), by=actor)
    old, s.status = s.status, S.RETURNED_TO_WARD
    s.save(update_fields=['status', 'updated_at'])
    _event(s, actor, old, destination=dest, receivedBy=sbar['receivedBy'], bedTransferNeeded=dest != 'WARD')
    if s.admission_id:
        adm = InpatientAdmission.objects.select_for_update().get(id=s.admission_id)
        if adm.status in (AdmissionStatus.IN_OT, AdmissionStatus.PRE_OP, AdmissionStatus.ADMITTED):
            prev, adm.status = adm.status, AdmissionStatus.POST_OP
            adm.save(update_fields=['status', 'updated_at'])
            AuditLog.objects.create(action='IPD_STATUS_FROM_OT', entity_name='InpatientAdmission', entity_id=str(adm.id), performed_by=actor,
                                    details={'from': prev, 'to': adm.status, 'surgery': s.booking_number, 'destination': dest})
    return s


@transaction.atomic
def ward_receive(actor, sid, d):
    """IN_RECOVERY -> RETURNED_TO_WARD by the ward nurse who has the patient in an IPD bed (decision 9 Nov 2026): a
    patient back on the ward must not stay "in recovery" in the OT because the OT handover was missed. The ward nurse
    names themself as the receiver and notes the condition on arrival; whether the OT gave fit for ward is recorded."""
    from apps.ipd.models import IN_HOSPITAL_STATUSES, AdmissionStatus, InpatientAdmission
    from apps.ipd.permissions import is_ipd_member
    from .theatre import _live
    if not (is_ipd_member(actor) and actor.role in (RoleType.NURSE, RoleType.WARD_MANAGER)):
        raise OtDenied('A ward nurse (or the Ward Manager) of IPD receives the patient from the OT.')
    s = _get(sid)
    if s.status != S.IN_RECOVERY:
        raise OtError('Only a patient the OT still shows in recovery is received on the ward.')
    if not s.admission_id:
        raise OtError('The patient has no IPD admission yet; IPD admits them from the bed request first.')
    adm = InpatientAdmission.objects.select_for_update().get(id=s.admission_id)
    if adm.status not in IN_HOSPITAL_STATUSES or not adm.bed_id:
        raise OtError('The patient is not in an IPD bed, so the ward cannot receive them.')
    note = _text(d, 'note', 'the condition on arrival', size=1000)
    fit = _fit(_live(s))
    receiver = _name(actor)
    value = {'situation': 'Received on the ward without the OT recovery handover', 'background': s.procedure_name,
             'assessment': note, 'recommendation': '', 'receivedBy': receiver, 'destination': 'WARD',
             'receivedByWard': True, 'fitForWardGiven': bool(fit)}
    IntraOpEntry.objects.create(surgery=s, kind=K.HANDOVER, value=value, at=timezone.now(), by=actor)
    old, s.status = s.status, S.RETURNED_TO_WARD
    s.save(update_fields=['status', 'updated_at'])
    _event(s, actor, old, destination='WARD', receivedBy=receiver, receivedByWard=True, fitForWardGiven=bool(fit))
    if adm.status in (AdmissionStatus.IN_OT, AdmissionStatus.PRE_OP, AdmissionStatus.ADMITTED):
        prev, adm.status = adm.status, AdmissionStatus.POST_OP
        adm.save(update_fields=['status', 'updated_at'])
        AuditLog.objects.create(action='IPD_STATUS_FROM_OT', entity_name='InpatientAdmission', entity_id=str(adm.id), performed_by=actor,
                                details={'from': prev, 'to': adm.status, 'surgery': s.booking_number, 'receivedByWard': True})
    return s


def in_recovery_for_admission(admission):
    """Cases the OT still shows in recovery for a patient in an IPD bed: the ward can receive them."""
    return list(SurgeryBooking.objects.filter(admission=admission, status=S.IN_RECOVERY).select_related('primary_surgeon__user'))


@transaction.atomic
def close(actor, sid, d):
    """RETURNED_TO_WARD -> CLOSED by the operating surgeon (or the OT in-charge), once the notes are signed."""
    from .theatre import _live
    s = _get(sid)
    own = s.primary_surgeon and s.primary_surgeon.user_id == actor.id
    if not is_ot_member(actor) or not (own or can_manage_masters(actor)):
        raise OtDenied('The operating surgeon (or the OT in-charge) closes the case.')
    if s.status != S.RETURNED_TO_WARD:
        raise OtError('Only a case returned to the ward is closed.')
    gone = notes_missing(s, _live(s))
    if gone:
        raise OtError(f"Before closing, sign the {' and the '.join(gone)}.")
    from .charges import post_charges
    lines = post_charges(s, actor)              # Phase 7: charged once, from usage (never blocks: unpriced lines are flagged)
    old, s.status = s.status, S.CLOSED
    s.save(update_fields=['status', 'updated_at'])
    _event(s, actor, old, chargeLines=len(lines))
    return s


# ---------------------------------------------------------------- board lists

def recovery_lists():
    """The recovery bay (IN_RECOVERY) and the cases back on the ward still waiting for notes (overdue after 24 h)."""
    from .services import _qs, surgery_dict
    now = timezone.now()
    bay = []
    for s in _qs().filter(status=S.IN_RECOVERY).prefetch_related('intraop', 'events'):
        entries = list(s.intraop.all())
        score = _latest(entries, K.ALDRETE)
        since = next((e.at for e in s.events.all() if e.to_status == S.IN_RECOVERY), s.updated_at)
        bay.append({**surgery_dict(s), 'latestAldrete': score.value['total'] if score else None, 'fitForWard': bool(_fit(entries)),
                    'inRecoverySince': since.isoformat(), 'recoveryOverdue': now - since > RECOVERY_LIMIT})
    pending = []
    for s in _qs().filter(status=S.RETURNED_TO_WARD).prefetch_related('intraop', 'events'):
        entries = list(s.intraop.all())
        back = next((e.at for e in s.events.all() if e.to_status == S.RETURNED_TO_WARD), s.updated_at)
        pending.append({**surgery_dict(s), 'notesMissing': notes_missing(s, entries), 'returnedAt': back.isoformat(),
                        'overdue': now - back > NOTE_GRACE})
    return {'recovery': bay, 'notesPending': sorted(pending, key=lambda x: x['returnedAt'])}
