from django.contrib import admin
from django.db import connection
from django.http import JsonResponse
from django.urls import path, re_path, include


def health(request):
    """Public liveness check for the host (Render): the app is up and the database answers."""
    try:
        with connection.cursor() as c:
            c.execute('SELECT 1')
        return JsonResponse({'status': 'ok', 'database': connection.vendor})
    except Exception:
        return JsonResponse({'status': 'error', 'database': 'unreachable'}, status=503)

urlpatterns = [
    path('admin/', admin.site.urls),
    re_path(r'^api/v1/health/?$', health, name='health'),
    re_path(r'^api/v1/auth', include('apps.accounts.urls')),
    re_path(r'^api/v1/organization', include('apps.organization.urls')),
    re_path(r'^api/v1/patients', include('apps.patients.urls')),
    re_path(r'^api/v1/appointments', include('apps.appointments.urls')),
    re_path(r'^api/v1/clinical', include('apps.clinical.urls')),
    re_path(r'^api/v1/lab/', include('apps.lab.urls')),
    re_path(r'^api/v1/lab', include('apps.lab.urls')),
    re_path(r'^api/v1/ot', include('apps.ot.urls')),
    re_path(r'^api/v1/ipd', include('apps.ipd.urls')),
    re_path(r'^api/v1/billing', include('apps.billing.urls')),
    re_path(r'^api/v1/accounts/?', include('apps.accounting.urls')),
    re_path(r'^api/v1/integration/?', include('apps.accounting.integration_urls')),
    re_path(r'^api/v1/pharmacy/?', include('apps.pharmacy.urls')),
    re_path(r'^api/v1/opd/', include('apps.opd.urls')),
    re_path(r'^api/v1/inventory/', include('apps.inventory.urls')),
    re_path(r'^api/v1/radiology/', include('apps.radiology.urls')),
    re_path(r'^api/v1/files/', include('apps.documents.urls')),
    re_path(r'^api/v1/hr/', include('apps.hr.urls')),
    re_path(r'^api/v1/emergency/', include('apps.emergency.urls')),
    re_path(r'^api/v1/onboarding/', include('apps.onboarding.urls')),
    re_path(r'^api/pharmacy/?', include('apps.pharmacy.urls')),
]
