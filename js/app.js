const App = {
  formatVND(value) {
    const num = Number(value) || 0;
    return Math.round(num).toLocaleString('vi-VN') + ' đ';
  },

  formatNumber(value) {
    const num = Number(value) || 0;
    return num.toLocaleString('vi-VN');
  },

  formatMoneyInput(value) {
    const num = Math.round(Number(value) || 0);
    if (num <= 0) return '';
    return String(num).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  },

  parseMoneyInput(value) {
    const digits = String(value ?? '').replace(/\D/g, '');
    return digits ? parseInt(digits, 10) : 0;
  },

  handleMoneyInput(inputEl) {
    const digits = String(inputEl.value || '').replace(/\D/g, '');
    if (!digits) {
      inputEl.value = '';
      return;
    }
    const num = parseInt(digits, 10);
    inputEl.value = num > 0
      ? String(num).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
      : '0';
  },

  escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  },

  toast(message) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = message;
    el.classList.remove('hidden');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => el.classList.add('hidden'), 2600);
  }
};

async function loadTabData(tabName) {
  if (tabName === 'materials' && window.MaterialsPage) await window.MaterialsPage.load();
  if (tabName === 'unit-costs' && window.UnitCostsPage) await window.UnitCostsPage.load();
  if (tabName === 'products' && window.ProductsPage) await window.ProductsPage.load();
  if (tabName === 'sales' && window.SalesPage) await window.SalesPage.load();
  if (tabName === 'deposits' && window.DepositsPage) await window.DepositsPage.load();
  if (tabName === 'revenue' && window.RevenuePage) await window.RevenuePage.load();
  if (tabName === 'production' && window.ProductionPage) await window.ProductionPage.load();
  if (tabName === 'inventory' && window.InventoryPage) await window.InventoryPage.load();
}

async function initAuth() {
  const loginScreen = document.getElementById('login-screen');
  const appScreen = document.getElementById('app-screen');
  const userEmailEl = document.getElementById('user-email');

  let loadedInitial = false;

  const showApp = async (session) => {
    loginScreen.classList.add('hidden');
    appScreen.classList.remove('hidden');
    if (userEmailEl) userEmailEl.textContent = session.user.email;
    if (!loadedInitial) {
      loadedInitial = true;
      await loadTabData('materials');
    }
  };

  const showLogin = () => {
    loadedInitial = false;
    appScreen.classList.add('hidden');
    loginScreen.classList.remove('hidden');
  };

  const { data: { session } } = await db.auth.getSession();
  if (session) showApp(session);
  else showLogin();

  db.auth.onAuthStateChange((_event, newSession) => {
    if (newSession) showApp(newSession);
    else showLogin();
  });

  document.getElementById('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = document.getElementById('login-email').value.trim();
    const password = document.getElementById('login-password').value;
    const errEl = document.getElementById('login-error');
    const btn = document.getElementById('login-btn');

    errEl.classList.add('hidden');
    btn.disabled = true;
    btn.textContent = 'Đang đăng nhập...';

    const { error } = await db.auth.signInWithPassword({ email, password });

    btn.disabled = false;
    btn.textContent = 'Đăng nhập';

    if (error) {
      errEl.textContent = 'Sai email hoặc mật khẩu. Vui lòng kiểm tra lại.';
      errEl.classList.remove('hidden');
    }
  });

  document.getElementById('logout-btn').addEventListener('click', async () => {
    await db.auth.signOut();
  });
}

function initMobileMenu() {
  const sidebarEl = document.querySelector('.sidebar');
  const mobileMenuBtn = document.getElementById('mobile-menu-btn');
  const mainTabsEl = document.getElementById('main-tabs');

  if (!sidebarEl || !mobileMenuBtn || !mainTabsEl) return;

  function setMenuOpen(isOpen) {
    sidebarEl.classList.toggle('menu-open', isOpen);
    mobileMenuBtn.setAttribute('aria-expanded', String(isOpen));
  }

  mobileMenuBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const nextState = !sidebarEl.classList.contains('menu-open');
    setMenuOpen(nextState);
  });

  mainTabsEl.addEventListener('click', (e) => {
    if (e.target.closest('.nav-item') && window.innerWidth <= 640) {
      setMenuOpen(false);
    }
  });

  document.addEventListener('click', (e) => {
    if (window.innerWidth <= 640 && !sidebarEl.contains(e.target)) {
      setMenuOpen(false);
    }
  });

  window.addEventListener('resize', () => {
    if (window.innerWidth > 640) {
      setMenuOpen(false);
    }
  });
}

function initTabs() {
  const buttons = document.querySelectorAll('#main-tabs .nav-item');
  const panels = document.querySelectorAll('.tab-panel');

  buttons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.tab;
      buttons.forEach((b) => b.classList.toggle('active', b === btn));
      panels.forEach((p) => p.classList.toggle('hidden', p.id !== `tab-${target}`));
      loadTabData(target);
    });
  });
}

document.addEventListener('DOMContentLoaded', () => {
  initTabs();
  initMobileMenu();
  initAuth();
});