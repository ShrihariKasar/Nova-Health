from django.urls import path

from . import views

urlpatterns = [
    path('admin/state/', views.StateView.as_view(), name='radiology-state'),
    path('admin/studies/', views.StudiesView.as_view(), name='radiology-studies'),
    path('admin/studies/<uuid:pk>/', views.StudyDetailView.as_view(), name='radiology-study'),
    path('admin/machines/', views.MachinesView.as_view(), name='radiology-machines'),
    path('admin/machines/<uuid:pk>/', views.MachineDetailView.as_view(), name='radiology-machine'),
    path('admin/settings/', views.SettingsView.as_view(), name='radiology-settings'),
    path('admin/history/', views.HistoryView.as_view(), name='radiology-history'),
    # phase 2
    path('catalogue/', views.CatalogueView.as_view(), name='radiology-catalogue'),
    path('visits/<uuid:visit_id>/orders/', views.VisitOrdersView.as_view(), name='radiology-visit-orders'),
    path('orders/', views.OrdersView.as_view(), name='radiology-orders'),
    path('orders/<uuid:pk>/', views.OrderDetailView.as_view(), name='radiology-order'),
    path('orders/<uuid:pk>/safety/', views.SafetyView.as_view(), name='radiology-safety'),
    path('orders/<uuid:pk>/scan/', views.ScanView.as_view(), name='radiology-scan'),
    path('orders/<uuid:pk>/report/', views.ReportView.as_view(), name='radiology-report'),
    path('orders/<uuid:pk>/handover/', views.HandoverView.as_view(), name='radiology-handover'),
    path('orders/<uuid:pk>/images/', views.OrderImagesView.as_view(), name='radiology-images'),
    path('orders/<uuid:pk>/<str:action>/', views.OrderActionView.as_view(), name='radiology-order-action'),
    path('schedule/', views.ScheduleView.as_view(), name='radiology-schedule'),
    # phase 3
    path('admin/protocol/', views.ProtocolView.as_view(), name='radiology-protocol'),
    path('pndt/register/', views.PndtRegisterView.as_view(), name='radiology-pndt-register'),
    path('dosimetry/', views.DosimetryView.as_view(), name='radiology-dosimetry'),
    path('incidents/', views.IncidentsView.as_view(), name='radiology-incidents'),
    path('incidents/<uuid:pk>/close/', views.IncidentCloseView.as_view(), name='radiology-incident-close'),
    # phase 4
    path('technologist/', views.TechnologistView.as_view(), name='radiology-technologist'),
    path('machines/<uuid:pk>/downtime/', views.DowntimeView.as_view(), name='radiology-downtime'),
    path('downtime/', views.DowntimeLogView.as_view(), name='radiology-downtime-log'),
    # phase 5
    path('reporting/', views.ReportingWorklistView.as_view(), name='radiology-reporting'),
    path('templates/', views.TemplatesView.as_view(), name='radiology-templates'),
    path('templates/<uuid:pk>/', views.TemplateDetailView.as_view(), name='radiology-template'),
    path('critical/', views.CriticalListView.as_view(), name='radiology-critical'),
    path('critical/<uuid:pk>/', views.CriticalActionView.as_view(), name='radiology-critical-action'),
    # phase 6
    path('verify/<str:code>/', views.VerifyView.as_view(), name='radiology-verify'),
    path('portal/accounts/', views.PortalAccountsView.as_view(), name='radiology-portal-accounts'),
    path('portal/link/', views.PortalLinkView.as_view(), name='radiology-portal-link'),
    path('my-reports/', views.MyReportsView.as_view(), name='radiology-my-reports'),
    path('my-reports/<uuid:pk>/pdf/', views.MyReportPdfView.as_view(), name='radiology-my-report-pdf'),
    path('reconciliation/', views.ReconciliationView.as_view(), name='radiology-reconciliation'),
    # phase 7
    path('operations/', views.OperationsView.as_view(), name='radiology-operations'),
    path('store/', views.StoreView.as_view(), name='radiology-store'),
    path('pacs/status/', views.PacsStatusView.as_view(), name='radiology-pacs-status'),
]
