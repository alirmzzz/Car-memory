const DB_NAME = 'car-memory-db';
const DB_VERSION = 1;
const STORE = 'cards';
let deferredPrompt = null;
let reviewQueue = [];
let reviewIndex = 0;

const screens = [...document.querySelectorAll('.screen')];
const navButtons = [...document.querySelectorAll('[data-nav]')];
const installBtn = document.getElementById('installBtn');
const quickAddForm = document.getElementById('quickAddForm');
const fullAddForm = document.getElementById('fullAddForm');
const cardsList = document.getElementById('cardsList');
const recentCards = document.getElementById('recentCards');
const searchInput = document.getElementById('searchInput');
const sortSelect = document.getElementById('sortSelect');
const reviewCard = document.getElementById('reviewCard');
const revealBtn = document.getElementById('revealBtn');
const answerActions = document.getElementById('answerActions');
const reviewCounter = document.getElementById('reviewCounter');
const detailDialog = document.getElementById('detailDialog');
const detailBody = document.getElementById('detailBody');
const detailTitle = document.getElementById('detailTitle');

function openDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onerror = () => reject(request.error);
    request.onupgradeneeded = () => {
      const db = request.result;
      const store = db.createObjectStore(STORE, { keyPath: 'id' });
      store.createIndex('updatedAt', 'updatedAt');
      store.createIndex('dueAt', 'review.dueAt');
    };
    request.onsuccess = () => resolve(request.result);
  });
}

async function withStore(mode, action) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const store = tx.objectStore(STORE);
    const result = action(store);
    tx.oncomplete = () => resolve(result?.result ?? result);
    tx.onerror = () => reject(tx.error);
  });
}

const dbApi = {
  getAll: async () => withStore('readonly', store => store.getAll()),
  put: async (card) => withStore('readwrite', store => store.put(card)),
  delete: async (id) => withStore('readwrite', store => store.delete(id)),
  clear: async () => withStore('readwrite', store => store.clear()),
};

const aliases = {
  'بي ام و': 'ب‌ام‌و',
  'بی ام و': 'ب‌ام‌و',
  'bmw': 'ب‌ام‌و',
  'iran khodro': 'ایران‌خودرو',
  'ikco': 'ایران‌خودرو',
};

function normalizeText(input = '') {
  const raw = String(input)
    .trim()
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
    .replace(/\s+/g, ' ')
    .toLowerCase();
  return aliases[raw] || raw;
}

function splitTags(value = '') {
  return value
    .split(/[,،]/)
    .map(v => v.trim())
    .filter(Boolean);
}

function uid() {
  return crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random());
}

function parsePriceRange(value = '') {
  const cleaned = normalizeText(value).replace(/[^\d.-]/g, '');
  if (!cleaned) return { priceMin: null, priceMax: null };
  const parts = cleaned.split('-').map(Number).filter(n => !Number.isNaN(n));
  if (!parts.length) return { priceMin: null, priceMax: null };
  return { priceMin: parts[0], priceMax: parts[1] ?? parts[0] };
}

function formatPrice(card) {
  if (!card.priceMin && !card.priceMax) return 'نامشخص';
  if (card.priceMin && card.priceMax && card.priceMin !== card.priceMax) return `${card.priceMin} تا ${card.priceMax}`;
  return `${card.priceMin || card.priceMax}`;
}

function formatGearbox(value) {
  return ({ manual: 'دستی', auto: 'اتومات', cvt: 'CVT', dct: 'DCT' })[value] || 'نامشخص';
}

function nowIso() {
  return new Date().toISOString();
}

function addDays(dateIso, days) {
  const d = new Date(dateIso || Date.now());
  d.setDate(d.getDate() + days);
  return d.toISOString();
}

function createCard(data) {
  const now = nowIso();
  const base = {
    id: uid(),
    brand: data.brand.trim(),
    model: data.model.trim(),
    year: Number(data.year),
    trim: data.trim?.trim() || '',
    gearbox: data.gearbox || '',
    engine: data.engine?.trim() || '',
    priceMin: data.priceMin ? Number(data.priceMin) : null,
    priceMax: data.priceMax ? Number(data.priceMax) : null,
    options: splitTags(data.options),
    weaknesses: splitTags(data.weaknesses),
    technicalNotes: data.technicalNotes?.trim() || '',
    comparisonNotes: data.comparisonNotes?.trim() || '',
    dealNotes: data.dealNotes?.trim() || '',
    tags: splitTags(data.tags),
    source: data.source?.trim() || '',
    createdAt: now,
    updatedAt: now,
    review: {
      masteryScore: 0,
      easeFactor: 2.5,
      intervalDays: 0,
      repetition: 0,
      dueAt: now,
      lastReviewedAt: '',
      lapses: 0,
    },
  };
  return base;
}

function quickCardFromForm(fd) {
  const { priceMin, priceMax } = parsePriceRange(fd.get('price'));
  return createCard({
    brand: fd.get('brand'),
    model: fd.get('model'),
    year: fd.get('year'),
    trim: fd.get('trim'),
    priceMin,
    priceMax,
    options: fd.get('options'),
    dealNotes: fd.get('dealNotes'),
  });
}

function updateReview(card, score) {
  const map = {
    again: { interval: 1, mastery: -15, ease: -0.2, repetition: 0, lapse: 1 },
    hard: { interval: 2, mastery: 5, ease: -0.05, repetition: 1, lapse: 0 },
    good: { interval: 4, mastery: 12, ease: 0.02, repetition: 1, lapse: 0 },
    easy: { interval: 7, mastery: 20, ease: 0.08, repetition: 1, lapse: 0 },
  };
  const rule = map[score];
  const masteryScore = Math.max(0, Math.min(100, (card.review.masteryScore || 0) + rule.mastery));
  const intervalDays = score === 'again'
    ? 1
    : Math.round(Math.max(rule.interval, (card.review.intervalDays || 1) * (card.review.easeFactor || 2.3) * (score === 'easy' ? 1.3 : 1)));
  return {
    ...card,
    updatedAt: nowIso(),
    review: {
      ...card.review,
      masteryScore,
      easeFactor: Math.max(1.3, (card.review.easeFactor || 2.5) + rule.ease),
      repetition: score === 'again' ? 0 : (card.review.repetition || 0) + rule.repetition,
      intervalDays,
      dueAt: addDays(nowIso(), intervalDays),
      lastReviewedAt: nowIso(),
      lapses: (card.review.lapses || 0) + rule.lapse,
    },
  };
}

function cardSearchHaystack(card) {
  return normalizeText([
    card.brand, card.model, card.trim, card.engine,
    formatPrice(card),
    ...(card.options || []), ...(card.weaknesses || []), ...(card.tags || []),
    card.technicalNotes, card.comparisonNotes, card.dealNotes,
  ].join(' '));
}

function fuzzyMatch(card, q) {
  if (!q) return true;
  const hay = cardSearchHaystack(card);
  const query = normalizeText(q);
  if (hay.includes(query)) return true;
  return query.split(' ').every(token => hay.includes(token));
}

function sortCards(cards, sortBy) {
  const cloned = [...cards];
  if (sortBy === 'year') return cloned.sort((a,b) => b.year - a.year);
  if (sortBy === 'mastery') return cloned.sort((a,b) => (a.review.masteryScore||0) - (b.review.masteryScore||0));
  if (sortBy === 'due') return cloned.sort((a,b) => new Date(a.review.dueAt) - new Date(b.review.dueAt));
  return cloned.sort((a,b) => new Date(b.updatedAt) - new Date(a.updatedAt));
}

async function getCards() {
  const cards = await dbApi.getAll();
  return Array.isArray(cards) ? cards : [];
}

function cardTemplate(card) {
  return `
    <article class="card-item">
      <div class="card-head">
        <div>
          <div class="card-title">${escapeHtml(card.brand)} ${escapeHtml(card.model)}</div>
          <div class="card-sub">${card.year}${card.trim ? ' | ' + escapeHtml(card.trim) : ''}</div>
        </div>
        <div class="chip">${card.review.masteryScore || 0}%</div>
      </div>
      <div class="chips">
        <span class="chip">قیمت: ${escapeHtml(formatPrice(card))}</span>
        ${(card.options || []).slice(0,3).map(item => `<span class="chip">${escapeHtml(item)}</span>`).join('')}
      </div>
      <div class="card-actions">
        <button class="secondary-btn" onclick="showDetail('${card.id}')">جزئیات</button>
        <button class="icon-btn" onclick="duplicateCard('${card.id}')">کپی</button>
        <button class="icon-btn" onclick="removeCard('${card.id}')">حذف</button>
      </div>
    </article>
  `;
}

function escapeHtml(value='') {
  return String(value)
    .replace(/&/g,'&amp;')
    .replace(/</g,'&lt;')
    .replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;')
    .replace(/'/g,'&#039;');
}

async function renderDashboard() {
  const cards = await getCards();
  const now = new Date();
  const due = cards.filter(c => new Date(c.review.dueAt) <= now);
  const overdue = cards.filter(c => new Date(c.review.dueAt) < now);
  const newCards = cards.filter(c => !c.review.lastReviewedAt).length;
  const avg = cards.length ? Math.round(cards.reduce((s,c) => s + (c.review.masteryScore || 0), 0) / cards.length) : 0;

  document.getElementById('todaySummary').textContent = due.length
    ? `${due.length} کارت آماده مرور است.`
    : 'برای امروز کارت سررسید ندارید.';
  document.getElementById('statTotal').textContent = cards.length;
  document.getElementById('statOverdue').textContent = overdue.length;
  document.getElementById('statNew').textContent = newCards;
  document.getElementById('statMastery').textContent = `${avg}%`;
  recentCards.innerHTML = sortCards(cards, 'updated').slice(0, 5).map(cardTemplate).join('') || '<div class="muted">هنوز کارتی ثبت نشده.</div>';
}

async function renderCards() {
  const cards = await getCards();
  const filtered = sortCards(cards.filter(c => fuzzyMatch(c, searchInput.value)), sortSelect.value);
  cardsList.innerHTML = filtered.map(cardTemplate).join('') || '<div class="muted">نتیجه‌ای پیدا نشد.</div>';
}

async function showDetail(id) {
  const cards = await getCards();
  const card = cards.find(c => c.id === id);
  if (!card) return;
  detailTitle.textContent = `${card.brand} ${card.model}`;
  detailBody.innerHTML = `
    <div class="detail-grid">
      <div class="detail-block">
        <div class="kv"><span>سال</span><div>${card.year || '-'}</div></div>
        <div class="kv"><span>تیپ</span><div>${escapeHtml(card.trim || '-')}</div></div>
        <div class="kv"><span>قیمت</span><div>${escapeHtml(formatPrice(card))}</div></div>
        <div class="kv"><span>گیربکس</span><div>${escapeHtml(formatGearbox(card.gearbox))}</div></div>
        <div class="kv"><span>موتور</span><div>${escapeHtml(card.engine || '-')}</div></div>
      </div>
      <div class="detail-block"><strong>آپشن‌ها</strong><div>${(card.options || []).length ? (card.options || []).map(x => `<span class="chip">${escapeHtml(x)}</span>`).join(' ') : '-'}</div></div>
      <div class="detail-block"><strong>ضعف‌ها</strong><div>${(card.weaknesses || []).length ? (card.weaknesses || []).map(x => `<span class="chip">${escapeHtml(x)}</span>`).join(' ') : '-'}</div></div>
      <div class="detail-block"><strong>نکات فنی</strong><div>${escapeHtml(card.technicalNotes || '-')}</div></div>
      <div class="detail-block"><strong>تفاوت نسخه‌ها</strong><div>${escapeHtml(card.comparisonNotes || '-')}</div></div>
      <div class="detail-block"><strong>نکته معامله‌ای</strong><div>${escapeHtml(card.dealNotes || '-')}</div></div>
      <div class="detail-block"><strong>برچسب‌ها</strong><div>${(card.tags || []).length ? (card.tags || []).map(x => `<span class="chip">${escapeHtml(x)}</span>`).join(' ') : '-'}</div></div>
      <div class="detail-block"><strong>مرور</strong><div>تسلط: ${card.review.masteryScore || 0}%<br>مرور بعدی: ${new Date(card.review.dueAt).toLocaleString('fa-IR')}</div></div>
    </div>`;
  detailDialog.showModal();
}
window.showDetail = showDetail;

async function duplicateCard(id) {
  const cards = await getCards();
  const card = cards.find(c => c.id === id);
  if (!card) return;
  const copy = structuredClone(card);
  copy.id = uid();
  copy.createdAt = nowIso();
  copy.updatedAt = nowIso();
  await dbApi.put(copy);
  await refreshAll();
}
window.duplicateCard = duplicateCard;

async function removeCard(id) {
  if (!confirm('این کارت حذف شود؟')) return;
  await dbApi.delete(id);
  await refreshAll();
}
window.removeCard = removeCard;

async function setupReview() {
  const cards = await getCards();
  reviewQueue = sortCards(cards.filter(c => new Date(c.review.dueAt) <= new Date()), 'mastery');
  reviewIndex = 0;
  renderCurrentReview();
}

function reviewPrompt(card) {
  const prompts = [
    `مشخصات کلیدی ${card.brand} ${card.model} ${card.year} را بگو.`,
    `بازه قیمت و تیپ ${card.brand} ${card.model} چیست؟`,
    `۳ آپشن مهم ${card.brand} ${card.model} را یادآوری کن.`,
    `نکته معامله‌ای اصلی برای ${card.brand} ${card.model} چیست؟`
  ];
  return prompts[Math.floor(Math.random() * prompts.length)];
}

function renderCurrentReview() {
  if (!reviewQueue.length) {
    reviewCard.className = 'review-card empty';
    reviewCard.textContent = 'برای امروز کارت سررسید ندارید.';
    reviewCounter.textContent = '0 / 0';
    answerActions.classList.add('hidden');
    return;
  }
  const card = reviewQueue[reviewIndex];
  if (!card) {
    reviewCard.className = 'review-card empty';
    reviewCard.textContent = 'مرور امروز تمام شد.';
    reviewCounter.textContent = `${reviewQueue.length} / ${reviewQueue.length}`;
    answerActions.classList.add('hidden');
    return;
  }
  reviewCard.className = 'review-card';
  reviewCard.innerHTML = `
    <div class="muted">کارت ${reviewIndex + 1} از ${reviewQueue.length}</div>
    <div class="review-prompt">${escapeHtml(reviewPrompt(card))}</div>
    <div class="review-answer" id="reviewAnswer">
      <div class="detail-block"><strong>پاسخ</strong><div>
        ${escapeHtml(card.brand)} ${escapeHtml(card.model)} ${card.year}${card.trim ? ' | ' + escapeHtml(card.trim) : ''}<br>
        قیمت: ${escapeHtml(formatPrice(card))}<br>
        گیربکس: ${escapeHtml(formatGearbox(card.gearbox))}<br>
        آپشن‌ها: ${escapeHtml((card.options || []).join('، ') || '—')}<br>
        نکته معامله: ${escapeHtml(card.dealNotes || '—')}
      </div></div>
    </div>
  `;
  reviewCounter.textContent = `${reviewIndex + 1} / ${reviewQueue.length}`;
  answerActions.classList.add('hidden');
}

revealBtn.addEventListener('click', () => {
  const answer = document.getElementById('reviewAnswer');
  if (answer) {
    answer.classList.add('visible');
    answerActions.classList.remove('hidden');
  }
});

answerActions.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-score]');
  if (!btn) return;
  const current = reviewQueue[reviewIndex];
  if (!current) return;
  const updated = updateReview(current, btn.dataset.score);
  await dbApi.put(updated);
  reviewQueue[reviewIndex] = updated;
  reviewIndex += 1;
  renderCurrentReview();
  await refreshStats();
  await renderDashboard();
});

async function refreshStats() {
  const cards = await getCards();
  const now = new Date();
  const due = cards.filter(c => new Date(c.review.dueAt) <= now);
  const future = cards.length - due.length;
  const strong = cards.filter(c => (c.review.masteryScore || 0) >= 70).length;
  const weak = cards.filter(c => (c.review.masteryScore || 0) < 30).length;
  document.getElementById('statsDue').textContent = due.length;
  document.getElementById('statsFuture').textContent = future;
  document.getElementById('statsStrong').textContent = strong;
  document.getElementById('statsWeak').textContent = weak;
}

async function refreshAll() {
  await renderDashboard();
  await renderCards();
  await refreshStats();
  await setupReview();
}

function setActiveScreen(name) {
  screens.forEach(screen => screen.classList.toggle('active', screen.id === `screen-${name}`));
  document.querySelectorAll('.nav-btn').forEach(btn => btn.classList.toggle('active', btn.dataset.nav === name));
  if (name === 'cards') renderCards();
  if (name === 'review') setupReview();
}

navButtons.forEach(btn => {
  btn.addEventListener('click', () => setActiveScreen(btn.dataset.nav));
});

quickAddForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(quickAddForm);
  const card = quickCardFromForm(fd);
  await dbApi.put(card);
  quickAddForm.reset();
  await refreshAll();
  setActiveScreen('dashboard');
});

fullAddForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(fullAddForm);
  const card = createCard(Object.fromEntries(fd.entries()));
  await dbApi.put(card);
  fullAddForm.reset();
  await refreshAll();
  setActiveScreen('cards');
});

searchInput.addEventListener('input', renderCards);
sortSelect.addEventListener('change', renderCards);

document.getElementById('closeDialog').addEventListener('click', () => detailDialog.close());

document.getElementById('exportBtn').addEventListener('click', async () => {
  const cards = await getCards();
  const blob = new Blob([JSON.stringify({ exportedAt: nowIso(), cards }, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `car-memory-export-${Date.now()}.json`;
  a.click();
  URL.revokeObjectURL(url);
});

document.getElementById('importInput').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const text = await file.text();
  const data = JSON.parse(text);
  if (!Array.isArray(data.cards)) return alert('فرمت فایل معتبر نیست.');
  for (const card of data.cards) await dbApi.put(card);
  await refreshAll();
  alert('ورود داده انجام شد.');
  e.target.value = '';
});

document.getElementById('clearBtn').addEventListener('click', async () => {
  if (!confirm('همه داده‌ها حذف شود؟')) return;
  await dbApi.clear();
  await refreshAll();
});

document.getElementById('seedBtn').addEventListener('click', async () => {
  const seed = [
    createCard({ brand: 'BMW', model: '528i', year: 2014, trim: 'وارداتی', priceMin: 7900, priceMax: 8400, gearbox: 'auto', engine: '2.0T', options: 'Soft Close, مموری صندلی, iDrive', weaknesses: 'سرویس گیربکس, حساسیت توربو', dealNotes: 'تفاوت فول و نیمه‌فول سریع چک شود', tags: 'لوکس,سدان' }),
    createCard({ brand: 'ایران‌خودرو', model: 'تارا', year: 1403, trim: 'V4', priceMin: 1100, priceMax: 1250, gearbox: 'auto', engine: 'TU5P', options: 'کروز کنترل, سانروف, 6 ایربگ', weaknesses: 'افت بازار برخی نسخه‌ها', dealNotes: 'سال و آپشن دقیق را با کارت خودرو تطبیق بده', tags: 'داخلی,اتومات' }),
    createCard({ brand: 'مرسدس بنز', model: 'E200', year: 2015, trim: 'AMG', priceMin: 11000, priceMax: 12500, gearbox: 'auto', engine: '2.0T', options: 'پانوراما, رادار, گرمکن', weaknesses: 'هزینه نگه‌داری بالا', dealNotes: 'کارکرد و سوابق سرویس تعیین‌کننده‌اند', tags: 'بنز,لوکس' }),
  ];
  for (const item of seed) await dbApi.put(item);
  await refreshAll();
});

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredPrompt = e;
  installBtn.classList.remove('hidden');
});

installBtn.addEventListener('click', async () => {
  if (!deferredPrompt) return;
  deferredPrompt.prompt();
  await deferredPrompt.userChoice;
  deferredPrompt = null;
  installBtn.classList.add('hidden');
});

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js');
}

refreshAll();
