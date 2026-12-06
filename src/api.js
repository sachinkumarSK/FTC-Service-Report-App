// Talks to the server's /api (same site). Keeps the last copy of a few lists so screens open instantly.
const TOKEN_KEY = 'ftcsr.token'; // app-password login (office PC mode)

const store = {
  get: (k) => {
    try {
      return localStorage.getItem(k) || '';
    } catch {
      return '';
    }
  },
  set: (k, v) => {
    try {
      if (v) localStorage.setItem(k, v);
      else localStorage.removeItem(k);
    } catch {
      /* storage blocked: works without the saved copy */
    }
  },
};
export const getToken = () => store.get(TOKEN_KEY);
export const setToken = (t) => store.set(TOKEN_KEY, t);

export class ApiError extends Error {
  constructor(message, status = 0, { offline = false, auth = false, field = null } = {}) {
    super(message);
    this.status = status;
    this.offline = offline;
    this.auth = auth;
    this.field = field;
  }
}

const mem = new Map();
/** last result of a GET, if any (shown while the fresh one loads) */
export const peek = (path) => mem.get(path);

async function request(path, { method = 'GET', body } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  let res;
  try {
    res = await fetch('/api' + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  } catch {
    throw new ApiError('Cannot reach the server. Check the internet, or reload to sign in again.', 0, { offline: true });
  }
  const text = await res.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    if (res.ok) throw new ApiError('Unexpected reply from the server. Please try again.', res.status);
  }
  if (res.status === 401 && data.access) {
    // Cloudflare Access session expired: reload once so Cloudflare shows its sign-in page (never loop)
    const last = Number(sessionStorage.getItem('ftcsr.accessReload') || 0);
    if (Date.now() - last > 60_000) {
      sessionStorage.setItem('ftcsr.accessReload', String(Date.now()));
      window.location.reload();
    }
    throw new ApiError('Sign-in could not be confirmed. Reload the page.', 401, { auth: true });
  }
  if (res.status === 401 && data.auth) {
    setToken('');
    window.dispatchEvent(new Event('ftc:logged-out'));
    throw new ApiError(data.error || 'Please log in', 401, { auth: true });
  }
  if (!res.ok) throw new ApiError(data.error || `Server error (${res.status})`, res.status, { field: data.field || null });
  if (method === 'GET') mem.set(path, data);
  else mem.clear(); // something changed: lists are fetched fresh
  return data;
}
const api = (path, opts) => request(path, opts);
const enc = encodeURIComponent;

async function download(path) {
  const headers = {};
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch('/api' + path, { headers });
  if (!res.ok) throw new ApiError(`Server error (${res.status})`, res.status);
  return res.blob();
}

export const listPath = ({ q = '', filter = '', staff = '' } = {}) => `/reports?q=${enc(q)}&filter=${filter}&staff=${enc(staff)}`;

export const API = {
  login: async (password) => {
    const r = await api('/login', { method: 'POST', body: { password } });
    setToken(r.token || '');
    return r;
  },
  auth: () => api('/auth'),
  logout: (method) => {
    setToken('');
    mem.clear();
    if (method === 'access') window.location.href = '/cdn-cgi/access/logout';
    else window.dispatchEvent(new Event('ftc:logged-out'));
  },
  settings: () => api('/settings'),
  saveSettings: (s) => api('/settings', { method: 'PUT', body: s }),

  customers: () => api('/customers'),
  customerLists: (id, name) => api(`/customer-lists?id=${id || ''}&name=${enc(name || '')}`),
  lastReport: (id, name) => api(`/reports/last?id=${id || ''}&name=${enc(name || '')}`),
  lists: () => api('/lists'),
  products: ({ q = '', customerId = '', limit = 10 } = {}) => api(`/products?q=${enc(q)}&customerId=${customerId || ''}&limit=${limit}`),

  picklist: (kind) => api(`/picklist?kind=${kind}`),
  setPick: (kind, name, hidden) => api('/picklist', { method: 'POST', body: { kind, name, hidden } }),
  renameStaff: (from, to) => api('/picklist/rename', { method: 'POST', body: { from, to } }),

  reports: (opts) => api(listPath(opts)),
  summary: () => api('/reports/summary'),
  nextNumber: (date) => api(`/reports/next-number?date=${enc(date || '')}`),
  report: (id) => api(`/reports/${id}`),
  saveReport: (r) => (r.id ? api(`/reports/${r.id}`, { method: 'PUT', body: r }) : api('/reports', { method: 'POST', body: r })),
  deleteReport: (id) => api(`/reports/${id}`, { method: 'DELETE' }),
  addDay: (id, d) => api(`/reports/${id}/days`, { method: 'POST', body: d }),
  saveDay: (id, n, d) => api(`/reports/${id}/days/${n}`, { method: 'PUT', body: d }),
  removeDay: (id, n) => api(`/reports/${id}/days/${n}`, { method: 'DELETE' }),
  started: (id, what, kind) => api(`/reports/${id}/started`, { method: 'POST', body: { what, kind } }).catch(() => {}),
  links: (id) => api(`/reports/${id}/links`),
  range: (from, to) => api(`/reports/range?from=${enc(from)}&to=${enc(to)}`),

  exportCsv: (from, to) => download(`/export/reports.csv?from=${enc(from || '')}&to=${enc(to || '')}`),
  backup: () => download('/backup'),
};
