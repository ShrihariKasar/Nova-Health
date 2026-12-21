import axios from 'axios';
import { hospitalCode } from './hospitalCode';
import { serverReach } from './serverReach';

const rawBaseURL =
  import.meta.env.VITE_API_URL ||
  (import.meta.env.PROD
    ? 'https://north-hospital-api.onrender.com/api/v1' // Render backend (render.yaml); VITE_API_URL in Vercel overrides it
    : 'http://localhost:8000/api/v1');

const cleanBaseURL = rawBaseURL.replace(/\/+$/, '');
const baseURL = cleanBaseURL.endsWith('/api/v1')
  ? cleanBaseURL
  : `${cleanBaseURL}/api/v1`;

const api = axios.create({
  baseURL,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Attach JWT token to outgoing requests
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token && config.headers) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  // Job 3: the hospital this browser signs in to (one server for every hospital); servers without it ignore the header
  const hospital = hospitalCode();
  if (hospital && config.headers) {
    config.headers['X-Hospital'] = hospital;
  }
  return config;
});

// Intercept 401 Unauthorized to auto-logout. Every answer and failure also tells the shared shell whether the hospital
// server can be reached (integration D3: a "Cannot reach the hospital server" notice instead of silent browser data).
api.interceptors.response.use(
  (response) => {
    serverReach.reportOk();
    return response;
  },
  (error) => {
    serverReach.reportError(error);
    if (error.response?.status === 401) {
      const token = localStorage.getItem('token');
      // If running with local demo token, do not force-reload back to login
      if (token && token.startsWith('local-')) {
        return Promise.reject(error);
      }
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      if (window.location.pathname !== '/login') {
        window.location.href = '/login';
      }
    }
    // Job 3: a sign-in that belongs to another hospital (or to none) is refused by the server: sign out cleanly
    if (error.response?.status === 403 && error.response?.data?.code === 'hospital_mismatch') {
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      if (window.location.pathname !== '/login') {
        window.location.href = '/login';
      }
    }
    return Promise.reject(error);
  },
);

export default api;
