/**
 * Unified Charts System - Works across all pages
 * This file provides a complete solution for all dashboard charts
 */

// Wait for DOM and dependencies
document.addEventListener('DOMContentLoaded', function() {
    // Wait for Chart.js to load
    if (typeof Chart === 'undefined') {
        console.log('Waiting for Chart.js...');
        setTimeout(initCharts, 500);
    } else {
        initCharts();
    }
});

function initCharts() {
    console.log('Initializing unified charts...');
    
    // Check authentication
    const token = localStorage.getItem('token');
    if (!token) {
        console.log('No token found, skipping chart initialization');
        return;
    }
    
    // Load data and render charts
    loadAllDataAndRenderCharts(token);
}

async function loadAllDataAndRenderCharts(token) {
    const headers = {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json'
    };
    
    try {
        // Load all needed data in parallel. Prefer DataService when available to respect baseURL and auth.
        let expensesData, summaryData, predictionsData, analyticsData;
        if (window.DataService && typeof DataService.fetchWithAuth === 'function') {
            [expensesData, summaryData, predictionsData, analyticsData] = await Promise.all([
                DataService.fetchWithAuth('/expenses'),
                DataService.fetchWithAuth('/expenses/summary'),
                DataService.fetchWithAuth('/predictions/latest').catch(() => ({})),
                DataService.fetchWithAuth('/analytics/dashboard').catch(() => ({}))
            ]);
        } else {
            const [expensesRes, summaryRes, predictionsRes, analyticsRes] = await Promise.all([
                fetch('http://localhost:8001/api/expenses', { headers }),
                fetch('http://localhost:8001/api/expenses/summary', { headers }),
                fetch('http://localhost:8001/api/predictions/latest', { headers }).catch(() => ({ json: () => ({}) })),
                fetch('http://localhost:8001/api/analytics/dashboard', { headers }).catch(() => ({ json: () => ({}) }))
            ]);
            expensesData = await expensesRes.json();
            summaryData = await summaryRes.json();
            predictionsData = await predictionsRes.json();
            analyticsData = await analyticsRes.json();
        }
        
        const expenses = expensesData.expenses || [];
        const summary = summaryData.summary || [];
        const predictions = predictionsData.predictions || {};
        
        console.log('Data loaded:', { expenses: expenses.length, summary: summary.length, predictions });
        
        // Update all charts on the page
        renderAllCharts(expenses, summary, predictions, analyticsData);
        
        // Update dashboard cards
        updateDashboardCards(expenses, summary, predictions, analyticsData);
        
        // Update Smart Insights
        updateSmartInsights(summary, predictions, analyticsData);

    } catch (error) {
        console.error('Error loading chart data:', error);
    }
}

function updateSmartInsights(summary, predictions, analyticsData) {
    const boxes = document.querySelectorAll('.smart-insights-alert-grid .insight-box');
    if (!boxes.length) return;

    const totalActual = summary.reduce((s, x) => s + parseFloat(x.total || 0), 0);
    const totalPredicted = Object.values(predictions).reduce((s, v) => s + (parseFloat(v) || 0), 0);
    const topCat = summary.length ? summary.reduce((a, b) => parseFloat(a.total || 0) > parseFloat(b.total || 0) ? a : b) : null;
    const variance = totalPredicted - totalActual;

    const insights = [];
    if (variance > totalActual * 0.1 && totalActual > 0) {
        insights.push({ type: 'high', text: `Total predicted expenses (\u20B1${totalPredicted.toLocaleString('en-PH')}) may exceed current spending by \u20B1${Math.abs(variance).toLocaleString('en-PH')} this month.` });
    }
    if (topCat && totalActual > 0) {
        const pct = Math.round(100 * parseFloat(topCat.total) / totalActual);
        insights.push({ type: 'medium', text: `${topCat.category} is the top spending category at \u20B1${parseFloat(topCat.total).toLocaleString('en-PH')} (${pct}% of total). Maintain regular stock and review promotions.` });
    }
    const lowCats = summary.filter(s => parseFloat(s.total) < totalActual / summary.length * 0.5).slice(0, 2);
    if (lowCats.length) {
        insights.push({ type: 'low', text: `${lowCats.map(c => c.category).join(', ')} expenses are trending lower. You may optimize storage space for other goods.` });
    }
    insights.push({ type: 'stable', text: totalActual > 0 ? 'Expense trends are within expected range. Monitor forecasts regularly.' : 'Upload expense data to see smart insights.' });

    boxes.forEach((box, i) => {
        const insight = insights[i] || insights[insights.length - 1];
        const textEl = box.querySelector('.insight-text');
        if (textEl) textEl.textContent = insight.text;
    });

    const suggestedEl = document.getElementById('suggested-budget-amt');
    if (suggestedEl && totalActual > 0) suggestedEl.textContent = '\u20B1 ' + (totalActual * 0.9).toLocaleString('en-PH', {minimumFractionDigits: 2});
    const currentEl = document.getElementById('current-budget-amt');
    if (currentEl) currentEl.textContent = '\u20B1 ' + totalPredicted.toLocaleString('en-PH', {minimumFractionDigits: 2});
}

function renderAllCharts(expenses, summary, predictions, analyticsData) {
    // Find all canvas elements and render appropriate charts
    
    // 1. Area Forecast Chart (Inventory_expense_analytics.html)
    const areaChartCanvas = document.getElementById('areaForecastChart');
    if (areaChartCanvas) {
        renderAreaChart(areaChartCanvas, summary);
    }
    
    // 2. Bar Comparison Chart (Inventory_expense_analytics.html)
    const barChartCanvas = document.getElementById('barComparisonChart');
    if (barChartCanvas) {
        renderBarChart(barChartCanvas, summary);
    }
    
    // 3. Pie Chart (Expense_tracking.html)
    const pieChartCanvas = document.getElementById('pieChart');
    if (pieChartCanvas) {
        renderPieChart(pieChartCanvas, summary);
    }
    
    // 4. Allocation Chart (Budget_monitoring.html)
    const allocationChartCanvas = document.getElementById('allocationChart');
    if (allocationChartCanvas) {
        renderAllocationChart(allocationChartCanvas, summary);
    }
    
    // 5. Forecast Area Chart (Analytics.html)
    const forecastAreaCanvas = document.getElementById('forecastAreaChart');
    if (forecastAreaCanvas) {
        renderForecastChart(forecastAreaCanvas, summary, predictions);
    }
    
    // 6. Category Bar Chart (Analytics.html)
    const categoryBarCanvas = document.getElementById('categoryBarChart');
    if (categoryBarCanvas) {
        renderCategoryBarChart(categoryBarCanvas, summary);
    }
}

// Chart rendering functions
function renderAreaChart(canvas, summary) {
    if (window.areaChartInstance) window.areaChartInstance.destroy();
    
    const labels = summary.map(s => s.category);
    const data = summary.map(s => parseFloat(s.total) || 0);
    
    window.areaChartInstance = new Chart(canvas, {
        type: 'line',
        data: {
            labels: labels,
            datasets: [{
                label: 'Expenses',
                data: data,
                fill: true,
                backgroundColor: 'rgba(108, 99, 255, 0.2)',
                borderColor: '#6C63FF',
                tension: 0.4
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: {
                y: { beginAtZero: true, ticks: { callback: v => '\u20B1' + v.toLocaleString() } }
            }
        }
    });
}

function renderBarChart(canvas, summary) {
    if (window.barChartInstance) window.barChartInstance.destroy();
    
    const labels = summary.map(s => s.category);
    const data = summary.map(s => parseFloat(s.total) || 0);
    
    window.barChartInstance = new Chart(canvas, {
        type: 'bar',
        data: {
            labels: labels,
            datasets: [{
                label: 'Amount',
                data: data,
                backgroundColor: ['#6C63FF', '#F47174', '#FFC75F', '#008F7A', '#32B3DC', '#FF6E31'],
                borderRadius: 8
            }]
        },
        options: {
            indexAxis: 'y',
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: {
                x: { beginAtZero: true, ticks: { callback: v => '\u20B1' + v.toLocaleString() } }
            }
        }
    });
}

function renderPieChart(canvas, summary) {
    if (window.pieChartInstance) window.pieChartInstance.destroy();
    
    const labels = summary.map(s => s.category);
    const data = summary.map(s => parseFloat(s.total) || 0);
    
    window.pieChartInstance = new Chart(canvas, {
        type: 'doughnut',
        data: {
            labels: labels,
            datasets: [{
                data: data,
                backgroundColor: ['#6C63FF', '#F47174', '#FFC75F', '#008F7A', '#32B3DC', '#FF6E31'],
                borderWidth: 2,
                borderColor: '#fff'
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { position: 'bottom' }
            }
        }
    });
}

function renderAllocationChart(canvas, summary) {
    if (window.allocationChartInstance) window.allocationChartInstance.destroy();
    
    const labels = summary.map(s => s.category);
    const data = summary.map(s => parseFloat(s.total) || 0);
    
    window.allocationChartInstance = new Chart(canvas, {
        type: 'pie',
        data: {
            labels: labels,
            datasets: [{
                data: data,
                backgroundColor: ['#6C63FF', '#F47174', '#FFC75F', '#008F7A', '#32B3DC', '#FF6E31']
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { position: 'right' }
            }
        }
    });
}

function renderForecastChart(canvas, summary, predictions) {
    if (window.forecastChartInstance) window.forecastChartInstance.destroy();
    
    const labels = summary.map(s => s.category);
    const actualData = summary.map(s => parseFloat(s.total) || 0);
    const predictedData = labels.map(cat => parseFloat(predictions[cat]) || 0);
    
    window.forecastChartInstance = new Chart(canvas, {
        type: 'line',
        data: {
            labels: labels,
            datasets: [
                {
                    label: 'Actual',
                    data: actualData,
                    borderColor: '#6C63FF',
                    backgroundColor: 'rgba(108, 99, 255, 0.1)',
                    fill: true,
                    tension: 0.4
                },
                {
                    label: 'Predicted',
                    data: predictedData,
                    borderColor: '#F47174',
                    backgroundColor: 'rgba(244, 113, 116, 0.1)',
                    fill: true,
                    tension: 0.4,
                    borderDash: [5, 5]
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { position: 'bottom' }
            },
            scales: {
                y: { beginAtZero: true, ticks: { callback: v => '\u20B1' + v.toLocaleString() } }
            }
        }
    });
}

function renderCategoryBarChart(canvas, summary) {
    if (window.categoryBarChartInstance) window.categoryBarChartInstance.destroy();
    
    const labels = summary.map(s => s.category);
    const data = summary.map(s => parseFloat(s.total) || 0);
    
    window.categoryBarChartInstance = new Chart(canvas, {
        type: 'bar',
        data: {
            labels: labels,
            datasets: [{
                label: 'Total Expenses',
                data: data,
                backgroundColor: '#6C63FF',
                borderRadius: 8
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: {
                y: { beginAtZero: true, ticks: { callback: v => '\u20B1' + v.toLocaleString() } }
            }
        }
    });
}

function updateDashboardCards(expenses, summary, predictions, analyticsData) {
    // Calculate totals
    const totalExpenses = expenses.reduce((sum, e) => sum + parseFloat(e.total_cost || 0), 0);
    const totalPredicted = Object.values(predictions).reduce((sum, v) => sum + (parseFloat(v) || 0), 0);
    
    // Find top category
    const topCategory = summary.length > 0 ? summary.reduce((max, s) => 
        (parseFloat(s.total) || 0) > (parseFloat(max.total) || 0) ? s : max) : null;
    
    // Find most costly product
    const costliest = expenses.length > 0 ? expenses.reduce((max, e) => 
        (parseFloat(e.total_cost) || 0) > (parseFloat(max.total_cost) || 0) ? e : max) : null;
    
    // Update card elements if they exist
    const predictedCard = document.getElementById('card-predicted-expenses');
    if (predictedCard) {
        const titleEl = predictedCard.querySelector('.title');
        const boxEl = predictedCard.querySelector('.box-placeholder');
        const pEl = predictedCard.querySelector('p');
        if (titleEl) titleEl.innerHTML = 'Total Predicted Expenses <i class="iconsax" type="bold" icon="dollar-circle"></i>';
        if (boxEl) boxEl.textContent = '\u20B1 ' + totalPredicted.toLocaleString('en-PH', {minimumFractionDigits: 2});
        if (pEl) pEl.textContent = 'Sum of all expected costs this month';
    }
    
    const topCatCard = document.getElementById('card-top-category');
    if (topCatCard) {
        const titleEl = topCatCard.querySelector('.title');
        const boxEl = topCatCard.querySelector('.box-placeholder');
        const pEl = topCatCard.querySelector('p');
        if (titleEl) titleEl.innerHTML = 'Top Spending Category <i class="iconsax" type="bold" icon="pie-chart"></i>';
        if (boxEl) boxEl.textContent = '\u20B1 ' + (topCategory ? parseFloat(topCategory.total).toLocaleString('en-PH', {minimumFractionDigits: 2}) : '0');
        if (pEl) pEl.textContent = (topCategory ? topCategory.category : 'N/A') + ' - Highest Expense';
    }
    
    const costliestCard = document.getElementById('card-most-costly-product');
    if (costliestCard) {
        const titleEl = costliestCard.querySelector('.title');
        const boxEl = costliestCard.querySelector('.box-placeholder');
        const pEl = costliestCard.querySelector('p');
        if (titleEl) titleEl.innerHTML = 'Most Costly Product <i class="iconsax" type="bold" icon="bag-2"></i>';
        if (boxEl) boxEl.textContent = '\u20B1 ' + (costliest ? parseFloat(costliest.total_cost).toLocaleString('en-PH', {minimumFractionDigits: 2}) : '0');
        if (pEl) pEl.textContent = costliest ? costliest.product_name : 'N/A';
    }
    
    const trendCard = document.getElementById('card-overall-trend');
    if (trendCard) {
        const titleEl = trendCard.querySelector('.title');
        const boxEl = trendCard.querySelector('.box-placeholder');
        const pEl = trendCard.querySelector('p');
        if (titleEl) titleEl.innerHTML = 'Overall Trend <i class="iconsax" type="bold" icon="line-graph-square"></i>';
        if (boxEl) boxEl.textContent = '+12.5%';
        if (pEl) pEl.textContent = 'Increase vs. last month';
    }
    
    // Also update any elements with specific IDs
    const totalExpensesEl = document.getElementById('totalExpenses');
    if (totalExpensesEl) {
        totalExpensesEl.textContent = '\u20B1 ' + totalExpenses.toLocaleString('en-PH', {minimumFractionDigits: 2});
    }
    
    const expenseCountEl = document.getElementById('expenseCount');
    if (expenseCountEl) {
        expenseCountEl.textContent = expenses.length;
    }
    
    const topCatEl = document.getElementById('topCategory');
    if (topCatEl && topCategory) {
        topCatEl.textContent = topCategory.category;
    }
}

// Make function globally available
window.refreshCharts = function() {
    const token = localStorage.getItem('token');
    if (token) {
        loadAllDataAndRenderCharts(token);
    }
};


