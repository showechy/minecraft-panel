const TOKEN_KEY = 'mcpanel_token';
const USER_KEY = 'mcpanel_user';

export function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}
export function getUser() {
  try {
    return JSON.parse(localStorage.getItem(USER_KEY));
  } catch {
    return null;
  }
}
export function setSession(token, user) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}
export function clearSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

async function request(method, url, body, isForm) {
  const headers = {};
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body && !isForm) headers['Content-Type'] = 'application/json';
  const res = await fetch(url, {
    method,
    headers,
    body: body ? (isForm ? body : JSON.stringify(body)) : undefined,
  });
  if (res.status === 401 && !url.includes('/auth/')) {
    clearSession();
    window.location.href = '/login';
    throw new ApiError('unauthorized', 401);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.error || `HTTP ${res.status}`, res.status);
  return data;
}

export const api = {
  get: (url) => request('GET', url),
  post: (url, body) => request('POST', url, body),
  put: (url, body) => request('PUT', url, body),
  patch: (url, body) => request('PATCH', url, body),
  del: (url) => request('DELETE', url),
  upload: (url, formData) => request('POST', url, formData, true),
};

// ---------- WebSocket (live console / status) ----------
export class LiveSocket {
  constructor() {
    this.ws = null;
    this.listeners = new Set();
    this.subscribed = new Set();
    this.connect();
  }

  connect() {
    const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
    const url = `${proto}://${window.location.host}/ws?token=${encodeURIComponent(getToken() || '')}`;
    this.ws = new WebSocket(url);
    this.ws.onmessage = (ev) => {
      let msg;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      for (const fn of this.listeners) fn(msg);
    };
    this.ws.onopen = () => {
      for (const serverId of this.subscribed) {
        this.ws.send(JSON.stringify({ type: 'subscribe', serverId }));
      }
    };
    this.ws.onclose = () => {
      setTimeout(() => this.connect(), 2000);
    };
  }

  subscribe(serverId) {
    this.subscribed.add(serverId);
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'subscribe', serverId }));
    }
  }

  unsubscribe(serverId) {
    this.subscribed.delete(serverId);
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'unsubscribe', serverId }));
    }
  }

  on(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
}

let sharedSocket = null;
export function getLiveSocket() {
  if (!sharedSocket) sharedSocket = new LiveSocket();
  return sharedSocket;
}
