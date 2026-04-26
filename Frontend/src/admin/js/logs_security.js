document.addEventListener('DOMContentLoaded', function () {
    const API_BASE = (function resolveApiBase() {
        const configured = window.SMARTFORECAST_API_BASE || localStorage.getItem('SMARTFORECAST_API_BASE');
        if (configured) return String(configured).replace(/\/+$/, '') + '/api';
        const rawProtocol = window.location.protocol || 'http:';
        const protocol = (rawProtocol === 'http:' || rawProtocol === 'https:') ? rawProtocol : 'http:';
        const host = window.location.hostname || 'localhost';
        return `${protocol}//${host}:8001/api`;
    })();

    const token = localStorage.getItem('token') || localStorage.getItem('access_token');
    const user = JSON.parse(localStorage.getItem('user') || '{}');
    if (token && !localStorage.getItem('token')) {
        localStorage.setItem('token', token);
    }
    if (!token || user.role !== 'admin') {
        window.location.href = 'admin-login.html';
        return;
    }

    const loginBody = document.getElementById('login-activity-body');
    const loginSearch = document.getElementById('login-search');
    const loginFilter = document.getElementById('login-filter');
    const changesList = document.getElementById('changes-log-list');
    const changesSearch = document.getElementById('changes-search');
    const changesFilter = document.getElementById('changes-filter');

    let loginLogs = [];
    let changeLogs = [];

    const actionLabels = {
        expenses_uploaded: 'Import Processed',
        expenses_upload_failed: 'Import Failed',
        expense_added: 'Expense Added',
        expense_updated: 'Expense Updated',
        expense_deleted: 'Expense Deleted',
        budget_created: 'Budget Created',
        budget_updated: 'Budget Updated',
        budget_deleted: 'Budget Deleted',
        budgets_synced: 'Budget Synced',
        predictions_rerun: 'Predictions Re-ran',
        backup_created: 'Backup Created',
        backup_restored: 'Backup Restored',
        backup_deleted: 'Backup Deleted',
        user_created: 'User Created',
        user_updated: 'User Updated',
        user_deleted: 'User Deleted',
        profile_updated: 'Profile Updated',
        user_settings_updated: 'Settings Updated',
        settings_updated: 'Settings Updated',
        password_reset_request: 'Password Reset Requested',
        password_reset_complete: 'Password Reset Completed',
        login: 'Login Activity'
    };

    const actionCategories = {
        expenses_uploaded: 'Import',
        expenses_upload_failed: 'Import',
        backup_created: 'Backup',
        backup_restored: 'Backup',
        backup_deleted: 'Backup',
        settings_updated: 'Settings',
        user_settings_updated: 'Settings',
        user_created: 'Users actions',
        user_updated: 'Users actions',
        user_deleted: 'Users actions',
        profile_updated: 'Users actions',
        password_reset_request: 'Users actions',
        password_reset_complete: 'Users actions'
    };

    const actionLinks = {
        user_created: { label: 'User Management', href: 'Users_Management.html' },
        user_updated: { label: 'User Management', href: 'Users_Management.html' },
        user_deleted: { label: 'User Management', href: 'Users_Management.html' },
        expenses_uploaded: { label: 'Import Management', href: 'Import_Management.html' },
        expenses_upload_failed: { label: 'Import Management', href: 'Import_Management.html' },
        backup_created: { label: 'Backup System', href: 'Backup & Restore.html' },
        backup_restored: { label: 'Backup System', href: 'Backup & Restore.html' },
        backup_deleted: { label: 'Backup System', href: 'Backup & Restore.html' },
        settings_updated: { label: 'System Settings', href: 'System_Settings.html' }
    };

    function parseDetails(details) {
        if (!details) return {};
        if (typeof details === 'object') return details;
        try {
            return JSON.parse(details);
        } catch (_err) {
            return {};
        }
    }

    function formatTimestamp(ts) {
        if (!ts) return '-';
        const parsed = new Date(ts);
        if (Number.isNaN(parsed.getTime())) return String(ts);
        return parsed.toLocaleString();
    }

    function formatLocation(ip) {
        if (!ip) return '-';
        if (ip === '127.0.0.1' || ip === '::1') return 'Localhost';
        return 'Unknown';
    }

    function renderLoginTable() {
        if (!loginBody) return;
        const term = String(loginSearch?.value || '').toLowerCase();
        const statusFilter = String(loginFilter?.value || 'All Status').toLowerCase();

        const filtered = loginLogs.filter((log) => {
            const matchesTerm = !term || log.user.toLowerCase().includes(term) || log.ip.toLowerCase().includes(term);
            const matchesStatus = statusFilter === 'all status'
                || (statusFilter === 'success' && log.status === 'success')
                || (statusFilter === 'failed' && log.status === 'failed');
            return matchesTerm && matchesStatus;
        });

        loginBody.innerHTML = '';
        if (!filtered.length) {
            const row = document.createElement('tr');
            row.innerHTML = '<td colspan="5">No login activity found.</td>';
            loginBody.appendChild(row);
            return;
        }

        filtered.forEach((log) => {
            const row = document.createElement('tr');
            row.innerHTML = `
                <td>${log.user}</td>
                <td>${log.ip || '-'}</td>
                <td>${log.time}</td>
                <td>
                    <span class="status-badge ${log.status}">
                        <i class="iconsax" type="bold" icon="${log.status === 'success' ? 'tick-circle' : 'x-circle'}"></i>
                        ${log.status === 'success' ? 'Success' : 'Failed'}
                    </span>
                </td>
                <td>${log.location}</td>
            `;
            loginBody.appendChild(row);
        });
    }

    function renderChangesList() {
        if (!changesList) return;
        const term = String(changesSearch?.value || '').toLowerCase();
        const categoryFilter = String(changesFilter?.value || 'All Status').toLowerCase();

        const filtered = changeLogs.filter((log) => {
            const matchesTerm = !term
                || log.user.toLowerCase().includes(term)
                || log.title.toLowerCase().includes(term)
                || log.description.toLowerCase().includes(term);
            const matchesCategory = categoryFilter === 'all status'
                || log.category.toLowerCase() === categoryFilter;
            return matchesTerm && matchesCategory;
        });

        changesList.innerHTML = '';
        if (!filtered.length) {
            const empty = document.createElement('div');
            empty.className = 'change-log-item';
            empty.innerHTML = `
                <div class="change-log-content">
                    <div class="change-log-title">No activity found</div>
                    <div class="change-log-meta">Try adjusting the filters.</div>
                </div>
            `;
            changesList.appendChild(empty);
            return;
        }

        filtered.forEach((log) => {
            const item = document.createElement('div');
            item.className = 'change-log-item';
            const link = actionLinks[log.action];
            item.innerHTML = `
                <i class="iconsax expand-icon" type="linear" icon="arrow-down-2"></i>
                <div class="change-log-content">
                    <div class="change-log-header">
                        <h4 class="change-log-title">${log.title}</h4>
                    </div>
                    <div class="change-log-meta">by ${log.user} | ${log.time}</div>
                    <div class="change-log-description">${log.description}</div>
                    ${link ? '<button class="action-link-btn"></button>' : ''}
                </div>
            `;
            if (link) {
                const btn = item.querySelector('.action-link-btn');
                if (btn) {
                    btn.textContent = link.label;
                    btn.dataset.href = link.href;
                }
            }
            changesList.appendChild(item);
        });

        changesList.querySelectorAll('.action-link-btn').forEach((btn) => {
            btn.addEventListener('click', (e) => {
                const href = e.currentTarget.getAttribute('data-href');
                if (href) window.location.href = href;
            });
        });
    }

    function mapLoginLogs(rawLogs) {
        return rawLogs
            .filter((log) => String(log.action || '').toLowerCase().includes('login'))
            .map((log) => {
                const details = parseDetails(log.details);
                const status = String(log.action || '').toLowerCase().includes('fail') ? 'failed' : 'success';
                const ip = log.ip_address || details.ip || details.ip_address || '-';
                return {
                    user: log.username || 'Unknown',
                    ip: ip,
                    time: formatTimestamp(log.timestamp),
                    status,
                    location: formatLocation(ip)
                };
            });
    }

    function mapChangeLogs(rawLogs) {
        return rawLogs
            .filter((log) => !String(log.action || '').toLowerCase().includes('login'))
            .map((log) => {
                const details = parseDetails(log.details);
                const action = String(log.action || '').trim();
                const title = actionLabels[action] || action.replace(/_/g, ' ').toUpperCase();
                const category = actionCategories[action] || 'Users actions';

                let description = '';
                if (action === 'expenses_uploaded' && details.filename) {
                    description = `Imported ${details.filename}${details.count ? ` (${details.count} rows)` : ''}`;
                } else if (action === 'expenses_upload_failed') {
                    description = details.error || 'Expense import failed.';
                } else if (action.startsWith('user_') && details.email) {
                    description = `User: ${details.email}`;
                } else if (action.includes('backup') && details.backup_name) {
                    description = `Backup: ${details.backup_name}`;
                } else if (details && Object.keys(details).length) {
                    description = JSON.stringify(details);
                } else {
                    description = 'System activity recorded.';
                }

                return {
                    action,
                    title,
                    category,
                    user: log.username || 'System',
                    time: formatTimestamp(log.timestamp),
                    description
                };
            });
    }

    function fetchLogs() {
        fetch(`${API_BASE}/admin/logs?limit=200`, {
            headers: { 'Authorization': `Bearer ${token}` }
        })
        .then((response) => {
            if (response.status === 401) {
                window.location.href = 'admin-login.html';
                return null;
            }
            return response.json();
        })
        .then((data) => {
            if (!data || data.error) {
                throw new Error(data?.error || 'Failed to load logs.');
            }
            const rawLogs = Array.isArray(data.logs) ? data.logs : [];
            loginLogs = mapLoginLogs(rawLogs);
            changeLogs = mapChangeLogs(rawLogs);
            renderLoginTable();
            renderChangesList();
        })
        .catch((err) => {
            console.error('Logs fetch error:', err);
            if (loginBody) {
                loginBody.innerHTML = '<tr><td colspan="5">Unable to load activity logs.</td></tr>';
            }
            if (changesList) {
                changesList.innerHTML = '<div class="change-log-item"><div class="change-log-content"><div class="change-log-title">Unable to load activity logs.</div></div></div>';
            }
        });
    }

    if (loginSearch) loginSearch.addEventListener('input', renderLoginTable);
    if (loginFilter) loginFilter.addEventListener('change', renderLoginTable);
    if (changesSearch) changesSearch.addEventListener('input', renderChangesList);
    if (changesFilter) changesFilter.addEventListener('change', renderChangesList);

    fetchLogs();
});
