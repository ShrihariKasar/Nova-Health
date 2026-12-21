from django.urls import re_path

from . import views

urlpatterns = [
    re_path(r'^instance/?$', views.InstanceView.as_view()),
    re_path(r'^logo/?$', views.LogoView.as_view()),
    re_path(r'^options/?$', views.OptionsView.as_view()),
    re_path(r'^hospital/?$', views.HospitalView.as_view()),
    re_path(r'^register/?$', views.RegisterView.as_view()),
    re_path(r'^access-request/?$', views.AccessRequestView.as_view()),
    re_path(r'^requests/?$', views.RequestsView.as_view()),
    re_path(r'^requests/(?P<pk>[^/]+)/(?P<decision>approve|decline)/?$', views.RequestDecideView.as_view()),
    re_path(r'^modules/?$', views.ModulesView.as_view()),
    re_path(r'^golive/?$', views.GoLiveView.as_view()),
    re_path(r'^shifts/?$', views.ShiftsView.as_view()),
    re_path(r'^duty/?$', views.DutyView.as_view()),
    re_path(r'^import/?$', views.ImportView.as_view()),
    re_path(r'^import/(?P<kind>[a-z_]+)/?$', views.ImportView.as_view()),
    re_path(r'^import/(?P<kind>[a-z_]+)/(?P<template>template)/?$', views.ImportView.as_view()),
    re_path(r'^shifts/(?P<decide>decide)/?$', views.ShiftsView.as_view()),
    re_path(r'^setup/?$', views.SetupView.as_view()),
    re_path(r'^setup/(?P<section>[a-z]+)/?$', views.SetupView.as_view()),
]
