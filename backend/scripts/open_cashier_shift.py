from apps.billing.services import CounterShiftControlService as C
from apps.billing.models import CounterShift
from apps.accounts.models import User
u=User.objects.get(email='cashier@northhospital.com')
s=C.get_open_shift(u)
if not s:
    used=set(CounterShift.objects.filter(status='OPEN').values_list('counter__code',flat=True))
    last=CounterShift.objects.filter(cashier=u).order_by('-opening_time').first()
    code=last.counter.code if last and last.counter.code not in used else 'COUNTER-01'
    s=C.open_shift(u, code, '1000')
print('open shift', s.id, s.counter.code)
