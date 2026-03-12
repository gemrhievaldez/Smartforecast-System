(function analyticsController() {
    let areaChart = null;
    let barChart = null;
    let currentRange = 'thisMonth';
    let monthMap = {};

    const RANGE_MAP = {
        thisMonth: 2,
        lastMonth: 1,
        last3Months: 3
    };

    function normalizeMonthKey(value) {
        const str = String(value || '').trim();
        const match = str.match(/^(\d{4})-(\d{2})$/);
        return match ? `${match[1]}-${match[2]}` : '';
    }

    function addMonths(monthKey, delta) {
        const key = normalizeMonthKey(monthKey);
        if (!key) return '';
        const [year, month] = key.split('-').map(Number);
        const d = new Date(year, (month - 1) + Number(delta || 0), 1);
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    }

    function fmt(value) {
        return (parseFloat(value) || 0).toLocaleString('en-PH', { minimumFractionDigits: 2 });
    }

    function logout() {
        DataService.clearSession();
        window.location.href = 'Login.html';
    }
    window.logout = logout;

    function updateNavbarDescription(forecastMonthLabel) {
        const desc = document.querySelector('.navbar .brand-desc');
        if (desc) {
            desc.textContent = `Historical actual data vs ${forecastMonthLabel} forecast based on latest imported expenses`;
        }
    }

    async function setupNavbarForecastMonths() {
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
        }
    }

    function selectedForecastMonth() {
        const sel = document.getElementById('dashboard-date-range');
        if (!sel) return DataService.nextMonths(new Date().toISOString().slice(0, 7), 1)[0];
        return monthMap[sel.value] || DataService.nextMonths(new Date().toISOString().slice(0, 7), 1)[0];
    }

    function buildChartState(monthlyData, predictionData) {
        const monthly = monthlyData.monthly || {};
        const keys = Object.keys(monthly).sort();
        const rangeCount = RANGE_MAP[currentRange] || 2;
        const actualKeys = keys.slice(-rangeCount);

        const labels = actualKeys.map((k) => DataService.formatMonthLabel(k).split(' ')[0]);
        const actualValues = actualKeys.map((k) => parseFloat(monthly[k]) || 0);

        let forecastMonth = normalizeMonthKey(predictionData.month) || normalizeMonthKey(selectedForecastMonth());
        const latestActualKey = actualKeys[actualKeys.length - 1] || keys[keys.length - 1];
        if (latestActualKey && (!forecastMonth || forecastMonth <= latestActualKey)) {
            forecastMonth = addMonths(latestActualKey, 1);
        }
        if (!forecastMonth) {
            forecastMonth = addMonths(new Date().toISOString().slice(0, 7), 0);
        }
        const forecastLabel = DataService.formatMonthLabel(forecastMonth).split(' ')[0];
        const forecastValue = parseFloat(predictionData.total_predicted || 0);

        const actualSeries = [...actualValues, null];
        const forecastSeries = [...new Array(actualValues.length).fill(null), forecastValue];

        return {
            labels: [...labels, forecastLabel],
            actualSeries,
            forecastSeries,
            forecastMonth,
            actualKeys,
            monthly
        };
    }

    function updateSummaryCards(monthlyData, predictionData, state) {
        const totalForecastEl = document.getElementById('totalForecast');
        const highestDayValEl = document.getElementById('highestDayVal');
        const lowestDayValEl = document.getElementById('lowestDayVal');
        const mostCatValEl = document.getElementById('mostCatVal');

        if (totalForecastEl) totalForecastEl.textContent = fmt(predictionData.total_predicted || 0);
        if (highestDayValEl) highestDayValEl.textContent = fmt(monthlyData.highest_day?.amount || 0);
        if (lowestDayValEl) lowestDayValEl.textContent = fmt(monthlyData.lowest_day?.amount || 0);
        const top = (monthlyData.categories || [])[0];
        if (mostCatValEl) mostCatValEl.textContent = fmt(top?.total || 0);

        const monthlyGrid = document.querySelector('.monthly-summary-grid');
        if (monthlyGrid) {
            monthlyGrid.innerHTML = '';
            const latestTwoActual = ((state.actualKeys || []).length ? state.actualKeys : Object.keys(state.monthly).sort()).slice(-2);
            latestTwoActual.forEach((k) => {
                const box = document.createElement('div');
                box.className = 'monthly-box';
                box.innerHTML = `
                    <p class="month-label">${DataService.formatMonthLabel(k)} Actual</p>
                    <p class="month-value">Php <span>${fmt(state.monthly[k])}</span></p>
                `;
                monthlyGrid.appendChild(box);
            });

            const forecastBox = document.createElement('div');
            forecastBox.className = 'monthly-box forecast-box';
            forecastBox.innerHTML = `
                <p class="month-label">${DataService.formatMonthLabel(state.forecastMonth)} Forecast</p>
                <p class="month-value">Php <span>${fmt(predictionData.total_predicted || 0)}</span></p>
            `;
            monthlyGrid.appendChild(forecastBox);
        }

        const panelTitle = document.querySelector('.forecast-panel .panel-header h3');
        if (panelTitle) panelTitle.textContent = `Historical Actual vs ${DataService.formatMonthLabel(state.forecastMonth)} Forecast`;

        const insight = document.getElementById('keyInsightText');
        if (insight) {
            const latestActualKey = Object.keys(state.monthly).sort().slice(-1)[0];
            const latestActual = parseFloat((state.monthly || {})[latestActualKey] || 0);
            const forecast = parseFloat(predictionData.total_predicted || 0);
            const pct = latestActual > 0 ? (((forecast - latestActual) / latestActual) * 100) : 0;
            const direction = pct >= 0 ? 'up' : 'down';
            const baseLabel = latestActualKey ? DataService.formatMonthLabel(latestActualKey) : 'latest month';
            insight.textContent = `${DataService.formatMonthLabel(state.forecastMonth)} forecast is Php ${fmt(forecast)}, ${direction} ${Math.abs(pct).toFixed(1)}% from ${baseLabel} actual.`;
        }
    }

    function renderAreaChart(state) {
        const canvas = document.getElementById('forecastAreaChart');
        if (!canvas || !window.Chart) return;
        if (areaChart) areaChart.destroy();

        areaChart = new Chart(canvas.getContext('2d'), {
            type: 'line',
            data: {
                labels: state.labels,
                datasets: [
                    {
                        label: 'Historical Actual',
                        data: state.actualSeries,
                        borderColor: '#3b82f6',
                        backgroundColor: 'rgba(59,130,246,0.18)',
                        fill: true,
                        tension: 0.35,
                        spanGaps: true
                    },
                    {
                        label: `${DataService.formatMonthLabel(state.forecastMonth)} Forecast`,
                        data: state.forecastSeries,
                        borderColor: '#ec4899',
                        backgroundColor: 'rgba(236,72,153,0.14)',
                        fill: false,
                        borderDash: [7, 5],
                        pointRadius: 4,
                        pointHoverRadius: 6,
                        spanGaps: true,
                        tension: 0.35
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                interaction: { mode: 'index', intersect: false },
                plugins: {
                    legend: { position: 'top' },
                    tooltip: {
                        callbacks: {
                            label: (ctx) => (ctx.raw == null ? null : `${ctx.dataset.label}: Php ${fmt(ctx.raw)}`)
                        }
                    }
                }
            }
        });
    }

    function renderBarChart(monthlyData) {
        const canvas = document.getElementById('categoryBarChart');
        if (!canvas || !window.Chart) return;
        if (barChart) barChart.destroy();

        const categories = monthlyData.categories || [];
        barChart = new Chart(canvas.getContext('2d'), {
            type: 'bar',
            data: {
                labels: categories.map((c) => c.category),
                datasets: [{
                    label: 'Expense (Php)',
                    data: categories.map((c) => parseFloat(c.total) || 0),
                    backgroundColor: 'rgba(99,102,241,0.75)',
                    borderRadius: 8
                }]
            },
            options: {
                indexAxis: 'y',
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false } },
                scales: {
                    x: { ticks: { callback: (v) => `Php ${fmt(v)}` } },
                    y: { grid: { display: false } }
                }
            }
        });
    }

    function renderInsights(monthlyData, predictionData) {
        const list = document.getElementById('insightList');
        const quick = document.getElementById('quickInsights');
        if (!list) return;

        const categories = monthlyData.categories || [];
        const predTotal = parseFloat(predictionData.total_predicted || 0);
        const actualTotal = categories.reduce((sum, c) => sum + (parseFloat(c.total) || 0), 0);
        const top = categories[0];
        const delta = predTotal - actualTotal;
        const messages = [
            `Forecast total is Php ${fmt(predTotal)} for the selected forecast month.`,
            top ? `${top.category} remains highest at Php ${fmt(top.total)}.` : 'No category trend available yet.',
            delta > 0
                ? `Predicted spending is up by Php ${fmt(delta)} vs historical total.`
                : `Predicted spending is down by Php ${fmt(Math.abs(delta))} vs historical total.`
        ];

        const html = messages.map((m, i) => `<div class="insight-item ${i === 2 && delta > 0 ? 'warning' : 'positive'}">${m}</div>`).join('');
        list.innerHTML = html;
        if (quick) quick.innerHTML = html;
        DataService.pushNavbarNotifications(messages.map((m, i) => ({
            level: i === 2 && delta > 0 ? 'warning' : 'info',
            message: m
        })));
    }

    async function loadAnalytics() {
        try {
            const forecastMonth = selectedForecastMonth();
            const [monthlyData, predictionData] = await Promise.all([
                DataService.getAnalyticsMonthly(),
                DataService.getPredictions(forecastMonth)
            ]);

            const state = buildChartState(monthlyData, predictionData);
            updateNavbarDescription(DataService.formatMonthLabel(state.forecastMonth));
            updateSummaryCards(monthlyData, predictionData, state);
            renderAreaChart(state);
            renderBarChart(monthlyData);
            renderInsights(monthlyData, predictionData);
        } catch (err) {
            console.error('Analytics load error:', err);
            NotificationService.error(err.message || 'Unable to load analytics right now.');
        }
    }

    function bindRangeControls() {
        const calendarBtn = document.getElementById('calendarBtn');
        const popover = document.getElementById('calendarPopover');
        if (!calendarBtn || !popover) return;
        const display = calendarBtn.querySelector('span');
        const options = Array.from(popover.querySelectorAll('.date-option'));

        function syncRangeDisplay() {
            options.forEach((btn) => btn.classList.toggle('active', btn.dataset.range === currentRange));
            const active = options.find((btn) => btn.dataset.range === currentRange);
            if (display && active) display.textContent = active.textContent;
        }

        calendarBtn.addEventListener('click', () => {
            const expanded = calendarBtn.getAttribute('aria-expanded') === 'true';
            calendarBtn.setAttribute('aria-expanded', String(!expanded));
            popover.setAttribute('aria-hidden', String(expanded));
            popover.style.display = expanded ? 'none' : 'block';
        });

        options.forEach((btn) => {
            btn.addEventListener('click', async () => {
                currentRange = btn.dataset.range || 'thisMonth';
                syncRangeDisplay();
                popover.style.display = 'none';
                popover.setAttribute('aria-hidden', 'true');
                calendarBtn.setAttribute('aria-expanded', 'false');
                await loadAnalytics();
            });
        });

        syncRangeDisplay();
    }

    function bindNavbarControls() {
        const forecastSelect = document.getElementById('dashboard-date-range');
        if (forecastSelect) {
            forecastSelect.addEventListener('change', async () => {
                localStorage.setItem('selectedDateRange', forecastSelect.value);
                await loadAnalytics();
            });
        }

        const rerunBtn = document.querySelector('.rerun-btn');
        if (rerunBtn) {
            rerunBtn.addEventListener('click', async () => {
                try {
                    await DataService.generatePredictions();
                    await setupNavbarForecastMonths();
                    await loadAnalytics();
                    NotificationService.success('Predictions refreshed for next 3 months.');
                } catch (err) {
                    NotificationService.error(err.message || 'Failed to re-run prediction.');
                }
            });
        }
    }

    function bindExport() {
        const pdfBtn = document.getElementById('btnExportPDF');
        const csvBtn = document.getElementById('btnExportCSV');
        const insightBtns = [document.getElementById('btnGenerateInsights'), document.getElementById('btnGenerateInsightsSecondary')];

        if (pdfBtn) {
            pdfBtn.addEventListener('click', async () => {
                if (typeof html2canvas === 'undefined' || !window.jspdf) {
                    NotificationService.info('PDF library still loading. Try again in a moment.');
                    return;
                }
                const root = document.querySelector('.main-content') || document.body;
                const canvas = await html2canvas(root, { scale: 1.5, useCORS: true });
                const { jsPDF } = window.jspdf;
                const pdf = new jsPDF('p', 'mm', 'a4');
                const width = pdf.internal.pageSize.getWidth();
                const height = (canvas.height * width) / canvas.width;
                pdf.addImage(canvas.toDataURL('image/png'), 'PNG', 0, 0, width, Math.min(height, 297));
                pdf.save('analytics_report.pdf');
            });
        }

        if (csvBtn) {
            csvBtn.addEventListener('click', async () => {
                try {
                    const monthly = await DataService.getAnalyticsMonthly();
                    const rows = [['month', 'total']];
                    Object.entries(monthly.monthly || {}).forEach(([m, v]) => rows.push([m, v]));
                    const csv = rows.map((r) => r.join(',')).join('\n');
                    const a = document.createElement('a');
                    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
                    a.download = 'analytics_export.csv';
                    a.click();
                    URL.revokeObjectURL(a.href);
                } catch (_err) {
                    NotificationService.error('CSV export failed.');
                }
            });
        }

        insightBtns.forEach((btn) => {
            if (btn) btn.addEventListener('click', loadAnalytics);
        });
    }

    document.addEventListener('DOMContentLoaded', async () => {
        if (!window.DataService || !DataService.guardAuth()) return;
        DataService.initNavbarNotifications();
        await setupNavbarForecastMonths();
        bindRangeControls();
        bindNavbarControls();
        bindExport();
        await loadAnalytics();
    });
})();
