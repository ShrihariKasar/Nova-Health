from rest_framework import serializers
from django.contrib.auth import authenticate
from django.db.models import Q
from .models import User, DoctorProfile, RoleType

class DoctorProfileSerializer(serializers.ModelSerializer):
    licenseNumber = serializers.CharField(source='license_number')
    consultationFee = serializers.DecimalField(source='consultation_fee', max_digits=10, decimal_places=2)

    class Meta:
        model = DoctorProfile
        fields = ['id', 'licenseNumber', 'department', 'qualification', 'consultationFee']

class UserSerializer(serializers.ModelSerializer):
    firstName = serializers.CharField(source='first_name')
    lastName = serializers.CharField(source='last_name')
    phoneNumber = serializers.CharField(source='phone_number', required=False, allow_null=True)
    doctorProfile = DoctorProfileSerializer(source='doctor_profile', read_only=True)
    # F16: the departments the server has assigned this user to (a DEPARTMENT_ADMIN is an admin only there)
    assignedDepartments = serializers.SerializerMethodField()
    # department workspaces opened by a rule rather than a posting (the screen guards follow the server's API rules)
    workspaceAccess = serializers.SerializerMethodField()
    departmentCode = serializers.SerializerMethodField()
    # central inventory phase 4: the Inventory profiles this person holds (the workspace opens for them)
    inventoryProfiles = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ['id', 'username', 'email', 'firstName', 'lastName', 'role', 'phoneNumber', 'doctorProfile',
                  'assignedDepartments', 'workspaceAccess', 'departmentCode', 'departmentName', 'homeRoute', 'workspaces',
                  'mustChangePassword', 'inventoryProfiles', 'otRole']

    mustChangePassword = serializers.BooleanField(source='must_change_password', read_only=True)

    # doctor-access Phase 3: the role this person acts as in the OT (a Doctor posted there as Operating surgeon -> SURGEON)
    otRole = serializers.SerializerMethodField()

    def get_otRole(self, obj):
        from apps.organization.jobs import acts_as
        return acts_as(obj, 'SURGERY')

    def get_inventoryProfiles(self, obj):
        from apps.inventory.models import InventoryProfileAssignment
        return sorted(set(InventoryProfileAssignment.objects.filter(user=obj, is_active=True).values_list('profile', flat=True)))

    # where this person lands and which department workspaces they hold, from role + assignments (organization/home.py)
    departmentName = serializers.SerializerMethodField()
    homeRoute = serializers.SerializerMethodField()
    workspaces = serializers.SerializerMethodField()

    def _assignments(self, obj):
        if not hasattr(obj, '_cached_assignments'):
            from apps.organization.models import StaffDepartmentAssignment
            from apps.organization.jobs import VISITING_CONSULTANT
            # doctor-access Phase 3: a Visiting consultant's IPD posting opens no ward workspace (own patients only)
            obj._cached_assignments = list(StaffDepartmentAssignment.objects.filter(user=obj, is_active=True, department__is_active=True)
                                           .exclude(department__code='IPD_WARD', job=VISITING_CONSULTANT)
                                           .order_by('assigned_at').values_list('department__code', 'department__name'))
        return obj._cached_assignments

    def get_workspaceAccess(self, obj):
        from apps.organization.clinics import surgical_doctor_ids
        return ['SURGERY'] if obj.id in surgical_doctor_ids() else []   # surgical-department surgeons operate in OT

    def get_assignedDepartments(self, obj):
        return [code for code, _ in self._assignments(obj)]

    def get_workspaces(self, obj):
        from apps.organization.home import workspaces
        return workspaces(obj, self._assignments(obj))

    def get_homeRoute(self, obj):
        from apps.organization.home import home_route
        return home_route(obj, self._assignments(obj))

    def get_departmentCode(self, obj):
        spaces = self.get_workspaces(obj)
        return spaces[0]['code'] if spaces else None

    def get_departmentName(self, obj):
        spaces = self.get_workspaces(obj)
        return spaces[0]['name'] if spaces else None

class LoginSerializer(serializers.Serializer):
    emailOrUsername = serializers.CharField(required=True)
    password = serializers.CharField(required=True, write_only=True)

    def validate(self, attrs):
        login_val = attrs.get('emailOrUsername')
        password = attrs.get('password')

        user = User.objects.filter(Q(email__iexact=login_val) | Q(username__iexact=login_val)).first()
        if not user:
            User().set_password(password)   # the same hashing time as a real login, so timing does not tell
            raise serializers.ValidationError('Invalid email/username or password.')
        if not user.check_password(password):
            raise serializers.ValidationError('Invalid email/username or password.')

        if not user.is_active:
            raise serializers.ValidationError('User account is disabled.')

        from django.contrib.auth.models import update_last_login
        update_last_login(None, user)  # "last sign-in" on Staff & logins
        from .authentication import issue_tokens
        hospital = self.context.get('hospital')   # Job 3: the signed hospital code; every later request runs on it only
        refresh = issue_tokens(user, hospital.code if hospital is not None else None)

        return {
            'accessToken': str(refresh.access_token),
            'refreshToken': str(refresh),
            'user': UserSerializer(user).data
        }
