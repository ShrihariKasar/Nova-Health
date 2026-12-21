from django.urls import re_path
from .views import PatientListCreateView, PatientDetailView, PatientsOnMobileView

urlpatterns = [
    re_path(r'^/?$', PatientListCreateView.as_view(), name='patient-list-create'),
    # before the detail route, so "mobile" is never read as a patient id (family mobile, 18 Dec 2026)
    re_path(r'^/mobile/?$', PatientsOnMobileView.as_view(), name='patients-on-mobile'),
    re_path(r'^/(?P<pk>[^/]+)/?$', PatientDetailView.as_view(), name='patient-detail'),
]
