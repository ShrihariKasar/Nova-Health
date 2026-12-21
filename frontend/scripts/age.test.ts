// D6 / D8 (12 Dec 2026): an age is shown only when it is real. A blank, unreadable, future or over-120 birth date
// (an unidentified patient's placeholder 1900-01-01) gives no age; the screens then say "Age not known", never "126 y".
import * as fs from 'fs';
import { ageFromDob, ageLabel, ageShort, AGE_NOT_KNOWN } from '../src/lib/age';

function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`❌ FAILED: ${message}`);
    process.exit(1);
  } else {
    console.log(`✓ PASSED: ${message}`);
  }
}

console.log('🧪 AGE\n');
const today = new Date(2026, 11, 11);
const tomorrow = '2026-12-12';
assert(['1900-01-01', '', null, undefined, 'abc', '2026-02-30', tomorrow].every((d) => ageFromDob(d, today) === null), 'no age for a placeholder, blank, unreadable, impossible or future birth date');
assert(ageFromDob('1996-12-11', today) === 30 && ageFromDob('1996-12-12', today) === 29 && ageFromDob('1990-06-01', today) === 36, 'whole years, counted from the birthday');
assert(ageFromDob('2026-12-11', today) === 0 && ageFromDob('1906-12-11', today) === 120 && ageFromDob('1905-12-10', today) === null, 'a newborn is 0; 120 is the most');
assert(ageFromDob('1990-06-01T00:00:00Z', today) === 36, 'a full timestamp reads its date part');
assert(AGE_NOT_KNOWN === 'Age not known' && ageLabel(null) === 'Age not known' && ageLabel(undefined) === 'Age not known' && ageLabel(36) === '36 y' && ageLabel(0) === '0 y', 'label: "36 y", or "Age not known"');
assert(ageShort(36) === '36y' && ageShort(null) === 'Age not known' && ageShort(undefined) === 'Age not known', 'short label: "36y", or "Age not known"');

// the five places that turned a birth date into an age now share the one rule (no 0, 30 or 126 for an unknown age)
const read = (f: string) => fs.readFileSync(f, 'utf-8');
for (const f of ['src/pages/reception/serverPatients.ts', 'src/pages/reception/ReceptionModals.tsx', 'src/services/opdService.ts', 'src/services/rxHistory.ts', 'src/pages/reception/components/PatientRegistrationWizardModal.tsx']) {
  const s = read(f);
  assert(/ageFromDob\(/.test(s) && !/const (ageOn|ageOf|ageFrom|calculateAge) = /.test(s), `${f}: uses ageFromDob, no own age sum`);
}

// screens that printed the age with no fallback (an unidentified patient read "126y", a blank birth date "nully")
const campus = read('src/pages/admin/setup/organization/campusData.ts');
assert(!/\$\{pt\.age\}y|\{pt\.age\}y/.test(campus) && (campus.match(/ageShort\(pt\.age\)/g) || []).length === 1, 'campus beds: the patient age reads "Age not known" when there is none');   // step 20: the other two were in the old campus screen, removed (never shown)
const wizard = read('src/pages/reception/components/PatientRegistrationWizardModal.tsx');
assert(!/\{registeredPatient\.age\}y/.test(wizard) && /ageShort\(registeredPatient\.age\)/.test(wizard) && /AGE_NOT_KNOWN/.test(wizard), 'registration wizard: no made-up 30, "Age not known" when the birth date is not real');

console.log('\n✅ age OK');
