(function analyticsController() {
    let areaChart = null;
    let barChart = null;
    let currentRange = 'thisMonth';

    const RANGE_MAP = {
        thisMonth: 1,
        lastMonth: 1,
        last3Months: 3
    };

    function toFloatSafe(v) { return Number.isFinite(Number(v)) ? Number(v) : 0; }

    function fmt(value) {
        return (parseFloat(value) || 0).toLocaleString('en-PH', { minimumFractionDigits: 2 });
    }

    function displayRangeLabel(range) {
        if (!range) return '';
        if (range === 'thisMonth') return 'This Month';
        if (range === 'lastMonth') return 'Last Month';
        if (range === 'last3Months') return 'Last 3 Months';
        return range;
    }

    function logout() {
        DataService.clearSession();
        window.location.href = 'Login.html';
    }
    window.logout = logout;

    function updateSummaryCards(monthlyData, predictionsList) {
        const totalEl = document.getElementById('totalForecast');
        const highestDayEl = document.getElementById('highestDayVal');
        const lowestDayEl = document.getElementById('lowestDayVal');
        const topCatEl = document.getElementById('mostCatVal');

        // Compute totals based on the currently selected range
        const monthsObj = monthlyData.monthly || {};
        const allKeys = Object.keys(monthsObj).sort();
        let selectedKeys = [];
        if (currentRange === 'thisMonth') selectedKeys = allKeys.slice(-1);
        else if (currentRange === 'lastMonth') selectedKeys = allKeys.slice(-2, -1);
        else if (currentRange === 'last3Months') selectedKeys = allKeys.slice(-3);
        else selectedKeys = allKeys.slice(-3);

        const totalVal = (selectedKeys.length ? selectedKeys.reduce((s, k) => s + (parseFloat(monthsObj[k]) || 0), 0) : (monthlyData.total_amount || monthlyData.total_forecast || Object.values(monthsObj || {}).reduce((sum, v) => sum + parseFloat(v || 0), 0)));
        if (totalEl) totalEl.textContent = fmt(totalVal);

        // Show highest/lowest days only if they fall into the selected keys (range); otherwise display overall values
        const highestDay = monthlyData?.highest_day || { amount: 0, date: null };
        const lowestDay = monthlyData?.lowest_day || { amount: 0, date: null };
        const highestAmt = (highestDay.date && selectedKeys.includes((highestDay.date || '').slice(0,7))) ? highestDay.amount : (monthlyData?.highest_day?.amount || 0);
        const lowestAmt = (lowestDay.date && selectedKeys.includes((lowestDay.date || '').slice(0,7))) ? lowestDay.amount : (monthlyData?.lowest_day?.amount || 0);
        if (highestDayEl) highestDayEl.textContent = fmt(highestAmt);
        if (lowestDayEl) lowestDayEl.textContent = fmt(lowestAmt);
        const top = (monthlyData.categories && monthlyData.categories.length) ? monthlyData.categories[0] : (monthlyData.top_category || null);
        if (topCatEl) topCatEl.textContent = fmt(top?.total || 0);

        // Update small helper text under cards
        try {
            const totalArticle = totalEl ? totalEl.closest('article') : null;
            if (totalArticle) {
                const small = totalArticle.querySelector('small');
                const catCount = (monthlyData.categories && monthlyData.categories.length) || (monthlyData.categories ? monthlyData.categories.length : 0);
                if (small) small.textContent = `Based on ${catCount} inventory categories • Range: ${displayRangeLabel(currentRange)}`;
            }

            const highArticle = highestDayEl ? highestDayEl.closest('article') : null;
            if (highArticle) {
                const small = highArticle.querySelector('small');
                if (small) small.textContent = (highestDay.date && selectedKeys.includes((highestDay.date || '').slice(0,7))) ? highestDay.date : 'N/A';
            }

            const lowArticle = lowestDayEl ? lowestDayEl.closest('article') : null;
            if (lowArticle) {
                const small = lowArticle.querySelector('small');
                if (small) small.textContent = (lowestDay.date && selectedKeys.includes((lowestDay.date || '').slice(0,7))) ? lowestDay.date : 'N/A';
            }
        } catch (e) {
            // defensive
        }
        if (top) {
            let mostCatSmall = document.querySelector('#mostCatVal + small');
            if (!mostCatSmall) {
                const span = document.querySelector('#mostCatVal');
                mostCatSmall = span ? (span.closest('article') || span.parentElement).querySelector('small') : null;
            }
            const percent = (top.total && Object.values(monthsObj || {}).length) ? ((top.total / Object.values(monthsObj || {}).reduce((sum, v) => sum + parseFloat(v || 0), 0)) * 100) : 0;
            if (mostCatSmall) mostCatSmall.textContent = `${top.category} - ${percent.toFixed(1)}% of total (overall)`;
        }

        const monthlyGrid = document.querySelector('.monthly-summary-grid');
        if (monthlyGrid) {
            monthlyGrid.innerHTML = '';
            // Show selected months (based on currentRange)
            const monthsObj = monthlyData.monthly || {};
            const sortedKeys = Object.keys(monthsObj).sort();
            const lastKeys = selectedKeys.length ? selectedKeys : sortedKeys.slice(-2);

            lastKeys.forEach((k) => {
                const v = monthsObj[k];
                const box = document.createElement('div');
                box.className = 'monthly-box';
                box.innerHTML = `
                    <p class="month-label">${DataService.formatMonthLabel(k)}</p>
                    <p class="month-value">\u20B1 <span>${fmt(v)}</span></p>
                `;
                monthlyGrid.appendChild(box);
            });

            // Add predicted month box if available (predictionsList may have {predictions} or {results})
            try {
                let forecastMonth = null;
                let forecastAmount = null;
                if (predictionsList) {
                    // Predictions endpoint returns {months, results, predictions}
                    if (Array.isArray(predictionsList.predictions) && predictionsList.predictions.length) {
                        forecastMonth = predictionsList.predictions[0].month;
                        forecastAmount = predictionsList.predictions[0].total_predicted || predictionsList.predictions[0].total || 0;
                    } else if (Array.isArray(predictionsList.results) && predictionsList.results.length) {
                        const first = predictionsList.results[0];
                        forecastMonth = first.month || (predictionsList.months && predictionsList.months[0]);
                        forecastAmount = first.total_predicted || first.total_predicted === 0 ? first.total_predicted : (first.total || 0);
                    } else if (predictionsList && predictionsList.month && predictionsList.total_predicted !== undefined) {
                        forecastMonth = predictionsList.month;
                        forecastAmount = predictionsList.total_predicted;
                    }
                }
                if (forecastMonth) {
                    const box = document.createElement('div');
                    box.className = 'monthly-box forecast-box';
                    const prevVal = lastKeys.length ? (monthsObj[lastKeys[lastKeys.length - 1]] || 0) : 0;
                    const pct = prevVal ? (((forecastAmount - prevVal) / prevVal) * 100) : 0;
                    box.innerHTML = `
                        <p class="month-label">${DataService.formatMonthLabel(forecastMonth)}</p>
                        <p class="month-value" style="color:#0b5cff">Php <span>${fmt(forecastAmount)}</span></p>
                        <small class="month-change ${pct >= 0 ? 'positive' : 'negative'}">${pct >= 0 ? '+' : ''}${pct.toFixed(0)}% from previous</small>
                    `;
                    monthlyGrid.appendChild(box);
                }
            } catch (e) {
                // ignore render errors
            }
        }
    }

    async function renderAreaChart(monthlyData, predictionsList) {
        const canvas = document.getElementById('forecastAreaChart');
        if (!canvas || !window.Chart) return;
        if (areaChart) areaChart.destroy();
        const monthly = monthlyData || {};
        // Build historical labels and values
        const histKeys = Object.keys(monthly).sort();
        const rangeCount = RANGE_MAP[currentRange] || 3;
        const histSlice = histKeys.slice(-rangeCount);
        const histLabels = histSlice.map(k => DataService.formatMonthLabel(k));
        const histValues = histSlice.map(k => parseFloat(monthly[k]) || 0);

        // Build forecast series from provided predictions list (if any)
        let forecastLabels = [];
        let forecastValues = [];
        try {
            const preds = predictionsList && predictionsList.results ? predictionsList.results : (predictionsList || {}).predictions || [];
            // If DataService.getNextThreePredictions returned structured list
            if (Array.isArray(preds) && preds.length) {
                // preds may be array of {month, total_predicted}
                for (const p of preds) {
                    if (p && p.month) {
                        forecastLabels.push(DataService.formatMonthLabel(p.month));
                        forecastValues.push(parseFloat(p.total_predicted || p.total_predicted === 0 ? p.total_predicted : p.total || 0) || 0);
                    }
                }
            } else if (predictionsList && Array.isArray(predictionsList.predictions)) {
                // DataService.getNextThreePredictions returns {months, results, predictions}
                for (const item of (predictionsList.predictions || [])) {
                    forecastLabels.push(DataService.formatMonthLabel(item.month));
                    forecastValues.push(parseFloat(item.total_predicted || 0) || 0);
                }
            }
        } catch (e) {
            // ignore
        }

        // Combine labels so chart shows historical then forecasts side-by-side
        const labels = [...histLabels, ...forecastLabels];
        const historicalData = [...histValues, ...Array(forecastLabels.length).fill(null)];
        const forecastData = [...Array(histLabels.length).fill(null), ...forecastValues];

        areaChart = new Chart(canvas.getContext('2d'), {
            type: 'line',
            data: {
                labels,
                datasets: [
                    {
                        label: 'Historical Expenses',
                        data: historicalData,
                        borderColor: '#3b82f6',
                        backgroundColor: 'rgba(59,130,246,0.18)',
                        fill: true,
                        tension: 0.35
                    },
                    {
                        label: 'Forecast',
                        data: forecastData,
                        borderColor: '#f97316',
                        backgroundColor: 'rgba(249,115,22,0.12)',
                        borderDash: [6, 4],
                        fill: false,
                        tension: 0.35
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { position: 'top' },
                    tooltip: { callbacks: { label: ctx => `Expense: \u20B1 ${fmt(ctx.raw)}` } }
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
                labels: categories.map(c => c.category),
                datasets: [{
                    label: 'Expense (₱)',
                    data: categories.map(c => parseFloat(c.total) || 0),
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
                    x: { ticks: { callback: v => `₱ ${fmt(v)}` } },
                    y: { grid: { display: false } }
                }
            }
        });
    }

    function renderInsights(monthlyData) {
        const list = document.getElementById('insightList');
        if (!list) return;


        const categories = monthlyData?.categories || [];
        const sorted = [...categories].sort((a, b) => parseFloat(b.total || 0) - parseFloat(a.total || 0));
        const top = sorted[0] || null;
        const monthlyTotals = monthlyData?.monthly || {};
        const allKeys = Object.keys(monthlyTotals).sort();
        let selectedKeys = [];
        if (currentRange === 'thisMonth') selectedKeys = allKeys.slice(-1);
        else if (currentRange === 'lastMonth') selectedKeys = allKeys.slice(-2, -1);
        else if (currentRange === 'last3Months') selectedKeys = allKeys.slice(-3);
        else selectedKeys = allKeys.slice(-3);
        const total = selectedKeys.length ? selectedKeys.reduce((s, k) => s + (parseFloat(monthlyTotals[k]) || 0), 0) : Object.values(monthlyTotals).reduce((sum, v) => sum + parseFloat(v || 0), 0);
        const monthKeys = selectedKeys.length ? selectedKeys : Object.keys(monthlyTotals || {});
        const topShare = total && top ? ((parseFloat(top.total || 0) / total) * 100).toFixed(1) : '0.0';

        const insights = [
            { tone: 'info', title: 'Total Expenses', value: `₱ ${fmt(total)}`, body: `Range: ${displayRangeLabel(currentRange)} (${monthKeys.length} months)` },
            { tone: 'neutral', title: 'Top Category', value: top?.category || 'N/A', body: top ? `₱ ${fmt(top.total)} (${topShare}%)` : 'Upload data' },
            { tone: 'info', title: 'High Day', value: `₱ ${fmt(monthlyData?.highest_day?.amount || 0)}`, body: monthlyData?.highest_day?.date || 'N/A' },
            { tone: 'positive', title: 'Low Day', value: `₱ ${fmt(monthlyData?.lowest_day?.amount || 0)}`, body: monthlyData?.lowest_day?.date || 'N/A' }
        ];

        list.innerHTML = insights.map(item => `
            <div class="insight-item ${item.tone}">
                <div class="insight-item-header">
                    <span class="insight-tag">${item.title}</span>
                    <span class="insight-value">${item.value}</span>
                </div>
                <p class="insight-body">${item.body}</p>
            </div>
        `).join('');
    }

    async function loadAnalytics() {
        try {
            showLoading();
            // Try dashboard summary first to validate backend availability
            const dashboard = await DataService.getAnalyticsDashboard().catch(e => { throw new Error('Dashboard error: ' + (e.message || e)); });
            const monthlyData = await DataService.getAnalyticsMonthly().catch(e => { throw new Error('Monthly error: ' + (e.message || e)); });
            const predictionsList = await DataService.getNextThreePredictions().catch(() => null);
            console.debug('Analytics dashboard:', dashboard);
            console.debug('Analytics monthly:', monthlyData);
            hideLoading();

            updateSummaryCards(monthlyData, predictionsList);
            await renderAreaChart(monthlyData.monthly, predictionsList);
            renderBarChart(monthlyData);
            renderInsights(monthlyData);
        } catch (err) {
            hideLoading();
            console.error('Analytics error:', err);
            const msg = (err && err.message) ? `Analytics error: ${err.message}` : 'Analytics data unavailable. Backend may be down.';
            NotificationService.error(msg);
        }
    }

    function showLoading() {
        document.querySelectorAll('.summary-card h2 span, .chart-wrapper canvas').forEach(el => {
            el.style.opacity = '0.5';
        });
    }

    function hideLoading() {
        document.querySelectorAll('.summary-card h2 span, .chart-wrapper canvas').forEach(el => {
            el.style.opacity = '1';
        });
    }

    function bindRangeControls() {
        const calendarBtn = document.getElementById('calendarBtn');
        const popover = document.getElementById('calendarPopover');
        if (!calendarBtn || !popover) return;
        const display = document.getElementById('rangeDateDisplay');
        const options = Array.from(popover.querySelectorAll('.date-option'));

        function syncRangeDisplay() {
            options.forEach(btn => btn.classList.toggle('active', btn.dataset.range === currentRange));
            const active = options.find(btn => btn.dataset.range === currentRange);
            if (display && active) display.textContent = active.textContent;
        }

        calendarBtn.addEventListener('click', () => {
            const expanded = calendarBtn.getAttribute('aria-expanded') === 'true';
            calendarBtn.setAttribute('aria-expanded', !expanded);
            popover.setAttribute('aria-hidden', expanded);
            popover.style.display = expanded ? 'none' : 'block';
        });

        options.forEach(btn => {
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

    function bindExport() {
        document.getElementById('btnExportPDF')?.addEventListener('click', async () => {
            if (typeof html2canvas === 'undefined' || !window.jspdf) {
                NotificationService.info('PDF loading...');
                return;
            }
            const canvas = await html2canvas(document.querySelector('.main-content'));
            const pdf = new window.jspdf.jsPDF('p', 'mm', 'a4');
            const width = pdf.internal.pageSize.getWidth();
            const height = (canvas.height * width) / canvas.width;
            pdf.addImage(canvas.toDataURL('image/png'), 'PNG', 0, 0, width, height);
            pdf.save('analytics.pdf');
        });

        document.getElementById('btnExportCSV')?.addEventListener('click', async () => {
            try {
                const data = await DataService.getAnalyticsMonthly();
                const rows = [['Month', 'Total']];
                Object.entries(data.monthly || {}).forEach(([m, v]) => rows.push([DataService.formatMonthLabel(m), v]));
                const csv = rows.map(r => r.join(',')).join('\n');
                const a = document.createElement('a');
                a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
                a.download = 'analytics.csv';
                a.click();
            } catch (err) {
                NotificationService.error('Export failed');
            }
        });

        document.querySelectorAll('[id*="btnGenerateInsights"]').forEach(btn => {
            btn?.addEventListener('click', loadAnalytics);
        });
    }

    document.addEventListener('DOMContentLoaded', async () => {
        if (!window.DataService || !DataService.guardAuth()) return;
        DataService.initNavbarNotifications();
        await configureNavbarMonthPicker();
        bindRangeControls();
        bindExport();
        await loadAnalytics();
    });

    // Reload analytics when the page becomes visible again (fixes tab-switch stale-fetch issues)
    document.addEventListener('visibilitychange', async () => {
        try {
            if (document.visibilityState === 'visible') {
                await loadAnalytics();
            }
        } catch (_e) {
            // noop
        }
    });

    async function configureNavbarMonthPicker() {
        const select = document.getElementById('dashboard-date-range');
        if (!select || !window.DataService) return;
        let months = [];
        try {
            const next3 = await DataService.getNextThreePredictions();
            months = Array.isArray(next3.months) ? next3.months : [];
        } catch (_err) {
            // ignore
        }
        if (!months.length) {
            const todayKey = new Date().toISOString().slice(0, 7);
            months = DataService.nextMonths(todayKey, 3);
        }

        select.innerHTML = '';
        months.forEach((key, index) => {
            const option = document.createElement('option');
            const label = DataService.formatMonthLabel(key);
            option.value = key;
            option.textContent = index === 0 ? `${label} (Forecast)` : label;
            if (index === 0) option.selected = true;
            select.appendChild(option);
        });

        select.addEventListener('change', async () => {
            // Reload analytics to reflect selection change
            try {
                await loadAnalytics();
            } catch (_e) {
                // noop
            }
        });
    }
})();
