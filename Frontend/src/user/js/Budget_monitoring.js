const CATEGORIES = ['Beverages', 'Frozen Goods', 'Canned Goods', 'Snacks', 'Condiments', 'Toiletries'];
let allocationChartInstance = null;
let monthMap = {};
const BUDGET_PROJECTION_SYNC_KEY = 'sf_budget_projection_sync_v1';
const AUTO_SAVE_SUGGESTED_KEY = 'sf_budget_autosave_suggested_v1';
let autoSaveTimer = null;
let autoSaveInFlight = false;

function getStoredJson(key, fallback) {
    try {
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : fallback;
    } catch (_err) {
        return fallback;
    }
}

function setStoredJson(key, value) {
    localStorage.setItem(key, JSON.stringify(value));
}

function refreshIcons() {
    const iconsax = window.iconsax || window.Iconsax;
    if (!iconsax) {
        setTimeout(() => {
            const retry = window.iconsax || window.Iconsax;
            if (!retry) return;
            if (typeof retry.replace === 'function') retry.replace();
            if (typeof retry.refresh === 'function') retry.refresh();
            if (typeof retry.init === 'function') retry.init();
        }, 200);
        return;
    }
    if (typeof iconsax.replace === 'function') iconsax.replace();
    if (typeof iconsax.refresh === 'function') iconsax.refresh();
    if (typeof iconsax.init === 'function') iconsax.init();
}

function applyStatusIcon(statusEl, type) {
    if (!statusEl) return;
    const map = {
        over: { icon: 'trend-up', fallback: '▲' },
        under: { icon: 'trend-down', fallback: '▼' },
        ontrack: { icon: 'tick-circle', fallback: '●' }
    };
    const data = map[type] || map.ontrack;
    statusEl.innerHTML = `<span class="status-fallback">${data.fallback}</span><i class="iconsax" type="bold" icon="${data.icon}"></i>`;
}

function notify(level, message, options = {}) {
    const type = String(level || 'info').toLowerCase();
    const opts = typeof options === 'boolean' ? { push: options } : (options || {});
    if (window.NotificationService) {
        if (type === 'success') NotificationService.success(message);
        else if (type === 'error') NotificationService.error(message);
        else NotificationService.info(message);
    }
    if (opts.push !== false && window.DataService?.pushNavbarNotifications) {
        DataService.pushNavbarNotifications([{
            level: type,
            message,
            href: opts.href || '',
            target: opts.target || ''
        }]);
    }
}

function getAutoSaveSuggested() {
    return localStorage.getItem(AUTO_SAVE_SUGGESTED_KEY) === 'true';
}

function setAutoSaveSuggested(value) {
    localStorage.setItem(AUTO_SAVE_SUGGESTED_KEY, value ? 'true' : 'false');
}

function saveProjectionSnapshot(monthKey, suggested, predicted) {
    if (!monthKey) return;
    const map = getStoredJson(BUDGET_PROJECTION_SYNC_KEY, {});
    map[String(monthKey)] = {
        month: String(monthKey),
        suggested_budget: parseFloat(suggested || 0),
        predicted_budget: parseFloat(predicted || 0),
        delta: parseFloat((parseFloat(predicted || 0) - parseFloat(suggested || 0)).toFixed(2)),
        updated_at: new Date().toISOString()
    };
    setStoredJson(BUDGET_PROJECTION_SYNC_KEY, map);
}

function readProjectionSnapshot(monthKey) {
    const map = getStoredJson(BUDGET_PROJECTION_SYNC_KEY, {});
    return map[String(monthKey)] || null;
}

function monthFromDropdown() {
    const select = document.getElementById('dashboard-date-range');
    if (!select) return new Date().toISOString().slice(0, 7);
    return monthMap[select.value] || new Date().toISOString().slice(0, 7);
}

function money(value) {
    return `\u20B1 ${(parseFloat(value) || 0).toLocaleString('en-PH', { minimumFractionDigits: 2 })}`;
}

function updatePlannerSuggestions(budgets) {
    const grid = document.querySelector('.form-grid');
    if (!grid) return;
    budgets.forEach((item) => {
        const field = grid.querySelector(`.budget-field[data-category="${item.category}"]`);
        if (!field) return;
        const input = field.querySelector('input[type="number"]');
        const chip = field.querySelector('.suggest-chip');
        const forecastBase = item.actual_amount > 0 ? item.actual_amount : 0;
        const suggested = forecastBase > 0
            ? forecastBase * 1.05
            : (item.budgeted_amount > 0 ? item.budgeted_amount : 0);

        if (input) {
            input.value = item.budgeted_amount > 0 ? String(item.budgeted_amount) : '';
            input.dataset.suggested = suggested > 0 ? String(suggested) : '';
        }

        if (chip) {
            if (suggested > 0) {
                chip.textContent = `Use suggested ${money(suggested)}`;
                chip.disabled = false;
            } else {
                chip.textContent = 'No suggestion yet';
                chip.disabled = true;
            }
            const current = parseFloat(input?.value || 0);
            chip.classList.toggle('applied', suggested > 0 && Math.abs(current - suggested) < 0.01);
        }
    });
}

function hasBudgetValues() {
    const inputs = document.querySelectorAll('.form-grid input[type="number"]');
    return Array.from(inputs).some((input) => parseFloat(input.value || 0) > 0);
}

function scheduleAutoSave(note) {
    if (!getAutoSaveSuggested()) return;
    if (autoSaveTimer) clearTimeout(autoSaveTimer);
    autoSaveTimer = setTimeout(async () => {
        if (autoSaveInFlight) return;
        if (!hasBudgetValues()) return;
        autoSaveInFlight = true;
        try {
            if (note) notify('info', note, { target: '.planner-panel' });
            await saveBudgetPlan();
        } finally {
            autoSaveInFlight = false;
        }
    }, 700);
}

function currentLabelForMonth(monthKey) {
    const entry = Object.entries(monthMap).find(([, key]) => key === monthKey);
    return entry ? entry[0] : DataService.formatMonthLabel(monthKey);
}

function updateStaticLabels(monthKey) {
    const pretty = currentLabelForMonth(monthKey);
    const navbarDesc = document.querySelector('.navbar .brand-desc');
    if (navbarDesc) navbarDesc.textContent = `Monitoring ${pretty} budget plan and prediction comparison in one glance`;

    const panelTitle = document.querySelector('.budget-panel .panel-header h3');
    if (panelTitle) panelTitle.textContent = `${pretty} Budget Summary`;

    const panelUpdated = document.querySelector('.budget-panel .panel-header p');
    if (panelUpdated) {
        panelUpdated.textContent = `Last update: ${new Date().toLocaleString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}`;
    }

    const plannerHeader = document.querySelector('.planner-panel .planner-header p');
    if (plannerHeader) plannerHeader.textContent = `Plan budget for ${pretty} and trigger smart alerts.`;
    const plannerTitle = document.querySelector('.planner-panel .planner-header h3');
    if (plannerTitle) plannerTitle.textContent = `Set Monthly Budget - ${pretty}`;

    const totalBudgetPill = document.querySelector('.summary-stats .stat-card:first-child .stat-pill');
    if (totalBudgetPill) totalBudgetPill.textContent = pretty;
}

async function setupMonthDropdown() {
    const select = document.getElementById('dashboard-date-range');
    if (!select) return;
    let months = [];
    try {
        const predBundle = await DataService.getNextThreePredictions();
        months = Array.isArray(predBundle.months) ? predBundle.months : [];
    } catch (_err) {}
    if (!months.length) {
        const start = new Date().toISOString().slice(0, 7);
        months = DataService.nextMonths(start, 3);
    }
    monthMap = {};
    select.innerHTML = '';

    months.forEach((month, index) => {
        const label = DataService.formatMonthLabel(month);
        const option = document.createElement('option');
        option.value = label;
        option.textContent = `${label}${index === 0 ? ' (Forecast)' : ''}`;
        monthMap[label] = month;
        select.appendChild(option);
    });

    const planner = document.getElementById('monthSelect');
    if (planner) {
        planner.innerHTML = '';
        months.forEach((month) => {
            const option = document.createElement('option');
            option.value = month;
            option.textContent = DataService.formatMonthLabel(month);
            planner.appendChild(option);
        });
    }

    const stored = localStorage.getItem('selectedDateRange');
    const selected = stored && monthMap[stored] ? stored : (select.options[0]?.value || '');
    if (selected) {
        select.value = selected;
        localStorage.setItem('selectedDateRange', selected);
    }
    if (planner) {
        const monthKey = monthMap[selected] || months[0];
        if (monthKey) planner.value = monthKey;
    }
}

async function loadBudgets() {
    const month = monthFromDropdown();
    updateStaticLabels(month);
    try {
        const [budgetData, predictionData, metricsData] = await Promise.all([
            DataService.getBudgets(month).catch(() => ({ budgets: [] })),
            DataService.getPredictions(month).catch(() => ({ predictions: {} })),
            DataService.getPredictionMetricsLatest(month, 8).catch(() => ({ metrics: [] }))
        ]);

        const budgets = budgetData.budgets || [];
        const predictions = predictionData.predictions || {};
        const merged = CATEGORIES.map((category) => {
            const budget = budgets.find((b) => b.category === category);
            return {
                category,
                budgeted_amount: parseFloat(budget?.budgeted_amount || 0),
                actual_amount: parseFloat(predictions[category]) || parseFloat(budget?.actual_amount || 0)
            };
        });

        displayBudgets(merged, metricsData.metrics || []);
    } catch (err) {
        console.error('Budget load error:', err);
        notify('error', 'Unable to load budgets right now.');
    }
}

function displayBudgets(budgets, metricRows = []) {
    let totalBudget = 0;
    let totalActual = 0;

    budgets.forEach((item) => {
        totalBudget += item.budgeted_amount;
        totalActual += item.actual_amount;
        const card = document.querySelector(`[data-category="${item.category}"]`);
        if (!card) return;

        const budgeted = card.querySelector('.card-values div:first-child h3');
        const actual = card.querySelector('.card-values div:last-child h3');
        if (budgeted) budgeted.textContent = money(item.budgeted_amount);
        if (actual) actual.textContent = money(item.actual_amount);

        const base = item.budgeted_amount > 0 ? item.budgeted_amount : 1;
        const ratio = (item.actual_amount / base) * 100;
        const variance = item.actual_amount - item.budgeted_amount;

        const fill = card.querySelector('.progress-fill');
        const label = card.querySelector('.progress-label');
        const status = card.querySelector('.status-pill');

        if (status) status.classList.remove('over', 'under', 'ontrack');
        if (label) label.classList.remove('over', 'under', 'ontrack');

        if (fill) {
            fill.style.width = `${Math.min(100, Math.max(0, ratio))}%`;
            if (ratio > 100) fill.style.background = '#ef4444';
            else if (ratio > 85) fill.style.background = '#f59e0b';
            else fill.style.background = '#10b981';
        }
        if (label) {
            if (variance > 0) {
                label.innerHTML = `<i class="iconsax" type="bold" icon="trend-up"></i> ${ratio.toFixed(1)}% used, +${money(variance)} over budget`;
                applyStatusIcon(status, 'over');
                if (status) status.classList.add('over');
                label.classList.add('over');
            } else if (variance < 0) {
                label.innerHTML = `<i class="iconsax" type="bold" icon="trend-down"></i> ${ratio.toFixed(1)}% used, ${money(Math.abs(variance))} under budget`;
                applyStatusIcon(status, 'under');
                if (status) status.classList.add('under');
                label.classList.add('under');
            } else {
                label.textContent = `${ratio.toFixed(1)}% used, on budget`;
                applyStatusIcon(status, 'ontrack');
                if (status) status.classList.add('ontrack');
                label.classList.add('ontrack');
            }
        }
    });

    const remaining = totalBudget - totalActual;
    const variancePct = totalBudget > 0 ? ((totalActual - totalBudget) / totalBudget) * 100 : 0;
    const overCount = budgets.filter((b) => b.actual_amount > b.budgeted_amount).length;
    const stats = document.querySelectorAll('.stat-card');

    if (stats[0]) stats[0].querySelector('h2').textContent = money(totalBudget);
    if (stats[1]) {
        stats[1].querySelector('h2').textContent = money(totalActual);
        const pill = stats[1].querySelector('.stat-pill');
        if (pill) pill.textContent = `${variancePct.toFixed(1)}% vs budget`;
        const icon = stats[1].querySelector('.stat-icon i');
        if (icon) icon.setAttribute('icon', variancePct >= 0 ? 'trend-up' : 'trend-down');
    }
    if (stats[2]) {
        const h2 = stats[2].querySelector('h2');
        h2.textContent = money(Math.abs(remaining));
        h2.className = remaining >= 0 ? 'green' : 'red';
        const pill = stats[2].querySelector('.stat-pill');
        if (pill) pill.textContent = remaining >= 0 ? 'Good standing' : 'Over budget';
        const icon = stats[2].querySelector('.stat-icon i');
        if (icon) icon.setAttribute('icon', remaining >= 0 ? 'trend-down' : 'trend-up');
    }
    if (stats[3]) stats[3].querySelector('h2').textContent = `${overCount} out of ${CATEGORIES.length}`;

    updateProjectionStrip(monthFromDropdown(), totalBudget, totalActual);
    renderTrainingScoreSummary(metricRows);

    drawAllocationChart(budgets);
    updateBudgetAlerts(budgets);
    updatePlannerSuggestions(budgets);
    refreshIcons();
    document.querySelectorAll('.status-pill').forEach((pill) => {
        if (pill.querySelector('svg')) {
            const fallback = pill.querySelector('.status-fallback');
            if (fallback) fallback.remove();
        }
    });
}

function updateProjectionStrip(monthKey, totalBudget, totalPredicted) {
    const suggestedEl = document.getElementById('bm-suggested-budget');
    const predictedEl = document.getElementById('bm-predicted-budget');
    const noteEl = document.getElementById('bm-projection-note');

    const snapshot = {
        suggested_budget: parseFloat(totalBudget || 0),
        predicted_budget: parseFloat(totalPredicted || 0),
        delta: parseFloat((parseFloat(totalPredicted || 0) - parseFloat(totalBudget || 0)).toFixed(2))
    };
    saveProjectionSnapshot(monthKey, snapshot.suggested_budget, snapshot.predicted_budget);

    if (suggestedEl) suggestedEl.textContent = money(snapshot.suggested_budget);
    if (predictedEl) predictedEl.textContent = money(snapshot.predicted_budget);
    if (noteEl) {
        noteEl.textContent = snapshot.delta > 0
            ? `Projected to exceed budget by ${money(snapshot.delta)}`
            : `Projected to stay under budget by ${money(Math.abs(snapshot.delta))}`;
    }
}

function loadProjectionFromSync(monthKey) {
    const cached = readProjectionSnapshot(monthKey);
    if (!cached) return;
    const suggestedEl = document.getElementById('bm-suggested-budget');
    const predictedEl = document.getElementById('bm-predicted-budget');
    const noteEl = document.getElementById('bm-projection-note');
    if (suggestedEl) suggestedEl.textContent = money(cached.suggested_budget || 0);
    if (predictedEl) predictedEl.textContent = money(cached.predicted_budget || 0);
    if (noteEl) {
        const delta = parseFloat(cached.delta || 0);
        noteEl.textContent = delta > 0
            ? `Projected to exceed budget by ${money(delta)}`
            : `Projected to stay under budget by ${money(Math.abs(delta))}`;
    }
}

function renderTrainingScoreSummary(metricRows = []) {
    const summaryEl = document.getElementById('bm-training-score-summary');
    if (!summaryEl) return;
    const rows = Array.isArray(metricRows) ? metricRows : [];
    if (!rows.length) {
        summaryEl.textContent = 'R2: -- | RMSE: -- | MAE: -- | MAPE: --';
        return;
    }
    const avg = (key) => rows.reduce((sum, row) => sum + (parseFloat(row[key]) || 0), 0) / rows.length;
    summaryEl.textContent = `R2: ${avg('r2_score').toFixed(3)} | RMSE: ${avg('rmse').toFixed(2)} | MAE: ${avg('mae').toFixed(2)} | MAPE: ${avg('mape').toFixed(2)}%`;
}

function drawAllocationChart(budgets) {
    const canvas = document.getElementById('allocationChart');
    if (!canvas || !window.Chart) return;
    if (allocationChartInstance) allocationChartInstance.destroy();

    const rows = budgets.filter((x) => x.budgeted_amount > 0);
    const labels = rows.length ? rows.map((x) => x.category) : CATEGORIES;
    const data = rows.length ? rows.map((x) => x.budgeted_amount) : [1];
    const colors = ['#6C63FF', '#F47174', '#FFC75F', '#008F7A', '#32B3DC', '#FF6E31'];

    allocationChartInstance = new Chart(canvas, {
        type: 'doughnut',
        data: {
            labels,
            datasets: [{ data, backgroundColor: colors.slice(0, data.length), borderWidth: 0 }]
        },
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom' } } }
    });
}

function updateBudgetAlerts(budgets) {
    const list = document.querySelector('.alerts-panel ul');
    if (!list) return;
    const over = budgets.filter((b) => b.actual_amount > b.budgeted_amount);
    const under = budgets.filter((b) => b.budgeted_amount > 0 && b.actual_amount < b.budgeted_amount * 0.7);
    let html = '';
    const notices = [];

    over.forEach((b) => {
        html += `<li><span class="alert-icon over">!</span><div><p>Alert: ${b.category} exceeded budget by ${money(b.actual_amount - b.budgeted_amount)}</p><small>Review usage or adjust allocation.</small></div></li>`;
        notices.push({ level: 'high', message: `${b.category} exceeded budget by ${money(b.actual_amount - b.budgeted_amount)}.`, target: '.alerts-panel' });
    });
    if (under.length && html.length < 3) {
        html += `<li><span class="alert-icon tip">i</span><div><p>Tip: ${under.map((b) => b.category).join(', ')} are under budget</p><small>Consider reallocating to high-growth categories.</small></div></li>`;
        notices.push({ level: 'info', message: `${under.map((b) => b.category).join(', ')} are under budget and can be reallocated.`, target: '.alerts-panel' });
    }
    if (!html) {
        html = '<li><span class="alert-icon tip">i</span><div><p>All categories on track</p><small>No alerts at this time.</small></div></li>';
        notices.push({ level: 'info', message: 'All categories are on track with current budget plan.', target: '.alerts-panel' });
    }
    list.innerHTML = html;
    DataService.pushNavbarNotifications(notices);
}

async function syncBudgetWithExpenses() {
    const month = monthFromDropdown();
    try {
        await DataService.syncBudgets(month);
        notify('success', 'Budgets synced with expense tracking.');
        await loadBudgets();
    } catch (err) {
        console.error('Sync error:', err);
        notify('error', err.message || 'Sync failed.');
    }
}

function exportBudgetReport() {
    DataService.getBudgets(monthFromDropdown())
        .then((data) => {
            const rows = (data.budgets || []).map((b) => [b.category, b.budgeted_amount, b.actual_amount].join(','));
            const csv = `category,budgeted,actual\n${rows.join('\n')}`;
            const a = document.createElement('a');
            a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
            a.download = 'budget_report.csv';
            a.click();
            URL.revokeObjectURL(a.href);
        })
        .catch((err) => {
            console.error('Export error:', err);
            notify('error', 'Unable to export budget report.');
        });
}

async function saveBudgetPlan() {
    const planner = document.getElementById('monthSelect');
    const month = planner?.value || monthFromDropdown();
    const inputs = document.querySelectorAll('.form-grid input[type="number"]');
    if (!inputs.length) return;

    let saved = 0;
    try {
        for (let i = 0; i < CATEGORIES.length; i += 1) {
            const amount = parseFloat(inputs[i]?.value || 0);
            if (!(amount > 0)) continue;
            await DataService.saveBudget({
                month,
                category: CATEGORIES[i],
                budgeted_amount: amount
            });
            saved += 1;
        }
        if (saved === 0) {
            notify('info', 'No valid budget amounts entered.', { target: '.planner-panel' });
            return;
        }
        notify('success', `Saved ${saved} budget categories.`, { target: '.planner-panel' });
        const dateSelect = document.getElementById('dashboard-date-range');
        const planner = document.getElementById('monthSelect');
        if (dateSelect && planner) {
            const plannerMonth = planner.value;
            const plannerLabel = currentLabelForMonth(plannerMonth);
            if (plannerLabel) {
                dateSelect.value = plannerLabel;
                localStorage.setItem('selectedDateRange', plannerLabel);
            }
        }
        await loadBudgets();
    } catch (err) {
        console.error('Save budget error:', err);
        notify('error', err.message || 'Failed to save budget plan.');
    }
}

function logout() {
    DataService.clearSession();
    window.location.href = 'Login.html';
}

window.syncBudgetWithExpenses = syncBudgetWithExpenses;
window.exportBudgetReport = exportBudgetReport;
window.saveBudgetPlan = saveBudgetPlan;
window.logout = logout;

document.addEventListener('DOMContentLoaded', async () => {
    if (!window.DataService || !DataService.guardAuth()) return;
    DataService.initNavbarNotifications();
    await setupMonthDropdown();
    loadProjectionFromSync(monthFromDropdown());

    const autoToggle = document.getElementById('autoSaveSuggested');
    if (autoToggle) {
        autoToggle.checked = getAutoSaveSuggested();
        autoToggle.addEventListener('change', () => {
            setAutoSaveSuggested(autoToggle.checked);
            notify('info', autoToggle.checked
                ? 'Auto-save enabled for suggested budgets.'
                : 'Auto-save disabled for suggested budgets.', { target: '.planner-panel' });
            if (autoToggle.checked) {
                scheduleAutoSave('Auto-saving current budget entries...');
            }
        });
    }

    const formGrid = document.querySelector('.form-grid');
    if (formGrid) {
        formGrid.addEventListener('click', (event) => {
            const chip = event.target.closest('.suggest-chip');
            if (!chip) return;
            const category = chip.dataset.category || '';
            const field = formGrid.querySelector(`.budget-field[data-category="${category}"]`);
            const input = field?.querySelector('input[type="number"]');
            const suggested = parseFloat(input?.dataset.suggested || 0);
            const current = parseFloat(input?.value || 0);
            if (!input || !(suggested > 0)) {
                notify('info', `No suggested budget available for ${category || 'this category'}.`, { target: '.planner-panel' });
                return;
            }
            const wasApplied = chip.classList.contains('applied') || Math.abs(current - suggested) < 0.01;
            if (wasApplied) {
                const prev = input.dataset.prevValue;
                const prevNum = parseFloat(prev || 0);
                input.value = (prev != null && Math.abs(prevNum - suggested) >= 0.01) ? prev : '';
                delete input.dataset.prevValue;
                chip.classList.remove('applied');
                notify('info', `Removed suggested budget for ${category}.`, { target: '.planner-panel' });
                scheduleAutoSave(`Auto-saving removed suggestion for ${category}...`);
                return;
            }

            input.dataset.prevValue = input.value || '';
            input.value = String(suggested.toFixed(2));
            chip.classList.add('applied');
            notify('success', `Applied suggested budget for ${category}: ${money(suggested)}.`, { target: '.planner-panel' });
            scheduleAutoSave(`Auto-saving suggested budget for ${category}...`);
        });

        formGrid.addEventListener('input', (event) => {
            const input = event.target.closest('input[type="number"]');
            if (!input) return;
            const field = input.closest('.budget-field');
            const chip = field?.querySelector('.suggest-chip');
            const suggested = parseFloat(input.dataset.suggested || 0);
            const current = parseFloat(input.value || 0);
            if (chip) chip.classList.toggle('applied', suggested > 0 && Math.abs(current - suggested) < 0.01);
            scheduleAutoSave('Auto-saving budget changes...');
        });
    }

    const dateSel = document.getElementById('dashboard-date-range');
    if (dateSel) {
        dateSel.addEventListener('change', () => {
            localStorage.setItem('selectedDateRange', dateSel.value);
            loadProjectionFromSync(monthFromDropdown());
            loadBudgets();
        });
    }

    const saveButton = document.querySelector('.planner-panel .btn.primary');
    if (saveButton) saveButton.addEventListener('click', saveBudgetPlan);
    const rerun = document.querySelector('.rerun-btn');
    if (rerun) {
        rerun.addEventListener('click', async () => {
            try {
                await DataService.generatePredictions();
                notify('success', 'Prediction refreshed based on latest imported expense data.');
                await setupMonthDropdown();
                await loadBudgets();
            } catch (err) {
                notify('error', err.message || 'Failed to rerun prediction.');
            }
        });
    }
    const planner = document.getElementById('monthSelect');
    if (planner) {
        planner.addEventListener('change', () => {
            updateStaticLabels(planner.value);
            const dateSelect = document.getElementById('dashboard-date-range');
            if (dateSelect) {
                const plannerLabel = currentLabelForMonth(planner.value);
                if (plannerLabel) {
                    dateSelect.value = plannerLabel;
                    localStorage.setItem('selectedDateRange', plannerLabel);
                    loadProjectionFromSync(monthFromDropdown());
                    loadBudgets();
                }
            }
        });
    }
    loadBudgets();
});


