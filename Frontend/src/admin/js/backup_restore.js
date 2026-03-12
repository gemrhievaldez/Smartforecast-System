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

    const backupHistoryTable = document.querySelector('.backup-history-table tbody');
    const startManualBackupBtn = document.querySelector('.backup-button');

    const fetchBackupHistory = () => {
        fetch('/api/admin/backups', {
            headers: { 'Authorization': `Bearer ${token}` }
        })
        .then(response => response.json())
        .then(data => {
            if (data.error) {
                console.error('Error fetching backup history:', data.error);
                return;
            }
            renderBackupHistory(data);
        })
        .catch(error => console.error('Error fetching backup history:', error));
    };

    const renderBackupHistory = (backups) => {
        backupHistoryTable.innerHTML = '';
        if (backups.length === 0) {
            backupHistoryTable.innerHTML = '<tr><td colspan="5">No backups found.</td></tr>';
            return;
        }

        backups.forEach(backup => {
            const row = backupHistoryTable.insertRow();
            row.innerHTML = `
                <td>${new Date(backup.created_at).toLocaleString()}</td>
                <td>${backup.file_size_mb} MB</td>
                <td>
                    <span class="status-badge ${backup.status === 'success' ? 'success' : 'failed'}">
                        <i class="iconsax" type="linear" stroke-width="1.5" icon="${backup.status === 'success' ? 'tick-circle' : 'close-circle'}"></i>
                        ${backup.status}
                    </span>
                </td>
                <td>
                    <span class="type-badge">
                        <i class="iconsax" type="linear" stroke-width="1.5" icon="${backup.backup_type === 'manual' ? 'user' : 'clock-1'}"></i>
                        ${backup.backup_type}
                    </span>
                </td>
                <td>
                    <div class="backup-actions">
                        <button class="backup-action-btn restore" title="Restore" data-id="${backup.id}">
                            <i class="iconsax" type="linear" stroke-width="1.5" icon="refresh-circle"></i>
                        </button>
                        <button class="backup-action-btn delete" title="Delete" data-id="${backup.id}">
                            <i class="iconsax" type="bold" icon="trash"></i>
                        </button>
                    </div>
                </td>
            `;
        });
    };

    startManualBackupBtn.addEventListener('click', () => {
        if (!confirm('Are you sure you want to start a manual backup?')) return;

        fetch('/api/admin/backups', {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}` }
        })
        .then(response => response.json())
        .then(result => {
            if (result.error) {
                alert(`Error: ${result.error}`);
            } else {
                alert(result.message);
                fetchBackupHistory();
            }
        })
        .catch(error => console.error('Error starting manual backup:', error));
    });

    backupHistoryTable.addEventListener('click', (e) => {
        const target = e.target.closest('button');
        if (!target) return;

        const backupId = target.dataset.id;

        if (target.classList.contains('restore')) {
            if (!confirm(`Are you sure you want to restore from this backup? This action cannot be undone.`)) return;

            fetch(`/api/admin/backups/restore/${backupId}`, {
                method: 'POST',
                headers: { 'Authorization': `Bearer ${token}` }
            })
            .then(response => response.json())
            .then(result => {
                if (result.error) {
                    alert(`Error: ${result.error}`);
                } else {
                    alert(result.message);
                }
            })
            .catch(error => console.error('Error restoring backup:', error));
        }

        if (target.classList.contains('delete')) {
            if (!confirm('Are you sure you want to delete this backup record? This does not delete the backup file.')) return;

            fetch(`/api/admin/backups/${backupId}`, {
                method: 'DELETE',
                headers: { 'Authorization': `Bearer ${token}` }
            })
            .then(response => response.json())
            .then(result => {
                if (result.error) {
                    alert(`Error: ${result.error}`);
                } else {
                    alert(result.message);
                    fetchBackupHistory();
                }
            })
            .catch(error => console.error('Error deleting backup:', error));
        }
    });

    // Tab switching
    const tabButtons = document.querySelectorAll('.tab-button');
    const tabContents = document.querySelectorAll('.tab-content');

    tabButtons.forEach(button => {
        button.addEventListener('click', () => {
            tabButtons.forEach(btn => btn.classList.remove('active'));
            button.classList.add('active');

            const tabId = button.dataset.tab;
            tabContents.forEach(content => {
                content.classList.remove('active');
                if (content.id === tabId) {
                    content.classList.add('active');
                }
            });
        });
    });

    fetchBackupHistory();
});
