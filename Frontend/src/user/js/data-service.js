// Shared frontend core for authenticated pages.
(function initSmartForecastCore() {
    const API_BASE_URL = (function resolveApiBaseUrl() {
        const configured = window.SMARTFORECAST_API_BASE || localStorage.getItem('SMARTFORECAST_API_BASE');
        if (configured) {
            return String(configured).replace(/\/+$/, '');
        }
        const rawProtocol = window.location.protocol || 'http:';
        const protocol = (rawProtocol === 'http:' || rawProtocol === 'https:') ? rawProtocol : 'http:';
        const host = window.location.hostname || 'localhost';
        return `${protocol}//${host}:8001/api`;
    })();
    const TOKEN_KEY = 'token';
    const REFRESH_KEY = 'refresh_token';
    const USER_KEY = 'user';
    const PROFILE_PICTURE_KEY = 'profile_picture';
    const REQUEST_TIMEOUT_MS = 15000;
    const MAX_RETRIES = 2;

    function getToken() {
        return localStorage.getItem(TOKEN_KEY);
    }

    function getRefreshToken() {
        return localStorage.getItem(REFRESH_KEY);
    }

    function setSession(accessToken, refreshToken, user) {
        if (accessToken) localStorage.setItem(TOKEN_KEY, accessToken);
        if (refreshToken) localStorage.setItem(REFRESH_KEY, refreshToken);
        if (user) {
            localStorage.setItem(USER_KEY, JSON.stringify(user));
            if (user.profile_picture) {
                localStorage.setItem(PROFILE_PICTURE_KEY, String(user.profile_picture));
            } else {
                localStorage.removeItem(PROFILE_PICTURE_KEY);
            }
        }
        applyProfilePicture();
    }

    function clearSession() {
        localStorage.removeItem(TOKEN_KEY);
        localStorage.removeItem(REFRESH_KEY);
        localStorage.removeItem(USER_KEY);
        localStorage.removeItem(PROFILE_PICTURE_KEY);
    }

    function getUser() {
        try {
            return JSON.parse(localStorage.getItem(USER_KEY) || '{}');
        } catch (_err) {
            return {};
        }
    }

    function setUser(userPatch = {}) {
        const current = getUser();
        const next = { ...current, ...userPatch };
        localStorage.setItem(USER_KEY, JSON.stringify(next));
        if (next.profile_picture) {
            localStorage.setItem(PROFILE_PICTURE_KEY, String(next.profile_picture));
        } else {
            localStorage.removeItem(PROFILE_PICTURE_KEY);
        }
        applyProfilePicture();
        return next;
    }

    function getProfilePicture() {
        const user = getUser();
        return String(user.profile_picture || localStorage.getItem(PROFILE_PICTURE_KEY) || '');
    }

    function applyProfilePicture() {
        const src = getProfilePicture();
        if (!src) return;
        document.querySelectorAll('.modern-profile img').forEach((img) => {
            img.src = src;
        });
    }

    function ensureToastStyle() {
        if (document.getElementById('sf-toast-style')) return;
        const style = document.createElement('style');
        style.id = 'sf-toast-style';
        style.textContent = [
            '.sf-toast{position:fixed;top:20px;right:20px;z-index:9999;padding:12px 16px;border-radius:8px;color:#fff;box-shadow:0 4px 12px rgba(0,0,0,.15);font-size:14px;line-height:1.4;animation:sfSlideIn .25s ease}',
            '.sf-toast.success{background:#10b981}',
            '.sf-toast.error{background:#ef4444}',
            '.sf-toast.info{background:#2563eb}',
            '@keyframes sfSlideIn{from{transform:translateX(280px);opacity:0}to{transform:translateX(0);opacity:1}}'
        ].join('');
        document.head.appendChild(style);
    }

    const NotificationService = {
        show(message, type = 'info', duration = 3000) {
            ensureToastStyle();
            const node = document.createElement('div');
            node.className = `sf-toast ${type}`;
            node.setAttribute('role', 'status');
            node.setAttribute('aria-live', 'polite');
            node.textContent = message;
            document.body.appendChild(node);
            setTimeout(() => node.remove(), duration);
        },
        success(message) { this.show(message, 'success'); },
        error(message) { this.show(message, 'error', 4500); },
        info(message) { this.show(message, 'info'); }
    };

    async function parseError(response) {
        let body = {};
        try {
            body = await response.json();
        } catch (_err) {}
        const message = body.error || body.message || response.statusText || 'Request failed';
        return new Error(message);
    }

    function wait(ms) {
        return new Promise((resolve) => setTimeout(resolve, ms));
    }

    function shouldRetryStatus(status) {
        return [408, 429, 500, 502, 503, 504].includes(status);
    }

    function normalizeClientError(err) {
        if (err && err.name === 'AbortError') {
            return new Error('Request timed out. Please check backend status and network connectivity.');
        }
        if (err instanceof TypeError) {
            return new Error('Unable to reach the backend API. Ensure the SmartForecast backend is running on port 8001.');
        }
        return err instanceof Error ? err : new Error('Request failed');
    }

    async function fetchWithTimeout(url, options = {}, timeoutMs = REQUEST_TIMEOUT_MS) {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), timeoutMs);
        try {
            return await fetch(url, { ...options, signal: controller.signal });
        } finally {
            clearTimeout(timeout);
        }
    }

    async function refreshAccessToken() {
        const refreshToken = getRefreshToken();
        if (!refreshToken) return null;
        try {
            const response = await fetchWithTimeout(`${API_BASE_URL}/auth/refresh`, {
                method: 'POST',
                headers: { Authorization: `Bearer ${refreshToken}` }
            });
            if (!response.ok) return null;
            const payload = await response.json();
            if (payload.access_token) {
                localStorage.setItem(TOKEN_KEY, payload.access_token);
                return payload.access_token;
            }
        } catch (_err) {
            return null;
        }
        return null;
    }

    async function request(endpoint, options = {}, retryOnAuth = true) {
        for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
            try {
                const headers = { ...(options.headers || {}) };
                const isFormData = options.body instanceof FormData;
                if (!isFormData && !headers['Content-Type']) {
                    headers['Content-Type'] = 'application/json';
                }
                const accessToken = getToken();
                if (accessToken) headers.Authorization = `Bearer ${accessToken}`;

                const response = await fetchWithTimeout(`${API_BASE_URL}${endpoint}`, {
                    ...options,
                    headers
                });

                if (response.status === 401 && retryOnAuth) {
                    const refreshed = await refreshAccessToken();
                    if (refreshed) {
                        return request(endpoint, options, false);
                    }
                    clearSession();
                    throw new Error('Session expired. Please log in again.');
                }

                if (!response.ok) {
                    const parsedError = await parseError(response);
                    parsedError.retryable = shouldRetryStatus(response.status);
                    if (attempt < MAX_RETRIES && parsedError.retryable) {
                        await wait((attempt + 1) * 350);
                        continue;
                    }
                    throw parsedError;
                }
                if (response.status === 204) return {};
                return response.json();
            } catch (err) {
                const retryableNetwork = err && (err.name === 'AbortError' || err instanceof TypeError);
                const retryableServer = !!(err && err.retryable);
                if (attempt < MAX_RETRIES && (retryableNetwork || retryableServer)) {
                    await wait((attempt + 1) * 350);
                    continue;
                }
                throw normalizeClientError(err);
            }
        }
        throw new Error('Request failed after retries.');
    }

    function guardAuth(redirectTo = 'Login.html') {
        if (!getToken()) {
            window.location.href = redirectTo;
            return false;
        }
        return true;
    }

    function guardRole(allowedRoles) {
        const user = getUser();
        return !!user && allowedRoles.includes(user.role);
    }

    function formatMonthLabel(monthKey) {
        const [year, month] = String(monthKey).split('-');
        const d = new Date(Number(year), Number(month) - 1, 1);
        if (Number.isNaN(d.getTime())) return String(monthKey);
        return d.toLocaleString('default', { month: 'long', year: 'numeric' });
    }

    function nextMonths(startMonth, count) {
        const [y, m] = String(startMonth).split('-').map(Number);
        const out = [];
        for (let i = 0; i < count; i += 1) {
            const d = new Date(y, (m - 1) + i, 1);
            out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
        }
        return out;
    }

    let notificationItems = [];
    let notificationPanel = null;
    let notificationBadge = null;

    function ensureNotificationUI() {
        const btn = document.querySelector('.navbar-icon-btn.notification');
        if (!btn) return;
        const root = document.body;

        if (!notificationPanel) {
            notificationPanel = document.createElement('div');
            notificationPanel.style.cssText = [
                'position:fixed',
                'top:86px',
                'right:20px',
                'width:320px',
                'max-height:360px',
                'overflow:auto',
                'background:#fff',
                'border:1px solid #e5e7eb',
                'border-radius:12px',
                'box-shadow:0 12px 28px rgba(15,23,42,0.16)',
                'padding:10px',
                'z-index:9998',
                'display:none'
            ].join(';');
            root.appendChild(notificationPanel);
        }

        if (!notificationBadge) {
            notificationBadge = document.createElement('span');
            notificationBadge.style.cssText = [
                'position:absolute',
                'top:6px',
                'right:6px',
                'background:#ef4444',
                'color:#fff',
                'font-size:10px',
                'line-height:1',
                'padding:4px 6px',
                'border-radius:999px',
                'display:none'
            ].join(';');
            btn.style.position = 'relative';
            btn.appendChild(notificationBadge);
        }

        if (!btn.dataset.boundNotifications) {
            btn.dataset.boundNotifications = '1';
            btn.addEventListener('click', () => {
                const isOpen = notificationPanel.style.display === 'block';
                notificationPanel.style.display = isOpen ? 'none' : 'block';
            });
        }
    }

    function renderNotificationPanel() {
        ensureNotificationUI();
        if (!notificationPanel || !notificationBadge) return;
        const items = notificationItems.slice(0, 20);
        if (!items.length) {
            notificationPanel.innerHTML = '<div style="padding:8px 6px;color:#64748b;font-size:13px;">No notifications yet.</div>';
            notificationBadge.style.display = 'none';
            return;
        }

        notificationBadge.style.display = 'inline-block';
        notificationBadge.textContent = String(items.length);
        notificationPanel.innerHTML = items.map((item) => `
            <div style="padding:8px 6px;border-bottom:1px solid #f1f5f9;">
                <div style="font-size:12px;color:#334155;font-weight:600;">${item.level || 'INFO'}</div>
                <div style="font-size:13px;color:#0f172a;">${item.message || ''}</div>
                <div style="font-size:11px;color:#94a3b8;margin-top:2px;">${item.time || new Date().toLocaleTimeString()}</div>
            </div>
        `).join('');
    }

    const DataService = {
        baseURL: API_BASE_URL,
        get token() { return getToken(); },
        get user() { return getUser(); },
        get profilePicture() { return getProfilePicture(); },
        setSession,
        setUser,
        clearSession,
        guardAuth,
        guardRole,
        formatMonthLabel,
        nextMonths,

        async fetchWithAuth(endpoint, options = {}) {
            return request(endpoint, options);
        },

        async getExpenses(params = {}) {
            const query = new URLSearchParams(params).toString();
            return request(`/expenses${query ? `?${query}` : ''}`);
        },

        async getExpensesSummary() {
            return request('/expenses/summary');
        },

        async getPredictions(month) {
            const query = month ? `?month=${encodeURIComponent(month)}` : '';
            return request(`/predictions/latest${query}`);
        },

        async getNextThreePredictions() {
            return request('/predictions/next-3');
        },

        async getPredictionMetricsLatest(month, limit = 12) {
            const params = new URLSearchParams();
            if (month) params.set('month', month);
            if (limit) params.set('limit', String(limit));
            const query = params.toString();
            return request(`/predictions/metrics/latest${query ? `?${query}` : ''}`);
        },

        async generatePredictions(month) {
            return request('/predictions/generate', {
                method: 'POST',
                body: JSON.stringify({ month })
            });
        },

        async getBudgets(month) {
            const key = month || new Date().toISOString().slice(0, 7);
            return request(`/budgets?month=${encodeURIComponent(key)}`);
        },

        async saveBudget(payload) {
            return request('/budgets', {
                method: 'POST',
                body: JSON.stringify(payload)
            });
        },

        async syncBudgets(month) {
            return request(`/budgets/sync?month=${encodeURIComponent(month)}`, {
                method: 'PUT'
            });
        },

        async getAnalyticsDashboard() {
            return request('/analytics/dashboard');
        },

        async getAnalyticsMonthly() {
            return request('/analytics/monthly');
        },

        async getTrendPercent() {
            return request('/analytics/trend-percent');
        },

        async getTrends(params = {}) {
            const query = new URLSearchParams(params).toString();
            return request(`/analytics/trends${query ? `?${query}` : ''}`);
        },

        async getActivity() {
            return request('/activity');
        },

        async uploadFile(file) {
            const formData = new FormData();
            formData.append('file', file);
            return request('/expenses/upload', { method: 'POST', body: formData });
        },

        async getAdminDashboard() {
            return request('/admin/dashboard');
        },

        async getUserSettings() {
            return request('/user/settings');
        },

        async updateUserProfile(payload) {
            return request('/user/profile', {
                method: 'PUT',
                body: JSON.stringify(payload || {})
            });
        },

        async updateUserSettings(payload) {
            return request('/user/settings', {
                method: 'PUT',
                body: JSON.stringify(payload || {})
            });
        },

        async updateUserPassword(payload) {
            return request('/user/password', {
                method: 'PUT',
                body: JSON.stringify(payload || {})
            });
        },

        async revokeUserSessions() {
            return request('/user/sessions/revoke', {
                method: 'POST'
            });
        },

        async deactivateUserAccount() {
            return request('/user/account', {
                method: 'DELETE'
            });
        },

        initNavbarNotifications() {
            ensureNotificationUI();
            renderNotificationPanel();
        },

        pushNavbarNotifications(items = []) {
            ensureNotificationUI();
            const incoming = (Array.isArray(items) ? items : [])
                .filter((x) => x && x.message)
                .map((x) => ({
                    level: String(x.level || 'INFO').toUpperCase(),
                    message: String(x.message),
                    time: x.time || new Date().toLocaleTimeString()
                }));
            if (!incoming.length) return;
            const previousCount = notificationItems.length;
            notificationItems = [...incoming, ...notificationItems].slice(0, 40);
            renderNotificationPanel();
            if (notificationItems.length > previousCount) {
                // Sound intentionally disabled to avoid layout/audio side effects.
            }
        }
    };

    document.addEventListener('DOMContentLoaded', () => {
        applyProfilePicture();
    });

    window.DataService = DataService;
    window.NotificationService = NotificationService;
})();
