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
    const CACHE_PREFIX = 'sf_api_cache_v1';
    const responseCache = new Map();
    const inflightRequests = new Map();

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

    function normalizeRoleLabel(role) {
        const text = String(role || '').trim().toLowerCase();
        if (!text) return '';
        if (text === 'businessowner') return 'Business Owner';
        if (text === 'staff') return 'Staff';
        if (text === 'admin') return 'Admin';
        return text.replace(/\b\w/g, (m) => m.toUpperCase());
    }

    function ensureNavbarProfileStyle() {
        if (document.getElementById('sf-navbar-profile-style')) return;
        const style = document.createElement('style');
        style.id = 'sf-navbar-profile-style';
        style.textContent = [
            '.navbar-profile-info{display:flex;flex-direction:column;align-items:flex-end;gap:2px;margin-right:6px;min-width:0;}',
            '.navbar-profile-name{font-size:13px;font-weight:600;color:#1f2936;max-width:140px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
            '.navbar-profile-role{font-size:11px;color:#798eae;letter-spacing:0.02em;text-transform:uppercase;}',
            '@media (max-width:900px){.navbar-profile-info{display:none;}}'
        ].join('');
        document.head.appendChild(style);
    }

    function ensureNavbarProfileContainer() {
        const rightSection = document.querySelector('.navbar-section--right');
        if (!rightSection) return null;
        let info = rightSection.querySelector('.navbar-profile-info');
        if (info) return info;

        ensureNavbarProfileStyle();
        info = document.createElement('div');
        info.className = 'navbar-profile-info';
        info.innerHTML = `
            <div class="navbar-profile-name">User</div>
            <div class="navbar-profile-role">Staff</div>
        `;

        const profileNode = rightSection.querySelector('.modern-profile');
        if (profileNode) {
            rightSection.insertBefore(info, profileNode);
        } else {
            rightSection.appendChild(info);
        }
        return info;
    }

    function applyProfileIdentity() {
        const info = ensureNavbarProfileContainer();
        if (!info) return;
        const user = getUser() || {};
        const name = user.full_name || user.username || user.email || 'User';
        const roleLabel = normalizeRoleLabel(user.role) || 'Staff';
        const nameNode = info.querySelector('.navbar-profile-name');
        const roleNode = info.querySelector('.navbar-profile-role');
        if (nameNode) nameNode.textContent = name;
        if (roleNode) roleNode.textContent = roleLabel;
    }

    function applyProfilePicture() {
        const src = getProfilePicture();
        if (src) {
            document.querySelectorAll('.modern-profile img').forEach((img) => {
                img.src = src;
            });
        }
        applyProfileIdentity();
    }

    function observeProfilePicture() {
        if (!window.MutationObserver) return;
        const observer = new MutationObserver((mutations) => {
            const src = getProfilePicture();
            if (!src) return;
            let found = false;
            mutations.forEach((mutation) => {
                mutation.addedNodes.forEach((node) => {
                    if (!(node instanceof Element)) return;
                    if (node.matches && node.matches('.modern-profile img')) {
                        node.src = src;
                        found = true;
                        return;
                    }
                    const img = node.querySelector?.('.modern-profile img');
                    if (img) {
                        img.src = src;
                        found = true;
                    }
                });
            });
            if (found) applyProfileIdentity();
        });
        observer.observe(document.body, { childList: true, subtree: true });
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

    function getCacheStorageKey(key) {
        return `${CACHE_PREFIX}:${key}`;
    }

    function readCachedResponse(key, maxAgeMs) {
        if (!key || !maxAgeMs) return null;

        const now = Date.now();
        const memoryEntry = responseCache.get(key);
        if (memoryEntry) {
            if ((now - Number(memoryEntry.ts || 0)) <= maxAgeMs) {
                return memoryEntry.data;
            }
            responseCache.delete(key);
        }

        try {
            const raw = sessionStorage.getItem(getCacheStorageKey(key));
            if (!raw) return null;

            const stored = JSON.parse(raw);
            if (!stored || (now - Number(stored.ts || 0)) > maxAgeMs) {
                sessionStorage.removeItem(getCacheStorageKey(key));
                return null;
            }

            responseCache.set(key, stored);
            return stored.data;
        } catch (_err) {
            return null;
        }
    }

    function writeCachedResponse(key, data) {
        if (!key) return data;

        const entry = { ts: Date.now(), data };
        responseCache.set(key, entry);

        try {
            sessionStorage.setItem(getCacheStorageKey(key), JSON.stringify(entry));
        } catch (_err) {}

        return data;
    }

    function clearCachedResponses() {
        responseCache.clear();
        try {
            for (let index = sessionStorage.length - 1; index >= 0; index -= 1) {
                const key = sessionStorage.key(index);
                if (key && key.startsWith(`${CACHE_PREFIX}:`)) {
                    sessionStorage.removeItem(key);
                }
            }
        } catch (_err) {}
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
        const { cacheTtlMs = 0, ...fetchOptions } = options || {};
        const method = String(fetchOptions.method || 'GET').toUpperCase();
        const canCache = method === 'GET' && cacheTtlMs > 0;
        const cacheKey = canCache ? `${method}:${endpoint}` : '';

        if (canCache) {
            const cached = readCachedResponse(cacheKey, cacheTtlMs);
            if (cached) return cached;

            const inflight = inflightRequests.get(cacheKey);
            if (inflight) return inflight;
        }

        const performRequest = async function doRequest(allowAuthRetry) {
            for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
                try {
                    const headers = { ...(fetchOptions.headers || {}) };
                    const isFormData = fetchOptions.body instanceof FormData;
                    if (!isFormData && !headers['Content-Type']) {
                        headers['Content-Type'] = 'application/json';
                    }
                    const accessToken = getToken();
                    if (accessToken) headers.Authorization = `Bearer ${accessToken}`;

                    const response = await fetchWithTimeout(`${API_BASE_URL}${endpoint}`, {
                        ...fetchOptions,
                        headers
                    });

                    if (response.status === 401 && allowAuthRetry) {
                        const refreshed = await refreshAccessToken();
                        if (refreshed) {
                            return doRequest(false);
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

                    const payload = response.status === 204 ? {} : await response.json();
                    if (canCache) return writeCachedResponse(cacheKey, payload);
                    if (method !== 'GET') clearCachedResponses();
                    return payload;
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
        };

        const pending = performRequest(retryOnAuth).finally(() => {
            if (canCache) inflightRequests.delete(cacheKey);
        });

        if (canCache) inflightRequests.set(cacheKey, pending);
        return pending;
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
    const NOTIFICATION_STORE_KEY = 'sf_nav_notifications_v1';
    let notificationsLoaded = false;

    function ensureNotificationPanelStyle() {
        if (document.getElementById('sf-notification-style')) return;
        const style = document.createElement('style');
        style.id = 'sf-notification-style';
        style.textContent = [
            '.sf-notification-panel{font-family:inherit;}',
            '.sf-notification-header{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 6px 10px;border-bottom:1px solid #f1f5f9;margin-bottom:6px;}',
            '.sf-notification-title{font-size:13px;font-weight:700;color:#0f172a;}',
            '.sf-mark-all{border:1px solid #e2e8f0;background:#f8fafc;color:#334155;font-size:10px;font-weight:700;letter-spacing:0.08em;border-radius:999px;padding:4px 8px;cursor:pointer;display:inline-flex;align-items:center;gap:6px;}',
            '.sf-mark-all:disabled{opacity:0.55;cursor:not-allowed;}',
            '.sf-mark-all .hover-text{display:none;}',
            '.sf-mark-all:hover .default-text{display:none;}',
            '.sf-mark-all:hover .hover-text{display:inline;}',
            '.sf-notification-list{display:flex;flex-direction:column;gap:6px;}',
            '.sf-notification-item{padding:8px 6px;border-bottom:1px solid #f1f5f9;cursor:pointer;transition:transform 0.2s ease, opacity 0.2s ease;background:#fff;touch-action:pan-y;}',
            '.sf-notification-item:last-child{border-bottom:none;}',
            '.sf-notification-level{font-size:11px;color:#334155;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;}',
            '.sf-notification-message{font-size:13px;color:#0f172a;margin-top:2px;}',
            '.sf-notification-time{font-size:11px;color:#94a3b8;margin-top:2px;}',
            '.sf-notification-empty{padding:10px 6px;color:#64748b;font-size:13px;}',
            '.sf-notification-swipe{opacity:0;transform:translateX(-120%);}',
            '.sf-notification-focus{outline:2px solid #93c5fd;outline-offset:4px;border-radius:10px;}'
        ].join('');
        document.head.appendChild(style);
    }

    function loadNotificationStore() {
        if (notificationsLoaded) return;
        notificationsLoaded = true;
        try {
            const raw = localStorage.getItem(NOTIFICATION_STORE_KEY);
            const parsed = raw ? JSON.parse(raw) : [];
            if (Array.isArray(parsed)) {
                notificationItems = parsed.map((item) => ({
                    ...item,
                    id: item?.id || `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`
                }));
            }
        } catch (_err) {
            notificationItems = [];
        }
    }

    function saveNotificationStore() {
        localStorage.setItem(NOTIFICATION_STORE_KEY, JSON.stringify(notificationItems));
    }

    function ensureNotificationUI() {
        const btn = document.querySelector('.navbar-icon-btn.notification');
        if (!btn) return;
        const root = document.body;
        ensureNotificationPanelStyle();

        if (!notificationPanel) {
            notificationPanel = document.createElement('div');
            notificationPanel.className = 'sf-notification-panel';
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

    function removeNotificationById(id) {
        if (!id) return;
        notificationItems = notificationItems.filter((item) => String(item.id) !== String(id));
        saveNotificationStore();
        renderNotificationPanel();
    }

    function clearNotifications() {
        notificationItems = [];
        saveNotificationStore();
        renderNotificationPanel();
    }

    function handleNotificationTarget(item) {
        if (!item) return;
        const href = item.href || '';
        const target = item.target || '';
        if (href) {
            window.location.href = href;
            return;
        }
        if (target) {
            const node = document.querySelector(target);
            if (node) {
                node.scrollIntoView({ behavior: 'smooth', block: 'start' });
                node.classList.add('sf-notification-focus');
                setTimeout(() => node.classList.remove('sf-notification-focus'), 1400);
            }
        }
    }

    function bindSwipeDismiss(node) {
        let startX = 0;
        let deltaX = 0;
        let active = false;

        const reset = () => {
            node.style.transition = 'transform 0.2s ease';
            node.style.transform = 'translateX(0)';
            deltaX = 0;
        };

        node.addEventListener('pointerdown', (event) => {
            startX = event.clientX;
            deltaX = 0;
            active = true;
            node.style.transition = 'none';
            node.setPointerCapture(event.pointerId);
        });

        node.addEventListener('pointermove', (event) => {
            if (!active) return;
            deltaX = event.clientX - startX;
            if (deltaX < 0) {
                node.style.transform = `translateX(${deltaX}px)`;
            }
        });

        const endSwipe = () => {
            if (!active) return;
            active = false;
            if (deltaX < -80) {
                node.classList.add('sf-notification-swipe');
                const id = node.dataset.id;
                setTimeout(() => removeNotificationById(id), 180);
            } else {
                reset();
            }
        };

        node.addEventListener('pointerup', endSwipe);
        node.addEventListener('pointercancel', endSwipe);
        node.addEventListener('mouseleave', () => {
            if (active) endSwipe();
        });
    }

    function renderNotificationPanel() {
        ensureNotificationUI();
        if (!notificationPanel || !notificationBadge) return;
        const items = notificationItems.slice(0, 20);

        notificationBadge.style.display = items.length ? 'inline-block' : 'none';
        if (items.length) notificationBadge.textContent = String(items.length);

        const listHtml = items.length
            ? items.map((item) => `
                <div class="sf-notification-item" data-id="${item.id || ''}" data-href="${item.href || ''}" data-target="${item.target || ''}">
                    <div class="sf-notification-level">${item.level || 'INFO'}</div>
                    <div class="sf-notification-message">${item.message || ''}</div>
                    <div class="sf-notification-time">${item.time || new Date().toLocaleTimeString()}</div>
                </div>
            `).join('')
            : '<div class="sf-notification-empty">No notifications yet.</div>';

        notificationPanel.innerHTML = `
            <div class="sf-notification-header">
                <div class="sf-notification-title">Notifications</div>
                <button class="sf-mark-all" ${items.length ? '' : 'disabled'}>
                    <span class="default-text">MARK ALL READ</span>
                    <span class="hover-text">MARK AS READ</span>
                </button>
            </div>
            <div class="sf-notification-list">${listHtml}</div>
        `;

        const markAllBtn = notificationPanel.querySelector('.sf-mark-all');
        if (markAllBtn) {
            markAllBtn.addEventListener('click', () => {
                clearNotifications();
            });
        }

        const nodes = notificationPanel.querySelectorAll('.sf-notification-item');
        nodes.forEach((node) => {
            bindSwipeDismiss(node);
            node.addEventListener('click', () => {
                const id = node.dataset.id;
                const item = notificationItems.find((n) => String(n.id) === String(id));
                if (item) handleNotificationTarget(item);
            });
        });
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
            return request(`/expenses${query ? `?${query}` : ''}`, { cacheTtlMs: 20000 });
        },

        async getExpensesSummary() {
            return request('/expenses/summary', { cacheTtlMs: 20000 });
        },

        async getPredictions(month) {
            const query = month ? `?month=${encodeURIComponent(month)}` : '';
            return request(`/predictions/latest${query}`, { cacheTtlMs: 25000 });
        },


        async getNextThreePredictions() {
            return request('/predictions/next-3', { cacheTtlMs: 25000 });
        },

        async getNextFivePredictions() {
            return request('/predictions/next-5', { cacheTtlMs: 25000 });
        },


        async getMLMetrics(month = '', limit = 24) {
            const params = new URLSearchParams({ limit: String(limit) });
            if (month) params.set('month', month);
            const query = params.toString();
            return request(`/ml/metrics/history?${query}`, { cacheTtlMs: 30000 });
        },

        async getPredictionMetricsLatest(month, limit = 12) {
            const params = new URLSearchParams();
            if (month) params.set('month', month);
            if (limit) params.set('limit', String(limit));
            const query = params.toString();
            return request(`/predictions/metrics/latest${query ? `?${query}` : ''}`, { cacheTtlMs: 30000 });
        },

        async generatePredictions(month) {
            return request('/predictions/generate', {
                method: 'POST',
                body: JSON.stringify({ month })
            });
        },

        async getBudgets(month) {
            const key = month || new Date().toISOString().slice(0, 7);
            return request(`/budgets?month=${encodeURIComponent(key)}`, { cacheTtlMs: 15000 });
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
            return request('/analytics/dashboard', { cacheTtlMs: 20000 });
        },

        async getAnalyticsMonthly() {
            return request('/analytics/monthly', { cacheTtlMs: 20000 });
        },

        async getTrendPercent() {
            return request('/analytics/trend-percent', { cacheTtlMs: 15000 });
        },

        async getTrends(params = {}) {
            const query = new URLSearchParams(params).toString();
            return request(`/analytics/trends${query ? `?${query}` : ''}`, { cacheTtlMs: 20000 });
        },

        async getActivity() {
            return request('/activity', { cacheTtlMs: 15000 });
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
            loadNotificationStore();
            ensureNotificationUI();
            renderNotificationPanel();
        },

        pushNavbarNotifications(items = []) {
            ensureNotificationUI();
            const incoming = (Array.isArray(items) ? items : [])
                .filter((x) => x && x.message)
                .map((x) => ({
                    id: String(x.id || `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`),
                    level: String(x.level || 'INFO').toUpperCase(),
                    message: String(x.message),
                    time: x.time || new Date().toLocaleTimeString(),
                    href: x.href || x.link || '',
                    target: x.target || ''
                }));
            if (!incoming.length) return;
            const previousCount = notificationItems.length;
            notificationItems = [...incoming, ...notificationItems].slice(0, 40);
            saveNotificationStore();
            renderNotificationPanel();
            if (notificationItems.length > previousCount) {
                // Sound intentionally disabled to avoid layout/audio side effects.
            }
        }
    };

    document.addEventListener('DOMContentLoaded', () => {
        applyProfilePicture();
        setTimeout(() => {
            applyProfilePicture();
        }, 50);
        if (document.querySelector('.navbar-icon-btn.notification')) {
            DataService.initNavbarNotifications();
        }
        observeProfilePicture();
    });

    window.addEventListener('storage', (event) => {
        if (!event || !event.key) return;
        if (event.key === 'profile_picture' || event.key === 'user') {
            applyProfilePicture();
        }
    });

    window.DataService = DataService;
    window.NotificationService = NotificationService;
})();
