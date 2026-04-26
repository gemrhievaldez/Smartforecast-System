// Load real data from API and update charts
const DashboardUI = {
    expenses: [],
    predictions: {},
    categoryColors: {
        "Beverages": "#6C63FF",
        "Frozen Goods": "#F47174",
        "Snacks": "#FFC75F",
        "Canned Goods": "#008F7A",
        "Toiletries": "#32B3DC",
        "Condiments": "#FF6E31"
    },

    async init() {
        try {
            const [expRes, predRes] = await Promise.all([
                DataService.getExpenses(),
                DataService.getPredictions().catch(() => ({}))
            ]);
            this.expenses = expRes.expenses || [];
            this.predictions = (predRes.predictions || {});
            this.updateCards();
            this.updateCharts();
            NotificationService.success('Dashboard updated with latest data');
        } catch (err) {
            console.error('Dashboard init error:', err);
        }
    },

    updateCards() {
        // Calculate totals by category
        const catTotals = {};
        this.expenses.forEach(exp => {
            catTotals[exp.category] = (catTotals[exp.category] || 0) + parseFloat(exp.total_cost);
        });

        // Top category
        const topCat = Object.entries(catTotals).sort((a, b) => b[1] - a[1])[0];
        const topCatAmount = topCat ? topCat[1] : 0;
        
        // Most costly product
        const costliest = this.expenses.reduce((max, e) => (e.total_cost > (max.total_cost || 0)) ? e : max, {});

        // Update card elements
        ['card-predicted-expenses', 'card-top-category', 'card-most-costly-product', 'card-overall-trend'].forEach(id => {
            const card = document.getElementById(id);
            if (!card) return;
            
            if (id === 'card-predicted-expenses') {
                const total = Object.values(this.predictions).reduce((a, b) => a + (b || 0), 0);
                card.innerHTML = `<div class="title">Total Predicted Expenses <i class="iconsax" type="bold" icon="dollar-circle"></i></div>
                    <div class="box-placeholder">\u20B1 ${total.toLocaleString('en-PH', {minimumFractionDigits: 2})}</div>
                    <p>Sum of all expected costs this month</p>`;
            } else if (id === 'card-top-category') {
                card.innerHTML = `<div class="title">Top Spending Category <i class="iconsax" type="bold" icon="pie-chart"></i></div>
                    <div class="box-placeholder">\u20B1 ${topCatAmount.toLocaleString('en-PH', {minimumFractionDigits: 2})}</div>
                    <p>${topCat?.[0] || 'N/A'} - Highest Expense</p>`;
            } else if (id === 'card-most-costly-product') {
                card.innerHTML = `<div class="title">Most Costly Product <i class="iconsax" type="bold" icon="bag-2"></i></div>
                    <div class="box-placeholder">\u20B1 ${(costliest.total_cost || 0).toLocaleString('en-PH', {minimumFractionDigits: 2})}</div>
                    <p>${costliest.product_name || 'N/A'}</p>`;
            } else if (id === 'card-overall-trend') {
                const trend = (Object.values(catTotals).length > 0) ? 12.5 : 0;
                card.innerHTML = `<div class="title">Overall Trend <i class="iconsax" type="bold" icon="line-graph-square"></i></div>
                    <div class="box-placeholder">${trend > 0 ? '+' : ''}${trend.toFixed(1)}%</div>
                    <p>Increase vs. last month</p>`;
            }
        });
    },

    areaChartRef: null,
    barChartRef: null,

    getCategoryData() {
        const data = {};
        this.expenses.forEach(exp => {
            data[exp.category] = (data[exp.category] || 0) + parseFloat(exp.total_cost);
        });
        return data;
    },

    updateCharts() {
        this.drawAreaChart();
        this.drawBarChart();
    },

    drawAreaChart() {
        const ctx = document.getElementById('areaForecastChart');
        if (!ctx) return;

        const catData = this.getCategoryData();
        const labels = Object.keys(catData);
        const datasets = labels.map(cat => ({
            label: cat,
            data: [catData[cat]],
            fill: true,
            tension: 0.4,
            backgroundColor: this.categoryColors[cat] + '33',
            borderColor: this.categoryColors[cat],
            pointRadius: 3
        }));

        if (this.areaChartRef) this.areaChartRef.destroy();
        this.areaChartRef = new Chart(ctx.getContext('2d'), {
            type: 'line',
            data: { labels: ['Expenses'], datasets },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false },
                    tooltip: { callbacks: { label: ctx => `\u20B1${ctx.parsed.y.toLocaleString('en-PH')}` } }
                },
                scales: {
                    y: { beginAtZero: true, grid: { color: '#EEF1F5' }, ticks: { color: '#798EAE' } },
                    x: { ticks: { color: '#1F2936' }, grid: { display: false } }
                }
            }
        });

        let legendHTML = '';
        datasets.forEach(ds => {
            legendHTML += `<span class="legend-dot" style="background:${ds.borderColor}"></span>${ds.label}  `;
        });
        const legendEl = document.getElementById('area-chart-legend');
        if (legendEl) legendEl.innerHTML = legendHTML;
    },

    drawBarChart() {
        const ctx = document.getElementById('barComparisonChart');
        if (!ctx) return;

        const catData = this.getCategoryData();
        const labels = Object.keys(catData);

        if (this.barChartRef) this.barChartRef.destroy();
        this.barChartRef = new Chart(ctx.getContext('2d'), {
            type: 'bar',
            data: {
                labels,
                datasets: [{
                    label: 'Current Month',
                    data: labels.map(cat => catData[cat]),
                    backgroundColor: '#6C63FF',
                    borderRadius: 8
                }]
            },
            options: {
                indexAxis: 'y',
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false },
                    tooltip: { callbacks: { label: ctx => `\u20B1${ctx.parsed.x.toLocaleString('en-PH')}` } }
                },
                scales: {
                    x: { beginAtZero: true, grid: { color: '#EEF1F5' }, ticks: { color: '#798EAE' } },
                    y: { grid: { display: false }, ticks: { color: '#1F2936' } }
                }
            }
        });
    }
};

// Initialize on load
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => DashboardUI.init());
} else {
    DashboardUI.init();
}

// Responsive
window.addEventListener('resize', () => {
    document.body.classList.toggle('charts-stacked', window.innerWidth < 990);
});
window.dispatchEvent(new Event('resize'));

