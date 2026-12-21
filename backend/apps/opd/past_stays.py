"""A patient's hospital stays, for the OPD consultation (plan B, 17 Dec 2026).

GET /opd/patients/<uhid>/stays   every admission of this patient, newest first: dates, ward, admitting doctor, how they
                                 left, the admitting diagnosis and, once the IPD doctor has signed it, the discharge
                                 summary with the discharge medicines. A draft summary is never sent (summaryPending).

Who reads it: a doctor or surgeon, and an assistant who works for a doctor (the same rule as the results they may read);
an assistant's read is logged. The front desk and nurses do not. Read only; no bill or deposit figures.
"""
from django.utils import timezone
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import RoleType
from apps.accounts.permissions import IsHospitalStaff

DOCTORS = {RoleType.DOCTOR, RoleType.SURGEON}
CLOSED = ('DISCHARGED', 'LAMA', 'ABSCONDED', 'TRANSFERRED_OUT', 'DECEASED')
REFUSED = "Only the doctor and their assistant see a patient's hospital stays."


def _may_read(user) -> bool:
    if user.role in DOCTORS:
        return True
    if user.role == RoleType.DOCTOR_ASSISTANT:
        from .results import _assisted_doctor_ids
        return bool(_assisted_doctor_ids(user))
    return False


def _stay(adm):
    from apps.ipd.discharged import summary_dict
    s = getattr(adm, 'clinical_discharge_summary', None)
    signed = bool(s and s.is_digitally_signed)
    d = adm.admitting_doctor
    doctor = (d.user.get_full_name() if d and d.user_id else '') or ''
    return {
        'admissionId': str(adm.id), 'admissionNumber': adm.admission_number,
        'ward': adm.ward_name, 'consultant': f'Dr. {doctor}' if doctor else '',
        'admittedAt': adm.admission_date.isoformat() if adm.admission_date else None,
        'dischargedAt': adm.discharge_date.isoformat() if adm.discharge_date else None,
        'howLeftLabel': adm.get_status_display(), 'inHospital': adm.status not in CLOSED,
        'days': ((adm.discharge_date or timezone.now()).date() - adm.admission_date.date()).days + 1 if adm.admission_date else None,
        'diagnosis': adm.admitting_diagnosis or '',
        'summary': summary_dict(s) if signed else None,
        'summaryPending': bool(s) and not signed,
    }


def stays(user, uhid) -> list:
    if not _may_read(user):
        raise PermissionError(REFUSED)
    from apps.ipd.models import InpatientAdmission
    qs = (InpatientAdmission.objects.filter(patient__uhid__iexact=str(uhid or ''))
          .select_related('admitting_doctor__user', 'clinical_discharge_summary__signed_by', 'clinical_discharge_summary__drafted_by')
          .order_by('-admission_date'))
    out = [_stay(a) for a in qs]
    if user.role not in DOCTORS:
        from apps.audit.models import AuditLog
        AuditLog.objects.create(action='PAST_STAYS_VIEWED', entity_name='Patient', entity_id=str(uhid)[:100], performed_by=user,
                                details={'stays': len(out), 'role': user.role})
    return out


class PastStaysView(APIView):
    permission_classes = [IsHospitalStaff]

    def get(self, request, uhid):
        try:
            return Response({'stays': stays(request.user, uhid)})
        except PermissionError as e:
            return Response({'error': str(e)}, status=403)
