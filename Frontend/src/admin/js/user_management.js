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
    const userContext = JSON.parse(localStorage.getItem('user') || '{}');
    if (token && !localStorage.getItem('token')) {
        localStorage.setItem('token', token);
    }
    if (!token || userContext.role !== 'admin') {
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

    const usersTable = document.getElementById('users-table').getElementsByTagName('tbody')[0];
    const searchInput = document.getElementById('user-search');
    const roleFilter = document.getElementById('role-filter');
    const addUserBtn = document.querySelector('.add-user-btn');

    let users = [];

    const fetchUsers = () => {
        fetch(`${API_BASE}/admin/users`, {
            headers: { 'Authorization': `Bearer ${token}` }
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
                console.error('Error fetching users:', data.error);
                return;
            }
            users = data;
            renderUsers();
        })
        .catch(error => console.error('Error fetching users:', error));
    };

    const renderUsers = () => {
        usersTable.innerHTML = '';
        const searchTerm = String(searchInput.value || '').toLowerCase();
        const normalizeRole = (value) => String(value || '').toLowerCase().replace(/\s+/g, '');
        const selectedRole = normalizeRole(roleFilter.value);

        users
            .filter(user => {
                const name = String(user.full_name || '').toLowerCase();
                const email = String(user.email || '').toLowerCase();
                const role = normalizeRole(user.role);

                const matchesSearch = name.includes(searchTerm) || email.includes(searchTerm);
                const matchesRole = selectedRole === 'allroles' || role === selectedRole;

                return matchesSearch && matchesRole;
            })
            .forEach(user => {
                const row = usersTable.insertRow();
                row.innerHTML = `
                    <td>${user.full_name || '-'}</td>
                    <td>${user.email || '-'}</td>
                    <td>${user.role || '-'}</td>
                    <td><span class="status ${user.status === 'active' ? 'active' : 'inactive'}">${user.status || 'inactive'}</span></td>
                    <td class="actions">
                        <button class="edit-btn" data-id="${user.id}"><i class="iconsax" type="linear" stroke-width="1.5" icon="edit-2"></i></button>
                        <button class="delete-btn" data-id="${user.id}"><i class="iconsax" type="bold" icon="trash"></i></button>
                    </td>
                `;
            });
    };

    const openUserModal = (user = null) => {
        const modal = document.createElement('div');
        modal.className = 'modal';
        modal.innerHTML = `
            <div class="modal-content">
                <span class="close-btn">&times;</span>
                <h2>${user ? 'Edit' : 'Add'} User</h2>
                <form id="user-form">
                    <input type="hidden" name="id" value="${user ? user.id : ''}">
                    <div class="form-group">
                        <label for="full_name">Full Name</label>
                        <input type="text" name="full_name" value="${user ? user.full_name : ''}" required>
                    </div>
                    <div class="form-group">
                        <label for="email">Email</label>
                        <input type="email" name="email" value="${user ? user.email : ''}" required>
                    </div>
                    <div class="form-group">
                        <label for="password">Password ${user ? '(leave blank to keep current)' : ''}</label>
                        <input type="password" name="password" ${user ? '' : 'required'}>
                    </div>
                    <div class="form-group">
                        <label for="role">Role</label>
                        <select name="role">
                            <option value="staff" ${user && user.role === 'staff' ? 'selected' : ''}>Staff</option>
                            <option value="businessowner" ${user && user.role === 'businessowner' ? 'selected' : ''}>Business Owner</option>
                            <option value="admin" ${user && user.role === 'admin' ? 'selected' : ''}>Admin</option>
                        </select>
                    </div>
                    <div class="form-group">
                        <label for="status">Status</label>
                        <select name="status">
                            <option value="active" ${user && user.status === 'active' ? 'selected' : ''}>Active</option>
                            <option value="inactive" ${user && user.status === 'inactive' ? 'selected' : ''}>Inactive</option>
                        </select>
                    </div>
                    <button type="submit">${user ? 'Update' : 'Create'}</button>
                </form>
            </div>
        `;
        document.body.appendChild(modal);

        modal.querySelector('.close-btn').onclick = () => modal.remove();
        modal.querySelector('#user-form').onsubmit = (e) => {
            e.preventDefault();
            const formData = new FormData(e.target);
            const data = Object.fromEntries(formData.entries());
            
            const url = user ? `${API_BASE}/admin/users/${user.id}` : `${API_BASE}/admin/users`;
            const method = user ? 'PUT' : 'POST';

            fetch(url, {
                method: method,
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${token}`
                },
                body: JSON.stringify(data)
            })
            .then(response => response.json())
            .then(result => {
                if (result.error) {
                    alert(`Error: ${result.error}`);
                } else {
                    alert(result.message);
                    modal.remove();
                    fetchUsers();
                }
            })
            .catch(error => console.error('Error saving user:', error));
        };
    };

    usersTable.addEventListener('click', (e) => {
        if (e.target.closest('.edit-btn')) {
            const userId = e.target.closest('.edit-btn').dataset.id;
            const user = users.find(u => u.id == userId);
            openUserModal(user);
        }
        if (e.target.closest('.delete-btn')) {
            const userId = e.target.closest('.delete-btn').dataset.id;
            if (confirm('Are you sure you want to delete this user?')) {
                fetch(`${API_BASE}/admin/users/${userId}`, {
                    method: 'DELETE',
                    headers: { 'Authorization': `Bearer ${token}` }
                })
                .then(response => response.json())
                .then(result => {
                    if (result.error) {
                        alert(`Error: ${result.error}`);
                    } else {
                        alert(result.message);
                        fetchUsers();
                    }
                })
                .catch(error => console.error('Error deleting user:', error));
            }
        }
    });

    addUserBtn.addEventListener('click', () => openUserModal());
    searchInput.addEventListener('input', renderUsers);
    roleFilter.addEventListener('change', renderUsers);

    fetchUsers();
});
