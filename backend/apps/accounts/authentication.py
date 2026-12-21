"""Security item 1, task 3: a login token stops working once its user signs out or their password changes.

Each login keeps the time it last signed out (`signed_out_at`, set by sign-out and by an admin password reset) and the
time its password last changed. A token issued before the later of the two is refused, on every device.

A token's standard issue time ("iat") is in whole seconds, so a sign-in and a sign-out in the same second could not be
told apart. Tokens therefore also carry ISSUED, the exact issue time; a token without it (issued before this change) is
compared by whole seconds and refused when issued in the same second as the cut-off or earlier.
"""
import time

from rest_framework.exceptions import AuthenticationFailed
from rest_framework_simplejwt.authentication import JWTAuthentication
from rest_framework_simplejwt.tokens import RefreshToken

from apps.tenancy.tokens import CLAIM

ISSUED = 'issued'   # exact issue time (seconds since 1970, with fractions)


def issue_access_token(user, hospital_code=None):
    """A new access token with the claims the sign-in has always added (and the hospital code when there is one)."""
    return str(issue_tokens(user, hospital_code).access_token)


def issue_tokens(user, hospital_code=None):
    refresh = RefreshToken.for_user(user)
    refresh['username'] = user.username
    refresh['email'] = user.email
    refresh['role'] = user.role
    refresh[ISSUED] = time.time()
    if hospital_code:
        refresh[CLAIM] = hospital_code
    return refresh


class SessionAwareJWTAuthentication(JWTAuthentication):
    def get_user(self, validated_token):
        user = super().get_user(validated_token)
        cutoffs = [t for t in (user.signed_out_at, user.password_changed_at) if t is not None]
        if cutoffs and issued_before(validated_token, max(cutoffs).timestamp()):
            raise AuthenticationFailed({'detail': 'You were signed out. Please sign in again.', 'code': 'signed_out'})
        return user


def issued_before(token, cutoff):
    """True when the token was issued before the cut-off (seconds since 1970)."""
    issued = token.get(ISSUED)
    if isinstance(issued, (int, float)):
        return issued < cutoff
    return token.get('iat', 0) <= int(cutoff)
