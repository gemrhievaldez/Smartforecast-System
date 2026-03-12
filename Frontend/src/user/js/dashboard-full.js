/**
 * Dashboard controller:
 * - keeps navbar month picker limited to next 3 forecast months
 * - renders prediction charts by interval: daily, weekly, monthly
 * - supports category filtering
 * - supports insight acknowledge/snooze actions with persistence
 */
(function dashboardController() {
    const CATEGORIES = ["Beverages", "Frozen Goods", "Canned Goods", "Snacks", "Condiments", "Toiletries"];
    const COLOR_MAP = {
        "Beverages": "#6C63FF",
        "Frozen Goods": "#F47174",
        "Canned Goods": "#FFC75F",
        "Snacks": "#008F7A",
        "Condiments": "#32B3DC",
        "Toiletries": "#FF6E31"
    };
    const INSIGHT_STATE_KEY = "sf_dashboard_insight_state_v1";
    const BUDGET_PROJECTION_SYNC_KEY = "sf_budget_projection_sync_v1";
    const SNOOZE_DURATION_MS = 2 * 60 * 60 * 1000;

    let areaChart = null;
    let barChart = null;
    let graphsReady = false;
    let monthLabelMap = {};
    let lastInsightSignature = "";

    function toFloat(value, fallback = 0) {
        const n = parseFloat(value);
        return Number.isFinite(n) ? n : fallback;
    }

    function peso(value) {
        return `Php ${toFloat(value).toLocaleString("en-PH", { minimumFractionDigits: 2 })}`;
    }

    function hexToRgba(hex, alpha) {
        const cleaned = String(hex || "").replace("#", "");
        if (cleaned.length !== 6) return `rgba(99, 102, 241, ${alpha})`;
        const r = parseInt(cleaned.slice(0, 2), 16);
        const g = parseInt(cleaned.slice(2, 4), 16);
        const b = parseInt(cleaned.slice(4, 6), 16);
        return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    }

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

    function loadInsightStateMap() {
        const map = getStoredJson(INSIGHT_STATE_KEY, {});
        const now = Date.now();
        let changed = false;
        Object.keys(map).forEach((key) => {
            const entry = map[key] || {};
            if (entry.snooze_until && Number(entry.snooze_until) <= now) {
                delete entry.snooze_until;
                changed = true;
            }
            if (!entry.acknowledged && !entry.snooze_until) {
                delete map[key];
                changed = true;
            } else {
                map[key] = entry;
            }
        });
        if (changed) setStoredJson(INSIGHT_STATE_KEY, map);
        return map;
    }

    function saveInsightStateMap(map) {
        setStoredJson(INSIGHT_STATE_KEY, map);
    }

    function saveBudgetProjectionSnapshot(monthKey, suggested, predicted) {
        if (!monthKey) return;
        const map = getStoredJson(BUDGET_PROJECTION_SYNC_KEY, {});
        map[String(monthKey)] = {
            month: String(monthKey),
            suggested_budget: toFloat(suggested),
            predicted_budget: toFloat(predicted),
            delta: +(toFloat(predicted) - toFloat(suggested)).toFixed(2),
            updated_at: new Date().toISOString()
        };
        setStoredJson(BUDGET_PROJECTION_SYNC_KEY, map);
    }

    function insightStateKey(monthKey, category) {
        return `${String(monthKey)}|${String(category)}`;
    }

    function logout() {
        DataService.clearSession();
        window.location.href = "Login.html";
    }
    window.logout = logout;

    function selectedBaseMonth() {
        const select = document.getElementById("dashboard-date-range");
        if (!select) return new Date().toISOString().slice(0, 7);
        return monthLabelMap[select.value] || new Date().toISOString().slice(0, 7);
    }

    function selectedTrendInterval() {
        return (document.getElementById("timeIntervalSelect")?.value || "monthly").toLowerCase();
    }

    function selectedTrendCategory() {
        return document.getElementById("categorySelect")?.value || "all";
    }

    function getMonthPredictionRecord(state, monthKey) {
        return (state.monthPredictions || []).find((x) => String(x.month) === String(monthKey)) || {
            month: monthKey,
            predictions: {}
        };
    }

    function daysInMonth(monthKey) {
        const [year, month] = String(monthKey).split("-").map(Number);
        if (!year || !month) return 30;
        return new Date(year, month, 0).getDate();
    }

    function buildDailyLabels(monthKey, totalDays) {
        const [year, month] = String(monthKey).split("-").map(Number);
        return Array.from({ length: totalDays }, (_, i) => {
            const d = new Date(year, month - 1, i + 1);
            return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
        });
    }

    function buildNormalizedDailyWeights(totalDays) {
        const weights = Array.from({ length: totalDays }, (_, i) => {
            const day = i + 1;
            const weeklyWave = 1 + (0.18 * Math.sin((2 * Math.PI * day) / 7));
            const monthlyWave = 1 + (0.06 * Math.cos((2 * Math.PI * day) / Math.max(totalDays, 1)));
            return Math.max(weeklyWave * monthlyWave, 0.2);
        });
        const sum = weights.reduce((acc, w) => acc + w, 0) || 1;
        return weights.map((w) => w / sum);
    }

    function distributeAmount(amount, normalizedWeights) {
        const total = Math.max(toFloat(amount), 0);
        return normalizedWeights.map((w) => +(total * w).toFixed(2));
    }

    function toWeeklySeries(dailySeries) {
        const out = [];
        for (let i = 0; i < dailySeries.length; i += 7) {
            const weekChunk = dailySeries.slice(i, i + 7);
            out.push(+weekChunk.reduce((acc, v) => acc + v, 0).toFixed(2));
        }
        return out;
    }

    function formatAxisMonth(monthKey) {
        const [year, month] = String(monthKey).split("-").map(Number);
        const d = new Date(year, (month || 1) - 1, 1);
        if (Number.isNaN(d.getTime())) return String(monthKey);
        return d.toLocaleDateString("en-US", { month: "short", year: "numeric" });
    }

    async function configureDashboardMonthPicker() {
        const select = document.getElementById("dashboard-date-range");
        if (!select) return;

        let months = [];
        try {
            const predBundle = await DataService.getNextThreePredictions();
            months = Array.isArray(predBundle.months) ? predBundle.months : [];
        } catch (_err) {}
        if (!months.length) {
            const todayKey = new Date().toISOString().slice(0, 7);
            months = DataService.nextMonths(todayKey, 3);
        }

        monthLabelMap = {};
        select.innerHTML = "";
        months.forEach((key, index) => {
            const option = document.createElement("option");
            const label = DataService.formatMonthLabel(key);
            option.value = label;
            option.textContent = `${label}${index === 0 ? " (Forecast)" : ""}`;
            if (index === 0) option.selected = true;
            monthLabelMap[label] = key;
            select.appendChild(option);
        });

        const stored = localStorage.getItem("selectedDateRange");
        if (stored && monthLabelMap[stored]) {
            select.value = stored;
        }
        localStorage.setItem("selectedDateRange", select.value);
    }

    function ensureGraphObservers(loadFn) {
        const chartContainers = document.querySelectorAll("#areaForecastChart, #barComparisonChart");
        if (!chartContainers.length) return;

        const observer = new IntersectionObserver((entries) => {
            const anyVisible = entries.some((entry) => entry.isIntersecting);
            if (anyVisible && !graphsReady) {
                graphsReady = true;
                loadFn();
            }
        }, { rootMargin: "120px 0px" });

        chartContainers.forEach((node) => observer.observe(node));
    }

    async function fetchDashboardState(baseMonth) {
        const [summary, expenses, trend, activity, budgets, next3, metrics] = await Promise.all([
            DataService.getExpensesSummary().catch(() => ({ summary: [] })),
            DataService.getExpenses({ limit: 5000 }).catch(() => ({ expenses: [] })),
            DataService.getTrendPercent().catch(() => ({ percent_change: 0 })),
            DataService.getActivity().catch(() => ({ activities: [] })),
            DataService.getBudgets(baseMonth).catch(() => ({ budgets: [] })),
            DataService.getNextThreePredictions().catch(() => ({ months: [], results: [] })),
            DataService.getPredictionMetricsLatest(baseMonth, 8).catch(() => ({ metrics: [] }))
        ]);

        let months = Array.isArray(next3.months) ? next3.months : [];
        let monthPredictions = Array.isArray(next3.results) ? next3.results : [];
        if (!months.length || !monthPredictions.length) {
            months = DataService.nextMonths(baseMonth, 3);
            monthPredictions = await Promise.all(
                months.map((m) => DataService.getPredictions(m).catch(() => ({ month: m, predictions: {} })))
            );
        }

        return {
            months,
            summary,
            expenses,
            trend,
            activity,
            budgets,
            monthPredictions,
            metrics,
            selectedMonth: baseMonth
        };
    }

    function renderCards(state) {
        const selectedPred = getMonthPredictionRecord(state, state.selectedMonth);
        const latestPreds = selectedPred.predictions || {};
        const totalPredicted = Object.values(latestPreds).reduce((sum, v) => sum + toFloat(v), 0);
        const totalActual = (state.summary.summary || []).reduce((sum, row) => sum + toFloat(row.total), 0);
        const topCat = (state.summary.summary || []).reduce((acc, row) => {
            if (!acc || toFloat(row.total) > toFloat(acc.total)) return row;
            return acc;
        }, null);
        const costly = (state.expenses.expenses || []).reduce((acc, row) => {
            if (!acc || toFloat(row.total_cost) > toFloat(acc.total_cost)) return row;
            return acc;
        }, null);

        const predBox = document.querySelector("#card-predicted-expenses .box-placeholder");
        if (predBox) predBox.textContent = peso(totalPredicted);

        const topBox = document.querySelector("#card-top-category .box-placeholder");
        const topText = document.querySelector("#card-top-category p");
        if (topBox) topBox.textContent = peso(topCat?.total || 0);
        if (topText) topText.textContent = `${topCat?.category || "N/A"} - Highest Projected Expenses`;

        const costBox = document.querySelector("#card-most-costly-product .box-placeholder");
        const costText = document.querySelector("#card-most-costly-product p");
        if (costBox) costBox.textContent = peso(costly?.total_cost || 0);
        if (costText) costText.textContent = costly?.product_name || "N/A";

        const trendBox = document.querySelector("#card-overall-trend .box-placeholder");
        const trendText = document.querySelector("#card-overall-trend p");
        const pct = toFloat(state.trend.percent_change || 0);
        const basis = state.trend.basis || "month_over_month";
        if (trendBox) trendBox.textContent = `${pct >= 0 ? "+" : ""}${pct.toFixed(1)}%`;
        if (trendText) {
            if (basis === "insufficient_history") {
                trendText.textContent = "Not enough history yet";
            } else if (basis.indexOf("last_") === 0 && state.trend.window_days) {
                trendText.textContent = pct >= 0
                    ? `Increase vs. previous ${state.trend.window_days} days`
                    : `Decrease vs. previous ${state.trend.window_days} days`;
            } else {
                trendText.textContent = pct >= 0 ? "Increase vs. last month" : "Decrease vs. last month";
            }
        }

        const suggestedEl = document.getElementById("suggested-budget-amt");
        const currentEl = document.getElementById("current-budget-amt");
        const projectionNote = document.getElementById("budget-projection-note");
        const suggestedBar = document.querySelector(".budget-projection-container .progress-suggested");
        const currentBar = document.querySelector(".budget-projection-container .progress-current");
        const totalBudget = (state.budgets.budgets || []).reduce((sum, row) => sum + toFloat(row.budgeted_amount), 0);
        const suggested = totalBudget || totalActual;
        const predicted = totalPredicted;
        if (suggestedEl) suggestedEl.textContent = peso(suggested);
        if (currentEl) currentEl.textContent = peso(predicted);

        const base = Math.max(suggested, predicted, 1);
        if (suggestedBar) suggestedBar.style.width = `${Math.min(100, (suggested / base) * 100)}%`;
        if (currentBar) currentBar.style.width = `${Math.min(100, (predicted / base) * 100)}%`;

        const delta = predicted - suggested;
        if (projectionNote) {
            projectionNote.textContent = delta > 0
                ? `Projected to exceed budget by ${peso(delta)}`
                : `Projected to stay under budget by ${peso(Math.abs(delta))}`;
        }
        saveBudgetProjectionSnapshot(state.selectedMonth, suggested, predicted);
    }

    function buildPredictionSeries(state) {
        const interval = selectedTrendInterval();
        const categoryFilter = selectedTrendCategory();
        const categories = categoryFilter === "all" ? CATEGORIES : [categoryFilter];

        if (interval === "monthly") {
            const months = (state.months && state.months.length) ? state.months : [state.selectedMonth];
            const labels = months.map(formatAxisMonth);
            const datasets = categories.map((cat) => ({
                category: cat,
                label: `${cat} (Monthly Forecast)`,
                borderColor: COLOR_MAP[cat] || "#6C63FF",
                data: months.map((m) => {
                    const rec = getMonthPredictionRecord(state, m);
                    return toFloat(rec.predictions?.[cat]);
                })
            }));
            return {
                labels,
                datasets,
                description: "Monthly view shows next 3 forecast months from navbar selection."
            };
        }

        const monthKey = state.selectedMonth || state.months?.[0] || new Date().toISOString().slice(0, 7);
        const selectedPred = getMonthPredictionRecord(state, monthKey);
        const predByCat = selectedPred.predictions || {};
        const totalDays = daysInMonth(monthKey);
        const weights = buildNormalizedDailyWeights(totalDays);
        const dailyLabels = buildDailyLabels(monthKey, totalDays);

        if (interval === "daily") {
            const datasets = categories.map((cat) => ({
                category: cat,
                label: `${cat} (Daily Forecast)`,
                borderColor: COLOR_MAP[cat] || "#6C63FF",
                data: distributeAmount(predByCat[cat], weights)
            }));
            return {
                labels: dailyLabels,
                datasets,
                description: `Daily forecast distribution for ${DataService.formatMonthLabel(monthKey)}.`
            };
        }

        const weeklyLabels = Array.from({ length: Math.ceil(totalDays / 7) }, (_, i) => `Week ${i + 1}`);
        const datasets = categories.map((cat) => {
            const daily = distributeAmount(predByCat[cat], weights);
            return {
                category: cat,
                label: `${cat} (Weekly Forecast)`,
                borderColor: COLOR_MAP[cat] || "#6C63FF",
                data: toWeeklySeries(daily)
            };
        });
        return {
            labels: weeklyLabels,
            datasets,
            description: `Weekly forecast buckets for ${DataService.formatMonthLabel(monthKey)}.`
        };
    }

    function renderAreaChart(state) {
        const canvas = document.getElementById("areaForecastChart");
        if (!canvas || !window.Chart) return;
        if (areaChart) areaChart.destroy();

        const series = buildPredictionSeries(state);
        const ctx = canvas.getContext("2d");
        const interval = selectedTrendInterval();
        const manyPoints = series.labels.length > 20;

        const datasets = (series.datasets || []).map((ds, idx) => {
            const gradient = ctx.createLinearGradient(0, 0, 0, 280);
            gradient.addColorStop(0, hexToRgba(ds.borderColor, 0.28));
            gradient.addColorStop(1, hexToRgba(ds.borderColor, 0.02));
            return {
                label: ds.label,
                data: ds.data,
                fill: true,
                borderColor: ds.borderColor,
                backgroundColor: gradient,
                borderWidth: 2.4,
                pointRadius: manyPoints ? 0 : 3,
                pointHoverRadius: manyPoints ? 0 : 5,
                tension: 0.38
            };
        });

        const finalLabels = series.labels.length ? series.labels : ["No Data"];
        areaChart = new Chart(canvas, {
            type: "line",
            data: { labels: finalLabels, datasets: datasets.length ? datasets : [{ label: "No Data", data: [0] }] },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                animation: { duration: 650, easing: "easeOutQuart" },
                plugins: {
                    legend: { position: "bottom" },
                    tooltip: {
                        mode: "index",
                        intersect: false,
                        callbacks: {
                            label: (ctxItem) => `${ctxItem.dataset.label}: ${peso(ctxItem.raw)}`
                        }
                    }
                },
                interaction: { mode: "nearest", axis: "x", intersect: false },
                scales: {
                    y: {
                        beginAtZero: true,
                        ticks: { callback: (v) => `Php ${Number(v).toLocaleString("en-PH")}` }
                    },
                    x: { grid: { display: false } }
                }
            }
        });

        const legendEl = document.getElementById("area-chart-legend");
        if (legendEl) {
            legendEl.innerHTML = (series.datasets || []).map((ds) => (
                `<span class="legend-dot" style="background:${ds.borderColor}"></span>${ds.category}`
            )).join(" ");
        }
        const sectionDesc = document.querySelector(".inventory-expense-forecast .section-desc");
        if (sectionDesc) sectionDesc.textContent = series.description;

        const barDesc = document.querySelector(".bar-category-comparison .section-desc");
        if (barDesc) {
            barDesc.textContent = interval === "monthly"
                ? "Monthly predicted costs aligned to the three forecast months."
                : "Predicted costs per category for the selected forecast month.";
        }
    }

    function renderBarChart(state) {
        const canvas = document.getElementById("barComparisonChart");
        if (!canvas || !window.Chart) return;
        if (barChart) barChart.destroy();

        const interval = selectedTrendInterval();
        const categoryFilter = selectedTrendCategory();
        const selectedPred = getMonthPredictionRecord(state, state.selectedMonth);
        const preds = selectedPred.predictions || {};

        let labels = [];
        let data = [];
        let datasetLabel = "Predicted";
        let colors = [];

        if (interval === "monthly" && categoryFilter !== "all") {
            labels = state.months.map(formatAxisMonth);
            data = state.months.map((m) => {
                const rec = getMonthPredictionRecord(state, m);
                return toFloat(rec.predictions?.[categoryFilter]);
            });
            datasetLabel = `${categoryFilter} (3-Month Forecast)`;
            colors = labels.map(() => hexToRgba(COLOR_MAP[categoryFilter] || "#6C63FF", 0.75));
        } else if (categoryFilter === "all") {
            labels = CATEGORIES;
            data = CATEGORIES.map((c) => toFloat(preds[c]));
            datasetLabel = `${DataService.formatMonthLabel(state.selectedMonth)} Forecast`;
            colors = CATEGORIES.map((c) => COLOR_MAP[c] || "#6C63FF");
        } else {
            labels = [categoryFilter];
            data = [toFloat(preds[categoryFilter])];
            datasetLabel = `${categoryFilter} Forecast`;
            colors = [COLOR_MAP[categoryFilter] || "#6C63FF"];
        }

        barChart = new Chart(canvas, {
            type: "bar",
            data: {
                labels,
                datasets: [{
                    label: datasetLabel,
                    data,
                    backgroundColor: colors,
                    borderRadius: 8
                }]
            },
            options: {
                indexAxis: "y",
                responsive: true,
                maintainAspectRatio: false,
                animation: { duration: 600, easing: "easeOutQuart" },
                plugins: { legend: { display: false } },
                scales: {
                    x: {
                        beginAtZero: true,
                        ticks: { callback: (v) => `Php ${Number(v).toLocaleString("en-PH")}` }
                    }
                }
            }
        });
    }

    function renderActivity(state) {
        const feed = document.querySelector(".activity-feed-list");
        if (!feed) return;
        const rows = (state.activity.activities || []).slice(0, 3);
        if (!rows.length) {
            feed.innerHTML = `
                <li>
                    <div class="avatar"><img src="https://i.pravatar.cc/40?u=system" alt=""></div>
                    <div class="activity-content"><b>System</b> No recent user activity yet. <time>-</time></div>
                </li>
            `;
            return;
        }
        feed.innerHTML = rows.map((a) => `
            <li>
                <div class="avatar"><img src="https://i.pravatar.cc/40?u=${encodeURIComponent(a.user)}" alt=""></div>
                <div class="activity-content"><b>${a.user}</b> ${a.action}. <time>${a.time}</time></div>
            </li>
        `).join("");
    }

    function renderTrainingScores(state) {
        const summaryEl = document.getElementById("training-score-summary");
        const listEl = document.getElementById("training-score-list");
        const rows = (state.metrics && Array.isArray(state.metrics.metrics)) ? state.metrics.metrics : [];

        if (!rows.length) {
            if (summaryEl) summaryEl.textContent = "No model scores available yet for the selected month.";
            if (listEl) listEl.innerHTML = "<li>Run prediction after importing expenses to generate training scores.</li>";
            return;
        }

        const monthRows = rows.filter((r) => String(r.target_month || "") === String(state.selectedMonth));
        const scoped = monthRows.length ? monthRows : rows;

        const avg = (arr, key) => {
            if (!arr.length) return 0;
            return arr.reduce((sum, row) => sum + toFloat(row[key]), 0) / arr.length;
        };
        const avgR2 = avg(scoped, "r2_score");
        const avgRmse = avg(scoped, "rmse");
        const avgMae = avg(scoped, "mae");
        const avgMape = avg(scoped, "mape");

        if (summaryEl) {
            summaryEl.textContent = `R2: ${avgR2.toFixed(3)} | RMSE: ${avgRmse.toFixed(2)} | MAE: ${avgMae.toFixed(2)} | MAPE: ${avgMape.toFixed(2)}%`;
        }

        if (listEl) {
            const topRows = [...scoped]
                .sort((a, b) => toFloat(b.sample_size) - toFloat(a.sample_size))
                .slice(0, 4);
            listEl.innerHTML = topRows.map((row) => `
                <li><b>${row.category}</b>: R2 ${toFloat(row.r2_score).toFixed(3)}, MAPE ${toFloat(row.mape).toFixed(2)}%</li>
            `).join("");
        }
    }

    function renderInsights(state) {
        const nodes = Array.from(document.querySelectorAll(".smart-insights-alert-grid .insight-box"));
        if (!nodes.length) return;

        const actualByCat = {};
        (state.summary.summary || []).forEach((row) => {
            actualByCat[row.category] = toFloat(row.total);
        });
        const selectedPred = getMonthPredictionRecord(state, state.selectedMonth);
        const predByCat = selectedPred.predictions || {};

        const insightRows = CATEGORIES.map((category) => {
            const actual = toFloat(actualByCat[category]);
            const predicted = toFloat(predByCat[category]);
            const ratio = actual > 0 ? (predicted / actual) : (predicted > 0 ? 1.2 : 1);
            const variance = predicted - actual;
            let level = "stable";
            let message = `${category} is stable with minimal change.`;

            if (ratio >= 1.2) {
                level = "high";
                message = `${category} is projected to increase by ${peso(Math.abs(variance))}. Tighten controls.`;
            } else if (ratio >= 1.05) {
                level = "medium";
                message = `${category} shows moderate increase (${peso(Math.abs(variance))}). Monitor closely.`;
            } else if (ratio <= 0.85) {
                level = "low";
                message = `${category} is trending lower by ${peso(Math.abs(variance))}. Reallocation is possible.`;
            }

            return { category, actual, predicted, ratio, variance, level, message, score: Math.abs(variance) };
        }).sort((a, b) => b.score - a.score);

        const visibleInsights = insightRows.slice(0, nodes.length);
        const stateMap = loadInsightStateMap();
        const now = Date.now();
        const notifications = [];

        nodes.forEach((node, index) => {
            const item = visibleInsights[index];
            if (!item) {
                node.style.display = "none";
                return;
            }

            const mapKey = insightStateKey(state.selectedMonth, item.category);
            const itemState = stateMap[mapKey] || {};
            const isSnoozed = Number(itemState.snooze_until || 0) > now;

            if (isSnoozed) {
                node.style.display = "none";
                return;
            }

            node.style.display = "";
            node.classList.remove("high-alert", "medium-alert", "low-alert", "stable-alert", "insight-acknowledged");
            node.classList.add(`${item.level}-alert`);
            if (itemState.acknowledged) node.classList.add("insight-acknowledged");

            const text = node.querySelector(".insight-text");
            const badge = node.querySelector(".alert-label, .insight-badge");
            if (text) text.textContent = item.message;
            if (badge) {
                badge.textContent = itemState.acknowledged ? "ACK" : item.level.toUpperCase();
            }

            const actionButtons = node.querySelectorAll(".insight-action-btns .icon-btn");
            const ackBtn = actionButtons[0];
            const snoozeBtn = actionButtons[1];

            if (ackBtn) {
                ackBtn.classList.toggle("is-active", !!itemState.acknowledged);
                ackBtn.setAttribute("aria-pressed", itemState.acknowledged ? "true" : "false");
                ackBtn.onclick = () => {
                    const updated = loadInsightStateMap();
                    const entry = updated[mapKey] || {};
                    entry.acknowledged = !entry.acknowledged;
                    if (entry.acknowledged) delete entry.snooze_until;
                    if (!entry.acknowledged && !entry.snooze_until) {
                        delete updated[mapKey];
                    } else {
                        updated[mapKey] = entry;
                    }
                    saveInsightStateMap(updated);
                    NotificationService.success(entry.acknowledged
                        ? `${item.category} insight acknowledged.`
                        : `${item.category} insight unacknowledged.`);
                    renderInsights(state);
                };
            }

            if (snoozeBtn) {
                snoozeBtn.onclick = () => {
                    const updated = loadInsightStateMap();
                    const entry = updated[mapKey] || {};
                    entry.snooze_until = Date.now() + SNOOZE_DURATION_MS;
                    entry.acknowledged = false;
                    updated[mapKey] = entry;
                    saveInsightStateMap(updated);
                    NotificationService.info(`${item.category} insight snoozed for 2 hours.`);
                    renderInsights(state);
                };
            }

            if (!itemState.acknowledged) {
                notifications.push({ level: item.level, message: item.message });
            }
        });

        const hasVisible = nodes.some((n) => n.style.display !== "none");
        if (!hasVisible && nodes[0]) {
            nodes[0].style.display = "";
            nodes[0].classList.remove("high-alert", "medium-alert", "low-alert", "stable-alert");
            nodes[0].classList.add("stable-alert");
            const text = nodes[0].querySelector(".insight-text");
            const badge = nodes[0].querySelector(".alert-label, .insight-badge");
            if (text) text.textContent = "All smart insights are currently snoozed or acknowledged.";
            if (badge) badge.textContent = "STABLE";
            const buttons = nodes[0].querySelectorAll(".insight-action-btns .icon-btn");
            buttons.forEach((btn) => { btn.style.display = "none"; });
        } else {
            nodes.forEach((node) => {
                const buttons = node.querySelectorAll(".insight-action-btns .icon-btn");
                buttons.forEach((btn) => { btn.style.display = ""; });
            });
        }

        const signature = notifications.map((x) => `${x.level}:${x.message}`).join("|");
        if (signature && signature !== lastInsightSignature) {
            DataService.pushNavbarNotifications(notifications);
            lastInsightSignature = signature;
        }
    }

    async function loadDashboard() {
        const month = selectedBaseMonth();
        try {
            const state = await fetchDashboardState(month);
            renderCards(state);
            renderActivity(state);
            renderTrainingScores(state);
            renderInsights(state);
            if (graphsReady) {
                renderAreaChart(state);
                renderBarChart(state);
            }
        } catch (err) {
            console.error("Dashboard load error:", err);
            NotificationService.error("Unable to load dashboard data. Please try again.");
        }
    }

    async function rerunPrediction() {
        try {
            const result = await DataService.generatePredictions();
            await configureDashboardMonthPicker();
            NotificationService.success("Predictions regenerated using latest imported data.");
            const score = result?.training_scores || result?.results?.[0]?.training_scores;
            if (score) {
                NotificationService.info(`Model score - R2: ${toFloat(score.avg_r2_score).toFixed(3)}, MAPE: ${toFloat(score.avg_mape).toFixed(2)}%`);
            }
            await loadDashboard();
        } catch (err) {
            console.error("Prediction rerun error:", err);
            NotificationService.error(err.message || "Prediction rerun failed.");
        }
    }

    function bindEvents() {
        const dateSelect = document.getElementById("dashboard-date-range");
        if (dateSelect) {
            dateSelect.addEventListener("change", () => {
                localStorage.setItem("selectedDateRange", dateSelect.value);
                loadDashboard();
            });
        }

        const intervalSelect = document.getElementById("timeIntervalSelect");
        if (intervalSelect) intervalSelect.addEventListener("change", loadDashboard);
        const categorySelect = document.getElementById("categorySelect");
        if (categorySelect) categorySelect.addEventListener("change", loadDashboard);

        const rerunBtn = document.querySelector(".rerun-btn");
        if (rerunBtn) rerunBtn.addEventListener("click", rerunPrediction);

        const exportButtons = document.querySelectorAll(".bar-export-actions-grid .export-btn");
        if (exportButtons[1]) {
            exportButtons[1].addEventListener("click", async () => {
                try {
                    const result = await DataService.getExpenses();
                    const rows = (result.expenses || []).map((x) =>
                        [x.date, x.product_name, x.category, x.quantity, x.total_cost].join(",")
                    );
                    const csv = `date,product_name,category,quantity,total_cost\n${rows.join("\n")}`;
                    const a = document.createElement("a");
                    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
                    a.download = "expense_prediction_export.csv";
                    a.click();
                    URL.revokeObjectURL(a.href);
                } catch (err) {
                    NotificationService.error("Export failed.");
                }
            });
        }
    }

    document.addEventListener("DOMContentLoaded", async () => {
        if (!window.DataService || !DataService.guardAuth()) return;
        DataService.initNavbarNotifications();
        await configureDashboardMonthPicker();
        bindEvents();
        ensureGraphObservers(loadDashboard);
        await loadDashboard();
    });
})();
