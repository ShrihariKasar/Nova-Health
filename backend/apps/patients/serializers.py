from rest_framework import serializers
from .models import Patient

class PatientSerializer(serializers.ModelSerializer):
    firstName = serializers.CharField(source='first_name')
    lastName = serializers.CharField(source='last_name')
    dateOfBirth = serializers.CharField(source='date_of_birth')
    bloodGroup = serializers.CharField(source='blood_group', required=False, allow_null=True, allow_blank=True)
    phoneNumber = serializers.CharField(source='phone_number')
    emergencyContactName = serializers.CharField(source='emergency_contact_name', required=False, allow_null=True, allow_blank=True)
    emergencyContactPhone = serializers.CharField(source='emergency_contact_phone', required=False, allow_null=True, allow_blank=True)
    chronicConditions = serializers.ListField(source='chronic_conditions', required=False, default=list)
    allergies = serializers.ListField(required=False, default=list)
    createdAt = serializers.DateTimeField(source='created_at', read_only=True)
    uhid = serializers.CharField(required=False)

    class Meta:
        model = Patient
        fields = [
            'id', 'uhid', 'firstName', 'lastName', 'dateOfBirth',
            'gender', 'bloodGroup', 'phoneNumber', 'email',
            'emergencyContactName', 'emergencyContactPhone', 'address',
            'allergies', 'chronicConditions', 'createdAt'
        ]

    def validate_phoneNumber(self, value):
        """One mobile for a family (18 Dec 2026, family.py): at most FAMILY_MAX active patients per mobile. An edit that
        keeps the patient's own mobile is never refused."""
        from .family import FAMILY_MAX, FULL_MESSAGE, last_ten, patients_on_mobile
        if self.instance is not None and last_ten(value) == last_ten(self.instance.phone_number):
            return value
        if len(patients_on_mobile(value, exclude_id=self.instance.id if self.instance is not None else None)) >= FAMILY_MAX:
            raise serializers.ValidationError(FULL_MESSAGE)
        return value

    def to_internal_value(self, data):
        data = data.copy() if hasattr(data, 'copy') else dict(data)
        if 'gender' in data and isinstance(data['gender'], str):
            g = data['gender'].strip().upper()
            if g in ('MALE', 'FEMALE', 'OTHER'):
                data['gender'] = g
            elif g.startswith('M'):
                data['gender'] = 'MALE'
            elif g.startswith('F'):
                data['gender'] = 'FEMALE'
            else:
                data['gender'] = 'OTHER'
        return super().to_internal_value(data)

    def create(self, validated_data):
        if not validated_data.get('uhid'):
            validated_data['uhid'] = Patient.generate_uhid()
        return super().create(validated_data)
