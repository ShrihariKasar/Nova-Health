from rest_framework import status
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework.permissions import AllowAny, IsAuthenticated
from .serializers import LoginSerializer, UserSerializer

class LoginView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        from django.conf import settings
        if not getattr(settings, 'HMS_MULTI_HOSPITAL', False):
            return self._login(request)
        # Job 3 step 3.3: one login page for every hospital. The hospital code picks the hospital's database; the whole
        # sign-in (password, wrong-password lock, sign-in audit) runs there, and the token carries the signed code.
        from apps.tenancy.db import current_hospital, use_hospital
        from apps.tenancy.models import Hospital, HospitalStatus
        typed_code = str(request.data.get('hospitalCode') or '').strip().upper()
        here = current_hospital()   # already chosen by the X-Hospital header (middleware)
        if here and typed_code and typed_code != here.code:
            return Response({'hospitalCode': ['This hospital code does not match the hospital you opened.']}, status=status.HTTP_400_BAD_REQUEST)
        code = typed_code or (here.code if here else '')
        if not code:
            # the sign-in page asks only email + password: the sign-in directory says which hospital the login belongs
            # to. An unknown login gets the same answer as a wrong password (it never tells whether an email exists).
            from apps.tenancy.directory import Ambiguous, find_hospital
            try:
                found = find_hospital(request.data.get('emailOrUsername'))
            except Ambiguous:
                return Response({'non_field_errors': ['This username is used at more than one hospital. Sign in with your email.']},
                                status=status.HTTP_400_BAD_REQUEST)
            if found is None:
                # no hospital has this login: the same sign-in runs on the owner desk database (it has no logins), so the
                # reply, the wrong-password count and the lock are exactly those of a wrong password
                from apps.tenancy.provision import owner_desk
                with owner_desk():
                    return self._login(request)
            with use_hospital(found):
                return self._login(request, found)
        hospital = here or Hospital.objects.filter(code=code, status=HospitalStatus.ACTIVE).first()
        if hospital is None:
            return Response({'hospitalCode': ['Unknown hospital code.']}, status=status.HTTP_400_BAD_REQUEST)
        if here:
            return self._login(request, hospital)
        with use_hospital(hospital):
            return self._login(request, hospital)

    def _login(self, request, hospital=None):
        # client onboarding Phase 2: a limit on wrong passwords, and every sign-in in the audit trail (onboarding/signin.py)
        from apps.onboarding import signin
        typed = str(request.data.get('emailOrUsername') or '')
        wait = signin.locked_seconds(typed)
        if wait:
            return Response({'error': signin.wait_text(wait), 'lockedSeconds': wait}, status=status.HTTP_429_TOO_MANY_REQUESTS)
        serializer = LoginSerializer(data=request.data, context={'hospital': hospital})
        if serializer.is_valid():
            signin.succeeded(typed, request)
            data = dict(serializer.validated_data)
            if hospital is not None:
                data['hospital'] = {'code': hospital.code, 'name': hospital.name}
            return Response(data, status=status.HTTP_200_OK)
        errors = dict(serializer.errors)
        if any('Invalid' in str(e) for e in errors.get('non_field_errors', [])):   # a wrong ID or password (not a blank form)
            left, wait = signin.failed(typed, request)
            if wait:
                return Response({'error': signin.wait_text(wait), 'lockedSeconds': wait}, status=status.HTTP_429_TOO_MANY_REQUESTS)
            errors['triesLeft'] = left
        return Response(errors, status=status.HTTP_400_BAD_REQUEST)

class MeView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response(UserSerializer(request.user).data, status=status.HTTP_200_OK)


class ChangePasswordView(APIView):
    """The signed-in user changes their own password (also clears "must change password")."""
    permission_classes = [IsAuthenticated]

    def post(self, request):
        from django.contrib.auth.password_validation import validate_password
        from django.core.exceptions import ValidationError as DjangoValidationError
        from django.utils import timezone
        from apps.audit.models import AuditLog
        user = request.user
        current = str(request.data.get('currentPassword') or '')
        new = str(request.data.get('newPassword') or '')
        if not user.check_password(current):
            return Response({'error': 'Your current password is not correct.'}, status=status.HTTP_400_BAD_REQUEST)
        if len(new) < 8:
            return Response({'error': 'The new password must be at least 8 characters long.'}, status=status.HTTP_400_BAD_REQUEST)
        if new == current:
            return Response({'error': 'The new password must be different from the current one.'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            validate_password(new, user)
        except DjangoValidationError as e:
            return Response({'error': ' '.join(e.messages)}, status=status.HTTP_400_BAD_REQUEST)
        user.set_password(new)
        user.must_change_password = False
        user.password_changed_at = timezone.now()
        user.save(update_fields=['password', 'must_change_password', 'password_changed_at'])
        AuditLog.objects.create(action='PASSWORD_CHANGED', entity_name='User', entity_id=str(user.id), performed_by=user,
                                details={'user': user.email or user.username})
        # the change signs this login out everywhere; this tab gets a new token so it stays signed in
        from apps.tenancy.tokens import CLAIM
        from .authentication import issue_access_token
        return Response({'status': 'changed', 'user': UserSerializer(user).data,
                         'accessToken': issue_access_token(user, request.auth.get(CLAIM) if request.auth else None)})


class LogoutView(APIView):
    """POST /auth/logout: ends this login's session on every device (tokens issued before now stop working)."""
    permission_classes = [IsAuthenticated]

    def post(self, request):
        from django.utils import timezone
        from apps.audit.models import AuditLog
        user = request.user
        user.signed_out_at = timezone.now()
        user.save(update_fields=['signed_out_at'])
        AuditLog.objects.create(action='SIGNED_OUT', entity_name='User', entity_id=str(user.id), performed_by=user,
                                details={'user': user.email or user.username})
        return Response(status=status.HTTP_204_NO_CONTENT)
