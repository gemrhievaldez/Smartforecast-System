document.addEventListener('DOMContentLoaded', () => {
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
    window.logout = function logout() {
        localStorage.removeItem('token');
        localStorage.removeItem('access_token');
        localStorage.removeItem('refresh_token');
        localStorage.removeItem('user');
        window.location.href = 'admin-login.html';
    };

    let imports = [];
    let currentFilter = 'all';

    const listView = document.getElementById('im-list-view');
    const tableBody = document.getElementById('im-table-body');
    const emptyState = document.getElementById('im-empty-state');

    function statusLabel(status) {
      if (status === 'success') return 'Success';
      if (status === 'failed') return 'Failed';
      return 'Processing';
    }

    function statusClass(status) {
      if (status === 'success') return 'im-status--approved';
      if (status === 'failed') return 'im-status--rejected';
      return 'im-status--pending';
    }

    const globalMenu = document.getElementById('im-global-menu');
    let menuAnchorBtn = null;

    function closeMenu() {
      if (!globalMenu) return;
      globalMenu.hidden = true;
      globalMenu.dataset.id = '';
      if (menuAnchorBtn) {
        menuAnchorBtn.setAttribute('aria-expanded', 'false');
        menuAnchorBtn = null;
      }
    }

    function openMenu(anchorBtn, importId) {
      if (!globalMenu) return;

      if (!globalMenu.hidden && globalMenu.dataset.id === importId) {
        closeMenu();
        return;
      }

      closeMenu();
      globalMenu.dataset.id = importId;
      globalMenu.hidden = false;
      menuAnchorBtn = anchorBtn;
      menuAnchorBtn.setAttribute('aria-expanded', 'true');

      const rect = anchorBtn.getBoundingClientRect();
      globalMenu.style.left = '0px';
      globalMenu.style.top = '0px';

      const m = globalMenu.getBoundingClientRect();
      const padding = 12;

      let left = rect.right - m.width;
      left = Math.max(padding, Math.min(left, window.innerWidth - m.width - padding));

      let top = rect.bottom + 8;
      if (top + m.height > window.innerHeight - padding) {
        top = rect.top - m.height - 8;
      }
      top = Math.max(padding, Math.min(top, window.innerHeight - m.height - padding));

      globalMenu.style.left = `${left}px`;
      globalMenu.style.top = `${top}px`;
    }

    function getFilteredImports() {
      if (currentFilter === 'all') return imports;
      return imports.filter(i => i.status === currentFilter);
    }

    function renderImportTable() {
      const rows = getFilteredImports();
      tableBody.innerHTML = '';

      if (!rows.length) {
        emptyState.hidden = false;
        return;
      }

      emptyState.hidden = true;
      for (const item of rows) {
        const tr = document.createElement('tr');
        tr.dataset.id = item.id;

        tr.innerHTML = `
          <td class="im-td-file">
            <span class="im-file-name">${item.fileName}</span>
          </td>
          <td>${item.uploadedBy}</td>
          <td>${new Date(item.uploadedAt).toLocaleString()}</td>
          <td>${item.fileType}</td>
          <td>
            <span class="im-status ${statusClass(item.status)}">${statusLabel(item.status)}</span>
          </td>
          <td>
            <span class="im-import-result">${item.importResult || '—'}</span>
          </td>
          <td class="im-td-actions">
            <div class="im-actions">
                <button type="button" class="im-kebab" data-action="menu" aria-haspopup="true" aria-expanded="false" aria-label="More actions">
                ⋮
              </button>
            </div>
          </td>
        `;

        tableBody.appendChild(tr);
      }
    }

    const fetchImportHistory = () => {
        fetch(`${API_BASE}/admin/import-history`, {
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
                console.error('Error fetching import history:', data.error);
                return;
            }
            imports = data;
            renderImportTable();
        })
        .catch(error => console.error('Error fetching import history:', error));
    };

    // Filters
    document.querySelectorAll('.im-filter-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        currentFilter = btn.dataset.filter || 'all';
        document.querySelectorAll('.im-filter-btn').forEach(b => b.classList.toggle('is-active', b === btn));
        renderImportTable();
      });
    });

    // Table actions (delegated)
    tableBody.addEventListener('click', (e) => {
      const target = /** @type {HTMLElement} */ (e.target);
      const tr = target.closest('tr');
      if (!tr) return;
      const id = tr.dataset.id;
      if (!id) return;

      const actionEl = target.closest('[data-action]');
      const action = actionEl ? actionEl.getAttribute('data-action') : null;

      if (action === 'menu') {
        openMenu(/** @type {HTMLButtonElement} */ (actionEl), id);
        return;
      }
    });
    
    // Initial render
    fetchImportHistory();
  });
