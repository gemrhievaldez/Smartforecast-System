let expenseChart = null;
let allExpenses = [];
let filteredExpenses = [];
let monthMap = {};
const PAGE_SIZE = 10;
let currentPage = 1;
let activeExpenseLoadToken = 0;
let activeChartLoadToken = 0;

function formatMoney(value) {
    return `\u20B1 ${(parseFloat(value) || 0).toLocaleString('en-PH', { minimumFractionDigits: 2 })}`;
}

function setExpenseTrackingBusy(isBusy) {
    const main = document.querySelector('.expense-tracking-main');
    if (!main) return;
    main.classList.toggle('is-loading', !!isBusy);
    if (isBusy) {
        main.setAttribute('aria-busy', 'true');
    } else {
        main.removeAttribute('aria-busy');
    }
}

function setTableRows(rows) {
    const tbody = document.querySelector('.table-wrapper table tbody');
    if (!tbody) return;
    if (!rows.length) {
        tbody.innerHTML = '<tr><td colspan="5">No expenses found for selected filters.</td></tr>';
        return;
    }
    tbody.innerHTML = rows.map((x) => `
        <tr>
            <td>${String(x.date || '').slice(0, 10)}</td>
            <td>${x.product_name || '-'}</td>
            <td>${x.category || '-'}</td>
            <td>${x.quantity || 0}</td>
            <td>${formatMoney(x.total_cost)}</td>
        </tr>
    `).join('');
}

function updateMeta(startIndex, endIndex, total) {
    const meta = document.querySelector('.preview-meta');
    if (!meta) return;
    const now = new Date();
    const dateText = now.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
    const timeText = now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    if (!total) {
        meta.innerHTML = `Showing <strong>0</strong> of <strong>0</strong> rows<br>Updated: ${dateText} - ${timeText}`;
        return;
    }
    meta.innerHTML = `Showing <strong>${startIndex + 1}</strong> - <strong>${endIndex}</strong> of <strong>${total}</strong> rows<br>Updated: ${dateText} - ${timeText}`;
}

function updateImportMeta(rows) {
    const importMeta = document.querySelector('.import-box div[style*="margin-top: auto"]');
    if (!importMeta) return;
    if (!rows.length) {
        importMeta.textContent = 'Last import - No imported expenses yet';
        return;
    }
    const latest = rows.reduce((acc, row) => {
        const d = new Date(String(row.date || '').slice(0, 10));
        if (!acc || d > acc.date) return { date: d, by: row.uploaded_by || 'User' };
        return acc;
    }, null);
    if (!latest) return;
    const dateText = latest.date.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
    importMeta.textContent = `Last import - ${dateText} - ${latest.by}`;
}

async function drawChart(rows) {
    const chartToken = ++activeChartLoadToken;
    const canvas = document.getElementById('pieChart');
    if (!canvas || !window.Chart) return;
    if (expenseChart) expenseChart.destroy();

    const byCategory = {};
    rows.forEach((r) => {
        const key = r.category || 'Unknown';
        byCategory[key] = (byCategory[key] || 0) + (parseFloat(r.total_cost) || 0);
    });

    const labels = Object.keys(byCategory);
    const values = Object.values(byCategory);
    const colors = ['#6C63FF', '#F47174', '#FFC75F', '#008F7A', '#32B3DC', '#FF6E31', '#8B5CF6', '#F59E0B'];

    expenseChart = new Chart(canvas, {
        type: 'doughnut',
        data: {
            labels: labels.length ? labels : ['No Data'],
            datasets: [{
                data: values.length ? values : [1],
                backgroundColor: colors.slice(0, Math.max(1, labels.length)),
                borderWidth: 0
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { position: 'bottom' },
                tooltip: {
                    callbacks: { label: (ctx) => `${ctx.label}: ${formatMoney(ctx.raw)}` }
                }
            }
        }
    });

    // Load metrics for category badges
    try {
        const metrics = await DataService.getMLMetrics();
        if (chartToken !== activeChartLoadToken) return;
        updateCategoryMetricsBadges(metrics.metrics || []);
    } catch (e) {
        console.warn('Metrics load failed:', e);
    }
}

function updateCategoryMetricsBadges(metrics) {
    const badges = document.querySelectorAll('.category-metrics-badge');
    badges.forEach(badge => {
        const cat = badge.dataset.category;
        const metric = metrics.find(m => m.category === cat);
        if (metric) {
            const mape = metric.mape || 25;
            const acc = Math.max(0, 100 - mape);
            badge.textContent = `${acc.toFixed(0)}%`;
            badge.className = `category-metrics-badge ${acc > 80 ? 'good' : acc > 60 ? 'ok' : 'poor'}`;
            badge.title = `MAPE: ${mape.toFixed(1)}% (n=${metric.sample_size})`;
        }
    });
}

function getCurrentFilters() {
    const fromDate = document.getElementById('filterFromDate')?.value || '';
    const toDate = document.getElementById('filterToDate')?.value || '';
    const categorySelect = document.querySelector('.filter-grid select');
    const category = categorySelect?.value || 'All Categories';
    return { fromDate, toDate, category };
}

function applyFilters() {
    const { fromDate, toDate, category } = getCurrentFilters();
    const rows = allExpenses.filter((row) => {
        const date = String(row.date || '').slice(0, 10);
        const inRange = (!fromDate || date >= fromDate) && (!toDate || date <= toDate);
        const inCategory = category === 'All Categories' || row.category === category;
        return inRange && inCategory;
    });
    filteredExpenses = rows;
    currentPage = 1;
    renderPage();
    drawChart(rows);
}

function resetFilters() {
    const from = document.getElementById('filterFromDate');
    const to = document.getElementById('filterToDate');
    const categorySelect = document.querySelector('.filter-grid select');
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10);
    const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0).toISOString().slice(0, 10);
    if (from) from.value = monthStart;
    if (to) to.value = monthEnd;
    if (categorySelect) categorySelect.value = 'All Categories';
    applyFilters();
}

function applyMonthToDateFilters(monthKey) {
    if (!monthKey || !/^\d{4}-\d{2}$/.test(monthKey)) return;
    const from = document.getElementById('filterFromDate');
    const to = document.getElementById('filterToDate');
    const [year, month] = monthKey.split('-').map(Number);
    const first = new Date(year, month - 1, 1).toISOString().slice(0, 10);
    const last = new Date(year, month, 0).toISOString().slice(0, 10);
    if (from) from.value = first;
    if (to) to.value = last;
}

function syncCategoryFilterOptions() {
    const categorySelect = document.querySelector('.filter-grid select');
    if (!categorySelect) return;

    const uniqueCategories = [...new Set(allExpenses.map((x) => x.category).filter(Boolean))].sort();
    const currentValue = categorySelect.value || 'All Categories';

    categorySelect.innerHTML = '<option>All Categories</option>';
    uniqueCategories.forEach((cat) => {
        const opt = document.createElement('option');
        opt.value = cat;
        opt.textContent = cat;
        categorySelect.appendChild(opt);
    });

    if (currentValue === 'All Categories' || uniqueCategories.includes(currentValue)) {
        categorySelect.value = currentValue;
    } else {
        categorySelect.value = 'All Categories';
    }
}

function updatePaginationControls(totalPages, total) {
    const summary = document.getElementById('pagination-summary');
    const prevBtn = document.getElementById('pagination-prev');
    const nextBtn = document.getElementById('pagination-next');

    if (summary) {
        summary.textContent = total ? `Page ${currentPage} of ${totalPages}` : 'Page 0 of 0';
    }
    if (prevBtn) prevBtn.disabled = currentPage <= 1;
    if (nextBtn) nextBtn.disabled = currentPage >= totalPages;
}

function renderPage() {
    const total = filteredExpenses.length;
    const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    currentPage = Math.min(currentPage, totalPages);

    const startIndex = total ? (currentPage - 1) * PAGE_SIZE : 0;
    const endIndex = total ? Math.min(startIndex + PAGE_SIZE, total) : 0;
    const pageRows = total ? filteredExpenses.slice(startIndex, endIndex) : [];

    setTableRows(pageRows);
    updateMeta(startIndex, endIndex, total);
    updatePaginationControls(totalPages, total);
}

async function setupNavbarMonthDropdown() {
    const sel = document.getElementById('dashboard-date-range');
    if (!sel) return;

    let months = [];
    try {
        const predBundle = await DataService.getNextThreePredictions();
        months = Array.isArray(predBundle.months) ? predBundle.months : [];
    } catch (_err) {}

    if (!months.length) months = DataService.nextMonths(new Date().toISOString().slice(0, 7), 3);

    monthMap = {};
    sel.innerHTML = '';
    months.forEach((m, i) => {
        const label = DataService.formatMonthLabel(m);
        const option = document.createElement('option');
        option.value = label;
        option.textContent = `${label}${i === 0 ? ' (Forecast)' : ''}`;
        monthMap[label] = m;
        sel.appendChild(option);
    });

    const stored = localStorage.getItem('selectedDateRange');
    const selected = stored && monthMap[stored] ? stored : (sel.options[0]?.value || '');
    if (selected) {
        sel.value = selected;
        localStorage.setItem('selectedDateRange', selected);
        applyMonthToDateFilters(monthMap[selected]);
    }
}

async function loadExpenses() {
    const loadToken = ++activeExpenseLoadToken;
    setExpenseTrackingBusy(true);
    try {
        const data = await DataService.getExpenses();
        if (loadToken !== activeExpenseLoadToken) return;
        allExpenses = data.expenses || [];
        updateImportMeta(allExpenses);
        syncCategoryFilterOptions();

        if (allExpenses.length) {
            const dates = allExpenses
                .map((x) => String(x.date || '').slice(0, 10))
                .filter(Boolean)
                .sort();
            const minDate = dates[0];
            const maxDate = dates[dates.length - 1];
            const from = document.getElementById('filterFromDate');
            const to = document.getElementById('filterToDate');
            if (from && (!from.value || from.value > maxDate)) from.value = minDate;
            if (to && (!to.value || to.value < minDate)) to.value = maxDate;
        }

        applyFilters();
    } catch (err) {
        if (loadToken !== activeExpenseLoadToken) return;
        console.error('Load expenses error:', err);
        NotificationService.error(err.message || 'Failed to load expenses.');
        allExpenses = [];
        filteredExpenses = [];
        setTableRows([]);
        updateMeta(0, 0, 0);
        updatePaginationControls(1, 0);
        drawChart([]);
    } finally {
        if (loadToken === activeExpenseLoadToken) {
            setExpenseTrackingBusy(false);
        }
    }
}

async function uploadFile() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.csv,.xlsx,.xlsm,.xls';
    input.onchange = async (event) => {
        const file = event.target.files && event.target.files[0];
        if (!file) return;
        try {
            const result = await DataService.uploadFile(file);
            NotificationService.success(result?.message || 'Expense file uploaded successfully.');
            const score = result?.latest_training_scores || null;
            if (score) {
                NotificationService.info(`Model score - R2: ${(parseFloat(score.avg_r2_score) || 0).toFixed(3)}, MAPE: ${(parseFloat(score.avg_mape) || 0).toFixed(2)}%`);
            }
            await setupNavbarMonthDropdown();
            await loadExpenses();
            DataService.pushNavbarNotifications([{ level: 'success', message: 'Expense import completed and predictions/calendar were refreshed.' }]);
        } catch (err) {
            console.error('Upload error:', err);
            NotificationService.error(err.message || 'Upload failed.');
        }
    };
    input.click();
}

function downloadTemplate() {
    const url = window.DataService ? `${DataService.baseURL}/template` : 'http://localhost:8001/api/template';
    window.open(url, '_blank');
}

function logout() {
    DataService.clearSession();
    window.location.href = 'Login.html';
}

window.applyFilters = applyFilters;
window.resetFilters = resetFilters;
window.uploadFile = uploadFile;
window.downloadTemplate = downloadTemplate;
window.logout = logout;

document.addEventListener('DOMContentLoaded', async () => {
    if (!window.DataService || !DataService.guardAuth()) return;
    DataService.initNavbarNotifications();

    await setupNavbarMonthDropdown();

    const navbarDate = document.getElementById('dashboard-date-range');
    if (navbarDate) {
        navbarDate.addEventListener('change', () => {
            localStorage.setItem('selectedDateRange', navbarDate.value);
            applyMonthToDateFilters(monthMap[navbarDate.value]);
            applyFilters();
        });
    }

    const categorySelect = document.querySelector('.filter-grid select');
    if (categorySelect) categorySelect.addEventListener('change', applyFilters);

    const rerun = document.querySelector('.rerun-btn');
    if (rerun) {
        rerun.addEventListener('click', async () => {
            try {
                rerun.disabled = true;
                rerun.setAttribute('aria-busy', 'true');
                rerun.style.opacity = '0.72';
                await DataService.generatePredictions();
                await setupNavbarMonthDropdown();
                await loadExpenses();
                NotificationService.success('Predictions refreshed for next 3 months.');
                DataService.pushNavbarNotifications([{ level: 'info', message: 'Predictions were regenerated using latest imported expenses.' }]);
            } catch (err) {
                NotificationService.error(err.message || 'Failed to re-run predictions.');
            } finally {
                rerun.disabled = false;
                rerun.removeAttribute('aria-busy');
                rerun.style.opacity = '';
            }
        });
    }

    const prevBtn = document.getElementById('pagination-prev');
    const nextBtn = document.getElementById('pagination-next');
    if (prevBtn) {
        prevBtn.addEventListener('click', () => {
            if (currentPage > 1) {
                currentPage -= 1;
                renderPage();
            }
        });
    }
    if (nextBtn) {
        nextBtn.addEventListener('click', () => {
            const totalPages = Math.max(1, Math.ceil(filteredExpenses.length / PAGE_SIZE));
            if (currentPage < totalPages) {
                currentPage += 1;
                renderPage();
            }
        });
    }

    await loadExpenses();
});


