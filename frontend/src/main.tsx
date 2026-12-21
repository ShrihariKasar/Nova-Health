import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/tokens.css'
import './index.css'
import App from './App'
import { applyUiPrefs, readUiPrefs } from './styles/theme'
import { ErrorBoundary } from './components/common/ErrorBoundary'
import { primeHospitalBrand } from './components/onboarding/useHospitalBrand'
import { cleanClientDemoRecords } from './services/patientJourneyService'
import { cleanClientDemoDepartments } from './pages/department/departmentWorkspaceStore'

// New look / compact rows: apply the saved choice before the first paint
applyUiPrefs(document.documentElement, readUiPrefs(window.localStorage))

// the hospital's own name is read before the first screen (a client copy never flashes the demo's name); at most 1.5 s
void Promise.race([primeHospitalBrand(), new Promise((r) => setTimeout(r, 1500))]).then(() => { cleanClientDemoRecords(); cleanClientDemoDepartments(); }).finally(() => createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
))
