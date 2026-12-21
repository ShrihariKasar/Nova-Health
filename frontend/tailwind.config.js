// Tailwind is used ONLY by the IPD pop-ups (pages/ipd/*Modal.tsx), which were written with Tailwind class names.
// Scoped so nothing else in the app changes: utilities apply only inside an element with class "ipd-tw",
// and Tailwind's global reset (preflight) is off.
/** @type {import('tailwindcss').Config} */
export default {
  content: ['./src/pages/ipd/*Modal.tsx'],
  important: '.ipd-tw',
  darkMode: 'class',
  corePlugins: { preflight: false },
  theme: { extend: {} },
  plugins: [],
};
