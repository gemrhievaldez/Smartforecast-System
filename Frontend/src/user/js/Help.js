document.addEventListener('DOMContentLoaded', () => {
    if (window.DataService && !DataService.guardAuth()) return;

    let cachedBaseMonthLabel = 'Not available';
    let cachedForecastMonthLabels = 'Not available';

    function applyCalendarGuideLabels() {
        const baseNode = document.getElementById('helpBaseMonth');
        const forecastNode = document.getElementById('helpForecastMonths');
        if (baseNode) baseNode.textContent = cachedBaseMonthLabel;
        if (forecastNode) forecastNode.textContent = cachedForecastMonthLabels;
    }

    function formatMonthLabel(monthKey) {
        if (!window.DataService) return String(monthKey || '');
        return DataService.formatMonthLabel(monthKey);
    }

    async function setupNavbarForecastMonths() {
        const select = document.getElementById('dashboard-date-range');
        if (!select || !window.DataService) return;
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
            const label = formatMonthLabel(month);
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

    async function loadProductionCalendarGuide() {
        if (!window.DataService) {
            applyCalendarGuideLabels();
            return;
        }
        try {
            const payload = await DataService.getNextThreePredictions();
            const baseMonth = payload.base_expense_month || '';
            const months = Array.isArray(payload.months) ? payload.months : [];
            cachedBaseMonthLabel = baseMonth ? `${formatMonthLabel(baseMonth)} (${baseMonth})` : 'No imported expense data yet';
            cachedForecastMonthLabels = months.length
                ? months.map((m) => `${formatMonthLabel(m)} (${m})`).join(', ')
                : 'No generated forecast months yet';
        } catch (err) {
            cachedBaseMonthLabel = 'Unable to load';
            cachedForecastMonthLabels = err?.message || 'Unable to load forecast months';
        }
        applyCalendarGuideLabels();
    }

    const guidesTab = document.getElementById('guides-tab');
    const faqGrid = document.querySelector('.faq-grid');
    const searchInput = document.getElementById('searchInput');
    const faqTab = document.getElementById('faq-tab');
    const openModalBtn = document.getElementById('openModal');
    const closeModalBtn = document.getElementById('closeModal');
    const contactModal = document.getElementById('contactModal');
    const contactForm = document.getElementById('contactForm');
    const helpTemplateLink = document.getElementById('helpTemplateLink');

    if (!guidesTab || !faqGrid || !searchInput || !faqTab) return;

    let originalGuides = guidesTab.innerHTML;
    const originalFAQ = faqGrid.innerHTML;

    document.querySelectorAll('.tab').forEach((tab) => {
        tab.addEventListener('click', () => {
            document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
            tab.classList.add('active');
            guidesTab.style.display = tab.dataset.tab === 'guides' ? 'block' : 'none';
            faqTab.style.display = tab.dataset.tab === 'faq' ? 'block' : 'none';
            searchInput.value = '';
            guidesTab.innerHTML = originalGuides;
            faqGrid.innerHTML = originalFAQ;
            applyCalendarGuideLabels();
        });
    });

    document.addEventListener('click', (event) => {
        const target = event.target.closest('.guide-item') || event.target.closest('.faq-card');
        if (!target) return;
        target.classList.toggle('open');
    });

    if (openModalBtn && closeModalBtn && contactModal) {
        openModalBtn.addEventListener('click', () => contactModal.classList.add('open'));
        closeModalBtn.addEventListener('click', () => contactModal.classList.remove('open'));
        window.addEventListener('click', (event) => {
            if (event.target === contactModal) contactModal.classList.remove('open');
        });
    }

    if (contactForm) {
        contactForm.addEventListener('submit', (event) => {
            event.preventDefault();
            if (window.NotificationService) {
                NotificationService.success('Message sent to support.');
            } else {
                alert('Thank you! Your message has been sent to support.');
            }
            contactModal?.classList.remove('open');
            contactForm.reset();
        });
    }

    if (helpTemplateLink) {
        helpTemplateLink.addEventListener('click', (event) => {
            event.preventDefault();
            const url = window.DataService ? `${DataService.baseURL}/template` : 'http://localhost:8001/api/template';
            window.open(url, '_blank');
        });
    }

    searchInput.addEventListener('input', function onSearch() {
        const term = this.value.toLowerCase().trim();
        if (!term) {
            guidesTab.innerHTML = originalGuides;
            faqGrid.innerHTML = originalFAQ;
            applyCalendarGuideLabels();
            return;
        }

        const faqMode = faqTab.style.display === 'block';
        if (faqMode) {
            let found = false;
            document.querySelectorAll('.faq-card').forEach((card) => {
                const show = card.textContent.toLowerCase().includes(term);
                card.style.display = show ? 'block' : 'none';
                if (show) {
                    card.classList.add('open');
                    found = true;
                }
            });
            if (!found) faqGrid.innerHTML = `<div class="no-results">No FAQ found for "${term}"</div>`;
            return;
        }

        let found = false;
        document.querySelectorAll('.guide-group').forEach((group) => {
            let groupMatch = false;
            group.querySelectorAll('.guide-item').forEach((item) => {
                const content = item.nextElementSibling;
                const text = `${item.textContent} ${content ? content.textContent : ''}`.toLowerCase();
                const match = text.includes(term);
                item.style.display = match ? 'flex' : 'none';
                if (content) {
                    content.style.maxHeight = match ? '1000px' : '0';
                    content.style.padding = match ? '24px 28px' : '';
                }
                if (match) {
                    item.classList.add('open');
                    groupMatch = true;
                    found = true;
                }
            });
            group.style.display = groupMatch ? 'block' : 'none';
        });
        if (!found) guidesTab.innerHTML = `<div class="no-results">No guide found for "${term}"</div>`;
    });

    const rerunBtn = document.querySelector('.rerun-btn');
    if (rerunBtn && window.DataService) {
        rerunBtn.addEventListener('click', async () => {
            try {
                await DataService.generatePredictions();
                await loadProductionCalendarGuide();
                await setupNavbarForecastMonths();
                originalGuides = guidesTab.innerHTML;
                if (window.NotificationService) {
                    NotificationService.success('Predictions regenerated from latest expense records.');
                }
            } catch (err) {
                if (window.NotificationService) {
                    NotificationService.error(err.message || 'Failed to regenerate predictions.');
                }
            }
        });
    }

    setupNavbarForecastMonths();
    loadProductionCalendarGuide().then(() => {
        originalGuides = guidesTab.innerHTML;
    });
});
