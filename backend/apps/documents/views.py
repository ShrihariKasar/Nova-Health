from django.http import FileResponse
from apps.accounts.permissions import IsHospitalStaff
from rest_framework import status
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from . import services
from .models import StoredFile
from core.http_files import content_disposition


def _run(fn):
    try:
        return fn()
    except PermissionError as e:
        raise PermissionDenied(str(e))
    except (LookupError, StoredFile.DoesNotExist) as e:
        raise NotFound(str(e) or 'Not found.')
    except ValueError as e:
        raise ValidationError({'detail': str(e)})


class FilesView(APIView):
    """GET ?owner_type=&owner_id= lists a record's files; POST (multipart: owner_type, owner_id, kind, note, file) uploads."""
    permission_classes = [IsHospitalStaff]   # staff only: a patient login is refused at the door
    parser_classes = [MultiPartParser, FormParser]

    def get(self, request):
        q = request.query_params
        return Response(_run(lambda: services.list_files(request.user, q.get('owner_type', ''), q.get('owner_id', ''))))

    def post(self, request):
        d = request.data
        upload = request.FILES.get('file')
        if not upload:
            raise ValidationError({'detail': 'Choose a file to upload.'})
        f = _run(lambda: services.upload(request.user, d.get('owner_type', ''), d.get('owner_id', ''), upload,
                                         kind=d.get('kind', ''), note=d.get('note', ''), replaces=d.get('replaces') or None))
        return Response(services.as_dict(f), status=status.HTTP_201_CREATED)


class FileWithdrawView(APIView):
    permission_classes = [IsHospitalStaff]   # staff only: a patient login is refused at the door

    def post(self, request, pk):
        return Response(services.as_dict(_run(lambda: services.withdraw(request.user, pk, request.data.get('reason', '')))))


class FileContentView(APIView):
    """The file itself, private: only after the owner's read check (no public URL exists)."""
    permission_classes = [IsHospitalStaff]   # staff only: a patient login is refused at the door

    def get(self, request, pk):
        f = _run(lambda: services.open_for(request.user, pk))
        resp = FileResponse(f.file.open('rb'), content_type=f.content_type)
        resp['Content-Disposition'] = content_disposition(f.original_name, inline=True)
        resp['Cache-Control'] = 'private, no-store'
        resp['X-Content-Type-Options'] = 'nosniff'
        return resp
