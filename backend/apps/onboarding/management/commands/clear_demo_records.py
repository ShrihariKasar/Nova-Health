"""Remove the North Hospital demo records that older code seeded into a CLIENT database the first time a screen opened
(Finance Controller and CFO workspaces, budgets, exceptions, the demo audit engagement, demo insurance/corporate payers,
the pharmacy's demo duty schedule and audit log). The seeds no longer run on a client copy; this clears what an earlier
version already inserted. Refused on the demo copy. Real structure stays: chart of accounts, cost centres, approval
limits, posting rules, billing approval matrix and policies, pharmacy policy settings, HR leave types/holidays/shifts.

    python manage.py clear_demo_records            # show what would be removed
    python manage.py clear_demo_records --apply    # remove it (recorded in the audit trail)"""
from django.apps import apps
from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.db.models import ProtectedError

# (app, model, filter) — every row of these tables came from a demo seed on a client copy that has not used them yet
DEMO = [
    # Finance Controller seed
    ('accounting', 'BankReconciliation', None), ('accounting', 'PaymentBatch', None), ('accounting', 'PeriodReopenRequest', None),
    ('accounting', 'PeriodLock', None), ('accounting', 'AuditObservation', None), ('accounting', 'AuditRequest', None),
    ('accounting', 'ControlViolation', None), ('accounting', 'FinancialException', None), ('accounting', 'StatementFlag', None),
    ('accounting', 'StatementLine', None), ('accounting', 'FinancialStatement', None), ('accounting', 'HighRiskItem', None),
    ('accounting', 'PolicyMaster', None), ('accounting', 'QuarterCloseItem', None), ('accounting', 'TaxReturn', None),
    ('accounting', 'BankAccount', None),
    # CFO / strategy seed
    ('accounting', 'CapexRequest', None), ('accounting', 'StrategicApproval', None), ('accounting', 'GrowthOpportunity', None),
    ('accounting', 'StrategicRisk', None), ('accounting', 'ExecutiveAlert', None), ('accounting', 'BoardReport', None),
    ('accounting', 'ExecutiveDecision', None), ('accounting', 'BudgetStrategyProposal', None), ('accounting', 'ServiceLineMetric', None),
    # demo budgets and the demo audit engagement
    ('accounting', 'Budget', None), ('accounting', 'AuditorAccessGrant', None), ('accounting', 'AuditEngagement', None),
    # demo insurance / corporate payers
    ('billing', 'CorporateAccount', {'code__in': ['star', 'hdfc_ergo', 'cghs', 'INF', 'ONG']}),
    # pharmacy demo duty schedule and audit log
    ('pharmacy', 'PharmacyDutySchedule', None), ('pharmacy', 'PharmacyGovernanceAuditLog', None),
]


class Command(BaseCommand):
    help = 'Remove North Hospital demo records from a client database (client copy only).'

    def add_arguments(self, parser):
        parser.add_argument('--apply', action='store_true', help='remove them (without it, only show the counts)')

    def handle(self, *args, apply=False, **kw):
        from apps.onboarding.brand import is_client   # Job 3: per hospital (run through for_each_hospital)
        if not is_client():
            raise CommandError('Refused: this is the demo (HMS_INSTANCE is not "client", or the hospital keeps demo data). Its demo data stays.')
        rows, total = [], 0
        for app, model, flt in DEMO:
            try:
                M = apps.get_model(app, model)
            except LookupError:
                continue
            qs = M.objects.filter(**flt) if flt else M.objects.all()
            n = qs.count()
            if n:
                rows.append((app, model, qs, n))
                total += n
        from apps.lab.models import LabSettings
        from apps.onboarding.setup import LAB_SETTINGS_DEMO
        lab = LabSettings.objects.filter(pk=1).first()
        lab_demo = sum(1 for k in LAB_SETTINGS_DEMO if lab and isinstance(lab.data, dict) and lab.data.get(k))
        for app, model, _, n in rows:
            self.stdout.write(f'  {app}.{model}: {n}')
        if lab_demo:
            self.stdout.write(f'  lab settings (head, location, intercom, NABL, label printer): {lab_demo} field(s)')
            total += lab_demo
        if not apply:
            self.stdout.write(f'{total} demo record(s) found. Run with --apply to remove them.')
            return
        removed, kept = 0, []
        with transaction.atomic():
            for app, model, qs, n in rows:
                try:
                    with transaction.atomic():
                        removed += qs.delete()[0]
                except ProtectedError:
                    kept.append(f'{app}.{model}')
            from apps.onboarding.setup import clear_lab_settings_demo
            removed += clear_lab_settings_demo()
            from apps.audit.models import AuditLog
            AuditLog.objects.create(action='DEMO_RECORDS_CLEARED', entity_name='onboarding', entity_id='clear_demo_records',
                                    details={'removed': removed, 'kept_in_use': kept})
        self.stdout.write(self.style.SUCCESS(f'Removed {removed} demo record(s).') + (f' Kept (in use): {", ".join(kept)}' if kept else ''))
