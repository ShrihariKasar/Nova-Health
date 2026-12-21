from django.db import migrations

DEPARTMENTS = [
    ('OPD', 'Outpatient Department', 'CLINICAL'),
    ('LAB', 'Diagnostic Laboratory', 'DIAGNOSTIC'),
    ('PHARMACY', 'Pharmacy', 'SUPPORT'),
]


def add(apps, schema_editor):
    Department = apps.get_model('organization', 'Department')
    for code, name, kind in DEPARTMENTS:
        Department.objects.get_or_create(code=code, defaults={'name': name, 'department_type': kind})


class Migration(migrations.Migration):
    dependencies = [('organization', '0002_staffdepartmentassignment')]
    # Department records only; no staff is assigned (assignments are an explicit Hospital Admin action)
    operations = [migrations.RunPython(add, migrations.RunPython.noop)]
