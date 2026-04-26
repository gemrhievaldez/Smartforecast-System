document.addEventListener('DOMContentLoaded', function () {
    const emailInput = document.getElementById('email');
    const codeInput = document.getElementById('reset-code');
    const newPasswordInput = document.getElementById('new-password');
    const confirmPasswordInput = document.getElementById('confirm-password');
    const sendBtn = document.getElementById('send-code-btn');
    const resetBtn = document.getElementById('reset-password-btn');
    const statusMessage = document.getElementById('status-message');
    const stepEmail = document.querySelector('.step-email');
    const stepVerify = document.querySelector('.step-verify');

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

    async function sendCode() {
        const email = String(emailInput?.value || '').trim();
        if (!email) {
            setStatus('Please enter your email.', 'error');
            return;
        }

        setStatus('Sending code...', '');
        try {
            const response = await fetch(`${resolveApiBase()}/auth/forgot-password`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email })
            });
            const data = await response.json();
            if (!response.ok) {
                setStatus(data.error || 'Failed to send code.', 'error');
                return;
            }
            setStatus(data.message || 'Code sent. Check your email.', 'success');
            if (stepVerify) stepVerify.classList.remove('hidden');
        } catch (_err) {
            setStatus('Unable to reach the server. Please try again.', 'error');
        }
    }

    async function resetPassword() {
        const email = String(emailInput?.value || '').trim();
        const code = String(codeInput?.value || '').trim();
        const newPassword = String(newPasswordInput?.value || '');
        const confirmPassword = String(confirmPasswordInput?.value || '');

        if (!email || !code || !newPassword || !confirmPassword) {
            setStatus('Please complete all fields.', 'error');
            return;
        }
        if (newPassword !== confirmPassword) {
            setStatus('Passwords do not match.', 'error');
            return;
        }

        setStatus('Updating password...', '');
        try {
            const response = await fetch(`${resolveApiBase()}/auth/reset-password`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    email,
                    code,
                    new_password: newPassword,
                    confirm_password: confirmPassword
                })
            });
            const data = await response.json();
            if (!response.ok) {
                setStatus(data.error || 'Failed to reset password.', 'error');
                return;
            }
            setStatus('Password reset successful. Redirecting to login...', 'success');
            setTimeout(() => {
                window.location.href = 'Login.html';
            }, 1000);
        } catch (_err) {
            setStatus('Unable to reach the server. Please try again.', 'error');
        }
    }

    if (sendBtn) sendBtn.addEventListener('click', sendCode);
    if (resetBtn) resetBtn.addEventListener('click', resetPassword);
});
