from django.urls import re_path
from .views import (
    BoardView, ConsentReviewView, IntraOpView, OtReportView, OtStoreView, PreOpView, ProcedureDetailView, ProceduresView, StaffView, SurgeryActionView, SurgeryDetailView, SurgeryListCreateView,
    SurgeryNotesView, SurgeryStatusView, TheatreDetailView, TheatreReleaseView, TheatresView,
)

urlpatterns = [
    re_path(r'^/surgeries/?$', SurgeryListCreateView.as_view(), name='surgery-list-create'),
    re_path(r'^/surgeries/(?P<pk>[0-9a-fA-F-]+)/?$', SurgeryDetailView.as_view(), name='surgery-detail'),
    re_path(r'^/surgeries/(?P<pk>[0-9a-fA-F-]+)/status/?$', SurgeryStatusView.as_view(), name='surgery-status'),
    re_path(r'^/surgeries/(?P<pk>[0-9a-fA-F-]+)/notes/?$', SurgeryNotesView.as_view(), name='surgery-notes'),
    # Phase 2 workflow
    re_path(r'^/surgeries/(?P<pk>[0-9a-fA-F-]+)/(?P<action>schedule|reschedule|cancel|receive|abandon|start|recovery|handover|close|accept|billing)/?$', SurgeryActionView.as_view(), name='surgery-action'),
    # Phase 3 pre-op checklist and consent review
    re_path(r'^/surgeries/(?P<pk>[0-9a-fA-F-]+)/preop/?$', PreOpView.as_view(), name='surgery-preop'),
    re_path(r'^/surgeries/(?P<pk>[0-9a-fA-F-]+)/preop/(?P<item>[A-Za-z_]+)/?$', PreOpView.as_view(), name='surgery-preop-item'),
    re_path(r'^/consent-reviews/?$', ConsentReviewView.as_view(), name='ot-consent-reviews'),
    re_path(r'^/consent-reviews/(?P<pk>[0-9a-fA-F-]+)/?$', ConsentReviewView.as_view(), name='ot-consent-review'),
    # Phase 4 in theatre
    re_path(r'^/surgeries/(?P<pk>[0-9a-fA-F-]+)/intraop/?$', IntraOpView.as_view(), name='surgery-intraop'),
    re_path(r'^/surgeries/(?P<pk>[0-9a-fA-F-]+)/intraop/(?P<kind>[A-Za-z_]+)/?$', IntraOpView.as_view(), name='surgery-intraop-entry'),
    re_path(r'^/intraop/(?P<pk>[0-9a-fA-F-]+)/void/?$', IntraOpView.as_view(), name='intraop-void'),
    re_path(r'^/store/?$', OtStoreView.as_view(), name='ot-store'),
    re_path(r'^/reports/(?P<report>command|register)/?$', OtReportView.as_view(), name='ot-report'),
    re_path(r'^/board/?$', BoardView.as_view(), name='ot-board'),
    re_path(r'^/staff/?$', StaffView.as_view(), name='ot-staff'),
    re_path(r'^/theatres/(?P<pk>[0-9a-fA-F-]+)/releases/?$', TheatreReleaseView.as_view(), name='ot-theatre-release'),
    re_path(r'^/releases/(?P<pk>[0-9a-fA-F-]+)/?$', TheatreReleaseView.as_view(), name='ot-release'),
    # Phase 1 masters
    re_path(r'^/theatres/?$', TheatresView.as_view(), name='ot-theatres'),
    re_path(r'^/theatres/(?P<pk>[0-9a-fA-F-]+)/?$', TheatreDetailView.as_view(), name='ot-theatre'),
    re_path(r'^/procedures/?$', ProceduresView.as_view(), name='ot-procedures'),
    re_path(r'^/procedures/(?P<pk>[0-9a-fA-F-]+)/?$', ProcedureDetailView.as_view(), name='ot-procedure'),
]
