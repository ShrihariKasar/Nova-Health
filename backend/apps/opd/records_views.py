"""API for the OPD records in records.py (integration plan Job A). Hospital staff only; the OPD role rule is checked
before anything is read or validated."""
from rest_framework import status
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import IsHospitalStaff
from . import records


class NurseHandoverView(APIView):
    """GET ?date=YYYY-MM-DD (default today): that day's OPD nurse handovers, newest first; or ?since=YYYY-MM-DD: every
    day from then. POST: save one."""
    permission_classes = [IsHospitalStaff]
    message = 'Only OPD nurses and the OPD admin see and write nurse handovers.'

    def get(self, request):
        records.require(request.user, records.HANDOVER_ROLES, self.message)
        q = request.query_params
        rows = (records.handovers_since(records.parse_day(q['since'], 'since')) if q.get('since')
                else records.handovers_on(records.parse_day(q.get('date'))))
        return Response([records.handover_dict(h) for h in rows])

    def post(self, request):
        records.require(request.user, records.HANDOVER_ROLES, self.message)
        h, created = records.create_handover(request.user, request.data)
        return Response(records.handover_dict(h), status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)


class PatientDocumentsView(APIView):
    """GET ?uhid=: a patient's documents, newest first; or ?since=YYYY-MM-DD: every patient's from then.
    POST (multipart, optional `file`): record one."""
    permission_classes = [IsHospitalStaff]
    parser_classes = [MultiPartParser, FormParser, JSONParser]
    message = 'Only the OPD desks, nurses and doctors see and record patient documents.'

    def get(self, request):
        records.require(request.user, records.DOCUMENT_ROLES, self.message)
        q = request.query_params
        if q.get('since') and not q.get('uhid'):
            return Response(records.documents_since(records.parse_day(q['since'], 'since')))
        return Response(records.documents_for(q.get('uhid')))

    def post(self, request):
        records.require(request.user, records.DOCUMENT_ROLES, self.message)
        d, created = records.create_document(request.user, request.data, request.FILES.get('file'))
        return Response(records.document_dict(d, records._files_of([d.id]).get(str(d.id))),
                        status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)


class PatientDocumentShownView(APIView):
    """POST: the document was shown to the doctor (the first time is kept)."""
    permission_classes = [IsHospitalStaff]

    def post(self, request, pk):
        records.require(request.user, records.SHOWN_ROLES, 'Only the doctor or their assistant marks a document as seen.')
        return Response(records.mark_shown(request.user, pk))


class PatientContactsView(APIView):
    """GET ?since=YYYY-MM-DD (default 30 days back): the chamber assistant's contact log, newest first; or GET ?refs=a,b:
    every entry about those orders/follow-ups/appointments. POST: log one."""
    permission_classes = [IsHospitalStaff]
    message = 'Only the doctor, their assistant and the OPD admin see and write the patient contact log.'

    def get(self, request):
        records.require(request.user, records.CONTACT_ROLES, self.message)
        q = request.query_params
        rows = records.contacts_for_refs(q['refs']) if 'refs' in q else records.contacts_since(q.get('since'))
        return Response([records.contact_dict(c) for c in rows])

    def post(self, request):
        records.require(request.user, records.CONTACT_ROLES, self.message)
        c, created = records.create_contact(request.user, request.data)
        return Response(records.contact_dict(c), status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)
