from django.urls import re_path

from . import views
from .lab_review import LabReviewActionView, LabReviewListView

PK = r'(?P<pk>[0-9a-fA-F-]+)'


urlpatterns = [
    re_path(r'^lab-review/?$', LabReviewListView.as_view()),
    re_path(rf'^lab-review/{PK}/map/?$', LabReviewActionView.as_view(), {'action': 'map'}),
    re_path(rf'^lab-review/{PK}/request-item/?$', LabReviewActionView.as_view(), {'action': 'request-item'}),
    re_path(r'^beds/?$', views.BedListCreateView.as_view()),
    re_path(rf'^beds/{PK}/?$', views.BedDetailView.as_view()),
    re_path(r'^patients/temporary/?$', views.TemporaryPatientView.as_view()),
    re_path(r'^patients/search/?$', views.PatientSearchView.as_view()),
    re_path(r'^patients/merges/?$', views.MergeView.as_view()),
    re_path(rf'^patients/merges/{PK}/undo/?$', views.MergeUndoView.as_view()),
    re_path(r'^board/?$', views.BoardView.as_view()),
    re_path(r'^visits/?$', views.VisitCreateView.as_view()),
    re_path(rf'^visits/{PK}/?$', views.VisitDetailView.as_view()),
    re_path(rf'^visits/{PK}/triage/?$', views.VisitTriageView.as_view()),
    re_path(rf'^visits/{PK}/bed/?$', views.VisitBedView.as_view()),
    re_path(rf'^visits/{PK}/take/?$', views.VisitTakeView.as_view()),
    re_path(rf'^visits/{PK}/code-blue/?$', views.VisitCodeBlueView.as_view()),
    re_path(rf'^visits/{PK}/identify/?$', views.VisitIdentifyView.as_view()),
    re_path(rf'^code-blue/{PK}/attend/?$', views.CodeBlueAttendView.as_view()),
]

urlpatterns += [
    re_path(r'^doctors/?$', views.EdDoctorsView.as_view()),
    re_path(r'^order-sets/?$', views.OrderSetListCreateView.as_view()),
    re_path(rf'^order-sets/{PK}/?$', views.OrderSetDetailView.as_view()),
    re_path(rf'^visits/{PK}/orders/?$', views.VisitOrdersView.as_view()),
    re_path(rf'^visits/{PK}/notes/?$', views.VisitNotesView.as_view()),
    re_path(rf'^visits/{PK}/vitals/?$', views.VisitVitalsView.as_view()),
    re_path(rf'^orders/{PK}/done/?$', views.OrderDoneView.as_view()),
    re_path(rf'^orders/{PK}/cancel/?$', views.OrderCancelView.as_view()),
    re_path(rf'^orders/{PK}/cosign/?$', views.OrderCosignView.as_view()),
    re_path(r'^cosign-queue/?$', views.CosignQueueView.as_view()),
    re_path(rf'^orders/{PK}/ack-critical/?$', views.OrderCriticalAckView.as_view()),
]
urlpatterns += [re_path(r'^transfers/opd/?$', views.OpdTransferView.as_view())]
urlpatterns += [
    re_path(rf'^visits/{PK}/disposition/?$', views.VisitDispositionView.as_view()),
    re_path(rf'^visits/{PK}/close/?$', views.VisitCloseView.as_view()),
    re_path(rf'^visits/{PK}/observe/?$', views.VisitObserveView.as_view()),
    re_path(rf'^visits/{PK}/summary/?$', views.VisitSummaryView.as_view()),
]
urlpatterns += [
    re_path(rf'^visits/{PK}/bill/?$', views.VisitBillView.as_view()),
    re_path(rf'^visits/{PK}/bill/deposit/?$', views.VisitDepositView.as_view()),
    re_path(rf'^visits/{PK}/bill/settle/?$', views.VisitSettleView.as_view()),
    re_path(rf'^visits/{PK}/bill/waiver/?$', views.VisitWaiverView.as_view()),
    re_path(r'^bills/?$', views.BillsView.as_view()),
    re_path(r'^bills/shift/?$', views.ShiftView.as_view()),
    re_path(rf'^visits/{PK}/mlc/?$', views.VisitMlcView.as_view()),
    re_path(rf'^visits/{PK}/mlc/intimate/?$', views.VisitIntimateView.as_view()),
    re_path(r'^mlc-register/?$', views.MlcRegisterView.as_view()),
]
urlpatterns += [
    re_path(r'^command/?$', views.CommandView.as_view()),
    re_path(r'^reports/kpis/?$', views.KpiView.as_view()),
    re_path(r'^reports/register/?$', views.RegisterView.as_view()),
    re_path(r'^stock/top-up/?$', views.StockTopUpView.as_view()),
]
urlpatterns += [
    re_path(r'^mci/?$', views.MciView.as_view()),
    re_path(r'^mci/end/?$', views.MciEndView.as_view()),
    re_path(r'^mci/register/?$', views.MciRegisterView.as_view()),
    re_path(r'^divert/?$', views.DivertView.as_view()),
    re_path(r'^shift/end/?$', views.ShiftEndView.as_view()),
]
