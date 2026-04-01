/* ============================================================
   dashboard.js — Dashboard page logic (index.html)
   Depends on: state.js, modal.js
   ============================================================ */

let trendChart = null; // Chart.js instance — kept to allow clean re-renders
let spendChart = null;

/* ============================================================
   PAGE ENTRY POINT
   Called by modal.js after every save/delete so the view stays
   in sync without a page reload.
   ============================================================ */
function renderPage() {
  renderStats();
  renderRecentList();
  renderTrendChart();
  renderSpendChart();
  renderBudgetGoals();
  checkNegativeBalance();
}

/**
 * FEATURE: Negative Balance Alert
 */
function checkNegativeBalance() {
  const { transactions } = loadState();
  const { balance } = getStats(transactions);
  const alertEl = document.getElementById('balance-alert');
  
  if (alertEl) {
    if (balance < 0) {
      alertEl.classList.add('visible');
    } else {
      alertEl.classList.remove('visible');
    }
  }
}

/* ============================================================
   FEATURE: Budget Goals Management
   ============================================================ */

/** Toggles the settings panel and populates it with current values */
function toggleBudgetSettings() {
  const panel = document.getElementById('budget-settings');
  const fields = document.getElementById('settings-fields');
  const limits = loadBudgetLimits(); // From state.js

  if (panel.style.display === 'none') {
    panel.style.display = 'block';
    // Create an input for every category defined in your budget
    fields.innerHTML = Object.entries(limits).map(([cat, val]) => `
      <div class="field">
        <label style="font-size: 11px; color: var(--muted);">${cat}</label>
        <input type="number" 
               data-cat="${cat}" 
               value="${val}" 
               style="width: 100%; background: var(--surface2); border: 1px solid var(--border); color: var(--text); padding: 8px; border-radius: 4px; font-family: 'DM Mono';">
      </div>
    `).join('');
  } else {
    panel.style.display = 'none';
  }
}

/** Reads the inputs and saves them back to LocalStorage */
function updateAllBudgets() {
  const inputs = document.querySelectorAll('#settings-fields input');
  const newLimits = {};

  inputs.forEach(input => {
    newLimits[input.dataset.cat] = parseFloat(input.value) || 0;
  });

  saveBudgetLimits(newLimits); // From state.js
  toggleBudgetSettings();      // Hide the panel
  renderPage();                // Refresh the bars with new limits
}

/** Renders the visual progress bars */
function renderBudgetGoals() {
  const container = document.getElementById('budget-goals-container');
  if (!container) return;

  const budgetData = getBudgetData(); // From state.js

  container.innerHTML = budgetData.map(item => `
    <div class="budget-item" style="margin-bottom: 20px;">
      <div class="budget-info" style="display: flex; justify-content: space-between; margin-bottom: 8px; font-family: 'DM Mono'; font-size: 12px;">
        <span>${item.category}</span>
        <span style="color: ${item.isOver ? 'var(--expense-color)' : 'var(--muted)'}">
          $${item.spent.toFixed(2)} / $${item.limit}
        </span>
      </div>
      <div class="budget-progress-bg" style="background: var(--surface2); height: 8px; border-radius: 4px; overflow: hidden;">
        <div class="budget-progress-fill" 
             style="width: ${item.percent}%; 
                    height: 100%;
                    transition: width 0.4s ease;
                    background: ${item.percent > 90 ? 'var(--expense-color)' : 'var(--accent2)'}">
        </div>
      </div>
    </div>
  `).join('');
}

/* ============================================================
   STAT CARDS
   ============================================================ */
function renderStats() {
  const { transactions }       = loadState();
  const { income, expenses, balance } = getStats(transactions);

  document.getElementById('stat-income').textContent   = fmt(income);
  document.getElementById('stat-expenses').textContent = fmt(expenses);

  const balEl       = document.getElementById('stat-balance');
  balEl.textContent = (balance < 0 ? '-' : '') + fmt(balance);
  balEl.style.color = balance >= 0 ? 'var(--accent)' : 'var(--expense-color)';
}

/* ============================================================
   RECENT TRANSACTIONS (last 5, newest first)
   ============================================================ */
function renderRecentList() {
  const { transactions } = loadState();
  const list   = document.getElementById('recent-list');
  const recent = [...transactions]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 5);

  list.innerHTML = recent.length
    ? recent.map(buildTxItem).join('')
    : `<div class="empty-state">
         <div class="big">🌱</div>
         <p>Add your first transaction!</p>
       </div>`;
}

/* ============================================================
   SPENDING TREND CHART (last 7 days)
   ============================================================ */
function renderTrendChart() {
  if (trendChart) { trendChart.destroy(); trendChart = null; }

  const ctx = document.getElementById('trendChart');
  if (!ctx) return;

  const { transactions } = loadState();

  /* build an array of the last 7 date strings (YYYY-MM-DD) */
  const last7 = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    last7.push(d.toISOString().split('T')[0]);
  }

  /* sum expenses for each of those days */
  const data = last7.map(date =>
    transactions
      .filter(t => t.type === 'expense' && t.date === date)
      .reduce((sum, t) => sum + t.amount, 0)
  );

  trendChart = new Chart(ctx, {
    type: 'line',
    data: {
      labels:   last7.map(d => d.slice(5)), // show MM-DD
      datasets: [{
        label:                'Daily Spending',
        data,
        borderColor:          '#f04a7a',
        backgroundColor:      'rgba(240,74,122,0.08)',
        fill:                 true,
        tension:              0.4,
        pointBackgroundColor: '#f04a7a',
        pointRadius:          4
      }]
    },
    options: {
      plugins: { legend: { display: false } },
      scales: {
        x: {
          grid:  { color: '#1c1f1e' },
          ticks: { color: '#6b7570', font: { family: 'DM Mono', size: 11 } }
        },
        y: {
          grid:  { color: '#1c1f1e' },
          ticks: {
            color:    '#6b7570',
            font:     { family: 'DM Mono', size: 11 },
            callback: v => '$' + v
          }
        }
      }
    }
  });
}

/* ============================================================
   TOTAL SPEND BY CATEGORY CHART (all-time expenses)
   ============================================================ */
function renderSpendChart() {
  if (spendChart) { spendChart.destroy(); spendChart = null; }

  const ctx = document.getElementById('spendChart');
  if (!ctx) return;

  const { transactions } = loadState();

  const CATEGORIES = ['Food','Transport','Housing','Health','Entertainment','Education','Shopping','Other'];
  const totals = CATEGORIES.map(cat =>
    transactions
      .filter(t => t.type === 'expense' && t.category === cat)
      .reduce((sum, t) => sum + t.amount, 0)
  );

  spendChart = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: CATEGORIES,
      datasets: [{
        label: 'Total Spent',
        data: totals,
        backgroundColor: [
          'rgba(240,74,122,0.7)',
          'rgba(83,208,160,0.7)',
          'rgba(100,160,240,0.7)',
          'rgba(240,200,74,0.7)',
          'rgba(180,100,240,0.7)',
          'rgba(240,140,74,0.7)',
          'rgba(74,200,240,0.7)',
          'rgba(160,160,160,0.7)'
        ],
        borderRadius: 4,
        borderSkipped: false
      }]
    },
    options: {
      plugins: { legend: { display: false } },
      scales: {
        x: {
          grid:  { color: '#1c1f1e' },
          ticks: { color: '#6b7570', font: { family: 'DM Mono', size: 11 } }
        },
        y: {
          grid:  { color: '#1c1f1e' },
          ticks: {
            color:    '#6b7570',
            font:     { family: 'DM Mono', size: 11 },
            callback: v => '$' + v
          }
        }
      }
    }
  });
}

/* ============================================================
   INIT
   ============================================================ */
document.addEventListener('DOMContentLoaded', () => {
  updateSidebarBalance();
  renderPage();
  syncWithServer();

  /* close modals when clicking the backdrop */
  document.getElementById('modal').addEventListener('click', e => {
    if (e.target === document.getElementById('modal')) closeModal();
  });
  document.getElementById('delete-modal').addEventListener('click', e => {
    if (e.target === document.getElementById('delete-modal')) closeDeleteModal();
  });
});
