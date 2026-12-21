from django.urls import path

from . import views, workspace_api as ws

urlpatterns = [
    path('locations', views.LocationsView.as_view()),
    path('settings', views.SettingsView.as_view()),
    path('profiles', views.ProfilesView.as_view()),
    path('profiles/<uuid:pk>/end', views.ProfileEndView.as_view()),
    path('profiles/candidates', views.ProfileCandidatesView.as_view()),
    # phase 2a
    path('stock', views.StockView.as_view()),
    path('requisitions', views.RequisitionsView.as_view()),
    path('requisitions/<uuid:pk>/<str:act>', views.RequisitionActionView.as_view()),
    path('transfers', views.TransfersView.as_view()),
    path('transfers/<uuid:pk>/receive', views.TransferReceiveView.as_view()),
    path('transfer-lines/<uuid:pk>/resolve', views.TransferLineResolveView.as_view()),
    path('reorder-rules', views.ReorderRulesView.as_view()),
    # phase 2b
    path('budgets', views.BudgetsView.as_view()),
    path('exception-purchases', views.ExceptionPurchasesView.as_view()),
    path('exception-purchases/<uuid:pk>/<str:act>', views.ExceptionPurchaseDecisionView.as_view()),
    # phase 3
    path('suppliers/unmatched', views.UnmatchedSuppliersView.as_view()),
    path('suppliers/resolve-lab', views.ResolveLabSupplierView.as_view()),
    path('suppliers/<uuid:pk>/vendor', views.SupplierVendorView.as_view()),
    # phase 4: the Inventory workspace
    path('kpis', ws.KpisView.as_view()),
    path('items', ws.ItemsView.as_view()),
    path('items/<uuid:pk>/<str:action>', ws.ItemActionView.as_view()),
    path('batches', ws.BatchesView.as_view()),
    path('movements', ws.MovementsView.as_view()),
    path('opening-counts', ws.OpeningCountsAllView.as_view()),
    path('purchase-requests', ws.PurchaseRequestsView.as_view()),
    path('purchase-requests/<uuid:pk>/action', ws.PurchaseRequestActionView.as_view()),
    path('purchase-orders', ws.PurchaseOrdersView.as_view()),
    path('purchase-requests/<uuid:pk>/issue-po', ws.PurchaseRequestIssueView.as_view()),  # the Procurement Officer orders
    path('purchase-orders/<uuid:pk>/deliveries', ws.PurchaseOrderDeliveryView.as_view()),  # the storekeeper records a delivery
    path('purchase-orders/<uuid:pk>/<str:act>', ws.PurchaseOrderChangeView.as_view()),  # reschedule / cancel
    path('suppliers/performance', ws.SupplierPerformanceView.as_view()),
    path('goods-receipts', ws.GoodsReceiptsView.as_view()),
    path('goods-receipts/<uuid:pk>/post', ws.GoodsReceiptPostView.as_view()),
    path('reports', ws.ReportsView.as_view()),
    path('use', ws.RecordUseView.as_view()),  # phase 4b
    path('counts', ws.CountsView.as_view()),  # counts at any location (L3.3)
    path('counts/<uuid:pk>/decide', ws.CountDecisionView.as_view()),
    path('team', ws.InventoryTeamView.as_view()),  # the Inventory Department Admin's team view
    path('audit', ws.InventoryAuditView.as_view()),
    path('stock-control', ws.StockControlView.as_view()),  # the Stock Controller's count plan and stock health
    path('accounts-link', ws.AccountsLinkView.as_view()),  # phase 5: Accounts configuration (switches read-only)
    path('accounts-link/mappings', ws.AccountsLinkMappingView.as_view()),
    path('accounts-link/cost-centres', ws.AccountsLinkCostCentreView.as_view()),
    path('accounts-link/approve', ws.AccountsLinkApproveView.as_view()),
    path('accounts-link/reconciliation', ws.AccountsLinkReconciliationView.as_view()),
]
