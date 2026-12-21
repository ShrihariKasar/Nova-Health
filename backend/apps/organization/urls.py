from django.urls import re_path
from .roster_views import JoiningRequestsView, RosterActionView, RosterCandidatesView, RosterOverviewView
from .clinic_views import ClinicActionView, ClinicServicesView, ClinicView, LoginDepartmentsView
from .housekeeping import HousekeepingView
from .views import AdminOverviewView, ApprovalsInboxView, AuditTrailView, CampusView, HospitalFinanceView, MonthlyReportView, DepartmentsAdminView, LimitsRegisterView, StaffBoardView, StaffListView, StaffDetailView, StaffActionView, AccessRequestsView, AccessRequestWithdrawView, ProfileView, BedsListView, BedStatusView, WardsListView, DepartmentsListView

urlpatterns = [
    re_path(r'^/housekeeping/?$', HousekeepingView.as_view(), name='org-housekeeping'),
    re_path(r'^/roster/?$', RosterOverviewView.as_view(), name='org-roster'),
    re_path(r'^/joining-requests/?$', JoiningRequestsView.as_view(), name='org-joining-requests'),
    re_path(r'^/roster/candidates/?$', RosterCandidatesView.as_view(), name='org-roster-candidates'),
    re_path(r'^/roster/(?P<action>shift|publish|copy|request|decide|credential|end-credential|profile|add-staff|remove-staff|joining|joining-withdraw)/?$', RosterActionView.as_view(), name='org-roster-action'),
    re_path(r'^/profile/?$', ProfileView.as_view(), name='org-profile'),
    re_path(r'^/wards/?$', WardsListView.as_view(), name='org-wards'),
    re_path(r'^/beds/?$', BedsListView.as_view(), name='org-beds'),
    re_path(r'^/beds/(?P<pk>[0-9a-fA-F-]+)/status/?$', BedStatusView.as_view(), name='org-bed-status'),
    re_path(r'^/departments/?$', DepartmentsListView.as_view(), name='org-departments'),
    re_path(r'^/admin-overview/?$', AdminOverviewView.as_view(), name='org-admin-overview'),
    re_path(r'^/approvals/?$', ApprovalsInboxView.as_view(), name='org-approvals'),
    re_path(r'^/finance-summary/?$', HospitalFinanceView.as_view(), name='org-finance-summary'),
    re_path(r'^/monthly-report/?$', MonthlyReportView.as_view(), name='org-monthly-report'),
    re_path(r'^/campus/?$', CampusView.as_view(), name='org-campus'),
    re_path(r'^/audit-trail/?$', AuditTrailView.as_view(), name='org-audit-trail'),
    re_path(r'^/approval-limits/?$', LimitsRegisterView.as_view(), name='org-approval-limits'),
    re_path(r'^/staff-board/?$', StaffBoardView.as_view(), name='org-staff-board'),
    re_path(r'^/clinics/(?P<code>[A-Za-z0-9_]+)/?$', ClinicView.as_view(), name='org-clinic'),
    re_path(r'^/clinics/(?P<code>[A-Za-z0-9_]+)/(?P<action>services|charge|rooms)/?$', ClinicActionView.as_view(), name='org-clinic-action'),
    re_path(r'^/clinic-services/?$', ClinicServicesView.as_view(), name='org-clinic-services'),
    re_path(r'^/clinic-services/(?P<pk>[0-9a-fA-F-]+)/decide/?$', ClinicServicesView.as_view(), name='org-clinic-service-decide'),
    re_path(r'^/login-departments/?$', LoginDepartmentsView.as_view(), name='org-login-departments'),
    re_path(r'^/departments/admin/?$', DepartmentsAdminView.as_view(), name='org-departments-admin'),
    re_path(r'^/staff/?$', StaffListView.as_view(), name='org-staff'),
    re_path(r'^/staff/(?P<pk>[0-9a-fA-F-]+)/?$', StaffDetailView.as_view(), name='org-staff-detail'),
    # doctor-access Phase 5: posting requests (HR raises, the Hospital Admin decides in the approvals inbox)
    re_path(r'^/access-requests/?$', AccessRequestsView.as_view(), name='org-access-requests'),
    re_path(r'^/access-requests/(?P<pk>[0-9a-fA-F-]+)/withdraw/?$', AccessRequestWithdrawView.as_view(), name='org-access-request-withdraw'),
    re_path(r'^/staff/(?P<pk>[0-9a-fA-F-]+)/(?P<action>deactivate|reactivate|reset-password|assign|set-job|end-assignment|link-doctor|end-doctor-link)/?$', StaffActionView.as_view(), name='org-staff-action'),
]
