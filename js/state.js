/* ============================================================
   state.js — Shared state, persistence, server sync, utilities
   Used by every page in the app.
   ============================================================ */

/* ===== CONSTANTS ===== */
const STORAGE_KEY = 'budget-tracker-transactions';
const BUDGET_KEY  = 'budget-limits'; // LocalStorage key for custom budgets
const API_BASE    = '/api/transactions';

const CATEGORIES = {
  Food:          '🍔',
  Transport:     '🚗',
  Housing:       '🏠',
  Health:        '💊',
  Entertainment: '🎬',
  Education:     '📚',
  Shopping:      '🛍',
  Income:        '💰',
  Other:         '📦'
};

/* ===== HELPERS ===== */

/** Escape a string for safe insertion into HTML. */
function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])
  );
}

/** Return today's date as YYYY-MM-DD (local time). */
function todayISO() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000)
    .toISOString().slice(0, 10);
}

/* ===== PERSISTENCE (Transactions) ===== */

function saveState(state) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function loadState() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (raw) {
    try { return JSON.parse(raw); } catch (e) { /* fall through */ }
  }
  return { transactions: [] };
}

/* ===== BUDGET MANAGEMENT (New) ===== */

/** Loads custom budget limits from localStorage or returns defaults. */
function loadBudgetLimits() {
  const defaults = { 
    Food: 400, 
    Transport: 150, 
    Housing: 1000, 
    Entertainment: 200, 
    Shopping: 300, 
    Other: 100 
  };
  const saved = localStorage.getItem(BUDGET_KEY);
  return saved ? JSON.parse(saved) : defaults;
}

/** Persists new budget limits to localStorage. */
function saveBudgetLimits(newLimits) {
  localStorage.setItem(BUDGET_KEY, JSON.stringify(newLimits));
}

/** Calculates spending per category for the current month vs user-set goals. */
function getBudgetData() {
  const { transactions } = loadState();
  const currentMonth = new Date().toISOString().slice(0, 7); // e.g., "2026-04"
  const limits = loadBudgetLimits(); // Use dynamic limits
  
  return Object.entries(limits).map(([category, limit]) => {
    const spent = transactions
      .filter(t => t.type === 'expense' && t.category === category && t.date.startsWith(currentMonth))
      .reduce((sum, t) => sum + t.amount, 0);

    return {
      category,
      spent,
      limit,
      percent: Math.min((spent / limit) * 100, 100),
      isOver: spent > limit
    };
  });
}

/* ===== CALCULATIONS ===== */

function getStats(transactions) {
  const expenses    = transactions
    .filter(t => t.type === 'expense')
    .reduce((sum, t) => sum + t.amount, 0);
  const incomeTotal = transactions
    .filter(t => t.type === 'income')
    .reduce((sum, t) => sum + t.amount, 0);
  return { expenses, income: incomeTotal, balance: incomeTotal - expenses };
}

/* ===== FORMATTING ===== */

function fmt(n) {
  return '$' + Math.abs(n).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

/* ===== INLINE VALIDATION HELPERS ===== */

function clearFieldError(fieldId) {
  const el  = document.getElementById(fieldId);
  const err = document.getElementById(fieldId + '-error');
  if (el)  el.classList.remove('input-invalid');
  if (err) err.textContent = '';
}

function showFieldError(fieldId, message) {
  const el  = document.getElementById(fieldId);
  const err = document.getElementById(fieldId + '-error');
  if (el)  el.classList.add('input-invalid');
  if (err) err.textContent = message;
}

/* ===== SHARED RENDERING ===== */

function buildTxItem(tx) {
  const icon     = CATEGORIES[tx.category] || '📦';
  const isIncome = tx.type === 'income';
  const bgColor  = isIncome ? 'rgba(74,240,200,0.1)' : 'rgba(240,74,122,0.1)';

  return `
    <div class="tx-item" id="tx-${escapeHtml(tx.id)}">
      <div class="tx-icon" style="background:${bgColor}">${icon}</div>
      <div class="tx-info">
        <div class="tx-name">${escapeHtml(tx.description)}</div>
        <div class="tx-meta">
          <span>${escapeHtml(tx.date)}</span>
          <span class="tx-category">${escapeHtml(tx.category)}</span>
        </div>
      </div>
      <div class="tx-amount ${escapeHtml(tx.type)}">
        ${isIncome ? '+' : '-'}${fmt(tx.amount)}
      </div>
      <div class="tx-actions">
        <button class="tx-action-btn" onclick="openModal('${escapeHtml(tx.id)}')" title="Edit">✏</button>
        <button class="tx-action-btn delete" onclick="openDeleteModal('${escapeHtml(tx.id)}')" title="Delete">✕</button>
      </div>
    </div>`;
}

function updateSidebarBalance() {
  const { transactions } = loadState();
  const { balance } = getStats(transactions);
  
  const balEl = document.getElementById('sidebar-balance');
  const alertEl = document.getElementById('balance-alert');

  if (balEl) {
    balEl.textContent = (balance < 0 ? '-' : '') + fmt(balance);
    balEl.style.color = balance >= 0 ? 'var(--accent2)' : 'var(--expense-color)';
  }

  // Toggle the warning sign visibility
  if (alertEl) {
    if (balance < 0) alertEl.classList.add('visible');
    else alertEl.classList.remove('visible');
  }
}

/* ===== SERVER SYNC LOGIC ===== */

async function syncWithServer() {
  const state = loadState();
  const localTxs = state.transactions;

  try {
    const res = await fetch(API_BASE);
    if (!res.ok) throw new Error();

    const serverTxs = await res.json();
    const localById = new Map(localTxs.map(t => [String(t.id), t]));
    
    const merged = [
      ...serverTxs.map(t => localById.get(String(t.id)) || t),
      ...localTxs.filter(t => String(t.id).startsWith('local-'))
    ].sort((a, b) => b.date.localeCompare(a.date));

    saveState({ transactions: merged });
    updateSidebarBalance();
    if (typeof renderPage === 'function') renderPage();

  } catch (err) {
    console.warn("Sync failed, using local storage.");
  }
}

async function saveToServer(tx) {
  try {
    const res = await fetch(API_BASE, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(tx)
    });
    if (res.ok) {
      const saved = await res.json();
      const state = loadState();
      const idx = state.transactions.findIndex(t => t.id === tx.id);
      if (idx !== -1) {
        state.transactions[idx].id = saved.id;
        saveState(state);
      }
    }
  } catch (e) {}
}

async function updateOnServer(id, payload) {
  if (String(id).startsWith('local-')) return;
  try {
    await fetch(`${API_BASE}/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
  } catch (e) {}
}

async function deleteFromServer(id) {
  if (String(id).startsWith('local-')) return true;
  try {
    const res = await fetch(`${API_BASE}/${encodeURIComponent(id)}`, { method: 'DELETE' });
    return res.ok;
  } catch (e) { return true; }
}
