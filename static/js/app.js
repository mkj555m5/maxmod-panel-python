/* ============================================
   Maxmod Panel - Frontend JS
   Handles SPA-like view rendering, API calls,
   locale switching, modals, toasts.
   ============================================ */

const T = window.__T__ || {};
const LOCALE = window.__LOCALE__ || 'ar';
const ACTIVE_VIEW = window.__ACTIVE_VIEW__;
const IS_OWNER = window.__IS_OWNER__;
const USER_PACKAGE = window.__USER_PACKAGE__;

// ============================================================
// Helpers
// ============================================================
function $(sel, parent = document) { return parent.querySelector(sel); }
function $$(sel, parent = document) { return Array.from(parent.querySelectorAll(sel)); }

function escapeHtml(s) {
  if (s == null) return '';
  return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

function formatSize(mb) {
  if (mb == null || mb === 999999) return '∞';
  if (mb >= 1024) return (mb / 1024).toFixed(1) + ' ' + T.gb;
  return mb + ' ' + T.mb;
}

function formatDate(iso) {
  if (!iso) return '-';
  try {
    const d = new Date(iso);
    return d.toLocaleDateString(LOCALE === 'ar' ? 'ar-EG' : 'en-US', {
      year: 'numeric', month: 'short', day: 'numeric',
      hour: '2-digit', minute: '2-digit'
    });
  } catch { return iso; }
}

async function api(url, opts = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
    ...opts,
  });
  let data;
  try { data = await res.json(); } catch { data = {}; }
  if (!res.ok) {
    const err = new Error(data.message || data.error || `HTTP ${res.status}`);
    err.status = res.status;
    err.body = data;
    throw err;
  }
  return data;
}

// ============================================================
// Toast
// ============================================================
function toast(message, type = 'info') {
  const container = $('#toast-container');
  if (!container) return alert(message);
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transform = 'translateX(20px)';
    setTimeout(() => el.remove(), 300);
  }, 4000);
}

// ============================================================
// Locale switching
// ============================================================
async function setLocale(locale) {
  try {
    await api('/api/locale', { method: 'POST', body: JSON.stringify({ locale }) });
    location.reload();
  } catch (e) {
    toast(e.message, 'error');
  }
}

$$('.locale-toggle button').forEach(btn => {
  btn.addEventListener('click', () => setLocale(btn.dataset.locale));
});

// ============================================================
// Login (login.html only)
// ============================================================
const loginForm = $('#login-form');
if (loginForm) {
  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = loginForm.querySelector('button[type="submit"]');
    const txt = btn.querySelector('.btn-text');
    const loader = btn.querySelector('.btn-loader');
    txt.textContent = T.loading;
    loader.classList.remove('hidden');
    btn.disabled = true;

    try {
      const formData = new FormData(loginForm);
      const res = await api('/api/auth', {
        method: 'POST',
        body: JSON.stringify({
          username: formData.get('username'),
          password: formData.get('password'),
        }),
      });
      toast(T.welcomeBack + ', ' + res.user.username, 'success');
      setTimeout(() => location.href = '/dashboard/overview', 600);
    } catch (e) {
      const err = e.body?.error;
      if (err === 'account_suspended') toast(T.accountSuspended, 'error');
      else if (err === 'invalid_credentials') toast(T.invalidCredentials, 'error');
      else toast(e.message || T.error, 'error');
      txt.textContent = T.loginButton;
      loader.classList.add('hidden');
      btn.disabled = false;
    }
  });
}

// ============================================================
// Logout
// ============================================================
const logoutBtn = $('#logout-btn');
if (logoutBtn) {
  logoutBtn.addEventListener('click', async () => {
    try {
      await api('/api/logout', { method: 'POST' });
      location.href = '/';
    } catch (e) {
      toast(e.message, 'error');
    }
  });
}

// ============================================================
// User dropdown
// ============================================================
const userTrigger = $('#user-trigger');
const userDropdown = $('#user-dropdown');
if (userTrigger && userDropdown) {
  userTrigger.addEventListener('click', (e) => {
    e.stopPropagation();
    userDropdown.classList.toggle('hidden');
  });
  document.addEventListener('click', (e) => {
    if (!userDropdown.contains(e.target) && !userTrigger.contains(e.target)) {
      userDropdown.classList.add('hidden');
    }
  });
}

// ============================================================
// Mobile sidebar
// ============================================================
const mobileBtn = $('#mobile-menu-btn');
const sidebar = $('.sidebar');
if (mobileBtn && sidebar) {
  mobileBtn.addEventListener('click', () => sidebar.classList.toggle('open'));
  document.addEventListener('click', (e) => {
    if (window.innerWidth <= 900 && !sidebar.contains(e.target) && !mobileBtn.contains(e.target)) {
      sidebar.classList.remove('open');
    }
  });
}

// ============================================================
// Modal
// ============================================================
function openModal(title, bodyHtml, actionsHtml = '') {
  const backdrop = $('#modal-backdrop');
  const modal = $('#modal');
  modal.innerHTML = `
    <div class="modal-header">
      <div class="modal-title">${escapeHtml(title)}</div>
      <button class="modal-close" id="modal-close">×</button>
    </div>
    ${bodyHtml}
    ${actionsHtml ? `<div class="modal-actions">${actionsHtml}</div>` : ''}
  `;
  backdrop.classList.remove('hidden');
  $('#modal-close').addEventListener('click', closeModal);
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) closeModal(); });
  return modal;
}

function closeModal() {
  const backdrop = $('#modal-backdrop');
  backdrop.classList.add('hidden');
  $('#modal').innerHTML = '';
}

// ============================================================
// View rendering
// ============================================================
async function renderView() {
  const content = $('#content');
  const titleEl = $('#page-title');
  if (!content) return;

  switch (ACTIVE_VIEW) {
    case 'overview':
      titleEl.textContent = IS_OWNER ? T.platformOverview : T.yourResources;
      await renderOverview();
      break;
    case 'users':
      titleEl.textContent = T.users;
      await renderUsers();
      break;
    case 'packages':
      titleEl.textContent = T.packages;
      await renderPackages();
      break;
    case 'apps':
      titleEl.textContent = T.apps;
      await renderApps();
      break;
    case 'domains':
      titleEl.textContent = T.domains;
      await renderDomains();
      break;
    case 'stats':
      titleEl.textContent = T.stats;
      await renderStats();
      break;
    case 'settings':
      titleEl.textContent = T.settings;
      renderSettings();
      break;
  }
}

// ============================================================
// OVERVIEW
// ============================================================
async function renderOverview() {
  const content = $('#content');
  content.innerHTML = '<div class="empty-state"><div class="empty-state-icon">⏳</div><div class="empty-state-text">' + T.loading + '</div></div>';

  try {
    const data = await api('/api/stats');
    const user = window.__USER__;

    let html = '';

    if (IS_OWNER && data.platform) {
      const p = data.platform;
      const ramPct = p.totalRam > 0 ? (p.usedRam / p.totalRam * 100) : 0;
      const diskPct = p.totalDisk > 0 ? (p.usedDisk / p.totalDisk * 100) : 0;

      html += `
        <div class="stats-grid">
          <div class="stat-card">
            <div class="stat-label">${T.totalUsers}</div>
            <div class="stat-value">${p.totalUsers}</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">${T.activeApps}</div>
            <div class="stat-value">${p.activeApps} <span style="font-size:14px;color:var(--text-muted)">/ ${p.totalApps}</span></div>
          </div>
          <div class="stat-card">
            <div class="stat-label">${T.ramUsage}</div>
            <div class="stat-value">${formatSize(p.usedRam)} <span style="font-size:14px;color:var(--text-muted)">/ ${formatSize(p.totalRam)}</span></div>
          </div>
          <div class="stat-card">
            <div class="stat-label">${T.diskUsage}</div>
            <div class="stat-value">${formatSize(p.usedDisk)} <span style="font-size:14px;color:var(--text-muted)">/ ${formatSize(p.totalDisk)}</span></div>
          </div>
        </div>

        <div class="stats-grid" style="grid-template-columns:1fr 1fr;">
          <div class="stat-card">
            <div class="gauge">
              <div class="gauge-header">
                <span class="gauge-label">${T.ramUsage}</span>
                <span class="gauge-value">${ramPct.toFixed(1)}%</span>
              </div>
              <div class="gauge-bar"><div class="gauge-fill ${ramPct > 80 ? 'danger' : ramPct > 60 ? 'warning' : ''}" style="width:${ramPct}%"></div></div>
            </div>
            <div class="gauge">
              <div class="gauge-header">
                <span class="gauge-label">${T.diskUsage}</span>
                <span class="gauge-value">${diskPct.toFixed(1)}%</span>
              </div>
              <div class="gauge-bar"><div class="gauge-fill ${diskPct > 80 ? 'danger' : diskPct > 60 ? 'warning' : ''}" style="width:${diskPct}%"></div></div>
            </div>
          </div>
          <div class="stat-card">
            <div class="gauge">
              <div class="gauge-header">
                <span class="gauge-label">${T.cpuUsage}</span>
                <span class="gauge-value">${p.cpuUsage.toFixed(1)}%</span>
              </div>
              <div class="gauge-bar"><div class="gauge-fill ${p.cpuUsage > 80 ? 'danger' : p.cpuUsage > 60 ? 'warning' : ''}" style="width:${p.cpuUsage}%"></div></div>
            </div>
          </div>
        </div>
      `;
    } else if (data.user) {
      const u = data.user;
      const isGod = u.isUnlimited;

      if (isGod) {
        html += `
          <div class="god-banner">
            <div class="god-icon">⚡</div>
            <div class="god-text">
              <div class="god-title">${T.godMode}</div>
              <div class="god-sub">${LOCALE === 'ar' ? 'لا حدود لمواردك' : 'No limits on your resources'}</div>
            </div>
          </div>
        `;
      }

      const ramPct = u.ramLimit ? Math.min(100, u.ramUsed / u.ramLimit * 100) : 0;
      const diskPct = u.diskLimit ? Math.min(100, u.diskUsed / u.diskLimit * 100) : 0;

      html += `
        <div class="stats-grid">
          <div class="stat-card">
            <div class="stat-label">${T.apps}</div>
            <div class="stat-value">${u.appsCount}${u.appLimit && !isGod ? ' / ' + u.appLimit : ''}</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">${T.ramUsage}</div>
            <div class="stat-value">${formatSize(u.ramUsed)}${u.ramLimit && !isGod ? ' / ' + formatSize(u.ramLimit) : ''}</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">${T.diskUsage}</div>
            <div class="stat-value">${formatSize(u.diskUsed)}${u.diskLimit && !isGod ? ' / ' + formatSize(u.diskLimit) : ''}</div>
          </div>
        </div>

        <div class="stats-grid" style="grid-template-columns:1fr 1fr;">
          <div class="stat-card">
            <div class="gauge">
              <div class="gauge-header">
                <span class="gauge-label">${T.ramUsage}</span>
                <span class="gauge-value">${isGod ? '∞' : ramPct.toFixed(1) + '%'}</span>
              </div>
              <div class="gauge-bar"><div class="gauge-fill ${isGod ? 'unlimited' : ''}" style="width:${isGod ? 100 : ramPct}%"></div></div>
            </div>
            <div class="gauge">
              <div class="gauge-header">
                <span class="gauge-label">${T.diskUsage}</span>
                <span class="gauge-value">${isGod ? '∞' : diskPct.toFixed(1) + '%'}</span>
              </div>
              <div class="gauge-bar"><div class="gauge-fill ${isGod ? 'unlimited' : ''}" style="width:${isGod ? 100 : diskPct}%"></div></div>
            </div>
          </div>
        </div>
      `;
    }

    content.innerHTML = html || `<div class="empty-state"><div class="empty-state-text">${T.noData}</div></div>`;
  } catch (e) {
    content.innerHTML = `<div class="empty-state"><div class="empty-state-text">${escapeHtml(e.message)}</div></div>`;
  }
}

// ============================================================
// USERS
// ============================================================
async function renderUsers() {
  const content = $('#content');
  if (!IS_OWNER) {
    content.innerHTML = `<div class="empty-state"><div class="empty-state-text">${LOCALE === 'ar' ? 'لا تملك صلاحية' : 'Access denied'}</div></div>`;
    return;
  }

  content.innerHTML = `
    <div class="table-card">
      <div class="table-toolbar">
        <input type="text" class="search-input" id="users-search" placeholder="${T.search}">
        <button class="btn-primary" id="create-user-btn">+ ${T.createUser}</button>
      </div>
      <div id="users-table-wrap"><div class="empty-state"><div class="empty-state-text">${T.loading}</div></div></div>
    </div>
  `;

  let allUsers = [];

  async function loadUsers() {
    try {
      const data = await api('/api/users');
      allUsers = data.users;
      drawUsers();
    } catch (e) {
      $('#users-table-wrap').innerHTML = `<div class="empty-state"><div class="empty-state-text">${escapeHtml(e.message)}</div></div>`;
    }
  }

  function drawUsers(filter = '') {
    const filtered = allUsers.filter(u =>
      !filter || u.username.toLowerCase().includes(filter.toLowerCase())
    );
    if (!filtered.length) {
      $('#users-table-wrap').innerHTML = `<div class="empty-state"><div class="empty-state-text">${T.noData}</div></div>`;
      return;
    }
    $('#users-table-wrap').innerHTML = `
      <table>
        <thead>
          <tr>
            <th>${T.username}</th>
            <th>${T.role}</th>
            <th>${T.package}</th>
            <th>${T.status}</th>
            <th>${T.createdAt}</th>
            <th>${T.actions}</th>
          </tr>
        </thead>
        <tbody>
          ${filtered.map(u => `
            <tr>
              <td><strong>${escapeHtml(u.username)}</strong></td>
              <td><span class="badge ${u.role === 'OWNER' ? 'badge-owner' : 'badge-user'}">${u.role === 'OWNER' ? T.owner : T.user}</span></td>
              <td>${u.package ? escapeHtml(u.package.displayName) : '-'}</td>
              <td><span class="badge ${u.status === 'ACTIVE' ? 'badge-active' : 'badge-suspended'}">${u.status === 'ACTIVE' ? T.active : T.suspended}</span></td>
              <td>${formatDate(u.createdAt)}</td>
              <td>
                <div class="action-btns">
                  ${u.role !== 'OWNER' ? `
                    <button class="icon-btn success" data-action="${u.status === 'ACTIVE' ? 'suspend' : 'activate'}" data-id="${u.id}" title="${u.status === 'ACTIVE' ? T.suspend : T.activate}">
                      ${u.status === 'ACTIVE' ? '⏸' : '▶'}
                    </button>
                    <button class="icon-btn" data-action="edit" data-id="${u.id}" title="${T.editUser}">✎</button>
                    <button class="icon-btn danger" data-action="delete" data-id="${u.id}" title="${T.deleteUser}">🗑</button>
                  ` : '<span style="color:var(--text-muted)">—</span>'}
                </div>
              </td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    `;

    $$('#users-table-wrap [data-action]').forEach(btn => {
      btn.addEventListener('click', () => handleUserAction(btn.dataset.action, btn.dataset.id));
    });
  }

  async function handleUserAction(action, id) {
    const user = allUsers.find(u => u.id === id);
    if (!user) return;

    if (action === 'suspend' || action === 'activate') {
      try {
        await api(`/api/users/${id}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: action === 'suspend' ? 'SUSPENDED' : 'ACTIVE' }),
        });
        toast(action === 'suspend' ? T.suspend : T.activate, 'success');
        await loadUsers();
      } catch (e) { toast(e.message, 'error'); }
    } else if (action === 'delete') {
      if (!confirm(T.confirmDelete)) return;
      try {
        await api(`/api/users/${id}`, { method: 'DELETE' });
        toast(T.deleteUser, 'success');
        await loadUsers();
      } catch (e) { toast(e.message, 'error'); }
    } else if (action === 'edit') {
      openEditUserModal(user);
    }
  }

  function openEditUserModal(user) {
    const modal = openModal(T.editUser, `
      <div class="field" style="margin-bottom:12px">
        <label>${T.username}</label>
        <input type="text" id="m-username" value="${escapeHtml(user.username)}">
      </div>
      <div class="field" style="margin-bottom:12px">
        <label>${T.password} (${LOCALE === 'ar' ? 'اترك فارغ للإبقاء' : 'leave blank to keep'})</label>
        <input type="password" id="m-password" placeholder="••••••">
      </div>
      <div class="field" style="margin-bottom:12px">
        <label>${T.package}</label>
        <select id="m-package">
          <option value="FREE" ${user.package?.name === 'FREE' ? 'selected' : ''}>Free</option>
          <option value="PRO" ${user.package?.name === 'PRO' ? 'selected' : ''}>Pro</option>
          <option value="BUSINESS" ${user.package?.name === 'BUSINESS' ? 'selected' : ''}>Business</option>
          <option value="GOD" ${user.package?.name === 'GOD' ? 'selected' : ''}>GOD ⚡</option>
        </select>
      </div>
      <div class="field">
        <label>${T.role}</label>
        <select id="m-role">
          <option value="USER" ${user.role === 'USER' ? 'selected' : ''}>${T.user}</option>
          <option value="OWNER" ${user.role === 'OWNER' ? 'selected' : ''}>${T.owner}</option>
        </select>
      </div>
    `, `
      <button class="btn-ghost" onclick="window.__closeModal()">${T.cancel}</button>
      <button class="btn-primary" id="m-save">${T.saveChanges}</button>
    `);

    $('#m-save').addEventListener('click', async () => {
      const body = {
        username: $('#m-username').value.trim(),
        package: $('#m-package').value,
        role: $('#m-role').value,
      };
      const pwd = $('#m-password').value;
      if (pwd) body.password = pwd;
      try {
        await api(`/api/users/${user.id}`, { method: 'PATCH', body: JSON.stringify(body) });
        toast(T.saveChanges, 'success');
        closeModal();
        await loadUsers();
      } catch (e) { toast(e.message, 'error'); }
    });
  }

  $('#create-user-btn').addEventListener('click', () => {
    openModal(T.createUser, `
      <div class="field" style="margin-bottom:12px">
        <label>${T.username}</label>
        <input type="text" id="c-username">
      </div>
      <div class="field" style="margin-bottom:12px">
        <label>${T.password}</label>
        <input type="password" id="c-password">
      </div>
      <div class="field" style="margin-bottom:12px">
        <label>${T.package}</label>
        <select id="c-package">
          <option value="FREE">Free</option>
          <option value="PRO">Pro</option>
          <option value="BUSINESS">Business</option>
          <option value="GOD">GOD ⚡</option>
        </select>
      </div>
      <div class="field">
        <label>${T.role}</label>
        <select id="c-role">
          <option value="USER">${T.user}</option>
          <option value="OWNER">${T.owner}</option>
        </select>
      </div>
    `, `
      <button class="btn-ghost" onclick="window.__closeModal()">${T.cancel}</button>
      <button class="btn-primary" id="c-save">${T.add}</button>
    `);

    $('#c-save').addEventListener('click', async () => {
      const body = {
        username: $('#c-username').value.trim(),
        password: $('#c-password').value,
        package: $('#c-package').value,
        role: $('#c-role').value,
      };
      if (!body.username || !body.password) {
        toast(T.invalidCredentials, 'error');
        return;
      }
      try {
        await api('/api/users', { method: 'POST', body: JSON.stringify(body) });
        toast(T.createUser, 'success');
        closeModal();
        await loadUsers();
      } catch (e) { toast(e.message, 'error'); }
    });
  });

  $('#users-search').addEventListener('input', (e) => drawUsers(e.target.value));

  await loadUsers();
}

// ============================================================
// PACKAGES
// ============================================================
async function renderPackages() {
  const content = $('#content');
  try {
    const data = await api('/api/packages');
    const pkgs = data.packages;
    content.innerHTML = `
      <div class="packages-grid">
        ${pkgs.map(p => `
          <div class="package-card ${p.name === 'GOD' ? 'god' : ''}">
            <div class="package-name">${escapeHtml(p.displayName)}${p.name === 'GOD' ? ' ⚡' : ''}</div>
            <div class="package-price">$${p.price}<span>/${LOCALE === 'ar' ? 'شهر' : 'mo'}</span></div>
            <ul class="package-features">
              <li><span class="check-icon">✓</span> ${T.ramUsage}: ${p.isUnlimited ? T.unlimited : formatSize(p.ramLimit)}</li>
              <li><span class="check-icon">✓</span> ${T.diskUsage}: ${p.isUnlimited ? T.unlimited : formatSize(p.diskLimit)}</li>
              <li><span class="check-icon">✓</span> ${T.cpuUsage}: ${p.isUnlimited ? T.unlimited : p.cpuLimit + '%'}</li>
              <li><span class="check-icon">✓</span> ${T.apps}: ${p.isUnlimited ? T.unlimited : p.appLimit}</li>
            </ul>
          </div>
        `).join('')}
      </div>
    `;
  } catch (e) {
    content.innerHTML = `<div class="empty-state"><div class="empty-state-text">${escapeHtml(e.message)}</div></div>`;
  }
}

// ============================================================
// APPS
// ============================================================
async function renderApps() {
  const content = $('#content');
  content.innerHTML = `
    <div class="section-header">
      <div class="section-title">${T.apps}</div>
      <button class="btn-primary" id="create-app-btn">+ ${T.createApp}</button>
    </div>
    <div id="apps-grid"><div class="empty-state"><div class="empty-state-text">${T.loading}</div></div></div>
  `;

  async function loadApps() {
    try {
      const data = await api('/api/apps');
      const apps = data.apps;
      if (!apps.length) {
        $('#apps-grid').innerHTML = `
          <div class="empty-state">
            <div class="empty-state-icon">📦</div>
            <div class="empty-state-title">${T.noApps}</div>
          </div>`;
        return;
      }
      $('#apps-grid').innerHTML = `<div class="apps-grid">
        ${apps.map(a => `
          <div class="app-card">
            <div class="app-header">
              <div>
                <div class="app-name">${escapeHtml(a.name)}</div>
                <div class="app-meta">Node ${escapeHtml(a.nodeVersion)} • ${T.port}: ${a.port}</div>
              </div>
              <span class="badge ${a.status === 'RUNNING' ? 'badge-running' : 'badge-stopped'}">${a.status === 'RUNNING' ? T.running : T.stopped}</span>
            </div>
            <div class="app-stats">
              <div class="app-stat">
                <div class="app-stat-value">${formatSize(a.ramUsed)}</div>
                <div class="app-stat-label">RAM</div>
              </div>
              <div class="app-stat">
                <div class="app-stat-value">${formatSize(a.diskUsed)}</div>
                <div class="app-stat-label">DISK</div>
              </div>
              <div class="app-stat">
                <div class="app-stat-value">${a.cpuUsed}%</div>
                <div class="app-stat-label">CPU</div>
              </div>
            </div>
            <div class="app-actions">
              ${a.status === 'RUNNING'
                ? `<button class="app-action-btn stop" data-action="stop" data-id="${a.id}">${T.stop}</button>`
                : `<button class="app-action-btn start" data-action="start" data-id="${a.id}">${T.start}</button>`
              }
              <button class="app-action-btn restart" data-action="restart" data-id="${a.id}">${T.restart}</button>
              <button class="app-action-btn" data-action="delete" data-id="${a.id}" style="color:var(--red)">🗑</button>
            </div>
          </div>
        `).join('')}
      </div>`;

      $$('#apps-grid [data-action]').forEach(btn => {
        btn.addEventListener('click', () => handleAppAction(btn.dataset.action, btn.dataset.id));
      });
    } catch (e) {
      $('#apps-grid').innerHTML = `<div class="empty-state"><div class="empty-state-text">${escapeHtml(e.message)}</div></div>`;
    }
  }

  async function handleAppAction(action, id) {
    if (action === 'delete') {
      if (!confirm(T.confirmDelete)) return;
      try {
        await api(`/api/apps/${id}`, { method: 'DELETE' });
        toast(T.delete, 'success');
        await loadApps();
      } catch (e) { toast(e.message, 'error'); }
    } else {
      try {
        await api(`/api/apps/${id}`, { method: 'PATCH', body: JSON.stringify({ action }) });
        toast(action === 'start' ? T.start : action === 'stop' ? T.stop : T.restart, 'success');
        await loadApps();
      } catch (e) { toast(e.message, 'error'); }
    }
  }

  $('#create-app-btn').addEventListener('click', () => {
    openModal(T.createApp, `
      <div class="field" style="margin-bottom:12px">
        <label>${T.appName}</label>
        <input type="text" id="ca-name" placeholder="my-awesome-app">
      </div>
      <div class="field" style="margin-bottom:12px">
        <label>${T.nodeVersion}</label>
        <select id="ca-node">
          <option value="22.x">Node.js 22.x (LTS)</option>
          <option value="20.x">Node.js 20.x (LTS)</option>
          <option value="18.x">Node.js 18.x</option>
        </select>
      </div>
      <div class="field">
        <label>${T.repoUrl}</label>
        <input type="text" id="ca-repo" placeholder="https://github.com/...">
      </div>
    `, `
      <button class="btn-ghost" onclick="window.__closeModal()">${T.cancel}</button>
      <button class="btn-primary" id="ca-save">${T.createApp}</button>
    `);

    $('#ca-save').addEventListener('click', async () => {
      const body = {
        name: $('#ca-name').value.trim(),
        nodeVersion: $('#ca-node').value,
        repoUrl: $('#ca-repo').value.trim() || null,
      };
      if (!body.name) { toast(T.appName, 'error'); return; }
      try {
        await api('/api/apps', { method: 'POST', body: JSON.stringify(body) });
        toast(T.createApp, 'success');
        closeModal();
        await loadApps();
      } catch (e) {
        const err = e.body?.error;
        if (err === 'app_limit_reached') toast(T.appLimitReached, 'error');
        else if (err === 'ram_limit_reached') toast(T.ramLimitReached, 'error');
        else if (err === 'disk_limit_reached') toast(T.diskLimitReached, 'error');
        else toast(e.message, 'error');
      }
    });
  });

  await loadApps();
}

// ============================================================
// DOMAINS
// ============================================================
async function renderDomains() {
  const content = $('#content');
  content.innerHTML = `
    <div class="section-header">
      <div class="section-title">${T.domains}</div>
      <button class="btn-primary" id="create-domain-btn">+ ${T.createDomain}</button>
    </div>
    <div id="domains-list" style="display:flex;flex-direction:column;gap:12px"><div class="empty-state"><div class="empty-state-text">${T.loading}</div></div></div>
  `;

  let apps = [];
  try {
    const appsData = await api('/api/apps');
    apps = appsData.apps;
  } catch {}

  async function loadDomains() {
    try {
      const data = await api('/api/domains');
      const domains = data.domains;
      if (!domains.length) {
        $('#domains-list').innerHTML = `
          <div class="empty-state">
            <div class="empty-state-icon">🌐</div>
            <div class="empty-state-title">${T.noDomains}</div>
          </div>`;
        return;
      }
      $('#domains-list').innerHTML = domains.map(d => `
        <div class="domain-card">
          <div>
            <div class="domain-hostname">${escapeHtml(d.hostname)}</div>
            <div style="font-size:12px;color:var(--text-muted);margin-top:4px">
              ${d.appName ? '🔗 ' + escapeHtml(d.appName) : (LOCALE === 'ar' ? 'اللوحة الرئيسية' : 'Main Panel')}
              ${d.isPrimary ? ' • <span style="color:var(--accent)">' + T.primary + '</span>' : ''}
            </div>
          </div>
          <div class="domain-meta">
            <span class="badge ${d.status === 'ACTIVE' ? 'badge-active' : 'badge-suspended'}">${d.status === 'ACTIVE' ? T.active : T.suspended}</span>
            <span class="badge badge-active">${T.ssl}: ${d.sslStatus === 'ACTIVE' ? '✓' : '⚠'}</span>
            <a href="https://${escapeHtml(d.hostname)}" target="_blank" class="visit-link">↗ ${T.visitDomain}</a>
            <button class="icon-btn danger" data-action="delete" data-id="${d.id}">🗑</button>
          </div>
        </div>
      `).join('');

      $$('#domains-list [data-action="delete"]').forEach(btn => {
        btn.addEventListener('click', async () => {
          if (!confirm(T.confirmDelete)) return;
          try {
            await api(`/api/domains/${btn.dataset.id}`, { method: 'DELETE' });
            toast(T.delete, 'success');
            await loadDomains();
          } catch (e) { toast(e.message, 'error'); }
        });
      });
    } catch (e) {
      $('#domains-list').innerHTML = `<div class="empty-state"><div class="empty-state-text">${escapeHtml(e.message)}</div></div>`;
    }
  }

  $('#create-domain-btn').addEventListener('click', () => {
    openModal(T.createDomain, `
      <div class="field" style="margin-bottom:12px">
        <label>${T.domainType}</label>
        <select id="cd-type">
          <option value="RAILWAY">${T.railwayAuto}</option>
          <option value="CUSTOM">${T.customDomain}</option>
        </select>
      </div>
      <div class="field" style="margin-bottom:12px">
        <label>${T.hostname} (${LOCALE === 'ar' ? 'للنطاق المخصص فقط' : 'custom only'})</label>
        <input type="text" id="cd-hostname" placeholder="myapp.com">
      </div>
      <div class="field" style="margin-bottom:12px">
        <label>${T.linkToApp}</label>
        <select id="cd-app">
          <option value="">—</option>
          ${apps.map(a => `<option value="${a.id}">${escapeHtml(a.name)}</option>`).join('')}
        </select>
      </div>
      <div class="field">
        <label style="display:flex;align-items:center;gap:8px;cursor:pointer">
          <input type="checkbox" id="cd-primary" style="width:auto">
          ${T.setPrimary}
        </label>
      </div>
    `, `
      <button class="btn-ghost" onclick="window.__closeModal()">${T.cancel}</button>
      <button class="btn-primary" id="cd-save">${T.add}</button>
    `);

    $('#cd-save').addEventListener('click', async () => {
      const body = {
        type: $('#cd-type').value,
        hostname: $('#cd-hostname').value.trim(),
        appId: $('#cd-app').value || null,
        isPrimary: $('#cd-primary').checked,
      };
      try {
        await api('/api/domains', { method: 'POST', body: JSON.stringify(body) });
        toast(T.createDomain, 'success');
        closeModal();
        await loadDomains();
      } catch (e) { toast(e.message, 'error'); }
    });
  });

  await loadDomains();
}

// ============================================================
// STATS (owner only)
// ============================================================
async function renderStats() {
  const content = $('#content');
  if (!IS_OWNER) {
    content.innerHTML = `<div class="empty-state"><div class="empty-state-text">${LOCALE === 'ar' ? 'لا تملك صلاحية' : 'Access denied'}</div></div>`;
    return;
  }
  try {
    const data = await api('/api/stats');
    const p = data.platform;
    const ramPct = p.totalRam > 0 ? (p.usedRam / p.totalRam * 100) : 0;
    const diskPct = p.totalDisk > 0 ? (p.usedDisk / p.totalDisk * 100) : 0;

    content.innerHTML = `
      <div class="stats-grid">
        <div class="stat-card">
          <div class="stat-label">${T.totalUsers}</div>
          <div class="stat-value">${p.totalUsers}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">${T.totalApps}</div>
          <div class="stat-value">${p.totalApps}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">${T.activeApps}</div>
          <div class="stat-value">${p.activeApps}</div>
        </div>
      </div>

      <div class="stats-grid" style="grid-template-columns:1fr 1fr 1fr;">
        <div class="stat-card">
          <div class="gauge">
            <div class="gauge-header"><span class="gauge-label">${T.ramUsage}</span><span class="gauge-value">${ramPct.toFixed(1)}%</span></div>
            <div class="gauge-bar"><div class="gauge-fill ${ramPct > 80 ? 'danger' : ramPct > 60 ? 'warning' : ''}" style="width:${ramPct}%"></div></div>
          </div>
          <div style="font-size:12px;color:var(--text-muted);margin-top:8px">${formatSize(p.usedRam)} / ${formatSize(p.totalRam)}</div>
        </div>
        <div class="stat-card">
          <div class="gauge">
            <div class="gauge-header"><span class="gauge-label">${T.diskUsage}</span><span class="gauge-value">${diskPct.toFixed(1)}%</span></div>
            <div class="gauge-bar"><div class="gauge-fill ${diskPct > 80 ? 'danger' : diskPct > 60 ? 'warning' : ''}" style="width:${diskPct}%"></div></div>
          </div>
          <div style="font-size:12px;color:var(--text-muted);margin-top:8px">${formatSize(p.usedDisk)} / ${formatSize(p.totalDisk)}</div>
        </div>
        <div class="stat-card">
          <div class="gauge">
            <div class="gauge-header"><span class="gauge-label">${T.cpuUsage}</span><span class="gauge-value">${p.cpuUsage.toFixed(1)}%</span></div>
            <div class="gauge-bar"><div class="gauge-fill ${p.cpuUsage > 80 ? 'danger' : p.cpuUsage > 60 ? 'warning' : ''}" style="width:${p.cpuUsage}%"></div></div>
          </div>
        </div>
      </div>
    `;
  } catch (e) {
    content.innerHTML = `<div class="empty-state"><div class="empty-state-text">${escapeHtml(e.message)}</div></div>`;
  }
}

// ============================================================
// SETTINGS
// ============================================================
function renderSettings() {
  const content = $('#content');
  const user = window.__USER__;
  const pkg = USER_PACKAGE;

  content.innerHTML = `
    ${pkg && pkg.isUnlimited ? `
      <div class="god-banner">
        <div class="god-icon">⚡</div>
        <div class="god-text">
          <div class="god-title">${T.godMode}</div>
          <div class="god-sub">${LOCALE === 'ar' ? 'باقة GOD — لا حدود' : 'GOD Package — No Limits'}</div>
        </div>
      </div>
    ` : ''}

    <div class="settings-section">
      <div class="settings-section-title">${T.profile}</div>
      <div class="profile-row">
        <span class="profile-label">${T.username}</span>
        <span class="profile-value">${escapeHtml(user.username)}</span>
      </div>
      <div class="profile-row">
        <span class="profile-label">${T.role}</span>
        <span class="profile-value"><span class="badge ${user.role === 'OWNER' ? 'badge-owner' : 'badge-user'}">${user.role === 'OWNER' ? T.owner : T.user}</span></span>
      </div>
      <div class="profile-row">
        <span class="profile-label">${T.status}</span>
        <span class="profile-value"><span class="badge badge-active">${T.active}</span></span>
      </div>
      <div class="profile-row">
        <span class="profile-label">${T.package}</span>
        <span class="profile-value">${pkg ? escapeHtml(pkg.displayName) : '-'}</span>
      </div>
    </div>

    ${pkg ? `
      <div class="settings-section">
        <div class="settings-section-title">${T.packageResources}</div>
        <div class="gauge">
          <div class="gauge-header"><span class="gauge-label">${T.ramUsage}</span><span class="gauge-value">${pkg.isUnlimited ? '∞' : formatSize(pkg.ramLimit)}</span></div>
          <div class="gauge-bar"><div class="gauge-fill ${pkg.isUnlimited ? 'unlimited' : ''}" style="width:${pkg.isUnlimited ? 100 : 0}%"></div></div>
        </div>
        <div class="gauge">
          <div class="gauge-header"><span class="gauge-label">${T.diskUsage}</span><span class="gauge-value">${pkg.isUnlimited ? '∞' : formatSize(pkg.diskLimit)}</span></div>
          <div class="gauge-bar"><div class="gauge-fill ${pkg.isUnlimited ? 'unlimited' : ''}" style="width:${pkg.isUnlimited ? 100 : 0}%"></div></div>
        </div>
        <div class="gauge">
          <div class="gauge-header"><span class="gauge-label">${T.cpuUsage}</span><span class="gauge-value">${pkg.isUnlimited ? '∞' : pkg.cpuLimit + '%'}</span></div>
          <div class="gauge-bar"><div class="gauge-fill ${pkg.isUnlimited ? 'unlimited' : ''}" style="width:${pkg.isUnlimited ? 100 : pkg.cpuLimit}%"></div></div>
        </div>
      </div>
    ` : ''}

    <div class="settings-section">
      <div class="settings-section-title">${T.preferences}</div>
      <div class="profile-row">
        <span class="profile-label">${T.language}</span>
        <div class="locale-toggle locale-toggle-sm">
          <button data-locale="ar" class="${LOCALE === 'ar' ? 'active' : ''}">العربية</button>
          <button data-locale="en" class="${LOCALE === 'en' ? 'active' : ''}">English</button>
        </div>
      </div>
    </div>
  `;

  // Re-bind locale toggle
  $$('.locale-toggle button').forEach(btn => {
    btn.addEventListener('click', () => setLocale(btn.dataset.locale));
  });
}

// Expose closeModal globally for inline handlers
window.__closeModal = closeModal;

// Auto-render on dashboard
if (ACTIVE_VIEW) {
  renderView();
}
