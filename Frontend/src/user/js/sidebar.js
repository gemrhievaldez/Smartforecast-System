document.addEventListener('DOMContentLoaded', () => {
  const SIDEBAR_STATE_KEY = 'sf_sidebar_collapsed_v1';
  const sidebar = document.querySelector('.sidebar');
  const sidebarToggleBtn = document.querySelector('.sidebar-toggle');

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

    sidebarToggleBtn.addEventListener('click', () => {
      sidebar.classList.toggle('collapsed');
      document.body.classList.toggle('sidebar-collapsed');
      localStorage.setItem(SIDEBAR_STATE_KEY, sidebar.classList.contains('collapsed') ? 'true' : 'false');
    });
  }

  const currentPage = (window.location.pathname.split('/').pop() || '').toLowerCase();
  const links = document.querySelectorAll('.menu-list .menu-link');
  links.forEach((link) => {
    const href = (link.getAttribute('href') || '').split('/').pop().toLowerCase();
    if (!href) return;
    if (href === currentPage) {
      link.classList.add('active');
    } else {
      link.classList.remove('active');
    }
  });
});
