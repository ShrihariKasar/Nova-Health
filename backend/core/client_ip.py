"""The caller's address (remaining work Task 2, 11 Dec 2026).

A browser can send any X-Forwarded-For it likes, so the header is believed only when settings.HMS_TRUSTED_PROXIES
says how many proxies of ours stand in front of the server (0 = none, the default). With N proxies the client is the
N-th address from the right of the header, the one our nearest proxy saw. Never an address from the request body."""
from django.conf import settings


def client_ip(request) -> str:
    if request is None:
        return ''
    remote = (request.META.get('REMOTE_ADDR') or '').strip()
    proxies = int(getattr(settings, 'HMS_TRUSTED_PROXIES', 0) or 0)
    if proxies <= 0:
        return remote
    hops = [h.strip() for h in (request.META.get('HTTP_X_FORWARDED_FOR') or '').split(',') if h.strip()]
    if len(hops) < proxies:   # fewer hops than our proxies: the leftmost one was written by the client (security review)
        return remote
    return hops[-proxies]
