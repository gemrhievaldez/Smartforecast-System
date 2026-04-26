// Common navbar component
function createNavbar(options = {}) {
    const {
        title = 'SmartForecast',
        icon = 'wallet-search',
        description = 'Manage your inventory expenses',
        showDatePicker = true,
        showRerunBtn = true
    } = options;

    const navbarHTML = `
    <nav class="navbar modern-navbar">
        <div class="navbar-section navbar-section--left">
            <div class="brand-group">
                <span class="brand-icon">
                    <i class="iconsax" type="bold" icon="${icon}"></i>
                </span>
                <span class="brand-title">${title}</span>
            </div>
            <span class="brand-desc">${description}</span>
        </div>
        <div class="navbar-section navbar-section--center">
            ${showDatePicker ? `
            <div class="date-picker smart-date-picker">
                <label for="dashboard-date-range" class="visually-hidden">Date Range</label>


                <select id="dashboard-date-range" aria-label="Date range">
                </select>


                <i class="iconsax calendar-icon" type="bold" icon="calendar-1"></i>
            </div>
            ` : ''}
            ${showRerunBtn ? `
            <button class="rerun-btn modern-rerun-btn">
                <i class="iconsax" type="bold" icon="refresh-circle"></i>
                <span>Re-run Prediction</span>
            </button>
            ` : ''}
        </div>
        <div class="navbar-section navbar-section--right">
            <button class="navbar-icon-btn notification modern-notification" aria-label="Notifications">
                <i class="iconsax" type="bold" icon="notification"></i>
            </button>
            <div class="divider-vertical"></div>
            <div class="profile modern-profile" title="Account">
<img id="userProfilePic" src="" alt="Profile" style="background: var(--gray-200); border-radius: 50%; width: 40px; height: 40px;">
            </div>
        </div>
    </nav>
    `;

    return navbarHTML;
}

function insertNavbar(options) {
    const navbarContainer = document.createElement('div');
    navbarContainer.innerHTML = createNavbar(options);
    document.body.insertBefore(navbarContainer.firstElementChild, document.body.firstElementChild);
}

// Auto-insert navbar if data-navbar-options is set on body
document.addEventListener('DOMContentLoaded', function() {
    const body = document.body;
    const navbarOptions = body.dataset.navbarOptions;
    if (navbarOptions) {
        try {
            const options = JSON.parse(navbarOptions);
            insertNavbar(options);
        } catch (e) {
            console.error('Invalid navbar options:', e);
        }
    }


    // Sync date picker with localStorage after navbar is inserted
    setTimeout(async () => {
        const dateSel = document.getElementById('dashboard-date-range');
        if (dateSel && window.DataService) {
            try {
                const nextMonths = await DataService.getNextThreePredictions();
                dateSel.innerHTML = '';
(nextMonths.months || []).slice(0,3).forEach((monthKey, i) => {
                    const label = DataService.formatMonthLabel(monthKey);
                    const option = document.createElement('option');
                    option.value = label;
                    const suffix = i === 0 ? ' (Next Month)' : i === 1 ? ' (+2 months)' : ' (+3 months)';
                    option.textContent = `${label}${suffix}`;
                    dateSel.appendChild(option);
                });
                const savedDate = localStorage.getItem('selectedDateRange');
                if (savedDate && dateSel.querySelector(`[value="${savedDate}"]`)) {
                    dateSel.value = savedDate;
                }
                dateSel.addEventListener('change', () => {
                    localStorage.setItem('selectedDateRange', dateSel.value);
                });
            } catch (err) {
                console.error('Navbar date load failed:', err);
            }
        }
    }, 500);
});

