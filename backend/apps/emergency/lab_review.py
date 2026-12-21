"""Emergency lab tests not in the catalogue (decision 9 Nov 2026).

GET  /emergency/lab-review                         what the Lab still has to review (urgent: all ED tests are STAT)
POST /emergency/lab-review/{order}/map             {testId}: map to a catalogue test -> the Lab order and its charge
POST /emergency/lab-review/{order}/request-item    {note}: ask for a catalogue item; the doctor still sees it unconfirmed

Until mapped, nothing is charged and no Lab order exists. For clinical urgency the Lab may process the sample on a
paper request form meanwhile (recorded in the note), so care is not held up by a catalogue gap.
"""
from django.db import transaction
from django.utils import timezone
from rest_framework.permissions import BasePermission
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.lab.permissions import LAB_STAFF

from .models import EdOrder


class IsLabStaff(BasePermission):
    message = 'Emergency tests outside the catalogue are reviewed by the Lab.'

    def has_permission(self, request, view):
        return bool(request.user and request.user.is_authenticated and request.user.role in LAB_STAFF)


def row(o):
    return {'id': str(o.id), 'name': o.name, 'state': o.lab_review, 'edNumber': o.visit.ed_number,
            'patient': f'{o.visit.patient.first_name} {o.visit.patient.last_name}'.strip(), 'uhid': o.visit.patient.uhid,
            'orderedBy': (o.ordered_by.get_full_name() or o.ordered_by.username) if o.ordered_by_id else '',
            'orderedAt': o.ordered_at.isoformat(), 'note': o.lab_review_note, 'instructions': o.instructions or ''}


class LabReviewListView(APIView):
    permission_classes = [IsLabStaff]

    def get(self, request):
        qs = EdOrder.objects.filter(lab_review__in=('NEEDS_REVIEW', 'CATALOGUE_REQUESTED')).select_related('visit__patient', 'ordered_by')
        return Response({'rows': [row(o) for o in qs.order_by('lab_review', 'ordered_at')]})


class LabReviewActionView(APIView):
    permission_classes = [IsLabStaff]

    def post(self, request, pk, action):
        from apps.lab.models import LabTest
        from .links import _audit, make_lab_order
        with transaction.atomic():
            o = EdOrder.objects.select_for_update().select_related('visit__patient').filter(pk=pk).first()
            if not o or o.lab_review not in ('NEEDS_REVIEW', 'CATALOGUE_REQUESTED'):
                return Response({'error': 'This test is not waiting for Lab review.'}, status=400)
            if action == 'map':
                test = LabTest.objects.filter(pk=request.data.get('testId'), is_active=True).first() if request.data.get('testId') else None
                if not test:
                    return Response({'error': 'Choose the catalogue test it is.'}, status=400)
                doctor = o.ordered_by
                make_lab_order(o.visit, request.user, doctor, o, test)
                o.lab_review, o.link_note = 'MAPPED', ''
                o.lab_review_note = f'Mapped to {test.name}'
            else:
                note = str(request.data.get('note') or '').strip()
                if len(note) < 5:
                    return Response({'error': 'Say what catalogue item is needed (and if the sample goes on a paper form meanwhile).'}, status=400)
                o.lab_review, o.lab_review_note = 'CATALOGUE_REQUESTED', note[:255]
                o.link_note = 'Not in the Lab catalog: catalogue item requested, not confirmed.'
            o.lab_reviewed_by, o.lab_reviewed_at = request.user, timezone.now()
            o.save(update_fields=['lab_review', 'lab_review_note', 'link_note', 'lab_reviewed_by', 'lab_reviewed_at'])
            _audit(o.visit, request.user, 'ED_LAB_REVIEWED', order=str(o.id), name=o.name, result=o.lab_review, note=o.lab_review_note)
        return Response(row(o))
