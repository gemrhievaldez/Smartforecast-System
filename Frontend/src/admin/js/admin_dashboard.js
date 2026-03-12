document.addEventListener('DOMContentLoaded', function () {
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

    fetch('/api/admin/dashboard-summary', {
        headers: {
            'Authorization': `Bearer ${token}`
        }
    })
    .then(response => {
        if (response.status === 401) {
            window.location.href = 'admin-login.html';
            return null;
        }
        return response.json();
    })
    .then(data => {
        if (!data) return;
        if (data.error) {
            console.error('Error fetching dashboard data:', data.error);
            return;
        }

        // Update cards
        document.getElementById('card-predicted-expenses').querySelector('.box-placeholder').textContent = data.total_active_users;
        
        const lastImportDate = data.last_import_date ? new Date(data.last_import_date).toLocaleString() : 'N/A';
        document.getElementById('card-top-category').querySelector('.box-placeholder').textContent = lastImportDate;

        document.getElementById('card-most-costly-product').querySelector('.box-placeholder').textContent = `${Math.round(data.forecast_accuracy)}%`;

        const lastBackupDate = data.last_backup ? new Date(data.last_backup).toLocaleString() : 'N/A';
        document.getElementById('card-overall-trend').querySelector('.box-placeholder').textContent = lastBackupDate;


        // Update forecast chart
        const forecastChartCtx = document.getElementById('forecastChart').getContext('2d');
        new Chart(forecastChartCtx, {
            type: 'line',
            data: {
                labels: data.forecast_chart.labels,
                datasets: [{
                    data: data.forecast_chart.values,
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

        // Update notifications
        const notificationsContainer = document.querySelector('.grid .card:nth-child(2)');
        notificationsContainer.innerHTML = '<h3>Recent Notifications</h3>'; // Clear existing notifications

        data.notifications.forEach(notification => {
            const notificationDiv = document.createElement('div');
            notificationDiv.className = 'notification success'; // Assuming all are success for now
            
            let details = '';
            if (notification.details) {
                try {
                    details = JSON.parse(notification.details);
                } catch (e) {
                    details = {};
                }
            }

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
    })
    .catch(error => {
        console.error('Error fetching dashboard summary:', error);
    });
});
