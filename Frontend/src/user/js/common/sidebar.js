// Common sidebar component
function createSidebar(activePage = '') {
    const user = JSON.parse(localStorage.getItem('user') || '{}');
    const isAdmin = user.role === 'admin';

    const menuItems = [
        { href: 'Inventory_expense_analytics.html', icon: 'element-4', label: 'Dashboard' },
        { href: 'Expense_tracking.html', icon: 'receipt-search', label: 'Expense Tracking' },
        { href: 'Budget_monitoring.html', icon: 'wallet-search', label: 'Budget Monitoring' },
        { href: 'Analytics.html', icon: 'bar-chart-square-2', label: 'Analytics' }
    ];

    if (isAdmin) {
        menuItems.push({ href: '/admin/html/admin_dashboard.html', icon: 'security-user', label: 'Admin Panel' });
    }

    const supportItems = [
        { href: 'Settings.html', icon: 'setting-1', label: 'Settings' },
        { href: 'Help.html', icon: 'message-question', label: 'Help' }
    ];

    const sidebarHTML = `
    <aside class="sidebar">
        <header class="sidebar-header">
            <img src="/assets/Logo smartforecast.png" alt="Smartforecast" class="logo">
            <button class="sidebar-toggle">
                <i class="iconsax" type="bold" icon="grid-4"></i>
            </button>
        </header>
        <div class="sidebar-content">
            <form action="#" class="search-form">
                <span class="search-icon">
                    <i class="iconsax" type="linear" stroke-width="1.5" icon="search-1"></i>
                    <input type="search" placeholder="Search..." required />
                </span>
            </form>
            <div class="menu-section-title">
                <p>Main Navigation</p>
            </div>
            <ul class="menu-list">
                ${menuItems.map(item => `
                <li class="menu item">
                    <a href="${item.href}" class="menu-link ${activePage === item.href ? 'active' : ''}">
                        <i class="iconsax" type="bold" icon="${item.icon}"></i>
                        <span class="menu-label">${item.label}</span>
                    </a>
                </li>
                `).join('')}
            </ul>
            <div class="menu-section-title">
                <p>Support Settings</p>
            </div>
            <ul class="menu-list">
                ${supportItems.map(item => `
                <li class="menu item">
                    <a href="${item.href}" class="menu-link ${activePage === item.href ? 'active' : ''}">
                        <i class="iconsax" type="bold" icon="${item.icon}"></i>
                        <span class="menu-label">${item.label}</span>
                    </a>
                </li>
                `).join('')}
            </ul>
        </div>
        <!--sidefooter-->
        <div class="side-footer">
            <button class="logout-btn" onclick="logout()">
                <div class="logout-icon"></div>
                <i class="iconsax" type="bold" icon="logout-1"></i>
                <span class="logout-text">Logout</span>
            </button>
        </div>
    </aside>
    `;

    return sidebarHTML;
}

function insertSidebar(activePage) {
    const sidebarContainer = document.createElement('div');
    sidebarContainer.innerHTML = createSidebar(activePage);
    document.body.insertBefore(sidebarContainer.firstElementChild, document.body.firstElementChild);
}

// Auto-insert sidebar if data-sidebar-active is set on body
document.addEventListener('DOMContentLoaded', function() {
    const body = document.body;
    const activePage = body.dataset.sidebarActive;
    const SIDEBAR_STATE_KEY = 'sf_sidebar_collapsed_v1';
    if (activePage) {
        insertSidebar(activePage);
        // Add toggle functionality after insertion
        setTimeout(() => {
            const sidebar = document.querySelector(".sidebar");
            const sidebarToggleBtn = document.querySelector(".sidebar-toggle");
            if (sidebar && sidebarToggleBtn) {
                const stored = localStorage.getItem(SIDEBAR_STATE_KEY);
                const prefersCollapsed = stored === null ? window.innerWidth < 1024 : stored === 'true';
                if (prefersCollapsed) {
                    sidebar.classList.add('collapsed');
                    document.body.classList.add('sidebar-collapsed');
                } else {
                    sidebar.classList.remove('collapsed');
                    document.body.classList.remove('sidebar-collapsed');
                }

                sidebarToggleBtn.addEventListener("click", () => {
                    sidebar.classList.toggle("collapsed");
                    document.body.classList.toggle("sidebar-collapsed");
                    localStorage.setItem(SIDEBAR_STATE_KEY, sidebar.classList.contains('collapsed') ? 'true' : 'false');
                });
            }
        }, 0);
    }
});

// Logout function
function logout() {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    window.location.href = 'Login.html';
}
