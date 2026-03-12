document.addEventListener('DOMContentLoaded', function () {
    const token = localStorage.getItem('token') || localStorage.getItem('access_token');
    const user = JSON.parse(localStorage.getItem('user') || '{}');
    if (token && !localStorage.getItem('token')) {
        localStorage.setItem('token', token);
    }
    if (!token || user.role !== 'admin') {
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

    const form = document.querySelector('.system-settings-page');
    const saveBtn = document.querySelector('.save-settings-btn');
    if (!form || !saveBtn) return;

    function findSettingToggle(labelText) {
        const items = form.querySelectorAll('.setting-item');
        for (const item of items) {
            const labelNode = item.querySelector('.setting-label');
            const text = (labelNode?.textContent || '').trim().toLowerCase();
            if (text === labelText.toLowerCase()) {
                return item.querySelector('input[type="checkbox"]');
            }
        }
        return null;
    }

    function findEmailCheckbox(labelText) {
        const options = form.querySelectorAll('.checkbox-option');
        for (const option of options) {
            const labelNode = option.querySelector('.checkbox-label');
            const text = (labelNode?.textContent || '').trim().toLowerCase();
            if (text === labelText.toLowerCase()) {
                return option.querySelector('input[type="checkbox"]');
            }
        }
        return null;
    }

    const controls = {
        maintenance_mode: findSettingToggle('Maintenance Mode'),
        dark_mode: findSettingToggle('Dark Mode'),
        max_import_file_size_mb: form.querySelector('.size-input'),
        two_factor_required: findSettingToggle('Two-Factor Authentication'),
        email_alert_general: findEmailCheckbox('Email Alert Settings'),
        email_alert_high_forecast_error: findEmailCheckbox('High Forecast Error'),
        email_alert_backup_failures: findEmailCheckbox('Backup Failures'),
        email_alert_system_errors: findEmailCheckbox('System Errors')
    };

    function fetchSettings() {
        fetch('/api/admin/settings', {
            headers: { Authorization: `Bearer ${token}` }
        })
            .then((response) => response.json())
            .then((data) => {
                if (data.error) {
                    alert(`Error loading settings: ${data.error}`);
                    return;
                }
                renderSettings(data);
            })
            .catch((error) => {
                console.error('Error fetching settings:', error);
                alert('Failed to load system settings.');
            });
    }

    function renderSettings(settings) {
        Object.entries(controls).forEach(([key, input]) => {
            if (!input || !(key in settings)) return;
            if (input.type === 'checkbox') {
                input.checked = String(settings[key]).toLowerCase() === 'true';
                return;
            }
            input.value = settings[key];
        });
    }

    function collectSettingsPayload() {
        const payload = {};
        Object.entries(controls).forEach(([key, input]) => {
            if (!input) return;
            if (input.type === 'checkbox') {
                payload[key] = input.checked ? 'true' : 'false';
                return;
            }
            payload[key] = String(input.value || '').trim();
        });
        return payload;
    }

    saveBtn.addEventListener('click', () => {
        const payload = collectSettingsPayload();
        if (!confirm('Are you sure you want to save these settings?')) return;

        fetch('/api/admin/settings', {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`
            },
            body: JSON.stringify(payload)
        })
            .then((response) => response.json())
            .then((result) => {
                if (result.error) {
                    alert(`Error: ${result.error}`);
                    return;
                }
                alert(result.message || 'Settings saved successfully.');
                fetchSettings();
            })
            .catch((error) => {
                console.error('Error saving settings:', error);
                alert('Failed to save settings.');
            });
    });

    fetchSettings();
});
