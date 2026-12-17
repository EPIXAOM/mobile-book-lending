const STORAGE_TOKEN_KEY = 'smart_library_token';

const state = {
  route: 'home',
  authTab: 'login', // 'login' | 'register' | 'admin'
  user: null,
  token: localStorage.getItem(STORAGE_TOKEN_KEY) || null,
  stats: {
    total_books: 0,
    available_books: 0,
    borrowed_books: 0,
    total_members: 0,
  },
  categories: [],
  books: [],
  bookFilter: {
    q: '',
    categoryId: 'all',
    status: 'all',
  },
  selectedBorrowBookId: null,
  borrowDays: 7,
  myBorrowed: [],
  myHistory: [],
  historyFilter: 'all',
  adminMembers: [],
  adminMemberSearch: '',
  adminBorrowed: [],
  addBookColor: '#2563eb',
};

const COVER_COLORS = [
  '#2563eb',
  '#0d9488',
  '#d97706',
  '#4f46e5',
  '#e11d48',
  '#0284c7',
  '#059669',
  '#7c3aed',
];

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatThaiDate(dateStr) {
  if (!dateStr) return '-';
  const normalized = dateStr.replace(' ', 'T');
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('th-TH', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function computePreviewDueDate(days) {
  const due = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  return due.toLocaleDateString('th-TH', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.remove();
  }, 3200);
}

async function apiFetch(url, options = {}) {
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };
  if (state.token) {
    headers.Authorization = `Bearer ${state.token}`;
  }

  const response = await fetch(url, { ...options, headers });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || 'เกิดข้อผิดพลาดในการเชื่อมต่อเซิร์ฟเวอร์');
  }
  return data;
}

function setSession(user, token) {
  state.user = user;
  state.token = token;
  if (token) {
    localStorage.setItem(STORAGE_TOKEN_KEY, token);
  } else {
    localStorage.removeItem(STORAGE_TOKEN_KEY);
  }
}

async function loadInitialData() {
  const [healthRes, catRes, booksRes] = await Promise.all([
    apiFetch('/api/health'),
    apiFetch('/api/categories'),
    apiFetch('/api/books'),
  ]);
  state.stats = healthRes.stats || state.stats;
  state.categories = catRes.categories || [];
  state.books = booksRes.books || [];

  if (state.token) {
    try {
      const me = await apiFetch('/api/auth/me');
      state.user = me.user;
    } catch {
      setSession(null, null);
    }
  }
}

async function refreshBooksAndStats() {
  const params = new URLSearchParams();
  if (state.bookFilter.q) params.set('q', state.bookFilter.q);
  if (state.bookFilter.categoryId !== 'all') params.set('categoryId', state.bookFilter.categoryId);
  if (state.bookFilter.status !== 'all') params.set('status', state.bookFilter.status);

  const [healthRes, booksRes] = await Promise.all([
    apiFetch('/api/health'),
    apiFetch(`/api/books?${params.toString()}`),
  ]);
  state.stats = healthRes.stats || state.stats;
  state.books = booksRes.books || [];
}

async function navigate(route, extra = {}) {
  state.route = route;
  if (extra.authTab) state.authTab = extra.authTab;
  if (extra.bookId) state.selectedBorrowBookId = extra.bookId;

  try {
    if (route === 'home' || route === 'books' || route === 'borrow') {
      await refreshBooksAndStats();
    } else if (route === 'return' && state.user) {
      const res = await apiFetch('/api/my/borrowed');
      state.myBorrowed = res.records || [];
    } else if (route === 'history' && state.user) {
      const res = await apiFetch(`/api/my/history?status=${state.historyFilter}`);
      state.myHistory = res.records || [];
    } else if (route === 'admin-members' && state.user?.role === 'admin') {
      const res = await apiFetch(
        `/api/admin/members?q=${encodeURIComponent(state.adminMemberSearch)}`
      );
      state.adminMembers = res.members || [];
    } else if (route === 'admin-borrowed' && state.user?.role === 'admin') {
      const res = await apiFetch('/api/admin/borrowed');
      state.adminBorrowed = res.borrowed || [];
    } else if (route === 'admin-add-book') {
      const catRes = await apiFetch('/api/categories');
      state.categories = catRes.categories || [];
    }
  } catch (err) {
    showToast(err.message, 'error');
  }

  render();
}

function renderHeaderAndNav() {
  const header = document.querySelector('.app-header');
  const subtitle = document.getElementById('header-subtitle');
  const authChip = document.getElementById('header-auth-chip');
  const nav = document.getElementById('bottom-nav');

  const isAdmin = state.user?.role === 'admin';
  header.classList.toggle('admin-mode', isAdmin);

  if (isAdmin) {
    subtitle.textContent = 'โหมดผู้ดูแลระบบ (Admin)';
  } else if (state.user) {
    subtitle.textContent = `สมาชิก: ${state.user.full_name}`;
  } else {
    subtitle.textContent = 'ระบบยืม-คืนหนังสือเคลื่อนที่';
  }

  if (state.user) {
    authChip.innerHTML = `
      <button type="button" class="auth-chip" id="btn-logout" title="ออกจากระบบ">
        <span>${isAdmin ? '🛡️' : '👤'} ${escapeHtml(state.user.username)}</span>
        <span>ออก</span>
      </button>
    `;
    document.getElementById('btn-logout').addEventListener('click', () => {
      setSession(null, null);
      showToast('ออกจากระบบเรียบร้อยแล้ว', 'success');
      navigate('home');
    });
  } else {
    authChip.innerHTML = `
      <button type="button" class="auth-chip" id="btn-go-login">
        <span>🔑 เข้าสู่ระบบ</span>
      </button>
    `;
    document.getElementById('btn-go-login').addEventListener('click', () => {
      navigate('auth', { authTab: 'login' });
    });
  }

  const navItems = isAdmin
    ? [
        { id: 'home', icon: '🏠', label: 'หน้าหลัก' },
        { id: 'books', icon: '📚', label: 'หนังสือ' },
        { id: 'admin-borrowed', icon: '📋', label: 'ถูกยืม' },
        { id: 'admin-add-book', icon: '➕', label: 'เพิ่มหนังสือ' },
        { id: 'admin-members', icon: '👥', label: 'สมาชิก' },
      ]
    : state.user
      ? [
          { id: 'home', icon: '🏠', label: 'หน้าหลัก' },
          { id: 'books', icon: '📚', label: 'หนังสือ' },
          { id: 'borrow', icon: '📖', label: 'ยืมหนังสือ' },
          { id: 'return', icon: '↩️', label: 'คืนหนังสือ' },
          { id: 'history', icon: '🕒', label: 'ประวัติ' },
        ]
      : [
          { id: 'home', icon: '🏠', label: 'หน้าหลัก' },
          { id: 'books', icon: '📚', label: 'หนังสือ' },
          { id: 'borrow', icon: '📖', label: 'ยืม/คืน' },
          { id: 'auth', icon: '🔑', label: 'เข้าสู่ระบบ' },
        ];

  nav.innerHTML = navItems
    .map((item) => {
      const active = state.route === item.id;
      const cls = active ? (isAdmin ? 'active admin-active' : 'active') : '';
      return `
        <button type="button" class="nav-item ${cls}" data-route="${item.id}">
          <span class="nav-icon">${item.icon}</span>
          <span>${item.label}</span>
        </button>
      `;
    })
    .join('');

  nav.querySelectorAll('[data-route]').forEach((btn) => {
    btn.addEventListener('click', () => navigate(btn.dataset.route));
  });
}

function renderBookCard(book, { showBorrowButton = true } = {}) {
  const isAvailable = book.status === 'available';
  const statusBadge = isAvailable
    ? '<span class="badge badge-available">● หนังสือว่าง สามารถยืมได้</span>'
    : `<span class="badge badge-borrowed">● ถูกยืมแล้ว${
        book.active_due_date ? ` (คืน ${formatThaiDate(book.active_due_date)})` : ''
      }</span>`;

  const actionHtml =
    showBorrowButton && isAvailable && state.user?.role !== 'admin'
      ? `<button type="button" class="btn btn-primary btn-sm" data-borrow-id="${book.book_id}">ยืมเล่มนี้</button>`
      : '';

  return `
    <article class="book-card">
      <div class="book-cover" style="background: ${escapeHtml(book.cover_color || '#2563eb')}">
        <span class="book-cover-icon">📘</span>
        <span>#${book.book_id}</span>
      </div>
      <div class="book-info">
        <div class="book-title">${escapeHtml(book.title)}</div>
        <div class="book-meta">ผู้แต่ง: ${escapeHtml(book.author)}</div>
        <div class="book-meta">ISBN: ${escapeHtml(book.isbn)} • <span class="badge badge-category">${escapeHtml(book.category_name)}</span></div>
        <div class="book-footer">
          ${statusBadge}
          ${actionHtml}
        </div>
      </div>
    </article>
  `;
}

function renderHome(main) {
  const isAdmin = state.user?.role === 'admin';
  const greeting = state.user
    ? `สวัสดีคุณ ${escapeHtml(state.user.full_name)}`
    : 'ยินดีต้อนรับสู่ระบบห้องสมุด';

  const heroSub = isAdmin
    ? 'จัดการข้อมูลสมาชิก เพิ่มรายการหนังสือ และติดตามหนังสือที่ถูกยืมแบบเรียลไทม์'
    : state.user
      ? 'เลือกดูหนังสือที่ว่างอยู่ ทำรายการยืม-คืน และติดตามประวัติได้ทันที'
      : 'ระบบการยืม-คืนหนังสือบนอุปกรณ์เคลื่อนที่ เชื่อมต่อฐานข้อมูล SQLite';

  const quickActions = isAdmin
    ? [
        { route: 'admin-add-book', icon: '➕', cls: 'admin', title: 'เพิ่มรายการหนังสือ', sub: 'บันทึกหนังสือใหม่ลงฐานข้อมูล' },
        { route: 'admin-borrowed', icon: '📋', cls: 'amber', title: 'หนังสือที่ถูกยืม', sub: 'ตรวจสอบผู้ยืมและกำหนดคืน' },
        { route: 'admin-members', icon: '👥', cls: 'admin', title: 'ข้อมูลสมาชิก', sub: 'รายชื่อสมาชิกทั้งหมดในระบบ' },
        { route: 'books', icon: '📚', cls: '', title: 'รายการหนังสือทั้งหมด', sub: 'ดูหนังสือและสถานะล่าสุด' },
      ]
    : state.user
      ? [
          { route: 'borrow', icon: '📖', cls: '', title: 'ยืมหนังสือ', sub: 'เลือกหนังสือว่างเพื่อทำรายการยืม' },
          { route: 'return', icon: '↩️', cls: 'green', title: 'คืนหนังสือ', sub: 'ส่งคืนหนังสือที่กำลังยืมอยู่' },
          { route: 'history', icon: '🕒', cls: 'amber', title: 'ประวัติการยืม-คืน', sub: 'ตรวจสอบรายการย้อนหลังทั้งหมด' },
          { route: 'books', icon: '📚', cls: '', title: 'หนังสือทั้งหมด', sub: 'ค้นหาและตรวจสถานะหนังสือ' },
        ]
      : [
          { route: 'books', icon: '📚', cls: '', title: 'รายการหนังสือทั้งหมด', sub: 'ตรวจสอบสถานะว่าง / ถูกยืม' },
          { route: 'auth', authTab: 'register', icon: '📝', cls: 'green', title: 'สมัครสมาชิก', sub: 'ลงทะเบียนผู้ใช้งานระบบใหม่' },
          { route: 'auth', authTab: 'login', icon: '🔑', cls: '', title: 'เข้าสู่ระบบสมาชิก', sub: 'เข้าใช้งานเพื่อยืม-คืนหนังสือ' },
          { route: 'auth', authTab: 'admin', icon: '🛡️', cls: 'admin', title: 'ผู้ดูแลระบบ (Admin)', sub: 'จัดการสมาชิกและรายการหนังสือ' },
        ];

  const featuredBooks = state.books.slice(0, 3);

  main.innerHTML = `
    <div class="section-stack">
      <section class="hero-card ${isAdmin ? 'admin-hero' : ''}">
        <span class="hero-badge">${isAdmin ? '🛡️ Admin Dashboard' : '📱 Mobile Web App'}</span>
        <h2 class="hero-title">${greeting}</h2>
        <p class="hero-text">${heroSub}</p>
        <div class="stats-grid">
          <div class="stat-box">
            <div class="stat-value">${state.stats.total_books}</div>
            <div class="stat-label">หนังสือทั้งหมด</div>
          </div>
          <div class="stat-box">
            <div class="stat-value">${state.stats.available_books}</div>
            <div class="stat-label">ว่างให้ยืม</div>
          </div>
          <div class="stat-box">
            <div class="stat-value">${state.stats.borrowed_books}</div>
            <div class="stat-label">ถูกยืมแล้ว</div>
          </div>
        </div>
      </section>

      <section>
        <div class="page-title-row" style="margin-bottom: 10px;">
          <h3 class="page-title" style="font-size: 16px;">เมนูหลัก</h3>
        </div>
        <div class="action-grid">
          ${quickActions
            .map(
              (a) => `
            <button type="button" class="action-tile" data-nav="${a.route}" data-authtab="${a.authTab || ''}">
              <div class="tile-icon ${a.cls}">${a.icon}</div>
              <div class="tile-title">${a.title}</div>
              <div class="tile-sub">${a.sub}</div>
            </button>
          `
            )
            .join('')}
        </div>
      </section>

      <section class="section-stack">
        <div class="page-title-row">
          <h3 class="page-title" style="font-size: 16px;">หนังสือล่าสุดในระบบ</h3>
          <button type="button" class="btn btn-outline btn-sm" id="btn-view-all-books">ดูทั้งหมด →</button>
        </div>
        ${featuredBooks.map((b) => renderBookCard(b)).join('')}
      </section>
    </div>
  `;

  main.querySelectorAll('[data-nav]').forEach((btn) => {
    btn.addEventListener('click', () => {
      navigate(btn.dataset.nav, btn.dataset.authtab ? { authTab: btn.dataset.authtab } : {});
    });
  });
  document.getElementById('btn-view-all-books').addEventListener('click', () => navigate('books'));
  bindBorrowButtons(main);
}

function renderBooks(main) {
  main.innerHTML = `
    <div class="section-stack">
      <div>
        <h2 class="page-title">รายการหนังสือทั้งหมด</h2>
        <p class="page-desc">ดึงข้อมูลจากฐานข้อมูล SQLite พร้อมแสดงสถานะแบบเรียลไทม์</p>
      </div>

      <div class="search-box">
        <span class="search-icon">🔍</span>
        <input
          type="search"
          id="book-search-input"
          class="search-input"
          placeholder="ค้นหาชื่อหนังสือ ผู้แต่ง หรือ ISBN..."
          value="${escapeHtml(state.bookFilter.q)}"
        />
      </div>

      <div class="chip-row" id="status-chips">
        <button type="button" class="chip ${state.bookFilter.status === 'all' ? 'active' : ''}" data-status="all">ทั้งหมด (${state.stats.total_books})</button>
        <button type="button" class="chip ${state.bookFilter.status === 'available' ? 'active' : ''}" data-status="available">ว่างสามารถยืมได้ (${state.stats.available_books})</button>
        <button type="button" class="chip ${state.bookFilter.status === 'borrowed' ? 'active' : ''}" data-status="borrowed">ถูกยืมแล้ว (${state.stats.borrowed_books})</button>
      </div>

      <div class="chip-row" id="category-chips">
        <button type="button" class="chip ${state.bookFilter.categoryId === 'all' ? 'active' : ''}" data-cat="all">ทุกหมวดหมู่</button>
        ${state.categories
          .map(
            (c) => `
          <button type="button" class="chip ${String(state.bookFilter.categoryId) === String(c.category_id) ? 'active' : ''}" data-cat="${c.category_id}">
            ${escapeHtml(c.category_name)}
          </button>
        `
          )
          .join('')}
      </div>

      <div class="section-stack" id="books-list">
        ${
          state.books.length
            ? state.books.map((b) => renderBookCard(b)).join('')
            : '<div class="empty-state"><div class="empty-icon">📭</div><p>ไม่พบรายการหนังสือที่ค้นหา</p></div>'
        }
      </div>
    </div>
  `;

  const searchInput = document.getElementById('book-search-input');
  let searchTimer = null;
  searchInput.addEventListener('input', () => {
    state.bookFilter.q = searchInput.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(async () => {
      await refreshBooksAndStats();
      const list = document.getElementById('books-list');
      if (list) {
        list.innerHTML = state.books.length
          ? state.books.map((b) => renderBookCard(b)).join('')
          : '<div class="empty-state"><div class="empty-icon">📭</div><p>ไม่พบรายการหนังสือที่ค้นหา</p></div>';
        bindBorrowButtons(main);
      }
    }, 200);
  });

  main.querySelectorAll('[data-status]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      state.bookFilter.status = btn.dataset.status;
      await refreshBooksAndStats();
      render();
    });
  });

  main.querySelectorAll('[data-cat]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      state.bookFilter.categoryId = btn.dataset.cat;
      await refreshBooksAndStats();
      render();
    });
  });

  bindBorrowButtons(main);
}

function renderAuth(main) {
  const tab = state.authTab;
  main.innerHTML = `
    <div class="section-stack">
      <div>
        <h2 class="page-title">เข้าใช้งานระบบ</h2>
        <p class="page-desc">เลือกเข้าสู่ระบบสมาชิก สมัครสมาชิกใหม่ หรือเข้าสู่ระบบผู้ดูแล</p>
      </div>

      <div class="segmented three">
        <button type="button" class="seg-btn ${tab === 'login' ? 'active' : ''}" data-authtab="login">สมาชิก</button>
        <button type="button" class="seg-btn ${tab === 'register' ? 'active' : ''}" data-authtab="register">สมัครสมาชิก</button>
        <button type="button" class="seg-btn admin-seg ${tab === 'admin' ? 'active' : ''}" data-authtab="admin">ผู้ดูแล (Admin)</button>
      </div>

      ${
        tab === 'register'
          ? `
        <form class="card" id="register-form">
          <h3 style="font-size:16px; margin-bottom:12px;">📝 สมัครสมาชิกใหม่</h3>
          <div class="form-group">
            <label class="form-label" for="reg-fullname">ชื่อ - นามสกุล</label>
            <input class="form-input" id="reg-fullname" required placeholder="เช่น มานะ ตั้งใจเรียน" />
          </div>
          <div class="form-group">
            <label class="form-label" for="reg-username">ชื่อผู้ใช้ (Username)</label>
            <input class="form-input" id="reg-username" required minlength="3" placeholder="อย่างน้อย 3 ตัวอักษร" />
          </div>
          <div class="form-group">
            <label class="form-label" for="reg-email">อีเมล</label>
            <input class="form-input" id="reg-email" type="email" required placeholder="name@example.com" />
          </div>
          <div class="form-group">
            <label class="form-label" for="reg-phone">เบอร์โทรศัพท์</label>
            <input class="form-input" id="reg-phone" required placeholder="08x-xxx-xxxx" />
          </div>
          <div class="form-group">
            <label class="form-label" for="reg-password">รหัสผ่าน</label>
            <input class="form-input" id="reg-password" type="password" required minlength="6" placeholder="อย่างน้อย 6 ตัวอักษร" />
          </div>
          <div class="form-group">
            <label class="form-label" for="reg-confirm">ยืนยันรหัสผ่าน</label>
            <input class="form-input" id="reg-confirm" type="password" required minlength="6" placeholder="กรอกรหัสผ่านอีกครั้ง" />
          </div>
          <button type="submit" class="btn btn-success btn-block">สมัครสมาชิกและเข้าสู่ระบบ</button>
        </form>
      `
          : `
        <form class="card" id="login-form">
          <h3 style="font-size:16px; margin-bottom:12px;">
            ${tab === 'admin' ? '🛡️ เข้าสู่ระบบผู้ดูแลระบบ (Admin)' : '🔑 เข้าสู่ระบบสมาชิก'}
          </h3>
          <div class="form-group">
            <label class="form-label" for="login-username">ชื่อผู้ใช้ หรือ อีเมล</label>
            <input class="form-input" id="login-username" required placeholder="${tab === 'admin' ? 'admin' : 'เช่น somchai'}" />
          </div>
          <div class="form-group">
            <label class="form-label" for="login-password">รหัสผ่าน</label>
            <input class="form-input" id="login-password" type="password" required placeholder="กรอกรหัสผ่าน" />
          </div>
          <button type="submit" class="btn ${tab === 'admin' ? 'btn-admin' : 'btn-primary'} btn-block">
            ${tab === 'admin' ? 'เข้าสู่ระบบผู้ดูแล' : 'เข้าสู่ระบบสมาชิก'}
          </button>

          <div class="demo-box">
            <div class="demo-title">⚡ ทดสอบด้วยบัญชีตัวอย่างในฐานข้อมูล:</div>
            <div class="demo-pills">
              ${
                tab === 'admin'
                  ? `<button type="button" class="demo-pill" data-demo-user="admin" data-demo-pass="admin1234">🛡️ admin / admin1234</button>`
                  : `
                    <button type="button" class="demo-pill" data-demo-user="somchai" data-demo-pass="123456">👤 somchai (สมชาย)</button>
                    <button type="button" class="demo-pill" data-demo-user="suda" data-demo-pass="123456">👤 suda (สุดา)</button>
                    <button type="button" class="demo-pill" data-demo-user="wichai" data-demo-pass="123456">👤 wichai (วิชัย)</button>
                  `
              }
            </div>
          </div>
        </form>
      `
      }
    </div>
  `;

  main.querySelectorAll('[data-authtab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.authTab = btn.dataset.authtab;
      render();
    });
  });

  if (tab === 'register') {
    document.getElementById('register-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const password = document.getElementById('reg-password').value;
      const confirm = document.getElementById('reg-confirm').value;
      if (password !== confirm) {
        showToast('รหัสผ่านและยืนยันรหัสผ่านไม่ตรงกัน', 'error');
        return;
      }
      try {
        const res = await apiFetch('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify({
            full_name: document.getElementById('reg-fullname').value,
            username: document.getElementById('reg-username').value,
            email: document.getElementById('reg-email').value,
            phone: document.getElementById('reg-phone').value,
            password,
          }),
        });
        setSession(res.user, res.token);
        showToast('สมัครสมาชิกสำเร็จ ยินดีต้อนรับ!', 'success');
        navigate('home');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  } else {
    document.getElementById('login-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const res = await apiFetch('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({
            username: document.getElementById('login-username').value,
            password: document.getElementById('login-password').value,
            portal: tab === 'admin' ? 'admin' : 'member',
          }),
        });
        setSession(res.user, res.token);
        showToast(`เข้าสู่ระบบสำเร็จ (${res.user.full_name})`, 'success');
        navigate('home');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    main.querySelectorAll('[data-demo-user]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.getElementById('login-username').value = btn.dataset.demoUser;
        document.getElementById('login-password').value = btn.dataset.demoPass;
      });
    });
  }
}

function renderBorrowScreen(main) {
  if (!state.user) {
    main.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">🔐</div>
        <h3 style="color:var(--text-primary); margin-bottom:6px;">กรุณาเข้าสู่ระบบสมาชิก</h3>
        <p style="margin-bottom:14px;">เข้าสู่ระบบก่อนทำการยืม-คืนหนังสือ</p>
        <button type="button" class="btn btn-primary" id="btn-prompt-login">ไปหน้าเข้าสู่ระบบ</button>
      </div>
    `;
    document.getElementById('btn-prompt-login').addEventListener('click', () => {
      navigate('auth', { authTab: 'login' });
    });
    return;
  }

  const availableBooks = state.books.filter((b) => b.status === 'available');
  const selectedBook =
    availableBooks.find((b) => b.book_id === Number(state.selectedBorrowBookId)) ||
    availableBooks[0] ||
    null;

  if (selectedBook) {
    state.selectedBorrowBookId = selectedBook.book_id;
  }

  main.innerHTML = `
    <div class="section-stack">
      <div>
        <h2 class="page-title">หน้าจอยืมหนังสือ</h2>
        <p class="page-desc">เลือกหนังสือที่ต้องการยืมและกำหนดระยะเวลาการยืม</p>
      </div>

      ${
        availableBooks.length === 0
          ? '<div class="empty-state"><div class="empty-icon">📚</div><p>ขณะนี้ไม่มีหนังสือว่างให้ยืม</p></div>'
          : `
        <form class="card" id="borrow-form">
          <div class="form-group">
            <label class="form-label" for="borrow-book-select">เลือกหนังสือ (เฉพาะเล่มที่ว่าง)</label>
            <select class="form-select" id="borrow-book-select">
              ${availableBooks
                .map(
                  (b) => `
                <option value="${b.book_id}" ${selectedBook && b.book_id === selectedBook.book_id ? 'selected' : ''}>
                  #${b.book_id} - ${escapeHtml(b.title)} (${escapeHtml(b.author)})
                </option>
              `
                )
                .join('')}
            </select>
          </div>

          <div class="form-group">
            <label class="form-label" for="borrow-days-select">ระยะเวลาการยืม</label>
            <select class="form-select" id="borrow-days-select">
              <option value="3" ${state.borrowDays === 3 ? 'selected' : ''}>3 วัน</option>
              <option value="7" ${state.borrowDays === 7 ? 'selected' : ''}>7 วัน (มาตรฐาน)</option>
              <option value="14" ${state.borrowDays === 14 ? 'selected' : ''}>14 วัน</option>
              <option value="30" ${state.borrowDays === 30 ? 'selected' : ''}>30 วัน</option>
            </select>
          </div>

          ${
            selectedBook
              ? `
            <div style="background:#f8fafc; border:1px solid var(--border); border-radius:12px; padding:12px; margin-bottom:14px;">
              <div style="font-size:13px; font-weight:700; margin-bottom:6px;">สรุปรายการยืม</div>
              <div class="divider-row"><span>หนังสือ</span><strong>${escapeHtml(selectedBook.title)}</strong></div>
              <div class="divider-row"><span>ผู้ยืม</span><strong>${escapeHtml(state.user.full_name)}</strong></div>
              <div class="divider-row"><span>วันที่ยืม</span><strong>${formatThaiDate(new Date().toISOString())}</strong></div>
              <div class="divider-row"><span>กำหนดคืน</span><strong id="preview-due-date">${computePreviewDueDate(state.borrowDays)}</strong></div>
            </div>
          `
              : ''
          }

          <button type="submit" class="btn btn-primary btn-block">ยืนยันการยืมหนังสือ</button>
        </form>
      `
      }
    </div>
  `;

  const bookSelect = document.getElementById('borrow-book-select');
  const daysSelect = document.getElementById('borrow-days-select');

  if (bookSelect) {
    bookSelect.addEventListener('change', () => {
      state.selectedBorrowBookId = Number(bookSelect.value);
      render();
    });
  }

  if (daysSelect) {
    daysSelect.addEventListener('change', () => {
      state.borrowDays = Number(daysSelect.value);
      const preview = document.getElementById('preview-due-date');
      if (preview) preview.textContent = computePreviewDueDate(state.borrowDays);
    });
  }

  const form = document.getElementById('borrow-form');
  if (form) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const res = await apiFetch('/api/borrow', {
          method: 'POST',
          body: JSON.stringify({
            bookId: Number(document.getElementById('borrow-book-select').value),
            days: Number(document.getElementById('borrow-days-select').value),
          }),
        });
        showToast(res.message, 'success');
        state.selectedBorrowBookId = null;
        navigate('return');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  }
}

function renderReturnScreen(main) {
  if (!state.user) {
    navigate('auth', { authTab: 'login' });
    return;
  }

  main.innerHTML = `
    <div class="section-stack">
      <div>
        <h2 class="page-title">หน้าจอคืนหนังสือ</h2>
        <p class="page-desc">รายการหนังสือที่คุณกำลังยืมอยู่ในขณะนี้ (${state.myBorrowed.length} เล่ม)</p>
      </div>

      ${
        state.myBorrowed.length === 0
          ? `
        <div class="empty-state">
          <div class="empty-icon">✅</div>
          <p style="margin-bottom:12px;">คุณไม่มีหนังสือที่ค้างส่งคืน</p>
          <button type="button" class="btn btn-primary btn-sm" id="btn-go-borrow">ไปยืมหนังสือ</button>
        </div>
      `
          : state.myBorrowed
              .map(
                (r) => `
        <article class="card">
          <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px;">
            <div>
              <div style="font-size:15px; font-weight:700;">${escapeHtml(r.title)}</div>
              <div class="book-meta">ผู้แต่ง: ${escapeHtml(r.author)} • ISBN: ${escapeHtml(r.isbn)}</div>
            </div>
            ${
              r.is_overdue
                ? '<span class="badge badge-overdue">เกินกำหนดคืน</span>'
                : '<span class="badge badge-borrowed">กำลังยืม</span>'
            }
          </div>
          <div style="margin:10px 0; font-size:12.5px; color:var(--text-secondary);">
            <div>วันที่ยืม: <strong>${formatThaiDate(r.borrow_date)}</strong></div>
            <div>กำหนดคืน: <strong>${formatThaiDate(r.due_date)}</strong></div>
          </div>
          <button type="button" class="btn btn-success btn-block" data-return-record="${r.record_id}">
            ↩️ ยืนยันการคืนหนังสือเล่มนี้
          </button>
        </article>
      `
              )
              .join('')
      }
    </div>
  `;

  const goBorrow = document.getElementById('btn-go-borrow');
  if (goBorrow) goBorrow.addEventListener('click', () => navigate('borrow'));

  main.querySelectorAll('[data-return-record]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        const res = await apiFetch('/api/return', {
          method: 'POST',
          body: JSON.stringify({ recordId: Number(btn.dataset.returnRecord) }),
        });
        showToast(res.message, 'success');
        navigate('return');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}

function renderHistoryScreen(main) {
  if (!state.user) {
    navigate('auth', { authTab: 'login' });
    return;
  }

  main.innerHTML = `
    <div class="section-stack">
      <div>
        <h2 class="page-title">ประวัติการยืม-คืนหนังสือ</h2>
        <p class="page-desc">บันทึกการทำรายการทั้งหมดของ ${escapeHtml(state.user.full_name)}</p>
      </div>

      <div class="chip-row">
        <button type="button" class="chip ${state.historyFilter === 'all' ? 'active' : ''}" data-hist="all">ทั้งหมด</button>
        <button type="button" class="chip ${state.historyFilter === 'borrowed' ? 'active' : ''}" data-hist="borrowed">กำลังยืม</button>
        <button type="button" class="chip ${state.historyFilter === 'returned' ? 'active' : ''}" data-hist="returned">คืนแล้ว</button>
      </div>

      ${
        state.myHistory.length === 0
          ? '<div class="empty-state"><div class="empty-icon">🕒</div><p>ยังไม่มีประวัติการยืม-คืนหนังสือ</p></div>'
          : state.myHistory
              .map(
                (r) => `
        <article class="card">
          <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px;">
            <div>
              <div style="font-size:14.5px; font-weight:700;">${escapeHtml(r.title)}</div>
              <div class="book-meta">${escapeHtml(r.category_name)} • รหัสรายการ #${r.record_id}</div>
            </div>
            ${
              r.status === 'returned'
                ? '<span class="badge badge-returned">คืนแล้ว</span>'
                : '<span class="badge badge-borrowed">กำลังยืม</span>'
            }
          </div>
          <div style="margin-top:8px; font-size:12px; color:var(--text-secondary);">
            <div class="divider-row"><span>วันที่ยืม</span><span>${formatThaiDate(r.borrow_date)}</span></div>
            <div class="divider-row"><span>กำหนดคืน</span><span>${formatThaiDate(r.due_date)}</span></div>
            <div class="divider-row"><span>วันที่คืนจริง</span><span>${r.return_date ? formatThaiDate(r.return_date) : 'ยังไม่คืน'}</span></div>
          </div>
        </article>
      `
              )
              .join('')
      }
    </div>
  `;

  main.querySelectorAll('[data-hist]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.historyFilter = btn.dataset.hist;
      navigate('history');
    });
  });
}

function renderAdminMembers(main) {
  main.innerHTML = `
    <div class="section-stack">
      <div>
        <h2 class="page-title">ข้อมูลสมาชิกในระบบ</h2>
        <p class="page-desc">รายชื่อผู้ใช้งานทั้งหมด (${state.adminMembers.length} คน)</p>
      </div>

      <div class="search-box">
        <span class="search-icon">🔍</span>
        <input
          type="search"
          id="member-search-input"
          class="search-input"
          placeholder="ค้นหาชื่อสมาชิก ชื่อผู้ใช้ หรืออีเมล..."
          value="${escapeHtml(state.adminMemberSearch)}"
        />
      </div>

      <div class="section-stack" id="admin-members-list">
        ${
          state.adminMembers.length === 0
            ? '<div class="empty-state"><div class="empty-icon">👥</div><p>ไม่พบข้อมูลสมาชิก</p></div>'
            : state.adminMembers
                .map(
                  (m) => `
          <article class="card">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
              <div>
                <div style="font-size:15px; font-weight:700;">👤 ${escapeHtml(m.full_name)}</div>
                <div class="book-meta">รหัสสมาชิก #${m.user_id} • @${escapeHtml(m.username)}</div>
              </div>
              <span class="badge ${m.active_borrows > 0 ? 'badge-borrowed' : 'badge-available'}">
                กำลังยืม ${m.active_borrows} เล่ม
              </span>
            </div>
            <div style="margin-top:8px; font-size:12.5px; color:var(--text-secondary);">
              <div class="divider-row"><span>อีเมล</span><span>${escapeHtml(m.email)}</span></div>
              <div class="divider-row"><span>เบอร์โทร</span><span>${escapeHtml(m.phone)}</span></div>
              <div class="divider-row"><span>วันที่สมัคร</span><span>${formatThaiDate(m.created_at)}</span></div>
              <div class="divider-row"><span>ยอดยืมสะสม</span><span>${m.total_borrows} ครั้ง</span></div>
            </div>
          </article>
        `
                )
                .join('')
        }
      </div>
    </div>
  `;

  const input = document.getElementById('member-search-input');
  let timer = null;
  input.addEventListener('input', () => {
    state.adminMemberSearch = input.value;
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const res = await apiFetch(
        `/api/admin/members?q=${encodeURIComponent(state.adminMemberSearch)}`
      );
      state.adminMembers = res.members || [];
      render();
    }, 250);
  });
}

function renderAdminAddBook(main) {
  main.innerHTML = `
    <div class="section-stack">
      <div>
        <h2 class="page-title">เพิ่มรายการหนังสือใหม่</h2>
        <p class="page-desc">บันทึกหนังสือใหม่เข้าสู่ตาราง books ในฐานข้อมูล</p>
      </div>

      <form class="card" id="admin-add-book-form">
        <div class="form-group">
          <label class="form-label" for="book-isbn">รหัส ISBN</label>
          <input class="form-input" id="book-isbn" required placeholder="เช่น 978-616-111-007-3" />
        </div>
        <div class="form-group">
          <label class="form-label" for="book-title">ชื่อหนังสือ</label>
          <input class="form-input" id="book-title" required placeholder="ระบุชื่อหนังสือ" />
        </div>
        <div class="form-group">
          <label class="form-label" for="book-author">ชื่อผู้แต่ง</label>
          <input class="form-input" id="book-author" required placeholder="ระบุชื่อผู้แต่ง" />
        </div>
        <div class="form-group">
          <label class="form-label" for="book-category">หมวดหมู่หนังสือ</label>
          <select class="form-select" id="book-category" required>
            ${state.categories
              .map(
                (c) => `<option value="${c.category_id}">${escapeHtml(c.category_name)}</option>`
              )
              .join('')}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">สีปกหนังสือ</label>
          <div class="swatch-row">
            ${COVER_COLORS.map(
              (c) => `
              <button
                type="button"
                class="swatch ${state.addBookColor === c ? 'selected' : ''}"
                style="background:${c}"
                data-color="${c}"
                aria-label="เลือกสี ${c}"
              ></button>
            `
            ).join('')}
          </div>
        </div>
        <button type="submit" class="btn btn-admin btn-block">➕ บันทึกรายการหนังสือ</button>
      </form>
    </div>
  `;

  main.querySelectorAll('[data-color]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.addBookColor = btn.dataset.color;
      main.querySelectorAll('[data-color]').forEach((s) => s.classList.remove('selected'));
      btn.classList.add('selected');
    });
  });

  document.getElementById('admin-add-book-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const res = await apiFetch('/api/admin/books', {
        method: 'POST',
        body: JSON.stringify({
          isbn: document.getElementById('book-isbn').value,
          title: document.getElementById('book-title').value,
          author: document.getElementById('book-author').value,
          category_id: Number(document.getElementById('book-category').value),
          cover_color: state.addBookColor,
        }),
      });
      showToast(res.message, 'success');
      navigate('books');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

function renderAdminBorrowed(main) {
  main.innerHTML = `
    <div class="section-stack">
      <div>
        <h2 class="page-title">รายการหนังสือที่ถูกยืม</h2>
        <p class="page-desc">ติดตามหนังสือที่กำลังถูกยืมอยู่ทั้งหมด (${state.adminBorrowed.length} เล่ม)</p>
      </div>

      ${
        state.adminBorrowed.length === 0
          ? '<div class="empty-state"><div class="empty-icon">📗</div><p>ขณะนี้ไม่มีหนังสือที่ถูกยืมอยู่</p></div>'
          : state.adminBorrowed
              .map(
                (item) => `
        <article class="card">
          <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px;">
            <div>
              <div style="font-size:15px; font-weight:700;">${escapeHtml(item.title)}</div>
              <div class="book-meta">ISBN: ${escapeHtml(item.isbn)} • ${escapeHtml(item.category_name)}</div>
            </div>
            ${
              item.is_overdue
                ? '<span class="badge badge-overdue">เกินกำหนด</span>'
                : '<span class="badge badge-borrowed">ถูกยืมอยู่</span>'
            }
          </div>
          <div style="margin:10px 0; font-size:12.5px; color:var(--text-secondary);">
            <div class="divider-row"><span>ผู้ยืม</span><strong>${escapeHtml(item.borrower_name)} (@${escapeHtml(item.username)})</strong></div>
            <div class="divider-row"><span>เบอร์ติดต่อ</span><span>${escapeHtml(item.borrower_phone)}</span></div>
            <div class="divider-row"><span>วันที่ยืม</span><span>${formatThaiDate(item.borrow_date)}</span></div>
            <div class="divider-row"><span>กำหนดคืน</span><strong>${formatThaiDate(item.due_date)}</strong></div>
          </div>
          <button type="button" class="btn btn-outline btn-sm btn-block" data-admin-return="${item.record_id}">
            ✅ บันทึกรับคืนหนังสือ
          </button>
        </article>
      `
              )
              .join('')
      }
    </div>
  `;

  main.querySelectorAll('[data-admin-return]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        const res = await apiFetch('/api/return', {
          method: 'POST',
          body: JSON.stringify({ recordId: Number(btn.dataset.adminReturn) }),
        });
        showToast(res.message, 'success');
        navigate('admin-borrowed');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}

function bindBorrowButtons(container) {
  container.querySelectorAll('[data-borrow-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const bookId = Number(btn.dataset.borrowId);
      if (!state.user) {
        showToast('กรุณาเข้าสู่ระบบสมาชิกก่อนทำการยืมหนังสือ', 'info');
        navigate('auth', { authTab: 'login', bookId });
        return;
      }
      navigate('borrow', { bookId });
    });
  });
}

async function openDbModal() {
  const modal = document.getElementById('db-modal');
  const body = document.getElementById('db-modal-body');
  modal.classList.remove('hidden');

  let counts = { users: '-', categories: '-', books: '-', borrow_records: '-' };
  try {
    const res = await apiFetch('/api/schema-info');
    counts = res.counts || counts;
  } catch {
    // Keep placeholder counts
  }

  body.innerHTML = `
    <div style="background:#eff6ff; border:1px solid #bfdbfe; border-radius:12px; padding:12px; font-size:12.5px;">
      <strong>ความสัมพันธ์ของฐานข้อมูล (ER-Diagram Summary)</strong>
      <ul style="margin:6px 0 0 18px; display:flex; flex-direction:column; gap:3px;">
        <li><code>categories (1)</code> ──▶ <code>(N) books</code> ผ่าน <code>category_id</code></li>
        <li><code>users (1)</code> ──▶ <code>(N) borrow_records</code> ผ่าน <code>user_id</code></li>
        <li><code>books (1)</code> ──▶ <code>(N) borrow_records</code> ผ่าน <code>book_id</code></li>
      </ul>
    </div>

    <div class="er-table-card">
      <div class="er-table-head"><span>1. ตาราง users (ผู้ใช้งานระบบ)</span><span>${counts.users} แถว</span></div>
      <div class="er-col-list">
        <div class="er-col-row"><span><span class="key-tag key-pk">PK</span>user_id</span><span>INTEGER AUTOINCREMENT</span></div>
        <div class="er-col-row"><span>username, password_hash</span><span>TEXT (UNIQUE)</span></div>
        <div class="er-col-row"><span>full_name, email, phone</span><span>TEXT NOT NULL</span></div>
        <div class="er-col-row"><span>role</span><span>'member' | 'admin'</span></div>
      </div>
    </div>

    <div class="er-table-card">
      <div class="er-table-head"><span>2. ตาราง categories (หมวดหมู่หนังสือ)</span><span>${counts.categories} แถว</span></div>
      <div class="er-col-list">
        <div class="er-col-row"><span><span class="key-tag key-pk">PK</span>category_id</span><span>INTEGER AUTOINCREMENT</span></div>
        <div class="er-col-row"><span>category_name, description</span><span>TEXT</span></div>
      </div>
    </div>

    <div class="er-table-card">
      <div class="er-table-head"><span>3. ตาราง books (ข้อมูลหนังสือ)</span><span>${counts.books} แถว</span></div>
      <div class="er-col-list">
        <div class="er-col-row"><span><span class="key-tag key-pk">PK</span>book_id</span><span>INTEGER AUTOINCREMENT</span></div>
        <div class="er-col-row"><span><span class="key-tag key-fk">FK</span>category_id</span><span>→ categories.category_id</span></div>
        <div class="er-col-row"><span>isbn, title, author</span><span>TEXT NOT NULL</span></div>
        <div class="er-col-row"><span>status</span><span>'available' | 'borrowed'</span></div>
      </div>
    </div>

    <div class="er-table-card">
      <div class="er-table-head"><span>4. ตาราง borrow_records (ประวัติการยืม-คืน)</span><span>${counts.borrow_records} แถว</span></div>
      <div class="er-col-list">
        <div class="er-col-row"><span><span class="key-tag key-pk">PK</span>record_id</span><span>INTEGER AUTOINCREMENT</span></div>
        <div class="er-col-row"><span><span class="key-tag key-fk">FK</span>user_id</span><span>→ users.user_id</span></div>
        <div class="er-col-row"><span><span class="key-tag key-fk">FK</span>book_id</span><span>→ books.book_id</span></div>
        <div class="er-col-row"><span>borrow_date, due_date, return_date</span><span>TEXT</span></div>
        <div class="er-col-row"><span>status</span><span>'borrowed' | 'returned'</span></div>
      </div>
    </div>
  `;
}

function render() {
  renderHeaderAndNav();
  const main = document.getElementById('app-main');
  main.scrollTop = 0;

  switch (state.route) {
    case 'home':
      renderHome(main);
      break;
    case 'books':
      renderBooks(main);
      break;
    case 'auth':
      renderAuth(main);
      break;
    case 'borrow':
      renderBorrowScreen(main);
      break;
    case 'return':
      renderReturnScreen(main);
      break;
    case 'history':
      renderHistoryScreen(main);
      break;
    case 'admin-members':
      renderAdminMembers(main);
      break;
    case 'admin-add-book':
      renderAdminAddBook(main);
      break;
    case 'admin-borrowed':
      renderAdminBorrowed(main);
      break;
    default:
      renderHome(main);
  }
}

document.getElementById('brand-home').addEventListener('click', () => navigate('home'));
document.getElementById('btn-open-db').addEventListener('click', openDbModal);
document.getElementById('btn-close-db').addEventListener('click', () => {
  document.getElementById('db-modal').classList.add('hidden');
});
document.getElementById('db-modal').addEventListener('click', (e) => {
  if (e.target.id === 'db-modal') {
    document.getElementById('db-modal').classList.add('hidden');
  }
});

(async function bootstrap() {
  try {
    await loadInitialData();
    render();
  } catch (err) {
    showToast(err.message, 'error');
  }
})();
