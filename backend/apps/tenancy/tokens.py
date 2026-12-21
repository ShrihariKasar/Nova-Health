"""The hospital inside a login token (Job 3 step 3.3).

The login adds a signed `hospital` claim (the hospital code) to the token. Every later request runs on the hospital in
its token; the claim cannot be changed in the browser because the token is signed by the server.
"""
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.tokens import AccessToken

CLAIM = 'hospital'
NO_TOKEN = object()   # the request carries no (valid) bearer token


def token_hospital_code(request):
    """The hospital code in the request's bearer token: a code, None (a valid token with no hospital claim), or NO_TOKEN
    (no token, or one that is not valid: the view's own authentication refuses it as before)."""
    header = request.headers.get('Authorization') or ''
    parts = header.split()
    if len(parts) != 2 or parts[0] != 'Bearer':
        return NO_TOKEN
    try:
        token = AccessToken(parts[1])   # checks the signature and expiry; no database needed
    except TokenError:
        return NO_TOKEN
    code = token.get(CLAIM)
    return str(code).upper() if code else None
