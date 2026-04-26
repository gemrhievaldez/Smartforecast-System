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
        console.error('No token found, redirecting to login');
        window.location.href = 'admin-login.html';
        return;
    }

    window.logout = function logout() {
        localStorage.removeItem('token');
        localStorage.removeItem('access_token');
        localStorage.removeItem('refresh_token');
        localStorage.removeItem('user');
        window.location.href = 'admin-login.html';
    };

    const intervalSelect = document.getElementById('forecast-interval');
    const subtitle = document.getElementById('forecast-subtitle');
    let forecastChart = null;

    function updateSubtitle(interval, hasData = true) {
        if (!subtitle) return;
        if (!hasData) {
            subtitle.textContent = 'No training data yet';
            return;
        }
        subtitle.textContent = interval === 'day'
            ? 'Daily accuracy percentage (last 30 days)'
            : 'Accuracy for next 3 forecast months';
    }

    function renderForecastChart(labels, values) {
        const canvas = document.getElementById('forecastChart');
        if (!canvas) return;
        const safeLabels = Array.isArray(labels) && labels.length ? labels : ['No data'];
        const safeValues = Array.isArray(values) && values.length ? values : [0];

        if (forecastChart) {
            forecastChart.data.labels = safeLabels;
            forecastChart.data.datasets[0].data = safeValues;
            forecastChart.update();
            return;
        }

        const ctx = canvas.getContext('2d');
        forecastChart = new Chart(ctx, {
            type: 'line',
            data: {
                labels: safeLabels,
                datasets: [{
                    data: safeValues,
                    fill: true,
                    borderColor: '#7b61ff',
                    backgroundColor: 'rgba(123,97,255,0.2)',
                    tension: 0.4
                }]
            },
            options: {
                plugins: { legend: { display: false } },
                scales: {
                    y: { beginAtZero: true, max: 100 }
                }
            }
        });
    }

    function updateCards(data) {
        const activeCard = document.getElementById('card-predicted-expenses');
        if (activeCard) {
            const valueEl = activeCard.querySelector('.box-placeholder');
            const subEl = activeCard.querySelector('p');
            if (valueEl) valueEl.textContent = data.total_active_users ?? 0;
            if (subEl) subEl.textContent = 'Active accounts in system';
        }

        const lastImportCard = document.getElementById('card-top-category');
        const lastImportDate = data.last_import_date ? new Date(data.last_import_date).toLocaleString() : null;
        if (lastImportCard) {
            const valueEl = lastImportCard.querySelector('.box-placeholder');
            const subEl = lastImportCard.querySelector('p, P');
            if (valueEl) valueEl.textContent = lastImportDate ? 'Successful' : 'No imports';
            if (subEl) subEl.textContent = lastImportDate ? `Last import: ${lastImportDate}` : 'Awaiting first import';
        }

        const accuracyCard = document.getElementById('card-most-costly-product');
        if (accuracyCard) {
            const valueEl = accuracyCard.querySelector('.box-placeholder');
            const subEl = accuracyCard.querySelector('p, P');
            const acc = Number(data.forecast_accuracy);
            const status = (data.forecast_accuracy_status || '').toLowerCase();
            const meta = data.forecast_accuracy_meta || {};

            if (status === 'ok' && Number.isFinite(acc)) {
                if (valueEl) valueEl.textContent = `${Math.round(acc)}%`;
                if (subEl) {
                    const parts = [];
                    if (meta.mape !== null && meta.mape !== undefined && Number.isFinite(Number(meta.mape))) {
                        parts.push(`MAPE ${Number(meta.mape).toFixed(2)}%`);
                    }
                    if (meta.categories) parts.push(`${meta.categories} categories`);
                    if (meta.target_month) parts.push(`for ${meta.target_month}`);
                    if (meta.last_trained) {
                        const when = new Date(meta.last_trained);
                        if (!Number.isNaN(when.getTime())) {
                            parts.push(`updated ${when.toLocaleDateString()}`);
                        }
                    }
                    subEl.textContent = parts.length ? parts.join(' | ') : 'Latest model score';
                }
            } else {
                if (valueEl) valueEl.textContent = 'N/A';
                if (subEl) {
                    subEl.textContent = status === 'insufficient_data'
                        ? 'Not enough training data yet'
                        : 'No training data yet';
                }
            }
        }

        const backupCard = document.getElementById('card-overall-trend');
        const lastBackupDate = data.last_backup ? new Date(data.last_backup).toLocaleString() : null;
        if (backupCard) {
            const valueEl = backupCard.querySelector('.box-placeholder');
            const subEl = backupCard.querySelector('p');
            if (valueEl) valueEl.textContent = lastBackupDate ? 'Successful' : 'No backups';
            if (subEl) subEl.textContent = lastBackupDate ? `Last backup: ${lastBackupDate}` : 'Backups not created yet';
        }
    }

    function updateNotifications(data) {
        const notificationsContainer = document.querySelector('.grid .card:nth-child(2)');
        if (!notificationsContainer) return;

        notificationsContainer.innerHTML = '<h3>Recent Notifications</h3>';
        if (!Array.isArray(data.notifications) || !data.notifications.length) {
            const empty = document.createElement('div');
            empty.className = 'notification';
            empty.textContent = 'No recent notifications.';
            notificationsContainer.appendChild(empty);
            return;
        }

        data.notifications.forEach(notification => {
            const notificationDiv = document.createElement('div');
            notificationDiv.className = 'notification success';
            const message = notification.message || `${notification.username} ${notification.action}`;
            const timeLabel = notification.timestamp
                ? new Date(notification.timestamp).toLocaleString()
                : '';
            notificationDiv.innerHTML = `
                <i class="iconsax" icon-name="info-circle"></i>
                ${message}${timeLabel ? ` <span class="notification-time">(${timeLabel})</span>` : ''}
            `;
            notificationsContainer.appendChild(notificationDiv);
        });
    }

    function loadSummary(interval) {
        const query = interval ? `?accuracy_interval=${encodeURIComponent(interval)}` : '';
        fetch(`${API_BASE}/admin/dashboard-summary${query}`, {
            headers: {
                'Authorization': `Bearer ${token}`
            }
        })
        .then(response => {
            if (response.status === 401) {
                window.location.href = 'admin-login.html';
                return null;
            }
            if (!response.ok) {
                throw new Error(`Request failed (${response.status})`);
            }
            return response.json();
        })
        .then(data => {
            if (!data) return;
            if (data.error) {
                console.error('Error fetching dashboard data:', data.error);
                return;
            }

            updateCards(data);

            const chartPayload = data.forecast_chart || {};
            const chartInterval = chartPayload.interval || interval || 'month';
            if (intervalSelect && intervalSelect.value !== chartInterval) {
                intervalSelect.value = chartInterval;
            }
            const hasChartData = Array.isArray(chartPayload.labels) && chartPayload.labels.length;
            updateSubtitle(chartInterval, hasChartData);
            renderForecastChart(chartPayload.labels, chartPayload.values);
            updateNotifications(data);
        })
        .catch(error => {
            console.error('Error fetching dashboard summary:', error);
        });
    }

    if (intervalSelect) {
        intervalSelect.addEventListener('change', () => {
            loadSummary(intervalSelect.value);
        });
    }

    const initialInterval = intervalSelect ? intervalSelect.value : 'month';
    loadSummary(initialInterval);
});
