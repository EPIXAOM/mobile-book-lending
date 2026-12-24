const STORAGE_TOKEN_KEY = 'smart_library_token';
const STORAGE_VIEW_MODE_KEY = 'smart_library_view_mode';

// GitHub Pages ให้บริการได้เฉพาะไฟล์ static จึงใช้ API จำลองในเบราว์เซอร์แทน server.js
// (ทดลองบนเครื่องได้ด้วย ?demo=1)
const demoApi =
  location.hostname.endsWith('.github.io') || new URLSearchParams(location.search).has('demo')
    ? DemoApi.createDemoApi(localStorage)
    : null;

const state = {
  route: 'home',
  authTab: 'login', // 'login' | 'register' | 'admin'
  viewMode: localStorage.getItem(STORAGE_VIEW_MODE_KEY) || 'auto', // 'auto' | 'pc' | 'mobile'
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
  if (demoApi) {
    return demoApi.handle(url, {
      method: options.method,
      token: state.token,
      body: options.body ? JSON.parse(options.body) : undefined,
    });
  }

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
  if (route !== 'books') state.bookFilter = { q: '', categoryId: 'all', status: 'all' };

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

const NAV_SVGS = {
  home: `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/></svg>`,
  books: `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect width="7" height="18" x="3" y="3" rx="1"/><rect width="7" height="18" x="10" y="3" rx="1"/><path d="m17 3 4 17-3 1-4-17z"/></svg>`,
  borrow: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>`,
  add: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14"/><path d="M5 12h14"/></svg>`,
  return: `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5v0a5.5 5.5 0 0 1-5.5 5.5H11"/></svg>`,
  history: `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>`,
  members: `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`,
  borrowed: `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect width="8" height="4" x="8" y="2" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="M12 11h4"/><path d="M12 16h4"/><path d="M8 11h.01"/><path d="M8 16h.01"/></svg>`,
  register: `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><line x1="19" x2="19" y1="8" y2="14"/><line x1="22" x2="16" y1="11" y2="11"/></svg>`,
  auth: `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><polyline points="10 17 15 12 10 7"/><line x1="15" x2="3" y1="12" y2="12"/></svg>`,
  search: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>`,
  monitor: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="20" height="14" x="2" y="3" rx="2"/><line x1="8" x2="16" y1="21" y2="21"/><line x1="12" x2="12" y1="17" y2="21"/></svg>`,
  phone: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="14" height="20" x="5" y="2" rx="2"/><path d="M12 18h.01"/></svg>`,
};

function isPcMode() {
  if (window.innerWidth < 900) return false;
  return state.viewMode !== 'mobile';
}

const COVER_MAX_WIDTH = 480;
const COVER_MAX_HEIGHT = 720;

// รูปปกที่อัปโหลด หรือปกตัวอักษรบนพื้นสีเมื่อยังไม่มีรูป
function renderCover(book) {
  if (book.cover_image) {
    return `<span class="cover"><img src="${escapeHtml(book.cover_image)}" alt="" /></span>`;
  }
  return `
    <span class="cover" aria-hidden="true">
      <span class="cover-plain" style="--cover: ${escapeHtml(book.cover_color || '#1d4ed8')}">
        <span class="cover-title">${escapeHtml(book.title)}</span>
        <span class="cover-author">${escapeHtml(book.author)}</span>
      </span>
    </span>
  `;
}

// ย่อรูปในเบราว์เซอร์ก่อนบันทึก ให้แต่ละปกมีขนาดเพียงหลักสิบ KB
async function readCoverFile(file) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new Error('รองรับเฉพาะไฟล์ JPG, PNG หรือ WebP');
  }
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('เปิดไฟล์รูปนี้ไม่ได้ กรุณาเลือกรูปอื่น');
  });
  const scale = Math.min(1, COVER_MAX_WIDTH / bitmap.width, COVER_MAX_HEIGHT / bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL('image/jpeg', 0.82);
}

// ต่อช่องเลือกไฟล์และการลากรูปมาวาง เข้ากับ onCover(dataUrl)
function bindCoverInput(input, dropZone, onCover, onError) {
  const accept = async (file) => {
    if (!file) return;
    try {
      onCover(await readCoverFile(file));
    } catch (err) {
      onError(err.message);
    }
  };
  input.addEventListener('change', async () => {
    await accept(input.files[0]);
    input.value = '';
  });
  dropZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropZone.classList.add('dragging');
  });
  dropZone.addEventListener('dragleave', () => dropZone.classList.remove('dragging'));
  dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropZone.classList.remove('dragging');
    accept(e.dataTransfer.files[0]);
  });
}

function renderHeaderAndNav() {
  const shell = document.getElementById('app-shell');
  const header = document.querySelector('.app-header');
  const subtitle = document.getElementById('header-subtitle');
  const authChip = document.getElementById('header-auth-chip');
  const toggleBtn = document.getElementById('btn-toggle-view');
  const sidebar = document.getElementById('pc-sidebar');
  const nav = document.getElementById('bottom-nav');

  const pcMode = isPcMode();
  shell.classList.toggle('pc-mode', pcMode);

  if (toggleBtn) {
    toggleBtn.innerHTML = pcMode
      ? `${NAV_SVGS.phone}<span>โหมดมือถือ</span>`
      : `${NAV_SVGS.monitor}<span>โหมด PC</span>`;
    toggleBtn.setAttribute(
      'title',
      pcMode ? 'สลับดูมุมมองมือถือ' : 'ขยายเป็นมุมมอง PC เต็มจอ'
    );
  }

  const isAdmin = state.user?.role === 'admin';
  header.classList.toggle('admin-mode', isAdmin);

  if (isAdmin) {
    subtitle.textContent = 'ผู้ดูแลระบบ (Admin)';
  } else if (state.user) {
    subtitle.textContent = `สมาชิก · ${state.user.full_name}`;
  } else {
    subtitle.textContent = 'ระบบยืม-คืนหนังสือ';
  }

  if (state.user) {
    authChip.innerHTML = `
      <button type="button" class="auth-chip" id="btn-logout" title="ออกจากระบบ">
        <span>${escapeHtml(state.user.username)}</span>
        <span>· ออก</span>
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
        <span>เข้าสู่ระบบ</span>
      </button>
    `;
    document.getElementById('btn-go-login').addEventListener('click', () => {
      navigate('auth', { authTab: 'login' });
    });
  }

  const slots = isAdmin
    ? [
        { id: 'home', icon: NAV_SVGS.home, label: 'หน้าหลัก' },
        { id: 'books', icon: NAV_SVGS.books, label: 'หนังสือ' },
        { id: 'admin-add-book', icon: NAV_SVGS.add, label: 'เพิ่มหนังสือ', fab: true },
        { id: 'admin-borrowed', icon: NAV_SVGS.borrowed, label: 'ถูกยืม' },
        { id: 'admin-members', icon: NAV_SVGS.members, label: 'สมาชิก' },
      ]
    : state.user
      ? [
          { id: 'home', icon: NAV_SVGS.home, label: 'หน้าหลัก' },
          { id: 'books', icon: NAV_SVGS.books, label: 'หนังสือ' },
          { id: 'borrow', icon: NAV_SVGS.borrow, label: 'ยืมหนังสือ', fab: true },
          { id: 'return', icon: NAV_SVGS.return, label: 'คืนหนังสือ' },
          { id: 'history', icon: NAV_SVGS.history, label: 'ประวัติ' },
        ]
      : [
          { id: 'home', icon: NAV_SVGS.home, label: 'หน้าหลัก' },
          { id: 'books', icon: NAV_SVGS.books, label: 'หนังสือ' },
          { id: 'borrow', icon: NAV_SVGS.borrow, label: 'ยืม/คืน', fab: true },
          { id: 'auth', authTab: 'register', icon: NAV_SVGS.register, label: 'สมัคร' },
          { id: 'auth', authTab: 'login', icon: NAV_SVGS.auth, label: 'เข้าสู่ระบบ' },
        ];

  nav.innerHTML = slots
    .map((item) => {
      const isActive = item.authTab
        ? state.route === 'auth' && state.authTab === item.authTab
        : state.route === item.id;

      if (item.fab) {
        return `
          <div class="nav-center-slot">
            <button
              type="button"
              class="nav-center-fab ${isActive ? 'active-fab' : ''}"
              data-route="${item.id}"
              title="${item.label}"
              aria-label="${item.label}"
            >
              ${item.icon}
            </button>
          </div>
        `;
      }

      const cls = isActive ? (isAdmin ? 'active admin-active' : 'active') : '';
      return `
        <button
          type="button"
          class="nav-item ${cls}"
          data-route="${item.id}"
          ${item.authTab ? `data-authtab="${item.authTab}"` : ''}
        >
          <span class="nav-icon">${item.icon}</span>
          <span>${item.label}</span>
        </button>
      `;
    })
    .join('');

  nav.querySelectorAll('[data-route]').forEach((btn) => {
    btn.addEventListener('click', () => {
      navigate(btn.dataset.route, btn.dataset.authtab ? { authTab: btn.dataset.authtab } : {});
    });
  });

  if (sidebar) {
    const primaryAction = isAdmin
      ? { id: 'admin-add-book', icon: NAV_SVGS.add, label: 'เพิ่มหนังสือใหม่' }
      : { id: 'borrow', icon: NAV_SVGS.borrow, label: 'ทำรายการยืมหนังสือ' };

    const sideItems = isAdmin
      ? [
          { id: 'home', icon: NAV_SVGS.home, label: 'หน้าหลัก' },
          { id: 'books', icon: NAV_SVGS.books, label: 'คลังหนังสือ' },
          { id: 'admin-borrowed', icon: NAV_SVGS.borrowed, label: 'หนังสือที่ถูกยืม' },
          { id: 'admin-members', icon: NAV_SVGS.members, label: 'ข้อมูลสมาชิก' },
        ]
      : state.user
        ? [
            { id: 'home', icon: NAV_SVGS.home, label: 'หน้าหลัก' },
            { id: 'books', icon: NAV_SVGS.books, label: 'คลังหนังสือ' },
            { id: 'return', icon: NAV_SVGS.return, label: 'คืนหนังสือ' },
            { id: 'history', icon: NAV_SVGS.history, label: 'ประวัติการยืม-คืน' },
          ]
        : [
            { id: 'home', icon: NAV_SVGS.home, label: 'หน้าหลัก' },
            { id: 'books', icon: NAV_SVGS.books, label: 'คลังหนังสือ' },
            { id: 'auth', authTab: 'login', icon: NAV_SVGS.auth, label: 'เข้าสู่ระบบ' },
            { id: 'auth', authTab: 'register', icon: NAV_SVGS.register, label: 'สมัครสมาชิก' },
          ];

    sidebar.innerHTML = `
      <button type="button" class="sidebar-cta" data-side-route="${primaryAction.id}">
        ${primaryAction.icon}
        <span>${primaryAction.label}</span>
      </button>

      <div class="sidebar-nav">
        ${sideItems
          .map((item) => {
            const isActive = item.authTab
              ? state.route === 'auth' && state.authTab === item.authTab
              : state.route === item.id;
            return `
              <button
                type="button"
                class="sidebar-nav-item ${isActive ? 'active' : ''}"
                data-side-route="${item.id}"
                ${item.authTab ? `data-authtab="${item.authTab}"` : ''}
              >
                <span class="sidebar-nav-icon">${item.icon}</span>
                <span>${item.label}</span>
              </button>
            `;
          })
          .join('')}
      </div>

      <div class="sidebar-footer">
        <div>หนังสือในระบบ ${state.stats.total_books} เล่ม · ว่าง ${state.stats.available_books} เล่ม</div>
        <button type="button" class="link-action" id="sidebar-open-db">
          โครงสร้างฐานข้อมูล
        </button>
      </div>
    `;

    sidebar.querySelectorAll('[data-side-route]').forEach((btn) => {
      btn.addEventListener('click', () => {
        navigate(
          btn.dataset.sideRoute,
          btn.dataset.authtab ? { authTab: btn.dataset.authtab } : {}
        );
      });
    });

    const sideDbBtn = document.getElementById('sidebar-open-db');
    if (sideDbBtn) sideDbBtn.addEventListener('click', openDbModal);
  }
}

function renderStatus(book) {
  if (book.status === 'available') return '<span class="status available">ว่างให้ยืม</span>';
  return `<span class="status borrowed">${
    book.active_due_date ? `คืน ${formatThaiDate(book.active_due_date)}` : 'ถูกยืมแล้ว'
  }</span>`;
}

const canBorrow = (book) => book.status === 'available' && state.user?.role !== 'admin';

function renderBookCard(book) {
  return `
    <article class="book-card">
      <button type="button" class="book-open" data-book-id="${book.book_id}">
        ${renderCover(book)}
        <span class="book-title">${escapeHtml(book.title)}</span>
        <span class="book-meta">${escapeHtml(book.author)}</span>
      </button>
      <div class="book-footer">
        ${renderStatus(book)}
        ${
          canBorrow(book)
            ? `<button type="button" class="btn btn-outline btn-sm" data-borrow-id="${book.book_id}" aria-label="ยืม ${escapeHtml(book.title)}">ยืม</button>`
            : ''
        }
      </div>
    </article>
  `;
}

function renderEmpty(message, actionHtml = '') {
  return `<div class="empty-state"><p>${message}</p>${actionHtml}</div>`;
}

const renderBookGrid = (books) =>
  books.length ? books.map(renderBookCard).join('') : renderEmpty('ไม่พบรายการหนังสือที่ค้นหา');

function bindBookCards(container) {
  bindBorrowButtons(container);
  container.querySelectorAll('[data-book-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const book = state.books.find((b) => b.book_id === Number(btn.dataset.bookId));
      if (book) openBookDialog(book);
    });
  });
}

function openBookDialog(book) {
  const dialog = document.getElementById('book-dialog');
  const isAdmin = state.user?.role === 'admin';
  dialog.innerHTML = `
    <button type="button" class="close-btn" id="book-dialog-close" aria-label="ปิด">✕</button>
    <div class="book-detail">
      <div id="detail-cover">${renderCover(book)}</div>
      <div class="book-detail-info">
        <h2 id="book-dialog-title">${escapeHtml(book.title)}</h2>
        <p class="page-desc">${escapeHtml(book.author)}</p>
        ${renderStatus(book)}
        <dl class="facts">
          <div><dt>หมวดหมู่</dt><dd>${escapeHtml(book.category_name)}</dd></div>
          <div><dt>ISBN</dt><dd>${escapeHtml(book.isbn)}</dd></div>
          <div><dt>รหัสหนังสือ</dt><dd>${book.book_id}</dd></div>
        </dl>
        ${
          canBorrow(book)
            ? `<button type="button" class="btn btn-primary btn-block" data-borrow-id="${book.book_id}">ยืมหนังสือเล่มนี้</button>`
            : ''
        }
        ${
          isAdmin
            ? `
          <div class="button-row">
            <label class="btn btn-primary file-btn">
              ${book.cover_image ? 'เปลี่ยนรูปหน้าปก' : 'ใส่รูปหน้าปก'}
              <input type="file" id="detail-cover-file" accept="image/jpeg,image/png,image/webp" />
            </label>
            ${book.cover_image ? '<button type="button" class="btn btn-quiet" id="detail-cover-remove">ลบรูป</button>' : ''}
          </div>
          <p class="hint">JPG, PNG หรือ WebP แนะนำรูปแนวตั้งสัดส่วน 2:3</p>
          <p class="form-error" id="detail-cover-error" role="alert"></p>
        `
            : ''
        }
      </div>
    </div>
  `;

  document.getElementById('book-dialog-close').addEventListener('click', () => dialog.close());
  dialog.onclick = (e) => {
    if (e.target === dialog) dialog.close();
  };
  dialog.querySelector('[data-borrow-id]')?.addEventListener('click', () => dialog.close());
  bindBorrowButtons(dialog);

  if (isAdmin) {
    const showError = (message) => {
      document.getElementById('detail-cover-error').textContent = message;
    };
    const saveCover = async (coverImage) => {
      try {
        const res = await apiFetch('/api/admin/books/cover', {
          method: 'PUT',
          body: JSON.stringify({ bookId: book.book_id, cover_image: coverImage }),
        });
        dialog.close();
        showToast(res.message, 'success');
        await refreshBooksAndStats();
        render({ keepScroll: true });
      } catch (err) {
        showError(err.message);
      }
    };
    bindCoverInput(
      document.getElementById('detail-cover-file'),
      document.getElementById('detail-cover'),
      saveCover,
      showError
    );
    document
      .getElementById('detail-cover-remove')
      ?.addEventListener('click', () => saveCover(null));
  }

  if (!dialog.open) dialog.showModal();
}

function renderHome(main) {
  const isAdmin = state.user?.role === 'admin';
  const greeting = state.user
    ? `สวัสดี ${escapeHtml(state.user.full_name)}`
    : 'ค้นหาหนังสือเล่มถัดไปของคุณ';
  const heroSub = isAdmin
    ? 'จัดการคลังหนังสือ หน้าปก สมาชิก และรายการที่ถูกยืม'
    : 'ตรวจสถานะ ยืม คืน และดูประวัติได้ในที่เดียว';

  const stats = [
    ['all', state.stats.total_books, 'เล่มทั้งหมด'],
    ['available', state.stats.available_books, 'ว่างให้ยืม'],
    ['borrowed', state.stats.borrowed_books, 'ถูกยืมอยู่'],
  ];

  main.innerHTML = `
    <section class="hero">
      <div class="hero-copy">
        <h2>${greeting}</h2>
        <p>${heroSub}</p>
        <form class="search-box" id="home-search-form" role="search">
          <span class="search-icon">${NAV_SVGS.search}</span>
          <input type="search" id="home-search-input" class="search-input"
            placeholder="ชื่อหนังสือ ผู้แต่ง หรือ ISBN" aria-label="ค้นหาหนังสือ" />
          <button type="submit" class="btn btn-primary btn-sm">ค้นหา</button>
        </form>
        <div class="hero-stats">
          ${stats
            .map(
              ([status, value, label]) => `
            <button type="button" data-home-status="${status}"><strong>${value}</strong><span>${label}</span></button>
          `
            )
            .join('')}
        </div>
      </div>
      <div class="hero-covers" aria-hidden="true">${state.books.slice(0, 3).map(renderCover).join('')}</div>
    </section>

    <section>
      <div class="section-header-row">
        <h3>หนังสือมาใหม่</h3>
        <button type="button" class="link-action" id="btn-view-all-books">ดูทั้งหมด</button>
      </div>
      <div class="book-grid">${renderBookGrid(state.books.slice(0, 6))}</div>
    </section>

    <section>
      <div class="section-header-row"><h3>หมวดหมู่</h3></div>
      <div class="category-grid">
        ${state.categories
          .map((cat) => {
            const books = state.books.filter((b) => b.category_id === cat.category_id);
            const available = books.filter((b) => b.status === 'available').length;
            return `
              <button type="button" class="category-card" data-collection-cat="${cat.category_id}">
                <span>
                  <strong>${escapeHtml(cat.category_name)}</strong>
                  <span class="book-meta">${books.length} เล่ม ว่าง ${available}</span>
                </span>
                <span class="category-covers" aria-hidden="true">${books.slice(0, 2).map(renderCover).join('')}</span>
              </button>
            `;
          })
          .join('')}
      </div>
    </section>
  `;

  document.getElementById('home-search-form').addEventListener('submit', (e) => {
    e.preventDefault();
    state.bookFilter.q = document.getElementById('home-search-input').value;
    navigate('books');
  });
  main.querySelectorAll('[data-home-status]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.bookFilter.status = btn.dataset.homeStatus;
      navigate('books');
    });
  });
  main.querySelectorAll('[data-collection-cat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.bookFilter.categoryId = btn.dataset.collectionCat;
      navigate('books');
    });
  });
  document.getElementById('btn-view-all-books').addEventListener('click', () => navigate('books'));
  bindBookCards(main);
}

function renderBooks(main) {
  const { status, categoryId, q } = state.bookFilter;
  const statuses = [
    ['all', 'ทั้งหมด', state.stats.total_books],
    ['available', 'ว่างให้ยืม', state.stats.available_books],
    ['borrowed', 'ถูกยืมแล้ว', state.stats.borrowed_books],
  ];
  const isAdmin = state.user?.role === 'admin';

  main.innerHTML = `
    <div class="page-head">
      <div>
        <h2 class="page-title">คลังหนังสือ</h2>
        <p class="page-desc">${isAdmin ? 'กดที่หนังสือเพื่อดูรายละเอียดหรือใส่รูปหน้าปก' : 'กดที่หนังสือเพื่อดูรายละเอียด'}</p>
      </div>
      ${isAdmin ? '<button type="button" class="btn btn-primary" id="btn-add-book">เพิ่มหนังสือ</button>' : ''}
    </div>

    <div class="toolbar">
      <div class="search-box">
        <span class="search-icon">${NAV_SVGS.search}</span>
        <input type="search" id="book-search-input" class="search-input"
          placeholder="ชื่อหนังสือ ผู้แต่ง หรือ ISBN" aria-label="ค้นหาหนังสือ" value="${escapeHtml(q)}" />
      </div>
      <select class="form-select" id="category-filter" aria-label="หมวดหมู่">
        <option value="all">ทุกหมวดหมู่</option>
        ${state.categories
          .map(
            (c) =>
              `<option value="${c.category_id}" ${String(categoryId) === String(c.category_id) ? 'selected' : ''}>${escapeHtml(c.category_name)}</option>`
          )
          .join('')}
      </select>
      <div class="segmented">
        ${statuses
          .map(
            ([value, label, count]) =>
              `<button type="button" class="seg-btn ${status === value ? 'active' : ''}" data-status="${value}">${label} ${count}</button>`
          )
          .join('')}
      </div>
    </div>

    <div class="book-grid" id="books-list">${renderBookGrid(state.books)}</div>
  `;

  const refreshList = async () => {
    try {
      await refreshBooksAndStats();
    } catch (err) {
      showToast(err.message, 'error');
    }
    const list = document.getElementById('books-list');
    if (!list) return;
    list.innerHTML = renderBookGrid(state.books);
    bindBookCards(list);
  };

  const searchInput = document.getElementById('book-search-input');
  let searchTimer = null;
  searchInput.addEventListener('input', () => {
    state.bookFilter.q = searchInput.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(refreshList, 200);
  });
  document.getElementById('category-filter').addEventListener('change', (e) => {
    state.bookFilter.categoryId = e.target.value;
    refreshList();
  });
  main.querySelectorAll('[data-status]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.bookFilter.status = btn.dataset.status;
      main.querySelectorAll('[data-status]').forEach((b) => b.classList.toggle('active', b === btn));
      refreshList();
    });
  });
  document
    .getElementById('btn-add-book')
    ?.addEventListener('click', () => navigate('admin-add-book'));
  bindBookCards(main);
}

function renderAuth(main) {
  const tab = state.authTab;
  main.innerHTML = `
    <div class="form-narrow">
      <div>
        <h2 class="page-title">เข้าใช้งานระบบ</h2>
        <p class="page-desc">เลือกเข้าสู่ระบบสมาชิก สมัครสมาชิกใหม่ หรือเข้าสู่ระบบผู้ดูแล</p>
      </div>

      <div class="segmented">
        <button type="button" class="seg-btn ${tab === 'login' ? 'active' : ''}" data-authtab="login">สมาชิก</button>
        <button type="button" class="seg-btn ${tab === 'register' ? 'active' : ''}" data-authtab="register">สมัครสมาชิก</button>
        <button type="button" class="seg-btn ${tab === 'admin' ? 'active' : ''}" data-authtab="admin">ผู้ดูแล (Admin)</button>
      </div>

      ${
        tab === 'register'
          ? `
        <form class="card" id="register-form">
          <h3 class="card-title">สมัครสมาชิกใหม่</h3>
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
          <button type="submit" class="btn btn-primary btn-block">สมัครสมาชิกและเข้าสู่ระบบ</button>
        </form>
      `
          : `
        <form class="card" id="login-form">
          <h3 class="card-title">
            ${tab === 'admin' ? 'เข้าสู่ระบบผู้ดูแลระบบ (Admin)' : 'เข้าสู่ระบบสมาชิก'}
          </h3>
          <div class="form-group">
            <label class="form-label" for="login-username">ชื่อผู้ใช้ หรือ อีเมล</label>
            <input class="form-input" id="login-username" required placeholder="${tab === 'admin' ? 'admin' : 'เช่น somchai'}" />
          </div>
          <div class="form-group">
            <label class="form-label" for="login-password">รหัสผ่าน</label>
            <input class="form-input" id="login-password" type="password" required placeholder="กรอกรหัสผ่าน" />
          </div>
          <button type="submit" class="btn btn-primary btn-block">
            ${tab === 'admin' ? 'เข้าสู่ระบบผู้ดูแล' : 'เข้าสู่ระบบสมาชิก'}
          </button>

          <div class="demo-box">
            <div class="demo-title">บัญชีตัวอย่างสำหรับทดสอบ</div>
            <div class="demo-pills">
              ${
                tab === 'admin'
                  ? `<button type="button" class="demo-pill" data-demo-user="admin" data-demo-pass="admin1234">admin / admin1234</button>`
                  : `
                    <button type="button" class="demo-pill" data-demo-user="somchai" data-demo-pass="123456">somchai (สมชาย)</button>
                    <button type="button" class="demo-pill" data-demo-user="suda" data-demo-pass="123456">suda (สุดา)</button>
                    <button type="button" class="demo-pill" data-demo-user="wichai" data-demo-pass="123456">wichai (วิชัย)</button>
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
        <h3>กรุณาเข้าสู่ระบบสมาชิก</h3>
        <p>เข้าสู่ระบบก่อนทำการยืม-คืนหนังสือ</p>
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
    <div class="form-narrow">
      <div>
        <h2 class="page-title">ยืมหนังสือ</h2>
        <p class="page-desc">เลือกหนังสือที่ต้องการยืมและกำหนดระยะเวลาการยืม</p>
      </div>

      ${
        availableBooks.length === 0
          ? renderEmpty('ขณะนี้ไม่มีหนังสือว่างให้ยืม')
          : `
        <form class="card" id="borrow-form">
          <div class="form-group">
            <label class="form-label" for="borrow-book-select">เลือกหนังสือ (เฉพาะเล่มที่ว่าง)</label>
            <select class="form-select" id="borrow-book-select">
              ${availableBooks
                .map(
                  (b) => `
                <option value="${b.book_id}" ${selectedBook && b.book_id === selectedBook.book_id ? 'selected' : ''}>
                  ${escapeHtml(b.title)} (${escapeHtml(b.author)})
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
            <div class="borrow-summary">
              ${renderCover(selectedBook)}
              <dl class="facts">
                <div><dt>หนังสือ</dt><dd>${escapeHtml(selectedBook.title)}</dd></div>
                <div><dt>ผู้ยืม</dt><dd>${escapeHtml(state.user.full_name)}</dd></div>
                <div><dt>วันที่ยืม</dt><dd>${formatThaiDate(new Date().toISOString())}</dd></div>
                <div><dt>กำหนดคืน</dt><dd id="preview-due-date">${computePreviewDueDate(state.borrowDays)}</dd></div>
              </dl>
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

// แถวรายการยืม-คืน ใช้ร่วมกันในหน้าคืนหนังสือ ประวัติ และหน้าของผู้ดูแล
function renderRecord(record, { badge, facts, action = '' }) {
  return `
    <article class="record">
      ${renderCover(record)}
      <div class="record-main">
        <h3 class="book-title">${escapeHtml(record.title)}</h3>
        <p class="book-meta">${escapeHtml(record.author)}</p>
        ${badge}
      </div>
      <dl class="record-facts">
        ${facts.map(([label, value]) => `<div><dt>${label}</dt><dd>${escapeHtml(value)}</dd></div>`).join('')}
      </dl>
      ${action}
    </article>
  `;
}

const renderLoanBadge = (record) =>
  record.is_overdue
    ? '<span class="status overdue">เกินกำหนดคืน</span>'
    : '<span class="status borrowed">กำลังยืม</span>';

function bindReturnButtons(main, route) {
  main.querySelectorAll('[data-return-record]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      try {
        const res = await apiFetch('/api/return', {
          method: 'POST',
          body: JSON.stringify({ recordId: Number(btn.dataset.returnRecord) }),
        });
        showToast(res.message, 'success');
        navigate(route);
      } catch (err) {
        btn.disabled = false;
        showToast(err.message, 'error');
      }
    });
  });
}

function renderReturnScreen(main) {
  if (!state.user) {
    navigate('auth', { authTab: 'login' });
    return;
  }

  main.innerHTML = `
    <div>
      <h2 class="page-title">คืนหนังสือ</h2>
      <p class="page-desc">คุณกำลังยืมอยู่ ${state.myBorrowed.length} เล่ม</p>
    </div>
    ${
      state.myBorrowed.length === 0
        ? renderEmpty(
            'คุณไม่มีหนังสือที่ค้างส่งคืน',
            '<button type="button" class="btn btn-primary" id="btn-go-borrow">ไปยืมหนังสือ</button>'
          )
        : `<div class="record-list">${state.myBorrowed
            .map((r) =>
              renderRecord(r, {
                badge: renderLoanBadge(r),
                facts: [
                  ['วันที่ยืม', formatThaiDate(r.borrow_date)],
                  ['กำหนดคืน', formatThaiDate(r.due_date)],
                ],
                action: `<button type="button" class="btn btn-primary" data-return-record="${r.record_id}">คืนเล่มนี้</button>`,
              })
            )
            .join('')}</div>`
    }
  `;

  document.getElementById('btn-go-borrow')?.addEventListener('click', () => navigate('borrow'));
  bindReturnButtons(main, 'return');
}

function renderHistoryScreen(main) {
  if (!state.user) {
    navigate('auth', { authTab: 'login' });
    return;
  }

  const filters = [
    ['all', 'ทั้งหมด'],
    ['borrowed', 'กำลังยืม'],
    ['returned', 'คืนแล้ว'],
  ];

  main.innerHTML = `
    <div class="page-head">
      <div>
        <h2 class="page-title">ประวัติการยืม-คืน</h2>
        <p class="page-desc">รายการทั้งหมดของ ${escapeHtml(state.user.full_name)}</p>
      </div>
      <div class="segmented">
        ${filters
          .map(
            ([value, label]) =>
              `<button type="button" class="seg-btn ${state.historyFilter === value ? 'active' : ''}" data-hist="${value}">${label}</button>`
          )
          .join('')}
      </div>
    </div>
    ${
      state.myHistory.length === 0
        ? renderEmpty('ยังไม่มีประวัติการยืม-คืนหนังสือ')
        : `<div class="record-list">${state.myHistory
            .map((r) =>
              renderRecord(r, {
                badge:
                  r.status === 'returned'
                    ? '<span class="status available">คืนแล้ว</span>'
                    : renderLoanBadge(r),
                facts: [
                  ['วันที่ยืม', formatThaiDate(r.borrow_date)],
                  ['กำหนดคืน', formatThaiDate(r.due_date)],
                  ['วันที่คืน', r.return_date ? formatThaiDate(r.return_date) : 'ยังไม่คืน'],
                ],
              })
            )
            .join('')}</div>`
    }
  `;

  main.querySelectorAll('[data-hist]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.historyFilter = btn.dataset.hist;
      navigate('history');
    });
  });
}

function renderAdminMembers(main) {
  const renderMembers = () =>
    state.adminMembers.length === 0
      ? renderEmpty('ไม่พบข้อมูลสมาชิก')
      : state.adminMembers
          .map(
            (m) => `
        <article class="record">
          <span class="avatar" aria-hidden="true">${escapeHtml(m.username.charAt(0).toUpperCase())}</span>
          <div class="record-main">
            <h3 class="book-title">${escapeHtml(m.full_name)}</h3>
            <p class="book-meta">@${escapeHtml(m.username)}</p>
            <p class="book-meta">${escapeHtml(m.email)}</p>
          </div>
          <dl class="record-facts">
            <div><dt>เบอร์โทร</dt><dd>${escapeHtml(m.phone)}</dd></div>
            <div><dt>วันที่สมัคร</dt><dd>${formatThaiDate(m.created_at)}</dd></div>
            <div><dt>กำลังยืม</dt><dd>${m.active_borrows} เล่ม</dd></div>
            <div><dt>ยืมสะสม</dt><dd>${m.total_borrows} ครั้ง</dd></div>
          </dl>
        </article>
      `
          )
          .join('');

  main.innerHTML = `
    <div>
      <h2 class="page-title">สมาชิก</h2>
      <p class="page-desc">ข้อมูลติดต่อและยอดการยืมของสมาชิกแต่ละคน</p>
    </div>
    <div class="search-box">
      <span class="search-icon">${NAV_SVGS.search}</span>
      <input type="search" id="member-search-input" class="search-input"
        placeholder="ชื่อสมาชิก ชื่อผู้ใช้ หรืออีเมล" aria-label="ค้นหาสมาชิก" value="${escapeHtml(state.adminMemberSearch)}" />
    </div>
    <div class="record-list" id="admin-members-list">${renderMembers()}</div>
  `;

  const input = document.getElementById('member-search-input');
  let timer = null;
  input.addEventListener('input', () => {
    state.adminMemberSearch = input.value;
    clearTimeout(timer);
    timer = setTimeout(async () => {
      try {
        const res = await apiFetch(
          `/api/admin/members?q=${encodeURIComponent(state.adminMemberSearch)}`
        );
        state.adminMembers = res.members || [];
      } catch (err) {
        showToast(err.message, 'error');
      }
      const list = document.getElementById('admin-members-list');
      if (list) list.innerHTML = renderMembers();
    }, 250);
  });
}

function renderAdminAddBook(main) {
  let coverImage = null;

  main.innerHTML = `
    <div>
      <h2 class="page-title">เพิ่มหนังสือใหม่</h2>
      <p class="page-desc">ใส่รูปหน้าปก หรือเลือกสีให้ระบบสร้างปกจากชื่อหนังสือ</p>
    </div>

    <form class="card add-book" id="admin-add-book-form">
      <div class="cover-editor">
        <label class="cover-drop" id="cover-drop">
          <span id="cover-preview"></span>
          <input type="file" id="book-cover-file" accept="image/jpeg,image/png,image/webp" />
          <span class="btn btn-outline btn-block" id="cover-pick-label">เลือกรูปหน้าปก</span>
        </label>
        <button type="button" class="btn btn-quiet btn-block" id="cover-remove" hidden>ลบรูป</button>
        <p class="hint">ลากรูปมาวางได้ รองรับ JPG, PNG, WebP แนะนำสัดส่วน 2:3</p>
        <p class="form-error" id="cover-error" role="alert"></p>
      </div>

      <div>
        <div class="form-group">
          <label class="form-label" for="book-title">ชื่อหนังสือ</label>
          <input class="form-input" id="book-title" required />
        </div>
        <div class="form-group">
          <label class="form-label" for="book-author">ผู้แต่ง</label>
          <input class="form-input" id="book-author" required />
        </div>
        <div class="form-group">
          <label class="form-label" for="book-isbn">ISBN</label>
          <input class="form-input" id="book-isbn" required placeholder="978-616-111-007-3" />
        </div>
        <div class="form-group">
          <label class="form-label" for="book-category">หมวดหมู่</label>
          <select class="form-select" id="book-category" required>
            ${state.categories
              .map((c) => `<option value="${c.category_id}">${escapeHtml(c.category_name)}</option>`)
              .join('')}
          </select>
        </div>
        <div class="form-group" id="color-group">
          <span class="form-label">สีปก (ใช้เมื่อไม่มีรูป)</span>
          <div class="swatch-row">
            ${COVER_COLORS.map(
              (c) => `
              <button type="button" class="swatch ${state.addBookColor === c ? 'selected' : ''}"
                style="background:${c}" data-color="${c}" aria-label="เลือกสี ${c}"></button>
            `
            ).join('')}
          </div>
        </div>
        <button type="submit" class="btn btn-primary btn-block">บันทึกหนังสือ</button>
      </div>
    </form>
  `;

  const titleInput = document.getElementById('book-title');
  const authorInput = document.getElementById('book-author');
  const removeBtn = document.getElementById('cover-remove');
  const errorEl = document.getElementById('cover-error');

  const updatePreview = () => {
    document.getElementById('cover-preview').innerHTML = renderCover({
      title: titleInput.value || 'ชื่อหนังสือ',
      author: authorInput.value || 'ผู้แต่ง',
      cover_color: state.addBookColor,
      cover_image: coverImage,
    });
    removeBtn.hidden = !coverImage;
    document.getElementById('color-group').hidden = Boolean(coverImage);
    document.getElementById('cover-pick-label').textContent = coverImage
      ? 'เปลี่ยนรูปหน้าปก'
      : 'เลือกรูปหน้าปก';
  };
  const setCover = (value) => {
    coverImage = value;
    errorEl.textContent = '';
    updatePreview();
  };

  titleInput.addEventListener('input', updatePreview);
  authorInput.addEventListener('input', updatePreview);
  removeBtn.addEventListener('click', () => setCover(null));
  bindCoverInput(
    document.getElementById('book-cover-file'),
    document.getElementById('cover-drop'),
    setCover,
    (message) => {
      errorEl.textContent = message;
    }
  );
  main.querySelectorAll('[data-color]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.addBookColor = btn.dataset.color;
      main.querySelectorAll('[data-color]').forEach((s) => s.classList.toggle('selected', s === btn));
      updatePreview();
    });
  });
  updatePreview();

  document.getElementById('admin-add-book-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const res = await apiFetch('/api/admin/books', {
        method: 'POST',
        body: JSON.stringify({
          isbn: document.getElementById('book-isbn').value,
          title: titleInput.value,
          author: authorInput.value,
          category_id: Number(document.getElementById('book-category').value),
          cover_color: state.addBookColor,
          cover_image: coverImage,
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
    <div>
      <h2 class="page-title">หนังสือที่ถูกยืม</h2>
      <p class="page-desc">กำลังถูกยืมอยู่ ${state.adminBorrowed.length} เล่ม เรียงตามกำหนดคืน</p>
    </div>
    ${
      state.adminBorrowed.length === 0
        ? renderEmpty('ขณะนี้ไม่มีหนังสือที่ถูกยืมอยู่')
        : `<div class="record-list">${state.adminBorrowed
            .map((r) =>
              renderRecord(r, {
                badge: renderLoanBadge(r),
                facts: [
                  ['ผู้ยืม', r.borrower_name],
                  ['เบอร์ติดต่อ', r.borrower_phone],
                  ['วันที่ยืม', formatThaiDate(r.borrow_date)],
                  ['กำหนดคืน', formatThaiDate(r.due_date)],
                ],
                action: `<button type="button" class="btn btn-outline" data-return-record="${r.record_id}">รับคืน</button>`,
              })
            )
            .join('')}</div>`
    }
  `;
  bindReturnButtons(main, 'admin-borrowed');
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
    <div class="er-summary">
      <strong>ความสัมพันธ์ของฐานข้อมูล (ER-Diagram Summary)</strong>
      <ul>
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
        <div class="er-col-row"><span>cover_color, cover_image</span><span>TEXT</span></div>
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

function render({ keepScroll = false } = {}) {
  renderHeaderAndNav();
  const main = document.getElementById('app-main');
  if (!keepScroll) main.scrollTop = 0;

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
document.getElementById('btn-toggle-view').addEventListener('click', () => {
  state.viewMode = isPcMode() ? 'mobile' : 'pc';
  localStorage.setItem(STORAGE_VIEW_MODE_KEY, state.viewMode);
  renderHeaderAndNav();
});
let resizeTimer = null;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    renderHeaderAndNav();
  }, 120);
});
document.getElementById('btn-close-db').addEventListener('click', () => {
  document.getElementById('db-modal').classList.add('hidden');
});
document.getElementById('db-modal').addEventListener('click', (e) => {
  if (e.target.id === 'db-modal') {
    document.getElementById('db-modal').classList.add('hidden');
  }
});

(async function bootstrap() {
  document.getElementById('demo-notice').hidden = !demoApi;
  try {
    await loadInitialData();
  } catch (err) {
    showToast(err.message, 'error');
  }
  render();
})();
