// Sign-in page and new accounts (docs/HEALTHRAY_GAP.md section 27; plan docs/superpowers/plans/2026-12-06-sign-in-and-
// registration.md). Task 1: the form checks for "Register your hospital", the request status pill, the server refusal
// wording and the brand panel words. "Request access" was removed on 13 Dec 2026: the Hospital Admin creates every staff login.
function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`FAILED: ${message}`);
    process.exit(1);
  } else {
    console.log(`PASSED: ${message}`);
  }
}

console.log('SIGN-IN AND NEW ACCOUNTS\n');

const { checkRegister, requestPill, requestError, BRAND } = await import('../src/pages/auth/authRules');
import type { RegisterForm } from '../src/pages/auth/authRules';

const emptyRegister: RegisterForm = { hospitalName: '', city: '', contactName: '', email: '', phone: '', beds: '', note: '', website: '' };
const okRegister: RegisterForm = { hospitalName: 'Sunrise Care Hospital', city: 'Pune', contactName: 'Asha Rao', email: 'asha@sunrise.in', phone: '9876543210', beds: '', note: '', website: '' };

// Register your hospital
assert(Object.keys(checkRegister(emptyRegister)).sort().join() === 'city,contactName,email,hospitalName,phone', 'register: five fields required');
assert(Object.keys(checkRegister(okRegister)).length === 0, 'register: good form passes');
assert(checkRegister({ ...okRegister, phone: '+91 98765 43210' }).phone === undefined, 'register: +91 and spaces accepted');
assert(checkRegister({ ...okRegister, phone: '098765-43210' }).phone === undefined, 'register: leading 0 and dash accepted');
assert(checkRegister({ ...okRegister, phone: '12345' }).phone === 'Enter a 10-digit mobile number.', 'register: short phone refused');
assert(checkRegister({ ...okRegister, email: 'a@b' }).email === 'Enter a valid email.', 'register: bad email');
assert(checkRegister({ ...okRegister, hospitalName: 'AB' }).hospitalName === 'Enter the hospital name.', 'register: name too short');
assert(checkRegister({ ...okRegister, beds: 'abc' }).beds === 'Enter the number of beds, or leave it empty.', 'register: beds digits only');
assert(checkRegister({ ...okRegister, beds: '120' }).beds === undefined, 'register: beds number accepted');
assert(checkRegister({ ...okRegister, note: 'x'.repeat(501) }).note === 'Keep the note under 500 characters.', 'register: note limit');

// Request status pill (owner page)
assert(requestPill('PENDING').label === 'Waiting' && requestPill('PENDING').state === 'new', 'pill: waiting');
assert(requestPill('APPROVED').label === 'Approved' && requestPill('APPROVED').state === 'done', 'pill: approved');
assert(requestPill('DECLINED').label === 'Declined' && requestPill('DECLINED').state === 'neutral', 'pill: declined');

// Server refusals in plain words
assert(requestError(404, null)[''] === 'This server does not take requests yet.', 'error: 404 (backend not built yet)');
assert(requestError(429, { errors: { '': 'Try again in 15 minutes.' } })[''] === 'Try again in 15 minutes.', 'error: server text kept');
assert(requestError(400, { errors: { email: 'Enter a valid email.' } }).email === 'Enter a valid email.', 'error: field error kept');
assert(requestError(403, null)[''] === 'Wrong owner key.', 'error: 403 without text');
assert(requestError(500, null)[''] === 'The server could not take the request. Try again.', 'error: other server failure');
assert(requestError(undefined, null)[''] === 'Could not reach the hospital server. Check your connection and try again.', 'error: no network');

// Brand panel: our own words
assert(BRAND.points.length === 4 && BRAND.title.length > 0 && BRAND.promise.length > 0, 'brand: title, promise, four points');
assert(!JSON.stringify(BRAND).toLowerCase().includes('healthray') && !JSON.stringify(BRAND).toLowerCase().includes('abdm'), 'brand: our own words, no badges');

// Task 2: the two-panel sign-in page (AuthLayout), for everyone
const { readFileSync, existsSync } = await import('node:fs');
const src = (rel: string) => (existsSync(new URL(rel, import.meta.url)) ? readFileSync(new URL(rel, import.meta.url), 'utf-8') : '');
const layout = src('../src/pages/auth/AuthLayout.tsx');
const authCss = src('../src/pages/auth/auth.css');
const login = src('../src/pages/auth/ClientLoginPage.tsx');
const HEX = /#[0-9a-fA-F]{3,8}\b/;
assert(layout.length > 0 && authCss.length > 0, 'layout: AuthLayout.tsx and auth.css exist');
assert(!HEX.test(layout) && !HEX.test(authCss) && !/rgba?\(/.test(authCss), 'layout: colours from tokens only');
assert(layout.includes('BRAND.points') && layout.includes('aria-hidden'), 'layout: brand points with decorative icons');
assert(authCss.includes('@media (max-width: 959px)') && authCss.includes('prefers-reduced-motion'), 'layout: narrow screens and reduced motion');
assert(login.includes('<AuthLayout') && !HEX.test(login), 'sign-in: inside AuthLayout, no hex colours');
// 18 Dec 2026: the sign-in page offers only Sign in; "New hospital? Register your hospital" is hidden (our team onboards
// hospitals). The /register page itself stays (route check below) so it can be shown again later.
assert(!login.includes('to="/register"') && !login.includes('Register your hospital') && !login.includes('request-access'), 'sign-in: no register or request-access link');
assert(['SignInRefused', 'lockedSeconds', 'setChoose(user)', 'setForgot(true)', 'triesLeft', 'rememberWorkspace'].every((k) => login.includes(k)),
  'sign-in: lock, tries left, workspace chooser and forgot password kept');
assert(layout.includes('For hospital staff only. Every sign-in is recorded in the audit trail.'), 'sign-in: audit-trail line kept');

// Task 3: "Register your hospital" and "Request access" pages
const app = src('../src/App.tsx');
const formKit = src('../src/pages/auth/AuthForm.tsx');
const register = src('../src/pages/auth/RegisterHospitalPage.tsx');
const access = src('../src/pages/auth/RequestAccessPage.tsx');
const accountSvc = src('../src/services/accountRequestService.ts');
assert(app.includes('path="/register"') && !app.includes('request-access') && !app.includes('RequestAccessPage'), 'routes: /register is public, /request-access is gone');
assert(formKit.length > 0 && register.length > 0 && access.length === 0, 'pages: AuthForm and RegisterHospitalPage exist, RequestAccessPage removed');
assert(!accountSvc.includes('requestAccess') && !accountSvc.includes('access-request'), 'service: no request access call');
assert(![formKit, register].some((t) => HEX.test(t)), 'pages: no hex colours');
assert(formKit.includes('name="website"') && formKit.includes('tabIndex={-1}'), 'pages: hidden trap field out of the tab order');
assert(formKit.includes('aria-invalid') && formKit.includes('aria-describedby') && formKit.includes('role="alert"'), 'pages: errors under each field, linked to it');
assert(register.includes('<TrapField'), 'pages: the form carries the trap field');
assert(register.includes('checkRegister') && register.includes('registerHospital'), 'register: checks then sends');
assert(register.includes('<OwnerResultCard') && register.includes('setCreated(') && accountSvc.includes('created'), 'register: a self sign-up shows the new hospital, its admin and one-time password');
assert(formKit.includes('Request received') && (formKit.match(/to="\/login"/g) || []).length === 2, 'pages: request received panel and back to sign in');
assert(register.includes('<RequestSent') && register.includes('<BackToSignIn') && register.includes('focusFirstError('),
  'pages: the panel and the back link, and focus moves to the first wrong field');
const { topError } = await import('../src/pages/auth/authRules');
assert(topError({ email: 'Enter a valid email.', '': 'Try again in 15 minutes.', other: 'X' }, ['email']) === 'Try again in 15 minutes. X', 'pages: errors for unshown fields go to the top');

// Task 4: owner page — Requests tab
const ownerPage = src('../src/pages/owner/OwnerOnboardPage.tsx');
const resultCard = src('../src/pages/owner/OwnerResultCard.tsx');
const requestsPanel = src('../src/pages/owner/OwnerRequestsPanel.tsx');
assert(ownerPage.includes('<OwnerRequestsPanel') && ownerPage.includes('<OwnerResultCard') && ownerPage.includes('HmsSubTabs'), 'owner: Requests and Set up directly tabs, result card reused');
assert(['oneTimePassword', 'Copy all', 'The password is shown only now.', 'Go to the sign-in page', 'Hospital code'].every((k) => resultCard.includes(k)),
  'owner: the result card kept everything when it moved');
assert(!ownerPage.includes('oneTimePassword'), 'owner: the result block lives only in OwnerResultCard');
assert(['ownerRequests', 'approveRequest', 'declineRequest', 'requestPill', 'HmsTable', 'HmsModal', 'resolveModules'].every((k) => requestsPanel.includes(k)),
  'requests: list, approve with plan and modules, decline');
assert(requestsPanel.includes('emailHasLogin') && requestsPanel.includes('This email already has a login at a hospital.'), 'requests: warns when the email already has a login');
assert(requestsPanel.includes('Enter a reason for declining.'), 'requests: decline needs a reason');
assert(!HEX.test(requestsPanel) && !HEX.test(resultCard), 'requests: no hex colours in the new files');
const { requestFilter, requestCounts } = await import('../src/pages/auth/authRules');
const reqs = [{ status: 'PENDING' }, { status: 'APPROVED' }, { status: 'PENDING' }, { status: 'DECLINED' }] as { status: 'PENDING' | 'APPROVED' | 'DECLINED' }[];
assert(requestFilter(reqs, 'PENDING').length === 2 && requestFilter(reqs, 'ALL').length === 4, 'requests: filter by status');
const c = requestCounts(reqs);
assert(c.PENDING === 2 && c.APPROVED === 1 && c.DECLINED === 1 && c.ALL === 4, 'requests: counts per status');

// F16 (15 Dec 2026): a sign-in never goes to the hospital this browser remembers; the server finds it from the email
const signInSvc = src('../src/services/signInService.ts');
const signInBody = signInSvc.slice(signInSvc.indexOf('export const signIn ='), signInSvc.indexOf('export const signIn =') + 700);
assert(/forgetHospital\(\);[\s\S]*api\.post\('\/auth\/login\/'/.test(signInBody), 'sign-in: the remembered hospital is forgotten before the login request');

// Old look task 3 (18 Dec 2026): the screens that only had the old look get the new look; the old frame (AppLayout) and
// the demo-only screens leave the routes
{
  const app3 = src('../src/App.tsx');
  const ar = src('../src/pages/auth/AccessRestrictedPage.tsx');
  const eb = src('../src/components/common/ErrorBoundary.tsx');
  const lo = src('../src/pages/auth/LogoutPage.tsx');
  const gate = src('../src/pages/auth/LoginGate.tsx');
  const OLD_COLOUR = /#[0-9a-fA-F]{3,8}\b|rgba?\(/;
  assert(!app3.includes('AppLayout'), 'routes: the old frame (AppLayout) is no longer used');
  assert(/path="\/unauthorized" element=\{<AccessRestrictedPage \/>\}/.test(app3), 'routes: /unauthorized shows the new-look Access restricted page');
  assert(/path="\/patient" element=\{<PatientPortalNotice \/>\}/.test(app3), 'routes: /patient shows the new-look "not available yet" notice');
  assert(/path="\/" element=\{<RoleHomeRedirect \/>\}/.test(app3) && /path="\*" element=\{<RoleHomeRedirect \/>\}/.test(app3) && /path="\/lab" element=\{<LabDashboard \/>\}/.test(app3), 'routes: home, /lab and unknown addresses still send you to your workspace');
  assert(/path="\/profile" element=\{<ClientMyProfilePage \/>\}/.test(app3), 'routes: /profile is the new-look profile for everyone');
  assert(!/PatientDashboard|\bMyProfilePage\b|\bLoginPage\b/.test(app3) && !gate.includes("from './LoginPage'") && /<ClientLoginPage info=\{info\} \/>/.test(gate), 'demo-only sign-in, patient portal and profile are gone from the routes');
  assert(!src('../src/pages/auth/LoginPage.tsx') && !src('../src/pages/patient/PatientDashboard.tsx') && !src('../src/pages/profile/MyProfilePage.tsx'), 'demo-only screens deleted (approved 18 Dec 2026)');
  assert(ar.includes("from '../../components/hms'") && !OLD_COLOUR.test(ar), 'Access restricted: HMS parts and tokens only');
  assert(ar.includes('Access restricted') && ar.includes('Back to my workspace') && /to="\/logout"/.test(ar) && !ar.includes('<Navigate'), 'Access restricted: back link and sign out, never an automatic redirect');
  assert(ar.includes('The patient portal is not available yet for this hospital.'), 'patient notice: same words');
  assert(!OLD_COLOUR.test(eb) && /T\[|T\./.test(eb), 'crash screen: tokens only, no fixed colours');
  assert(eb.includes('Reload workspace') && eb.includes('window.location.reload()') && eb.includes('handleResetSession') && eb.includes('handleGoHome'), 'crash screen: Reload, Home and Re-login kept');
  assert(!OLD_COLOUR.test(lo) && /T\[|T\./.test(lo), 'sign-out page: tokens only, no fixed colours');
  assert(lo.includes('logout()') && lo.includes("navigate('/login?loggedOut=true')") && lo.includes('Go to login immediately'), 'sign-out page: same behaviour (signs out, counts down, goes to sign-in)');
}

// Security item 1, task 4 (plan docs/superpowers/plans/2026-12-19-lock-the-doors.md): sign-out tells the server, so the
// login stops working everywhere; a password change keeps this tab signed in with the new token the server returns.
{
  const ctx = src('../src/context/AuthContext.tsx');
  const logoutBody = ctx.slice(ctx.indexOf('const logout = () =>'), ctx.indexOf('const updateUser'));
  const call = logoutBody.indexOf("api.post('/auth/logout'");
  assert(call > -1 && /Authorization: `Bearer \$\{token\}`/.test(logoutBody) && logoutBody.includes('.catch('),
    "sign-out: tells the server with this login's token, and never waits on or fails because of the answer");
  assert(call > -1 && call < logoutBody.indexOf("localStorage.removeItem('token')"), 'sign-out: the token is read before the browser forgets it');
  const pw = src('../src/pages/pharmacy/inventory/modals/ChangePasswordModal.tsx');
  assert(/accessToken/.test(pw) && /localStorage\.setItem\('token'/.test(pw), 'password change: keeps the new token so this tab stays signed in');
}

console.log('\nALL SIGN-IN CHECKS PASSED');
