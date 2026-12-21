from django.urls import path

from .views import FileContentView, FilesView, FileWithdrawView

urlpatterns = [
    path('', FilesView.as_view(), name='files'),
    path('<uuid:pk>/withdraw/', FileWithdrawView.as_view(), name='file-withdraw'),
    path('<uuid:pk>/content/', FileContentView.as_view(), name='file-content'),
]
