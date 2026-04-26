// Settings Page JavaScript
document.addEventListener('DOMContentLoaded', function () {
    if (window.DataService && !DataService.guardAuth()) return;

    const ACCOUNT_FALLBACK_IMAGE = 'https://i.pravatar.cc/150?img=12';
    const NAVBAR_FALLBACK_IMAGE = 'https://i.pravatar.cc/40';
    const fullNameInput = document.getElementById('full-name');
    const emailInput = document.getElementById('email');
    const roleInput = document.getElementById('role');
    const profileImageNode = document.querySelector('.profile-picture img');
    const navbarImageNode = document.querySelector('.modern-profile img');
    let pendingProfilePicture = '';
    if (roleInput) roleInput.readOnly = true;

    function notifySuccess(message) {
        if (window.NotificationService) {
            NotificationService.success(message);
            return;
        }
        alert(message);
    }

    function notifyError(message) {
        if (window.NotificationService) {
            NotificationService.error(message);
            return;
        }
        alert(message);
    }

    function toBool(value) {
        if (typeof value === 'boolean') return value;
        const text = String(value || '').trim().toLowerCase();
        return text === '1' || text === 'true' || text === 'yes' || text === 'on';
    }

    function applyProfileImages(src) {
        const safeSrc = src || '';
        if (profileImageNode) profileImageNode.src = safeSrc || ACCOUNT_FALLBACK_IMAGE;
        if (navbarImageNode) navbarImageNode.src = safeSrc || NAVBAR_FALLBACK_IMAGE;
    }

    function updateLocalUser(profilePatch) {
        if (!window.DataService || !DataService.setUser) return;
        DataService.setUser(profilePatch || {});
    }

    function setActiveButtonByText(buttonGroup, labelText) {
        if (!buttonGroup || !labelText) return;
        const normalizedLabel = String(labelText).trim().toLowerCase();
        const buttons = buttonGroup.querySelectorAll('.option-btn');
        let matched = false;
        buttons.forEach((btn) => {
            const isMatch = btn.textContent.trim().toLowerCase() === normalizedLabel;
            btn.classList.toggle('active', isMatch);
            if (isMatch) matched = true;
        });
        if (!matched && buttons[0]) {
            buttons.forEach((btn, idx) => btn.classList.toggle('active', idx === 0));
        }
    }

    function getActiveButtonText(buttonGroup, fallback = '') {
        const active = buttonGroup?.querySelector('.option-btn.active');
        return active ? active.textContent.trim() : fallback;
    }

    function normalizeNotificationKey(title) {
        const map = {
            'email alerts': 'notification_email_alerts',
            'system notifications': 'notification_system_notifications',
            'predictive expense alerts': 'notification_predictive_expense_alerts',
            'import confirmation': 'notification_import_confirmation'
        };
        return map[String(title || '').trim().toLowerCase()] || '';
    }

    function collectNotificationSettings() {
        const payload = {};
        document.querySelectorAll('.notification-item').forEach((item) => {
            const title = item.querySelector('h3')?.textContent || '';
            const key = normalizeNotificationKey(title);
            if (!key) return;
            const toggle = item.querySelector('input[type="checkbox"]');
            payload[key] = toggle?.checked ? 'true' : 'false';
        });
        return payload;
    }

    function applyNotificationSettings(settings) {
        document.querySelectorAll('.notification-item').forEach((item) => {
            const title = item.querySelector('h3')?.textContent || '';
            const key = normalizeNotificationKey(title);
            if (!key || !(key in settings)) return;
            const toggle = item.querySelector('input[type="checkbox"]');
            if (toggle) toggle.checked = toBool(settings[key]);
        });
    }

    function collectThemeSettings() {
        const groups = document.querySelectorAll('#theme-content .button-group');
        const themeGroup = groups[0];
        const fontGroup = groups[1];
        return {
            theme_mode: getActiveButtonText(themeGroup, 'Dark Mode'),
            font_size: getActiveButtonText(fontGroup, 'Default'),
            accent_color: document.getElementById('accent-color')?.value || 'Blue'
        };
    }

    function applyThemeSettings(settings) {
        const groups = document.querySelectorAll('#theme-content .button-group');
        setActiveButtonByText(groups[0], settings.theme_mode || 'Dark Mode');
        setActiveButtonByText(groups[1], settings.font_size || 'Default');
        const accentSelect = document.getElementById('accent-color');
        if (accentSelect && settings.accent_color) {
            accentSelect.value = settings.accent_color;
        }
    }

    function collectSystemSettings() {
        const exportGroup = document.querySelector('#system-content .button-group');
        return {
            default_date_range: document.getElementById('date-range')?.value || 'Latest Imported Expense Month (Recommended)',
            default_forecast_view: document.getElementById('forecast-view')?.value || 'Area Chart',
            default_export_format: getActiveButtonText(exportGroup, 'PDF')
        };
    }

    function applySystemSettings(settings) {
        const dateRangeSelect = document.getElementById('date-range');
        const forecastViewSelect = document.getElementById('forecast-view');
        const exportGroup = document.querySelector('#system-content .button-group');

        if (dateRangeSelect && settings.default_date_range) dateRangeSelect.value = settings.default_date_range;
        if (forecastViewSelect && settings.default_forecast_view) forecastViewSelect.value = settings.default_forecast_view;
        setActiveButtonByText(exportGroup, settings.default_export_format || 'PDF');
    }

    async function setupNavbarForecastMonths() {
        if (!window.DataService) return;
        const select = document.getElementById('dashboard-date-range');
        if (!select) return;

        let months = [];
        try {
            const payload = await DataService.getNextThreePredictions();
            months = Array.isArray(payload.months) ? payload.months : [];
        } catch (_err) {}
        if (!months.length) {
            months = DataService.nextMonths(new Date().toISOString().slice(0, 7), 3);
        }

        const monthMap = {};
        select.innerHTML = '';
        months.forEach((month, index) => {
            const option = document.createElement('option');
            const label = DataService.formatMonthLabel(month);
            option.value = label;
            option.textContent = `${label}${index === 0 ? ' (Forecast)' : ''}`;
            monthMap[label] = month;
            select.appendChild(option);
        });

        const stored = localStorage.getItem('selectedDateRange');
        if (stored && monthMap[stored]) {
            select.value = stored;
        } else if (select.options[0]) {
            select.value = select.options[0].value;
            localStorage.setItem('selectedDateRange', select.value);
        }

        if (!select.dataset.boundDateRange) {
            select.dataset.boundDateRange = '1';
            select.addEventListener('change', () => {
                localStorage.setItem('selectedDateRange', select.value);
            });
        }
    }

    async function saveSettingsPayload(payload, successMessage) {
        if (!window.DataService || !DataService.updateUserSettings) {
            throw new Error('Settings API is unavailable.');
        }
        await DataService.updateUserSettings(payload);
        notifySuccess(successMessage);
    }

    async function persistProfile(successMessage) {
        if (!window.DataService || !DataService.updateUserProfile) {
            throw new Error('Profile API is unavailable.');
        }
        const full_name = String(fullNameInput?.value || '').trim();
        const email = String(emailInput?.value || '').trim();
        if (!full_name) throw new Error('Full name is required.');
        if (!email) throw new Error('Email is required.');

        const response = await DataService.updateUserProfile({
            full_name,
            email,
            profile_picture: pendingProfilePicture || ''
        });
        const profile = response?.profile || {};
        pendingProfilePicture = profile.profile_picture || pendingProfilePicture || '';
        applyProfileImages(pendingProfilePicture);
        if (roleInput) roleInput.value = profile.role || roleInput.value;
        updateLocalUser(profile);
        notifySuccess(successMessage);
    }

    async function loadUserSettings() {
        const localUser = (window.DataService && DataService.user) ? DataService.user : {};
        if (fullNameInput && localUser.full_name) fullNameInput.value = localUser.full_name;
        if (emailInput && localUser.email) emailInput.value = localUser.email;
        if (roleInput && localUser.role) roleInput.value = localUser.role;
        pendingProfilePicture = localUser.profile_picture || localStorage.getItem('profile_picture') || '';
        applyProfileImages(pendingProfilePicture);

        if (!window.DataService || !DataService.getUserSettings) return;

        try {
            const payload = await DataService.getUserSettings();
            const profile = payload?.profile || {};
            const settings = payload?.settings || {};

            if (fullNameInput) fullNameInput.value = profile.full_name || fullNameInput.value || '';
            if (emailInput) emailInput.value = profile.email || emailInput.value || '';
            if (roleInput) roleInput.value = profile.role || roleInput.value || '';

            pendingProfilePicture = profile.profile_picture || settings.profile_picture || pendingProfilePicture || '';
            applyProfileImages(pendingProfilePicture);
            updateLocalUser(profile);

            applyNotificationSettings(settings);
            applyThemeSettings(settings);
            applySystemSettings(settings);
        } catch (err) {
            notifyError(err.message || 'Failed to load settings.');
        }
    }

    const rerunBtn = document.querySelector('.rerun-btn');
    if (rerunBtn && window.DataService) {
        rerunBtn.addEventListener('click', async () => {
            try {
                await DataService.generatePredictions();
                await setupNavbarForecastMonths();
                notifySuccess('Predictions regenerated from latest expense data.');
            } catch (err) {
                notifyError(err.message || 'Failed to regenerate predictions.');
            }
        });
    }

    // Navigation between main sections
    const navItems = document.querySelectorAll('.settings-nav-item');
    const sections = document.querySelectorAll('.settings-section');
    navItems.forEach((item) => {
        item.addEventListener('click', function () {
            const targetSection = this.getAttribute('data-section');
            navItems.forEach((nav) => nav.classList.remove('active'));
            sections.forEach((section) => section.classList.remove('active'));
            this.classList.add('active');
            const section = document.getElementById(`${targetSection}-section`);
            if (section) section.classList.add('active');
        });
    });

    // Preferences sub-tabs
    const prefTabs = document.querySelectorAll('.pref-tab');
    const prefContents = document.querySelectorAll('.pref-content');
    prefTabs.forEach((tab) => {
        tab.addEventListener('click', function () {
            const targetPref = this.getAttribute('data-pref');
            prefTabs.forEach((t) => t.classList.remove('active'));
            prefContents.forEach((c) => c.classList.remove('active'));
            this.classList.add('active');
            const content = document.getElementById(`${targetPref}-content`);
            if (content) content.classList.add('active');
        });
    });

    // Password toggle visibility
    document.querySelectorAll('.password-toggle').forEach((toggle) => {
        toggle.addEventListener('click', function () {
            const input = this.previousElementSibling;
            const icon = this.querySelector('i');
            if (!input || !icon) return;
            if (input.type === 'password') {
                input.type = 'text';
                icon.classList.remove('fa-eye');
                icon.classList.add('fa-eye-slash');
            } else {
                input.type = 'password';
                icon.classList.remove('fa-eye-slash');
                icon.classList.add('fa-eye');
            }
        });
    });

    // Option button groups
    document.querySelectorAll('.option-btn').forEach((button) => {
        button.addEventListener('click', function () {
            const buttonGroup = this.parentElement;
            const buttonsInGroup = buttonGroup ? buttonGroup.querySelectorAll('.option-btn') : [];
            buttonsInGroup.forEach((btn) => btn.classList.remove('active'));
            this.classList.add('active');
        });
    });

    const editProfileBtn = document.querySelector('.edit-profile-btn');
    if (editProfileBtn) {
        editProfileBtn.addEventListener('click', async function () {
            try {
                editProfileBtn.disabled = true;
                await persistProfile('Profile updated successfully.');
            } catch (err) {
                notifyError(err.message || 'Failed to update profile.');
            } finally {
                editProfileBtn.disabled = false;
            }
        });
    }

    const savePreferencesBtn = document.querySelectorAll('.save-preferences-btn');
    savePreferencesBtn.forEach((btn) => {
        btn.addEventListener('click', async function () {
            const inNotificationsTab = !!this.closest('#notifications-content');
            const payload = inNotificationsTab ? collectNotificationSettings() : collectSystemSettings();
            const successMessage = inNotificationsTab ? 'Notification preferences saved.' : 'System preferences saved.';
            try {
                this.disabled = true;
                await saveSettingsPayload(payload, successMessage);
            } catch (err) {
                notifyError(err.message || 'Failed to save preferences.');
            } finally {
                this.disabled = false;
            }
        });
    });

    const applyChangesBtn = document.querySelector('.apply-changes-btn');
    if (applyChangesBtn) {
        applyChangesBtn.addEventListener('click', async function () {
            try {
                this.disabled = true;
                await saveSettingsPayload(collectThemeSettings(), 'Theme settings applied successfully.');
            } catch (err) {
                notifyError(err.message || 'Failed to save theme settings.');
            } finally {
                this.disabled = false;
            }
        });
    }

    const updatePasswordBtn = document.querySelector('.update-password-btn');
    if (updatePasswordBtn) {
        updatePasswordBtn.addEventListener('click', async function () {
            const currentPassword = document.getElementById('current-password')?.value || '';
            const newPassword = document.getElementById('new-password')?.value || '';
            const confirmPassword = document.getElementById('confirm-password')?.value || '';

            if (!window.DataService || !DataService.updateUserPassword) {
                notifyError('Password API is unavailable.');
                return;
            }

            try {
                this.disabled = true;
                await DataService.updateUserPassword({
                    current_password: currentPassword,
                    new_password: newPassword,
                    confirm_password: confirmPassword
                });
                notifySuccess('Password updated successfully.');
                document.getElementById('current-password').value = '';
                document.getElementById('new-password').value = '';
                document.getElementById('confirm-password').value = '';
            } catch (err) {
                notifyError(err.message || 'Failed to update password.');
            } finally {
                this.disabled = false;
            }
        });
    }

    const signOutAllBtn = document.querySelector('.sign-out-all-btn');
    if (signOutAllBtn) {
        signOutAllBtn.addEventListener('click', async function () {
            if (!confirm('Are you sure you want to sign out from all sessions?')) return;
            if (!window.DataService || !DataService.revokeUserSessions) {
                notifyError('Session API is unavailable.');
                return;
            }
            try {
                this.disabled = true;
                await DataService.revokeUserSessions();
                notifySuccess('All sessions were revoked successfully.');
            } catch (err) {
                notifyError(err.message || 'Failed to revoke sessions.');
            } finally {
                this.disabled = false;
            }
        });
    }

    const logoutBtn = document.querySelector('.settings-logout-btn');
    if (logoutBtn) {
        logoutBtn.addEventListener('click', function () {
            if (!confirm('Are you sure you want to log out?')) return;
            if (window.DataService) {
                DataService.clearSession();
            } else {
                localStorage.removeItem('token');
                localStorage.removeItem('refresh_token');
                localStorage.removeItem('user');
                localStorage.removeItem('profile_picture');
            }
            window.location.href = 'Login.html';
        });
    }

    const dangerBtn = document.querySelector('.danger-btn');
    if (dangerBtn) {
        dangerBtn.addEventListener('click', async function () {
            const confirmText = prompt('Type "DELETE" to confirm account deactivation:');
            if (confirmText !== 'DELETE') {
                if (confirmText !== null) notifyError('Confirmation text did not match. Action cancelled.');
                return;
            }
            if (!confirm('This will deactivate your account and sign you out. Continue?')) return;
            if (!window.DataService || !DataService.deactivateUserAccount) {
                notifyError('Account API is unavailable.');
                return;
            }
            try {
                this.disabled = true;
                await DataService.deactivateUserAccount();
                DataService.clearSession();
                notifySuccess('Account deactivated.');
                window.location.href = 'Login.html';
            } catch (err) {
                notifyError(err.message || 'Failed to deactivate account.');
            } finally {
                this.disabled = false;
            }
        });
    }

    const exportBtn = document.querySelector('.export-btn');
    if (exportBtn) {
        exportBtn.addEventListener('click', async function () {
            if (!window.DataService) {
                notifyError('Export is unavailable.');
                return;
            }
            try {
                this.disabled = true;
                const [settingsPayload, expensesPayload, summaryPayload] = await Promise.all([
                    DataService.getUserSettings(),
                    DataService.getExpenses({ limit: 5000 }),
                    DataService.getExpensesSummary()
                ]);
                const exportData = {
                    exported_at: new Date().toISOString(),
                    profile: settingsPayload?.profile || {},
                    settings: settingsPayload?.settings || {},
                    expenses: expensesPayload?.expenses || [],
                    expense_summary: summaryPayload?.summary || []
                };
                const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
                const url = URL.createObjectURL(blob);
                const link = document.createElement('a');
                link.href = url;
                link.download = `smartforecast_export_${new Date().toISOString().slice(0, 10)}.json`;
                document.body.appendChild(link);
                link.click();
                link.remove();
                URL.revokeObjectURL(url);
                notifySuccess('Data exported successfully.');
            } catch (err) {
                notifyError(err.message || 'Failed to export data.');
            } finally {
                this.disabled = false;
            }
        });
    }

    const changePhotoBtn = document.querySelector('.change-photo-btn');
    if (changePhotoBtn) {
        changePhotoBtn.addEventListener('click', function () {
            const input = document.createElement('input');
            input.type = 'file';
            input.accept = 'image/*';

            input.addEventListener('change', function (event) {
                const file = event.target.files && event.target.files[0];
                if (!file) return;
                if (file.size > 3 * 1024 * 1024) {
                    notifyError('Profile picture must be 3MB or smaller.');
                    return;
                }

                const reader = new FileReader();
                reader.onload = async function (readEvent) {
                    pendingProfilePicture = String(readEvent.target?.result || '');
                    applyProfileImages(pendingProfilePicture);
                    updateLocalUser({ profile_picture: pendingProfilePicture });
                    try {
                        await persistProfile('Profile picture updated successfully.');
                    } catch (err) {
                        notifyError(err.message || 'Failed to save profile picture.');
                    }
                };
                reader.readAsDataURL(file);
            });

            input.click();
        });
    }

    setupNavbarForecastMonths();
    loadUserSettings();
});
