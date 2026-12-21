import uuid

from django.db import models


class HospitalStatus(models.TextChoices):
    ACTIVE = 'ACTIVE', 'Active'
    SUSPENDED = 'SUSPENDED', 'Suspended'


class Hospital(models.Model):
    """One hospital on this backend (Job 3). Lives only in the registry database; it holds no patient data, only where
    the hospital's own database is. Every other table lives in the hospital's database."""
    code = models.CharField(max_length=30, unique=True)            # what staff type on the login page, e.g. HARSH-01
    name = models.CharField(max_length=200)
    # the hospital's database: locally a SQLite file name under HMS_HOSPITALS_DIR; in production a database/schema name
    db_name = models.CharField(max_length=200, unique=True)
    status = models.CharField(max_length=12, choices=HospitalStatus.choices, default=HospitalStatus.ACTIVE)
    # the demo hospital keeps its sample data (what HMS_INSTANCE=demo means today); real hospitals never get it
    demo_data = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'registry_hospitals'
        ordering = ['code']

    def __str__(self):
        return f'{self.code} · {self.name}'


class LoginKind(models.TextChoices):
    EMAIL = 'EMAIL', 'Email'
    USERNAME = 'USERNAME', 'Username'


class LoginName(models.Model):
    """The sign-in directory (Job 3): which hospital a login's email or username belongs to, so the one sign-in page
    needs only email and password. Kept up to date from each hospital's own logins (apps/tenancy/directory.py).
    Rule: an email belongs to one hospital only; a username may repeat between hospitals (then sign in with the email)."""
    hospital = models.ForeignKey(Hospital, on_delete=models.CASCADE, related_name='login_names')
    user_id = models.CharField(max_length=64)                      # the login's id inside its hospital's database
    kind = models.CharField(max_length=10, choices=LoginKind.choices)
    name = models.CharField(max_length=254)                        # lower case

    class Meta:
        db_table = 'registry_login_names'
        indexes = [models.Index(fields=['name', 'kind']), models.Index(fields=['hospital', 'user_id'])]
        # one email = one hospital, kept by the database too (two forms at the same moment cannot both claim it)
        constraints = [models.UniqueConstraint(fields=['name'], condition=models.Q(kind='EMAIL'),
                                               name='registry_login_email_one_hospital')]

    def __str__(self):
        return f'{self.name} → {self.hospital_id}'


class HospitalRequestStatus(models.TextChoices):
    PENDING = 'PENDING', 'Waiting'
    APPROVED = 'APPROVED', 'Approved'
    DECLINED = 'DECLINED', 'Declined'


class HospitalRequest(models.Model):
    """"Register your hospital" (gap doc 27.1 S1): a hospital asks to be set up. Nothing is made until the owner approves
    it on the owner page, which creates the hospital and its Hospital Admin login (apps/tenancy/requests.py). Lives in
    the registry database: no hospital exists yet."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    hospital_name = models.CharField(max_length=200)
    city = models.CharField(max_length=100)
    contact_name = models.CharField(max_length=150)
    email = models.CharField(max_length=254)                       # lower case
    phone = models.CharField(max_length=20)
    beds = models.PositiveIntegerField(null=True, blank=True)
    note = models.CharField(max_length=500, blank=True, default='')
    status = models.CharField(max_length=10, choices=HospitalRequestStatus.choices, default=HospitalRequestStatus.PENDING)
    received_at = models.DateTimeField(auto_now_add=True)
    decided_at = models.DateTimeField(null=True, blank=True)
    decline_reason = models.CharField(max_length=255, blank=True, default='')
    hospital_code = models.CharField(max_length=30, blank=True, default='')   # set when approved
    # the email already has a login at a hospital: the owner checks with them before approving (the sender is never told)
    email_has_login = models.BooleanField(default=False)
    ip = models.CharField(max_length=45, blank=True, default='')

    class Meta:
        db_table = 'registry_hospital_requests'
        ordering = ['-received_at']
        indexes = [models.Index(fields=['email', 'status'])]

    def __str__(self):
        return f'{self.hospital_name} · {self.status}'
