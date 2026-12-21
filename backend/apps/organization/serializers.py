from rest_framework import serializers
from .models import HospitalProfile, Department, Room, Bed, Ward

class HospitalProfileSerializer(serializers.ModelSerializer):
    emergencyPhone = serializers.CharField(source='emergency_phone', required=False, allow_blank=True, default='')
    postalCode = serializers.CharField(source='postal_code', required=False, allow_blank=True, default='')
    taxId = serializers.CharField(source='tax_id', required=False, allow_blank=True, default='')
    logoUrl = serializers.CharField(source='logo_url', required=False, allow_null=True, allow_blank=True)

    class Meta:
        model = HospitalProfile
        fields = [
            'id', 'name', 'tagline', 'email', 'phone', 'emergencyPhone',
            'address', 'city', 'state', 'postalCode', 'country',
            'taxId', 'accreditation', 'currency', 'timezone', 'logoUrl'
        ]

class DepartmentSerializer(serializers.ModelSerializer):
    departmentType = serializers.CharField(source='department_type')
    headOfDepartment = serializers.CharField(source='head_of_department', allow_null=True, required=False)
    roomNumber = serializers.CharField(source='room_number', allow_null=True, required=False)
    floorNumber = serializers.IntegerField(source='floor_number')
    isActive = serializers.BooleanField(source='is_active')

    class Meta:
        model = Department
        fields = ['id', 'code', 'name', 'departmentType', 'headOfDepartment', 'roomNumber', 'floorNumber', 'isActive']

class BedSerializer(serializers.ModelSerializer):
    bedNumber = serializers.CharField(source='bed_number')
    bedType = serializers.CharField(source='bed_type', required=False, default='STANDARD')
    dailyTariff = serializers.DecimalField(source='daily_tariff', max_digits=10, decimal_places=2, required=False, default=150.00)
    tariffCode = serializers.CharField(source='tariff_code', required=False, allow_blank=True, default='')
    currentPatientUhid = serializers.CharField(source='current_patient_uhid', allow_null=True, required=False)
    currentPatientName = serializers.CharField(source='current_patient_name', allow_null=True, required=False)
    wardId = serializers.UUIDField(source='ward_id', required=False, allow_null=True)
    roomId = serializers.UUIDField(source='room_id', required=False, allow_null=True)
    wardName = serializers.SerializerMethodField()
    wardCode = serializers.SerializerMethodField()
    wardType = serializers.SerializerMethodField()
    roomNumber = serializers.SerializerMethodField()
    hasMultiparaMonitor = serializers.BooleanField(source='has_multipara_monitor', required=False)
    hasVentilator = serializers.BooleanField(source='has_ventilator', required=False)
    hasPipedO2 = serializers.BooleanField(source='has_piped_o2', required=False)
    hasSuction = serializers.BooleanField(source='has_suction', required=False)
    hasAirMattress = serializers.BooleanField(source='has_air_mattress', required=False)
    hasElectricFowler = serializers.BooleanField(source='has_electric_fowler', required=False)
    oxygenFlowRate = serializers.DecimalField(source='oxygen_flow_rate', max_digits=5, decimal_places=2, required=False)

    class Meta:
        model = Bed
        fields = [
            'id', 'bedNumber', 'bedType', 'status', 'dailyTariff', 'tariffCode',
            'wardId', 'roomId', 'wardName', 'wardCode', 'wardType', 'roomNumber',
            'hasMultiparaMonitor', 'hasVentilator', 'hasPipedO2', 'hasSuction',
            'hasAirMattress', 'hasElectricFowler', 'oxygenFlowRate',
            'currentPatientUhid', 'currentPatientName', 'notes'
        ]

    def to_representation(self, instance):
        # the rate shown is Billing's price for the bed (Tariff master, by bed type); null = Billing has not priced it yet
        # (the screen says "no price yet"). Billing Admin sets every rate; writing dailyTariff is unchanged.
        data = super().to_representation(instance)
        from apps.billing.services import IPDRunningLedgerService
        cache = self.__dict__.setdefault('_rate_cache', {})
        key = (instance.bed_type, instance.tariff_code)
        if key not in cache:
            tariff = IPDRunningLedgerService.bed_tariff(instance)
            cache[key] = str(tariff.base_price) if tariff else None
        data['dailyTariff'] = cache[key]
        return data

    def get_wardName(self, obj):
        if obj.ward:
            return obj.ward.name
        if obj.room and obj.room.ward:
            return obj.room.ward.name
        return None

    def get_wardCode(self, obj):
        if obj.ward:
            return obj.ward.code
        if obj.room and obj.room.ward:
            return obj.room.ward.code
        return None

    def get_wardType(self, obj):
        if obj.ward:
            return obj.ward.ward_type
        if obj.room and obj.room.ward:
            return obj.room.ward.ward_type
        return None

    def get_roomNumber(self, obj):
        return obj.room.room_number if obj.room else None


class WardSerializer(serializers.ModelSerializer):
    wardType = serializers.CharField(source='ward_type')
    plannedBeds = serializers.IntegerField(source='planned_beds')
    genderAllocation = serializers.CharField(source='gender_allocation')
    nurseInCharge = serializers.CharField(source='nurse_in_charge')
    nurseRatio = serializers.CharField(source='nurse_ratio')
    acuityLevel = serializers.CharField(source='acuity_level')
    floorCode = serializers.CharField(source='floor.code', read_only=True)
    floorLevel = serializers.IntegerField(source='floor.level', read_only=True)
    buildingCode = serializers.CharField(source='floor.building.code', read_only=True)
    buildingName = serializers.CharField(source='floor.building.name', read_only=True)
    totalBeds = serializers.SerializerMethodField()
    availableBeds = serializers.SerializerMethodField()
    occupiedBeds = serializers.SerializerMethodField()
    reservedBeds = serializers.SerializerMethodField()
    dirtyCleaningBeds = serializers.SerializerMethodField()
    maintenanceBeds = serializers.SerializerMethodField()

    class Meta:
        model = Ward
        fields = [
            'id', 'code', 'name', 'wardType', 'plannedBeds',
            'genderAllocation', 'nurseInCharge', 'nurseRatio', 'acuityLevel',
            'floor', 'floorCode', 'floorLevel', 'buildingCode', 'buildingName',
            'totalBeds', 'availableBeds', 'occupiedBeds', 'reservedBeds',
            'dirtyCleaningBeds', 'maintenanceBeds', 'is_active'
        ]

    def _counts(self, obj):
        """{status: n} for the ward's beds (on the ward or in its rooms). A list view passes 'bed_counts' for every ward
        from one query; otherwise one query per ward (was six)."""
        pre = self.context.get('bed_counts')
        if pre is not None:
            return pre.get(obj.id, {})
        if not hasattr(obj, '_bed_counts'):
            from django.db.models import Count, Q
            obj._bed_counts = {r['status']: r['n'] for r in Bed.objects.filter(Q(ward=obj) | Q(room__ward=obj)).values('status').annotate(n=Count('id'))}
        return obj._bed_counts

    @staticmethod
    def counts_for_all_wards():
        """{ward_id: {status: n}} for every bed, in one query (a bed counts for its ward and for its room's ward)."""
        out = {}
        for ward_id, room_ward_id, st in Bed.objects.values_list('ward_id', 'room__ward_id', 'status'):
            for wid in {ward_id, room_ward_id} - {None}:
                out.setdefault(wid, {})
                out[wid][st] = out[wid].get(st, 0) + 1
        return out

    def get_totalBeds(self, obj):
        return sum(self._counts(obj).values())

    def get_availableBeds(self, obj):
        return self._counts(obj).get('AVAILABLE', 0)

    def get_occupiedBeds(self, obj):
        return self._counts(obj).get('OCCUPIED', 0)

    def get_reservedBeds(self, obj):
        return self._counts(obj).get('RESERVED', 0)

    def get_dirtyCleaningBeds(self, obj):
        return self._counts(obj).get('DIRTY_CLEANING', 0)

    def get_maintenanceBeds(self, obj):
        return self._counts(obj).get('MAINTENANCE', 0)

