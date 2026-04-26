document.addEventListener('DOMContentLoaded', function () {
    const form = document.getElementById('register-form');
    const statusMessage = document.getElementById('status-message');
    const roleInputs = document.querySelectorAll('input[name="role"]');

    function resolveApiBase() {
        const configured = window.SMARTFORECAST_API_BASE || localStorage.getItem('SMARTFORECAST_API_BASE');
        if (configured) return String(configured).replace(/\/+$/, '') + '/api';
        const rawProtocol = window.location.protocol || 'http:';
        const protocol = (rawProtocol === 'http:' || rawProtocol === 'https:') ? rawProtocol : 'http:';
        const host = window.location.hostname || 'localhost';
        return `${protocol}//${host}:8001/api`;
    }

    function setStatus(message, type) {
        if (!statusMessage) return;
        statusMessage.textContent = message || '';
        statusMessage.className = 'status-message';
        if (type) statusMessage.classList.add(type);
    }

    function getSelectedRole() {
        const checked = Array.from(roleInputs).find((input) => input.checked);
        return checked ? checked.value : 'businessowner';
    }

    function applyRoleFromQuery() {
        const params = new URLSearchParams(window.location.search);
        const roleParam = String(params.get('role') || '').toLowerCase();
        if (!roleParam) return;
        roleInputs.forEach((input) => {
            input.checked = input.value === roleParam;
        });
    }

    applyRoleFromQuery();

    if (!form) return;
    form.addEventListener('submit', async function (event) {
        event.preventDefault();
        setStatus('');
        const submitBtn = form.querySelector('button[type="submit"]');

        const fullName = document.getElementById('full_name')?.value.trim();
        const username = document.getElementById('username')?.value.trim();
        const email = document.getElementById('email')?.value.trim();
        const password = document.getElementById('password')?.value || '';
        const confirmPassword = document.getElementById('confirm_password')?.value || '';
        const role = getSelectedRole();

        if (!fullName || !username || !email || !password || !confirmPassword) {
            setStatus('Please fill in all required fields.', 'error');
            return;
        }
        if (password !== confirmPassword) {
            setStatus('Passwords do not match.', 'error');
            return;
        }

        try {
            if (submitBtn) submitBtn.disabled = true;
            setStatus('Creating your account...', '');
            const response = await fetch(`${resolveApiBase()}/auth/register`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    full_name: fullName,
                    username: username,
                    email: email,
                    password: password,
                    role: role
                })
            });

            const data = await response.json();
            if (!response.ok) {
                setStatus(data.error || 'Registration failed.', 'error');
                return;
            }

            const token = data.access_token || data.token || '';
            if (token) {
                localStorage.setItem('token', token);
                localStorage.setItem('access_token', token);
            }
            if (data.refresh_token) localStorage.setItem('refresh_token', data.refresh_token);
            if (data.user) localStorage.setItem('user', JSON.stringify(data.user));

            setStatus('Account created. Redirecting...', 'success');
            setTimeout(() => {
                window.location.href = 'Inventory_expense_analytics.html';
            }, 900);
        } catch (err) {
            setStatus('Unable to reach the server. Please try again.', 'error');
        } finally {
            if (submitBtn) submitBtn.disabled = false;
        }
    });
});
