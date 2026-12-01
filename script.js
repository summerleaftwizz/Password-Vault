'use strict';

/* ============================================================
   Сейф — интерфейс и связь с Python через pywebview
   ============================================================ */

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

const COLORS = [
  '#007AFF', '#34C759', '#FF9500', '#FF3B30', '#AF52DE',
  '#5856D6', '#00C7BE', '#FF2D55', '#8E8E93', '#A2845E'
];

const CATEGORY_ICONS = {
  folder: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>',
  gamepad: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="6" y1="11" x2="10" y2="11"/><line x1="8" y1="9" x2="8" y2="13"/><line x1="15" y1="12" x2="15.01" y2="12"/><line x1="18" y1="10" x2="18.01" y2="10"/><path d="M17.32 5H6.68a4 4 0 0 0-3.978 3.59c-.006.052-.01.101-.017.152C2.604 9.416 2 14.456 2 16a3 3 0 0 0 3 3c1 0 1.5-.5 2-1l1.414-1.414A2 2 0 0 1 9.828 16h4.344a2 2 0 0 1 1.414.586L17 18c.5.5 1 1 2 1a3 3 0 0 0 3-3c0-1.544-.604-6.584-.685-7.258-.007-.05-.011-.1-.017-.151A4 4 0 0 0 17.32 5z"/></svg>',
  briefcase: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="7" width="20" height="14" rx="2" ry="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/></svg>',
  "credit-card": '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="1" y="4" width="22" height="16" rx="2" ry="2"/><line x1="1" y1="10" x2="23" y2="10"/></svg>',
  mail: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>',
  globe: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>',
  user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>',
  lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>',
  star: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>',
  code: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>'
};

function categoryIconSvg(name) {
  const key = String(name || 'folder').toLowerCase();
  return CATEGORY_ICONS[key] || CATEGORY_ICONS.folder;
}

const REVEAL_TIMEOUT = 30000;

const state = {
  categories: [],
  tags: [],
  entries: [],
  currentCategoryId: null,
  tagFilter: null,
  settings: {
    theme: 'system',
    clipboardClearSeconds: 0,
    lockOnMinimize: true,
    pinEnabled: false,
    pinHint: '',
    accentColor: '#007AFF',
    compactMode: false,
    cardRadius: 'rounded',
    fontSize: 'normal',
    version: '2.0',
    dataPath: ''
  },
  status: null,
  unlocked: false,
  dataLoaded: false,
  editingEntryId: null,
  entryTagsSelected: new Set(),
  revealed: new Set(),
  passwordCache: new Map(),
  revealTimers: new Map(),
  categoryEditingId: null,
  categoryColor: COLORS[0],
  categoryIcon: 'folder',
  tagColor: COLORS[0],
  tagResolver: null,
  pinMode: 'pin',
  pinModalMode: null,
  historyEntryId: null,
  historyRevealed: new Map(),
  generatorOptions: loadGeneratorOptions(),
  generatorPassword: '',
  generatorUserInputs: [],
  strengthSeq: 0,
  generatorSeq: 0,
  strengthTimer: null,
  sortable: null,
  categorySortable: null,
  categoryEditMode: false
};

let emptyAction = null;
let toastTimer = null;

/* ============================================================
   Утилиты
   ============================================================ */

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[ch]));
}

function plural(n, one, few, many) {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) return few;
  return many;
}

function entriesLabel(n) {
  return n + ' ' + plural(n, 'запись', 'записи', 'записей');
}

function categoriesLabel(n) {
  return n + ' ' + plural(n, 'категория', 'категории', 'категорий');
}

function firstChar(text) {
  const chars = Array.from(String(text || '').trim());
  return chars.length ? chars[0].toUpperCase() : '?';
}

function safeColor(value) {
  return /^#[0-9a-f]{6}$/i.test(String(value || '')) ? String(value) : '#8E8E93';
}

function colorAlpha(hex, alpha) {
  const match = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
  if (!match) return `rgba(142,142,147,${alpha})`;
  const raw = parseInt(match[1], 16);
  return `rgba(${(raw >> 16) & 255},${(raw >> 8) & 255},${raw & 255},${alpha})`;
}

function formatDate(milliseconds) {
  const date = new Date(Number(milliseconds) || Date.now());
  return date.toLocaleString('ru-RU', {
    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'
  });
}

function basename(path) {
  const parts = String(path || '').split(/[\\/]/);
  return parts[parts.length - 1] || String(path || '');
}

function iconMarkup(text, fallbackColor, mini = false) {
  const info = window.VaultIcons ? window.VaultIcons.match(text) : null;
  if (info) {
    if (mini) {
      return '<span class="mask" style="-webkit-mask-image:url(\'' + info.url + '\');mask-image:url(\'' + info.url + '\')"></span>';
    }
    return '<div class="service-icon"><span class="mask" style="-webkit-mask-image:url(\'' + info.url + '\');mask-image:url(\'' + info.url + '\')"></span></div>';
  }
  const color = safeColor(fallbackColor);
  const letter = esc(firstChar(text));
  if (mini) return '<span class="letter" style="color:' + color + '">' + letter + '</span>';
  return '<span class="service-letter" style="--letter-color:' + color + '">' + letter + '</span>';
}

function tagChip(tag) {
  if (!tag) return '';
  const color = safeColor(tag.color);
  return '<span class="tag-chip" style="--tag-color:' + color + ';--tag-bg:' + colorAlpha(color, 0.10) + '">' +
    '<span class="tag-dot"></span>' + esc(tag.name) + '</span>';
}

function setSwitch(element, checked) {
  if (!element) return;
  element.setAttribute('aria-checked', checked ? 'true' : 'false');
}

function setButtonBusy(button, busy, busyText) {
  if (!button) return;
  if (busy) {
    button.dataset.label = button.textContent;
    button.textContent = busyText || 'Подождите…';
    button.disabled = true;
  } else {
    if (button.dataset.label) button.textContent = button.dataset.label;
    delete button.dataset.label;
    button.disabled = false;
  }
}

function toast(text, type = 'ok') {
  const element = $('#toast');
  $('#toastText').textContent = text;
  element.classList.toggle('error', type === 'error');
  $('#toastIc').innerHTML = '<svg class="ic"><use href="#i-' + (type === 'error' ? 'alert' : 'check') + '"/></svg>';
  element.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => element.classList.remove('show'), 2800);
}

function shake(element) {
  if (!element) return;
  element.classList.remove('shake');
  void element.offsetWidth;
  element.classList.add('shake');
  setTimeout(() => element.classList.remove('shake'), 450);
}

function flashCopy(button, label = 'Готово') {
  if (!button) return;
  const original = button.innerHTML;
  button.classList.add('copied');
  button.innerHTML = '<svg class="ic"><use href="#i-check"/></svg>' +
    (button.classList.contains('btn-copy') ? '<span>' + esc(label) + '</span>' : '<span>' + esc(label) + '</span>');
  setTimeout(() => {
    button.classList.remove('copied');
    button.innerHTML = original;
  }, 1200);
}

/* ============================================================
   Тема
   ============================================================ */

function systemPrefersDark() {
  return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
}

function applyTheme(setting) {
  const clean = ['light', 'dark', 'system'].includes(setting) ? setting : 'system';
  const dark = clean === 'dark' || (clean === 'system' && systemPrefersDark());
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.documentElement.dataset.themeSetting = clean;
  try { localStorage.setItem('vault-theme', clean); } catch (err) {}
  $$('#themeControl button').forEach(button => {
    button.classList.toggle('active', button.dataset.theme === clean);
  });
  applyAppearance(state.settings);
}

async function setTheme(setting) {
  applyTheme(setting);
  state.settings.theme = setting;
  const result = await call('update_settings', { theme: setting });
  if (!result.ok) {
    toast(result.error || 'Не удалось сохранить тему', 'error');
  }
}

const ACCENTS = {
  '#007AFF': { className: 'theme-accent-blue',   hover: '#0066D6', soft: 'rgba(0,122,255,0.10)', darkHover: '#2B8CFF', darkSoft: 'rgba(0,122,255,0.16)' },
  '#34C759': { className: 'theme-accent-green',  hover: '#2DB84F', soft: 'rgba(52,199,89,0.12)',  darkHover: '#4CD964', darkSoft: 'rgba(52,199,89,0.18)' },
  '#FF9500': { className: 'theme-accent-orange', hover: '#E08600', soft: 'rgba(255,149,0,0.12)', darkHover: '#FFAA33', darkSoft: 'rgba(255,149,0,0.18)' },
  '#AF52DE': { className: 'theme-accent-purple', hover: '#9942C7', soft: 'rgba(175,82,222,0.12)',darkHover: '#C46AEF', darkSoft: 'rgba(175,82,222,0.18)' },
  '#FF2D55': { className: 'theme-accent-pink',   hover: '#E02649', soft: 'rgba(255,45,85,0.12)',  darkHover: '#FF5C7A', darkSoft: 'rgba(255,45,85,0.18)' },
  '#FF3B30': { className: 'theme-accent-red',    hover: '#E0342B', soft: 'rgba(255,59,48,0.12)',  darkHover: '#FF6961', darkSoft: 'rgba(255,59,48,0.18)' },
  '#00C7BE': { className: 'theme-accent-teal',   hover: '#00B0A8', soft: 'rgba(0,199,190,0.12)', darkHover: '#2DD4CC', darkSoft: 'rgba(0,199,190,0.18)' },
  '#5856D6': { className: 'theme-accent-indigo', hover: '#4A48C4', soft: 'rgba(88,86,214,0.12)',  darkHover: '#7A78E0', darkSoft: 'rgba(88,86,214,0.18)' }
};

function normalizeAppearance(source) {
  if (!source || typeof source !== 'object') return {};
  const out = {};
  if (source.accentColor || source.accent_color) {
    const c = String(source.accentColor || source.accent_color).toUpperCase();
    if (ACCENTS[c]) out.accentColor = c;
  }
  if ('compactMode' in source || 'compact_mode' in source) out.compactMode = !!(source.compactMode ?? source.compact_mode);
  if ('cardRadius' in source || 'card_radius' in source) {
    const r = source.cardRadius || source.card_radius;
    if (r === 'rounded' || r === 'sharp') out.cardRadius = r;
  }
  if ('fontSize' in source || 'font_size' in source) {
    const s = source.fontSize || source.font_size;
    if (s === 'normal' || s === 'large') out.fontSize = s;
  }
  return out;
}

function applyAppearance(settings = state.settings) {
  const root = document.documentElement;
  const accent = ACCENTS[settings.accentColor] ? settings.accentColor : '#007AFF';
  const meta = ACCENTS[accent];
  const dark = root.dataset.theme === 'dark';

  Object.values(ACCENTS).forEach(item => root.classList.remove(item.className));
  root.classList.add(meta.className);
  root.style.setProperty('--accent-color', accent);
  root.style.setProperty('--accent', accent);
  root.style.setProperty('--accent-hover', dark ? meta.darkHover : meta.hover);
  root.style.setProperty('--accent-soft', dark ? meta.darkSoft : meta.soft);

  root.classList.remove('compact-ui', 'large-font', 'sharp-cards');

  try {
    localStorage.setItem('vault-accent-color', accent);
    localStorage.removeItem('vault-compact-mode');
    localStorage.removeItem('vault-font-size');
    localStorage.removeItem('vault-card-radius');
  } catch (err) {}

  $$('#accentPalette .accent-swatch').forEach(btn => {
    btn.classList.toggle('active', String(btn.dataset.accent).toUpperCase() === accent);
  });
}

async function updateAppearance(values) {
  const prev = { ...state.settings };
  state.settings = { ...state.settings, ...values };
  applyAppearance(state.settings);
  const result = await call('update_settings', values);
  if (!result.ok) {
    state.settings = prev;
    applyAppearance(state.settings);
    toast(result.error || 'Не удалось сохранить настройку', 'error');
    return false;
  }
  state.settings = { ...state.settings, ...normalizeSettings(result) };
  applyAppearance(state.settings);
  return true;
}

/* ============================================================
   API
   ============================================================ */

function apiReady() {
  return !!(window.pywebview && window.pywebview.api && typeof window.pywebview.api.get_status === 'function');
}

function waitForApi(timeout = 6000) {
  return new Promise(resolve => {
    if (apiReady()) {
      resolve(true);
      return;
    }
    let finished = false;
    let timer = null;
    const finish = value => {
      if (finished) return;
      finished = true;
      if (timer) clearInterval(timer);
      window.removeEventListener('pywebviewready', check);
      resolve(value);
    };
    const check = () => {
      if (apiReady()) finish(true);
    };
    timer = setInterval(check, 50);
    window.addEventListener('pywebviewready', check);
    setTimeout(() => finish(apiReady()), timeout);
  });
}

async function call(method, ...args) {
  if (!apiReady()) {
    return { ok: false, error: 'Нет связи с приложением. Запустите Сейф.exe.' };
  }
  const fn = window.pywebview.api[method];
  if (typeof fn !== 'function') {
    return { ok: false, error: 'Метод недоступен: ' + method };
  }
  try {
    const result = await fn(...args);
    if (typeof result === 'boolean') return { ok: result };
    return result || { ok: false, error: 'Пустой ответ приложения' };
  } catch (err) {
    return { ok: false, error: 'Ошибка связи с приложением' };
  }
}

/* ============================================================
   Модальные окна
   ============================================================ */

function openModal(id) {
  const element = $('#' + id);
  if (!element) return;
  element.classList.add('open');
  const target = element.querySelector('input:not([type=hidden]), textarea, select');
  if (target) setTimeout(() => target.focus(), 60);
}

function closeModal(id) {
  const element = $('#' + id);
  if (!element) return;
  element.classList.remove('open');

  if (id === 'entryModal') {
    $('#fPassword').value = '';
    $('#entryError').textContent = '';
    state.editingEntryId = null;
    state.entryTagsSelected.clear();
    resetStrengthUI('');
  }
  if (id === 'tagModal' && state.tagResolver) {
    const resolve = state.tagResolver;
    state.tagResolver = null;
    resolve(null);
  }
  if (id === 'historyModal') {
    state.historyEntryId = null;
    state.historyRevealed.clear();
    $('#historyList').innerHTML = '';
  }
}

function closeAllModals() {
  $$('.backdrop.open').forEach(element => closeModal(element.id));
}

function confirmDialog({ title = 'Удалить?', html = 'Действие нельзя отменить.', okLabel = 'Удалить', danger = true } = {}) {
  return new Promise(resolve => {
    const modal = $('#confirmModal');
    const okButton = $('#confirmOk');
    const cancelButton = $('#confirmCancel');
    const closeButton = $('#confirmX');

    $('#confirmTitle').textContent = title;
    $('#confirmText').innerHTML = html;
    okButton.textContent = okLabel;
    okButton.className = danger ? 'btn-danger' : 'btn-primary';

    let done = false;
    const cleanup = value => {
      if (done) return;
      done = true;
      modal.classList.remove('open');
      okButton.onclick = null;
      cancelButton.onclick = null;
      closeButton.onclick = null;
      modal.removeEventListener('mousedown', onBackdrop);
      document.removeEventListener('keydown', onKey);
      resolve(value);
    };
    const onBackdrop = event => { if (event.target === modal) cleanup(false); };
    const onKey = event => { if (event.key === 'Escape') cleanup(false); };

    okButton.onclick = () => cleanup(true);
    cancelButton.onclick = () => cleanup(false);
    closeButton.onclick = () => cleanup(false);
    modal.addEventListener('mousedown', onBackdrop);
    document.addEventListener('keydown', onKey);
    modal.classList.add('open');
  });
}

/* ============================================================
   Авторизация и блокировка
   ============================================================ */

function showFatal(message) {
  $('#appShell').hidden = true;
  $('#lockScreen').hidden = false;
  $('#setupView').hidden = true;
  $('#unlockView').hidden = true;
  $('#lockTitle').textContent = 'Сейф';
  $('#lockSub').textContent = message;
}

function setUnlockMode(mode) {
  state.pinMode = mode;
  const usePin = mode === 'pin';
  $('#pinForm').hidden = !usePin;
  $('#masterForm').hidden = usePin;
  $('#pinError').textContent = '';
  $('#masterError').textContent = '';
  if (usePin) {
    setTimeout(() => $('#pinInput').focus(), 60);
  } else {
    setTimeout(() => $('#masterPassword').focus(), 60);
  }
}

function showSetup(status) {
  $('#appShell').hidden = true;
  $('#lockScreen').hidden = false;
  $('#setupView').hidden = false;
  $('#unlockView').hidden = true;
  $('#lockTitle').textContent = 'Создайте сейф';
  $('#lockSub').textContent = 'Придумайте мастер-пароль — он защитит все записи';
  $('#legacyNote').hidden = !(status && status.legacyAvailable);
  $('#setupError').textContent = '';
  setTimeout(() => $('#setupPassword').focus(), 80);
}

function showUnlock(status) {
  status = status || {};
  $('#appShell').hidden = true;
  $('#lockScreen').hidden = false;
  $('#setupView').hidden = true;
  $('#unlockView').hidden = false;

  const pinEnabled = !!status.pinEnabled;
  const lockedOut = !!status.pinLockedOut;

  $('#lockTitle').textContent = 'Сейф заблокирован';
  $('#lockSub').textContent = pinEnabled && !lockedOut
    ? 'Введите PIN-код, чтобы продолжить'
    : 'Введите мастер-пароль, чтобы продолжить';

  if (!pinEnabled) state.pinMode = 'master';
  else if (lockedOut) state.pinMode = 'master';
  else if (state.pinMode !== 'master') state.pinMode = 'pin';

  $('#toPinBtn').hidden = !pinEnabled || lockedOut;
  $('#pinHintBtn').hidden = !status.pinHint;
  $('#pinHint').hidden = true;
  $('#pinHint').textContent = status.pinHint ? 'Подсказка: ' + status.pinHint : '';

  if (lockedOut) {
    $('#masterError').textContent = 'PIN заблокирован после 5 неверных попыток. Введите мастер-пароль.';
  }

  setUnlockMode(state.pinMode);
}

async function refreshStatus() {
  const result = await call('get_status');
  if (!result.ok) return null;
  state.status = result;
  state.settings = {
    ...state.settings,
    theme: result.theme,
    clipboardClearSeconds: result.clipboardClearSeconds,
    lockOnMinimize: result.lockOnMinimize,
    pinEnabled: result.pinEnabled,
    pinHint: result.pinHint,
    version: result.version,
    dataPath: result.dataPath,
    ...normalizeAppearance(result)
  };
  applyTheme(result.theme);
  return result;
}

async function showInitial() {
  const status = await refreshStatus();
  if (!status) {
    showFatal('Не удалось получить состояние сейфа. Перезапустите приложение.');
    return;
  }
  if (!status.initialized) showSetup(status);
  else if (status.locked) showUnlock(status);
  else enterApp();
}

function clearSensitiveState() {
  state.revealed.clear();
  state.passwordCache.clear();
  state.revealTimers.forEach(timer => clearTimeout(timer));
  state.revealTimers.clear();
  state.categories = [];
  state.tags = [];
  state.entries = [];
  state.dataLoaded = false;
  state.editingEntryId = null;
  state.entryTagsSelected.clear();
  state.historyEntryId = null;
  state.historyRevealed.clear();
  state.generatorPassword = '';
  state.generatorUserInputs = [];

  $('#categoryList').innerHTML = '';
  $('#entryList').innerHTML = '';
  $('#tagBar').innerHTML = '';
  $('#entrySearch').value = '';
  $('#categorySearch').value = '';
  $('#fPassword').value = '';
  $('#fLogin').value = '';
  $('#fService').value = '';
  $('#fNote').value = '';
  $('#fServiceIcon').innerHTML = '';
  $('#genPreview').textContent = '—';
  $('#historyList').innerHTML = '';
  closeAllModals();
}

async function lockVault() {
  clearSensitiveState();
  state.unlocked = false;
  $('#appShell').hidden = true;
  $('#lockScreen').hidden = false;
  const result = await call('lock');
  if (result.ok) {
    state.status = result;
    applyTheme(result.theme);
    showUnlock(result);
  } else {
    showUnlock(state.status || { pinEnabled: false });
  }
}

async function enterApp() {
  state.unlocked = true;
  $('#lockScreen').hidden = true;
  $('#appShell').hidden = false;

  const [settingsResult, dataResult] = await Promise.all([
    call('get_settings'),
    call('get_data')
  ]);

  if (!dataResult.ok) {
    if (dataResult.locked) {
      state.unlocked = false;
      const status = await refreshStatus();
      showUnlock(status || { pinEnabled: false });
      return;
    }
    toast(dataResult.error || 'Не удалось загрузить данные', 'error');
    return;
  }

  if (settingsResult.ok) {
    state.settings = { ...state.settings, ...settingsResult, ...normalizeAppearance(settingsResult) };
    applyTheme(state.settings.theme);
  }

  state.categories = Array.isArray(dataResult.categories) ? dataResult.categories : [];
  state.tags = Array.isArray(dataResult.tags) ? dataResult.tags : [];
  state.entries = Array.isArray(dataResult.entries) ? dataResult.entries : [];
  state.dataLoaded = true;

  if (!state.currentCategoryId || !state.categories.some(item => item.id === state.currentCategoryId)) {
    state.currentCategoryId = state.categories.length ? state.categories[0].id : null;
  }
  state.tagFilter = null;

  renderAll();
  initSortable();
}

async function refreshData() {
  const result = await call('get_data');
  if (!result.ok) {
    if (result.locked) {
      state.unlocked = false;
      clearSensitiveState();
      $('#appShell').hidden = true;
      $('#lockScreen').hidden = false;
      const status = await refreshStatus();
      showUnlock(status || { pinEnabled: false });
      return false;
    }
    toast(result.error || 'Не удалось загрузить данные', 'error');
    return false;
  }
  state.categories = Array.isArray(result.categories) ? result.categories : [];
  state.tags = Array.isArray(result.tags) ? result.tags : [];
  state.entries = Array.isArray(result.entries) ? result.entries : [];

  if (!state.categories.some(item => item.id === state.currentCategoryId)) {
    state.currentCategoryId = state.categories.length ? state.categories[0].id : null;
  }
  if (state.tagFilter && !state.tags.some(item => item.id === state.tagFilter)) {
    state.tagFilter = null;
  }
  renderAll();
  return true;
}

function initAuthEvents() {
  $('#setupForm').addEventListener('submit', async event => {
    event.preventDefault();
    const password = $('#setupPassword').value;
    const repeat = $('#setupPassword2').value;
    const error = $('#setupError');
    error.textContent = '';

    if (password.length < 8) {
      error.textContent = 'Мастер-пароль должен содержать минимум 8 символов.';
      shake($('#setupPassword'));
      return;
    }
    if (password !== repeat) {
      error.textContent = 'Пароли не совпадают.';
      shake($('#setupPassword2'));
      return;
    }

    const button = $('#setupSubmit');
    setButtonBusy(button, true, 'Создание сейфа…');
    const result = await call('setup', password);
    setButtonBusy(button, false);
    if (!result.ok) {
      error.textContent = result.error || 'Не удалось создать сейф.';
      return;
    }
    $('#setupPassword').value = '';
    $('#setupPassword2').value = '';
    state.status = result;
    applyTheme(result.theme);
    toast('Сейф создан');
    await enterApp();
    if (result.imported && (result.imported.entries || result.imported.categories)) {
      toast('Перенесено: ' + entriesLabel(result.imported.entries) + ' · ' + categoriesLabel(result.imported.categories));
    }
  });

  $('#pinForm').addEventListener('submit', async event => {
    event.preventDefault();
    const pin = $('#pinInput').value;
    if (!/^\d{4,8}$/.test(pin)) {
      $('#pinError').textContent = 'Введите 4–8 цифр.';
      shake($('#pinInput'));
      return;
    }
    const button = $('#pinSubmit');
    setButtonBusy(button, true, 'Проверка…');
    const result = await call('unlock_pin', pin);
    setButtonBusy(button, false);
    if (result.ok) {
      state.status = result;
      applyTheme(result.theme);
      $('#pinInput').value = '';
      $('#pinError').textContent = '';
      await enterApp();
      return;
    }
    $('#pinInput').value = '';
    $('#pinError').textContent = result.lockedOut
      ? 'Слишком много попыток. Введите мастер-пароль.'
      : (result.error || 'Неверный PIN') + (result.attemptsLeft !== undefined ? ' Осталось попыток: ' + result.attemptsLeft : '');
    shake($('#pinInput'));
    if (result.lockedOut) {
      state.pinMode = 'master';
      $('#toPinBtn').hidden = true;
      $('#masterError').textContent = 'PIN заблокирован после 5 неверных попыток. Введите мастер-пароль.';
      setUnlockMode('master');
    }
  });

  $('#masterForm').addEventListener('submit', async event => {
    event.preventDefault();
    const password = $('#masterPassword').value;
    if (!password) {
      $('#masterError').textContent = 'Введите мастер-пароль.';
      shake($('#masterPassword'));
      return;
    }
    const button = $('#masterSubmit');
    setButtonBusy(button, true, 'Проверка…');
    const result = await call('unlock', password);
    setButtonBusy(button, false);
    if (result.ok) {
      state.status = result;
      state.pinMode = result.pinEnabled ? 'pin' : 'master';
      applyTheme(result.theme);
      $('#masterPassword').value = '';
      $('#masterError').textContent = '';
      await enterApp();
      return;
    }
    $('#masterPassword').value = '';
    $('#masterError').textContent = result.error || 'Неверный мастер-пароль.';
    shake($('#masterPassword'));
  });

  $('#toMasterBtn').addEventListener('click', () => setUnlockMode('master'));
  $('#toPinBtn').addEventListener('click', () => {
    if (state.status && state.status.pinLockedOut) return;
    setUnlockMode('pin');
  });

  $('#pinHintBtn').addEventListener('click', () => {
    const hint = $('#pinHint');
    hint.hidden = !hint.hidden;
  });

  $('#pinInput').addEventListener('input', event => {
    event.target.value = event.target.value.replace(/\D/g, '').slice(0, 8);
    $('#pinError').textContent = '';
  });
  $('#masterPassword').addEventListener('input', () => {
    $('#masterError').textContent = '';
  });
  ['pinCurrent', 'pinNew', 'pinNewRepeat'].forEach(id => {
    $('#' + id).addEventListener('input', event => {
      event.target.value = event.target.value.replace(/\D/g, '').slice(0, 8);
      $('#pinSettingsError').textContent = '';
    });
  });
}

/* ============================================================
   Отрисовка
   ============================================================ */

function categoryById(id) {
  return state.categories.find(item => item.id === id) || null;
}

function tagById(id) {
  return state.tags.find(item => item.id === id) || null;
}

function entryById(id) {
  return state.entries.find(item => item.id === id) || null;
}

function categoryEntries(categoryId) {
  return state.entries.filter(entry => entry.categoryId === categoryId);
}

function renderAll() {
  renderCategories();
  renderHeader();
  renderTagBar();
  renderEntries();
  initCategorySortable();
  if (state.categorySortable) state.categorySortable.option('disabled', !state.categoryEditMode || !!$('#categorySearch').value.trim());
  const total = state.entries.length;
  $('#statText').textContent = total + ' ' + plural(total, 'запись', 'записи', 'записей') +
    ' · ' + categoriesLabel(state.categories.length);
}

function renderCategories() {
  const list = $('#categoryList');
  const query = $('#categorySearch').value.trim().toLowerCase();
  const categories = state.categories.filter(item => item.name.toLowerCase().includes(query));
  const reorderMode = !!state.categoryEditMode && !query;

  if (!categories.length) {
    list.innerHTML = '<div class="list-hint">' +
      (state.categories.length ? 'Ничего не найдено' : 'Пока нет категорий') + '</div>';
    syncCategoryEditUi();
    return;
  }

  list.innerHTML = categories.map(category => {
    const color = safeColor(category.color);
    const count = categoryEntries(category.id).length;
    return '<div class="cat-item' + (category.id === state.currentCategoryId ? ' active' : '') + (reorderMode ? ' reorder' : '') + '"' +
      ' data-id="' + esc(category.id) + '" style="--cat-color:' + color + '">' +
      (reorderMode ? '<span class="drag-handle cat-drag-handle" title="Перетащите"><svg class="ic"><use href="#i-grip"/></svg></span>' : '') +
      '<span class="cat-icon">' + categoryIconSvg(category.icon) + '</span>' +
      '<span class="cat-name" title="' + esc(category.name) + '">' + esc(category.name) + '</span>' +
      '<span class="cat-count">' + count + '</span>' +
      '<div class="cat-actions">' +
        '<button class="icon-btn" data-act="edit-category" title="Изменить категорию"><svg class="ic"><use href="#i-edit"/></svg></button>' +
        '<button class="icon-btn danger" data-act="delete-category" title="Удалить категорию"><svg class="ic"><use href="#i-trash"/></svg></button>' +
      '</div>' +
    '</div>';
  }).join('');
  syncCategoryEditUi();
}

function renderHeader() {
  const category = categoryById(state.currentCategoryId);
  const mark = $('#headMark');
  const title = $('#headName');
  const meta = $('#headMeta');

  if (!category) {
    mark.textContent = '?';
    mark.classList.remove('has-color');
    mark.style.removeProperty('--cat-color');
    mark.style.background = '';
    title.textContent = 'Добро пожаловать';
    meta.textContent = state.categories.length
      ? 'Выберите категорию слева'
      : 'Создайте категорию, чтобы начать';
    return;
  }

  const color = safeColor(category.color);
  mark.textContent = firstChar(category.name);
  mark.classList.add('has-color');
  mark.style.setProperty('--cat-color', color);
  mark.style.background = colorAlpha(color, 0.10);
  title.textContent = category.name;
  const count = categoryEntries(category.id).length;
  meta.textContent = entriesLabel(count) + ' · хранится локально';
}

function renderTagBar() {
  const bar = $('#tagBar');
  const category = categoryById(state.currentCategoryId);
  if (!category) {
    bar.innerHTML = '';
    bar.hidden = true;
    return;
  }

  const used = new Set();
  categoryEntries(category.id).forEach(entry => {
    (entry.tags || []).forEach(tagId => used.add(tagId));
  });
  const tags = state.tags.filter(tag => used.has(tag.id));

  if (!tags.length) {
    bar.innerHTML = '';
    bar.hidden = true;
    return;
  }

  bar.hidden = false;
  bar.innerHTML = '<button class="tag-filter' + (state.tagFilter ? '' : ' active') + '" data-tag-id="">Все</button>' +
    tags.map(tag => {
      const color = safeColor(tag.color);
      return '<button class="tag-filter' + (state.tagFilter === tag.id ? ' active' : '') + '"' +
        ' data-tag-id="' + esc(tag.id) + '" style="--tag-color:' + color + '">' +
        '<span class="tag-dot"></span>' + esc(tag.name) + '</button>';
    }).join('');
}

function showEmpty(title, sub, buttonLabel, action) {
  $('#emptyTitle').textContent = title;
  $('#emptySub').textContent = sub;
  const button = $('#emptyBtn');
  button.hidden = !buttonLabel;
  if (buttonLabel) button.textContent = buttonLabel;
  emptyAction = action || null;
  $('#emptyState').hidden = false;
  $('#entryList').hidden = true;
}

function hideEmpty() {
  $('#emptyState').hidden = true;
  $('#entryList').hidden = false;
}

function entrySearchText(entry) {
  const category = categoryById(entry.categoryId);
  const tags = (entry.tags || []).map(tagId => (tagById(tagId) || {}).name || '').join(' ');
  return [entry.login, entry.service, entry.note, category ? category.name : '', tags]
    .join(' ').toLowerCase();
}

function visibleEntries() {
  if (!state.currentCategoryId) return [];
  const query = $('#entrySearch').value.trim().toLowerCase();
  return categoryEntries(state.currentCategoryId).filter(entry => {
    if (state.tagFilter && !(entry.tags || []).includes(state.tagFilter)) return false;
    if (query && !entrySearchText(entry).includes(query)) return false;
    return true;
  });
}

function entryCard(entry) {
  const category = categoryById(entry.categoryId);
  const fallbackColor = category ? category.color : COLORS[0];
  const iconText = entry.service || (category ? category.name : '');
  const hasPassword = !!entry.hasPassword;
  const cached = state.passwordCache.get(entry.id);
  const isRevealed = state.revealed.has(entry.id) && cached !== undefined;
  const passwordText = hasPassword
    ? (isRevealed ? cached : '••••••••••')
    : 'Пароль не указан';
  const passwordClass = 'pass-value ' + (hasPassword ? (isRevealed ? 'revealed' : '') : 'blank');
  const tags = (entry.tags || []).map(tagChip).join('');
  const loginText = entry.login ? esc(entry.login) : 'Без логина';
  const serviceText = entry.service ? '<span class="entry-service" title="' + esc(entry.service) + '">' + esc(entry.service) + '</span>' : '';

  return '<article class="entry" data-id="' + esc(entry.id) + '">' +
    '<button type="button" class="drag-handle" tabindex="-1" aria-label="Перетащить"><svg class="ic"><use href="#i-grip"/></svg></button>' +
    iconMarkup(iconText, fallbackColor) +
    '<div class="entry-content">' +
      '<div class="entry-head">' +
        '<div class="entry-title">' +
          '<span class="entry-login' + (entry.login ? '' : ' empty') + '" title="' + esc(entry.login) + '">' + loginText + '</span>' +
          serviceText +
        '</div>' +
        (entry.login
          ? '<button class="icon-btn" data-act="copy-login" title="Скопировать логин"><svg class="ic"><use href="#i-copy"/></svg></button>'
          : '') +
        '<div class="entry-tools">' +
          '<button class="icon-btn" data-act="edit" title="Редактировать запись"><svg class="ic"><use href="#i-edit"/></svg></button>' +
          (entry.historyCount
            ? '<button class="icon-btn" data-act="history" title="История паролей (' + entry.historyCount + ')"><svg class="ic"><use href="#i-clock"/></svg></button>'
            : '') +
          '<button class="icon-btn danger" data-act="delete" title="Удалить запись"><svg class="ic"><use href="#i-trash"/></svg></button>' +
        '</div>' +
      '</div>' +
      (tags ? '<div class="entry-tags">' + tags + '</div>' : '') +
      '<div class="pass-row">' +
        '<span class="' + passwordClass + '">' + esc(passwordText) + '</span>' +
        (hasPassword
          ? '<button class="icon-btn" data-act="reveal" title="' + (isRevealed ? 'Скрыть пароль' : 'Показать пароль') + '">' +
              '<svg class="ic"><use href="#i-' + (isRevealed ? 'eye-off' : 'eye') + '"/></svg></button>'
          : '') +
        (hasPassword
          ? '<button class="btn-copy" data-act="copy-password"><svg class="ic"><use href="#i-copy"/></svg><span>Копировать</span></button>'
          : '') +
      '</div>' +
      (entry.note ? '<div class="entry-note">' + esc(entry.note) + '</div>' : '') +
    '</div>' +
  '</article>';
}

function renderEntries() {
  renderHeader();
  const category = categoryById(state.currentCategoryId);
  const list = $('#entryList');

  if (!category) {
    list.innerHTML = '';
    showEmpty(
      state.categories.length ? 'Выберите категорию' : 'Пока ни одной категории',
      state.categories.length
        ? 'Слева выберите категорию, чтобы увидеть записи.'
        : 'Создайте категорию — например, Gmail, Telegram или Работа — и добавьте туда пароли.',
      state.categories.length ? '' : 'Создать категорию',
      state.categories.length ? null : () => openCategoryModal()
    );
    if (state.sortable) state.sortable.option('disabled', true);
    return;
  }

  const entries = visibleEntries();
  const query = $('#entrySearch').value.trim();

  if (!entries.length) {
    list.innerHTML = '';
    if (query || state.tagFilter) {
      showEmpty(
        'Ничего не найдено',
        query
          ? 'По запросу «' + query + '» записей нет.'
          : 'В этой категории нет записей с выбранным тегом.',
        'Сбросить фильтр',
        () => {
          $('#entrySearch').value = '';
          state.tagFilter = null;
          renderAll();
        }
      );
    } else {
      showEmpty(
        'Пока пусто',
        'Добавьте логин и пароль для «' + category.name + '».',
        'Добавить запись',
        () => openEntryModal()
      );
    }
    if (state.sortable) state.sortable.option('disabled', true);
    return;
  }

  hideEmpty();
  list.innerHTML = entries.map(entryCard).join('');
  if (state.sortable) state.sortable.option('disabled', !!query);
}

/* ============================================================
   Копирование и раскрытие
   ============================================================ */

async function copyText(text, message) {
  if (!text) {
    toast('Нечего копировать', 'error');
    return false;
  }
  const result = await call('copy_text', String(text));
  if (!result.ok) {
    toast(result.error || 'Не удалось скопировать', 'error');
    return false;
  }
  toast(message || 'Скопировано');
  return true;
}

async function copyEntryPassword(entry, button) {
  const result = await call('copy_password', entry.id);
  if (!result.ok) {
    toast(result.error || 'Не удалось скопировать пароль', 'error');
    return;
  }
  flashCopy(button);
  toast(result.clearAfter
    ? 'Пароль скопирован · очистится через ' + result.clearAfter + ' с'
    : 'Пароль скопирован');
}

function scheduleRevealHide(entryId) {
  const previous = state.revealTimers.get(entryId);
  if (previous) clearTimeout(previous);
  const timer = setTimeout(() => {
    state.revealed.delete(entryId);
    state.passwordCache.delete(entryId);
    state.revealTimers.delete(entryId);
    renderEntries();
  }, REVEAL_TIMEOUT);
  state.revealTimers.set(entryId, timer);
}

async function toggleReveal(entry) {
  if (state.revealed.has(entry.id)) {
    state.revealed.delete(entry.id);
    state.passwordCache.delete(entry.id);
    const timer = state.revealTimers.get(entry.id);
    if (timer) clearTimeout(timer);
    state.revealTimers.delete(entry.id);
    renderEntries();
    return;
  }
  const result = await call('reveal_password', entry.id);
  if (!result.ok) {
    toast(result.error || 'Не удалось показать пароль', 'error');
    return;
  }
  state.passwordCache.set(entry.id, result.password);
  state.revealed.add(entry.id);
  scheduleRevealHide(entry.id);
  renderEntries();
}

/* ============================================================
   Категории
   ============================================================ */

function paintColors(container, selected) {
  const target = typeof container === 'string' ? $(container) : container;
  if (!target) return;
  target.innerHTML = COLORS.map(color => {
    const active = color.toLowerCase() === String(selected).toLowerCase();
    return '<button type="button" class="color-swatch' + (active ? ' active' : '') + '"' +
      ' data-color="' + color + '" style="--swatch:' + color + '" aria-label="' + color + '"></button>';
  }).join('');
}

function paintCategoryIcons(selected) {
  const container = $('#categoryIcons');
  if (!container) return;
  const current = CATEGORY_ICONS[selected] ? selected : 'folder';
  container.innerHTML = Object.keys(CATEGORY_ICONS).map(key =>
    '<button type="button" class="icon-pick' + (key === current ? ' active' : '') + '" data-icon="' + esc(key) + '" title="' + esc(key) + '" aria-label="' + esc(key) + '">' +
      categoryIconSvg(key) +
    '</button>'
  ).join('');
}

function openCategoryModal(category = null) {
  state.categoryEditingId = category ? category.id : null;
  state.categoryColor = category ? safeColor(category.color) : COLORS[state.categories.length % COLORS.length];
  state.categoryIcon = category && category.icon ? String(category.icon).toLowerCase() : 'folder';
  if (!CATEGORY_ICONS[state.categoryIcon]) state.categoryIcon = 'folder';
  $('#categoryModalTitle').textContent = category ? 'Редактировать категорию' : 'Новая категория';
  $('#fCategoryName').value = category ? category.name : '';
  $('#categoryError').textContent = '';
  paintColors('#categoryColors', state.categoryColor);
  paintCategoryIcons(state.categoryIcon);
  openModal('categoryModal');
  setTimeout(() => $('#fCategoryName').focus(), 80);
}

async function saveCategory() {
  const name = $('#fCategoryName').value.trim();
  const error = $('#categoryError');
  error.textContent = '';
  if (!name) {
    error.textContent = 'Введите название категории.';
    shake($('#fCategoryName'));
    return;
  }

  const editingId = state.categoryEditingId;
  const icon = CATEGORY_ICONS[state.categoryIcon] ? state.categoryIcon : 'folder';
  const result = editingId
    ? await call('update_category', editingId, name, state.categoryColor, icon)
    : await call('create_category', name, state.categoryColor, icon);

  if (!result.ok) {
    error.textContent = result.error || 'Не удалось сохранить категорию.';
    return;
  }

  const category = result.item || (result.id ? { id: result.id, name, color: state.categoryColor, icon } : null);
  state.categoryEditingId = null;
  closeModal('categoryModal');
  if (!editingId && category) state.currentCategoryId = category.id;
  await refreshData();
  toast(editingId ? 'Категория обновлена' : 'Категория создана');
}

async function deleteCategory(category) {
  const count = categoryEntries(category.id).length;
  const ok = await confirmDialog({
    title: 'Удалить категорию?',
    html: 'Категория <b>«' + esc(category.name) + '»</b> и ' +
      (count ? entriesLabel(count) : 'все её данные') + ' будут удалены навсегда.',
    okLabel: 'Удалить'
  });
  if (!ok) return;

  const result = await call('delete_category', category.id);
  if (!result.ok) {
    toast(result.error || 'Не удалось удалить категорию', 'error');
    return;
  }
  if (state.currentCategoryId === category.id) {
    const next = state.categories.find(item => item.id !== category.id);
    state.currentCategoryId = next ? next.id : null;
  }
  await refreshData();
  toast('Категория удалена');
}

/* ============================================================
   Теги
   ============================================================ */

function openTagModal() {
  return new Promise(resolve => {
    if (state.tagResolver) {
      state.tagResolver(null);
      state.tagResolver = null;
    }
    state.tagResolver = resolve;
    state.tagColor = COLORS[(state.tags.length + 1) % COLORS.length];
    $('#fTagName').value = '';
    $('#tagError').textContent = '';
    paintColors('#tagColors', state.tagColor);
    openModal('tagModal');
    setTimeout(() => $('#fTagName').focus(), 80);
  });
}

function resolveTag(tag) {
  const resolver = state.tagResolver;
  state.tagResolver = null;
  closeModal('tagModal');
  if (resolver) resolver(tag || null);
}

async function saveTag() {
  const name = $('#fTagName').value.trim();
  const error = $('#tagError');
  error.textContent = '';
  if (!name) {
    error.textContent = 'Введите название тега.';
    shake($('#fTagName'));
    return;
  }
  const result = await call('create_tag', name, state.tagColor);
  if (!result.ok) {
    error.textContent = result.error || 'Не удалось создать тег.';
    return;
  }
  const tag = result.item;
  if (tag) {
    state.tags.push(tag);
    state.tags.sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  }
  resolveTag(tag);
}

function renderEntryTagPicker() {
  const container = $('#entryTags');
  const tags = state.tags.slice().sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  let html = tags.map(tag => {
    const color = safeColor(tag.color);
    const active = state.entryTagsSelected.has(tag.id);
    return '<button type="button" class="tag-option' + (active ? ' active' : '') + '"' +
      ' data-tag-id="' + esc(tag.id) + '" style="--tag-color:' + color + ';--tag-bg:' + colorAlpha(color, 0.10) + '">' +
      '<span class="tag-dot"></span>' + esc(tag.name) + '</button>';
  }).join('');
  html += '<button type="button" class="tag-option" data-new-tag="1"><svg class="ic" style="width:12px;height:12px"><use href="#i-plus"/></svg> Новый тег</button>';
  if (!tags.length) {
    html = '<span class="tag-empty">Тегов пока нет.</span>' + html;
  }
  container.innerHTML = html;
}

async function deleteTag(tag) {
  const ok = await confirmDialog({
    title: 'Удалить тег?',
    html: 'Тег <b>«' + esc(tag.name) + '»</b> будет снят со всех записей.',
    okLabel: 'Удалить'
  });
  if (!ok) return;
  const result = await call('delete_tag', tag.id);
  if (!result.ok) {
    toast(result.error || 'Не удалось удалить тег', 'error');
    return;
  }
  if (state.tagFilter === tag.id) state.tagFilter = null;
  await refreshData();
  renderSettingsUI();
  toast('Тег удалён');
}

function renderTagManage() {
  const container = $('#tagManage');
  if (!state.tags.length) {
    container.innerHTML = '';
    return;
  }
  container.innerHTML = state.tags.map(tag => {
    const color = safeColor(tag.color);
    return '<span class="tag-manage-item" style="--tag-color:' + color + ';--tag-bg:' + colorAlpha(color, 0.10) + '">' +
      '<span class="tag-dot"></span>' + esc(tag.name) +
      '<button type="button" class="icon-btn" data-tag-delete="' + esc(tag.id) + '" title="Удалить тег"><svg class="ic"><use href="#i-x"/></svg></button>' +
    '</span>';
  }).join('');
}

/* ============================================================
   Записи
   ============================================================ */

function fillCategorySelect(selectedId) {
  $('#fCategory').innerHTML = state.categories.map(category =>
    '<option value="' + esc(category.id) + '"' + (category.id === selectedId ? ' selected' : '') + '>' +
    esc(category.name) + '</option>'
  ).join('');
}

function entryUserInputs() {
  const category = categoryById($('#fCategory').value);
  const values = [
    $('#fLogin').value.trim(),
    $('#fService').value.trim(),
    category ? category.name : ''
  ];
  return values.filter(Boolean);
}

function updateServicePreview() {
  const category = categoryById($('#fCategory').value);
  const text = $('#fService').value.trim() || (category ? category.name : '');
  $('#fServiceIcon').innerHTML = iconMarkup(text, category ? category.color : COLORS[0], true);
}

function setPasswordVisibility(visible) {
  const input = $('#fPassword');
  input.type = visible ? 'text' : 'password';
  const button = $('#fReveal');
  button.querySelector('use').setAttribute('href', visible ? '#i-eye-off' : '#i-eye');
  button.title = visible ? 'Скрыть пароль' : 'Показать пароль';
}

function resetStrengthUI(prefix) {
  const base = prefix ? prefix + 'Strength' : 'strength';
  const bars = $('#' + base + 'Bars');
  if (!bars) return;
  bars.className = 'strength-bars';
  const score = $('#' + base + 'Score');
  score.className = 'strength-score';
  score.textContent = 'Оценка 0/4';
  $('#' + base + 'Label').textContent = 'Пароль не задан';
  $('#' + base + 'Time').textContent = '';
  const warning = $('#' + base + 'Warning');
  warning.hidden = true;
  warning.textContent = '';
  $('#' + base + 'Tips').innerHTML = '';
}

function renderStrengthUI(prefix, info) {
  const base = prefix ? prefix + 'Strength' : 'strength';
  const bars = $('#' + base + 'Bars');
  if (!bars) return;

  if (!info || info.empty) {
    resetStrengthUI(prefix);
    return;
  }

  const score = Math.max(0, Math.min(4, Number(info.score) || 0));
  bars.className = 'strength-bars s' + score;
  bars.querySelectorAll('i').forEach((bar, index) => {
    bar.style.background = '';
  });

  const scoreElement = $('#' + base + 'Score');
  scoreElement.className = 'strength-score s' + score;
  scoreElement.textContent = 'Оценка ' + score + '/4';

  $('#' + base + 'Label').textContent = info.label || '—';
  $('#' + base + 'Time').textContent = info.crackTime ? 'Взлом: ' + info.crackTime : '';

  const warning = $('#' + base + 'Warning');
  if (info.warning) {
    warning.hidden = false;
    warning.textContent = info.warning;
  } else {
    warning.hidden = true;
    warning.textContent = '';
  }

  const tips = $('#' + base + 'Tips');
  const suggestions = Array.isArray(info.suggestions) ? info.suggestions.slice(0, 3) : [];
  tips.innerHTML = suggestions.map(item => '<li>' + esc(item) + '</li>').join('');
}

async function evaluateEntryStrength() {
  const password = $('#fPassword').value;
  const sequence = ++state.strengthSeq;
  if (!password) {
    resetStrengthUI('');
    return;
  }
  const result = await call('check_password', password, entryUserInputs());
  if (sequence !== state.strengthSeq || $('#fPassword').value !== password) return;
  if (!result.ok) {
    resetStrengthUI('');
    return;
  }
  renderStrengthUI('', result.strength);
}

function scheduleEntryStrength(delay = 220) {
  clearTimeout(state.strengthTimer);
  state.strengthTimer = setTimeout(evaluateEntryStrength, delay);
}

async function openEntryModal(entry = null) {
  if (!state.categories.length) {
    toast('Сначала создайте категорию', 'error');
    openCategoryModal();
    return;
  }

  state.editingEntryId = entry ? entry.id : null;
  $('#entryError').textContent = '';
  $('#entryModalTitle').textContent = entry ? 'Редактировать запись' : 'Новая запись';
  $('#fPassword').value = '';
  $('#fNote').value = '';
  $('#fLogin').value = '';
  $('#fService').value = '';
  setPasswordVisibility(false);

  let data = entry;
  if (entry) {
    const result = await call('get_entry', entry.id);
    if (!result.ok) {
      toast(result.error || 'Не удалось открыть запись', 'error');
      return;
    }
    data = result.entry;
  }

  const selectedCategory = data ? data.categoryId : state.currentCategoryId;
  fillCategorySelect(selectedCategory);
  const category = categoryById(selectedCategory);
  $('#fLogin').value = data ? data.login : '';
  $('#fService').value = data ? data.service : (category ? category.name : '');
  $('#fNote').value = data ? data.note : '';
  $('#fPassword').value = data ? data.password : '';
  state.entryTagsSelected = new Set(data && Array.isArray(data.tags) ? data.tags : []);

  updateServicePreview();
  renderEntryTagPicker();
  resetStrengthUI('');
  openModal('entryModal');
  setTimeout(() => {
    if ($('#fLogin').value) $('#fPassword').focus();
    else $('#fLogin').focus();
  }, 90);
  scheduleEntryStrength(80);
}

async function saveEntry() {
  const error = $('#entryError');
  error.textContent = '';
  const categoryId = $('#fCategory').value;
  const service = $('#fService').value.trim();
  const login = $('#fLogin').value.trim();
  const password = $('#fPassword').value;
  const note = $('#fNote').value.trim();

  if (!login && !password) {
    error.textContent = 'Укажите логин или пароль.';
    shake($('#fLogin'));
    return;
  }
  if (!state.categories.some(item => item.id === categoryId)) {
    error.textContent = 'Выберите категорию.';
    return;
  }

  const payload = {
    categoryId,
    service,
    login,
    password,
    note,
    tags: Array.from(state.entryTagsSelected)
  };

  const editingId = state.editingEntryId;
  const button = $('#entryForm button[type=submit]');
  setButtonBusy(button, true, 'Сохранение…');
  const result = editingId
    ? await call('update_entry', editingId, payload)
    : await call('create_entry', payload);
  setButtonBusy(button, false);

  if (!result.ok) {
    error.textContent = result.error || 'Не удалось сохранить запись.';
    return;
  }

  closeModal('entryModal');
  state.currentCategoryId = categoryId;
  await refreshData();
  toast(editingId ? 'Запись обновлена' : 'Запись сохранена');
}

/* ============================================================
   Генератор и zxcvbn
   ============================================================ */

function loadGeneratorOptions() {
  const defaults = {
    length: 20,
    lower: true,
    upper: true,
    digits: true,
    symbols: true,
    excludeSimilar: true
  };
  try {
    const raw = JSON.parse(localStorage.getItem('vault-gen-options') || 'null');
    if (raw && typeof raw === 'object') return { ...defaults, ...raw };
  } catch (err) {}
  return defaults;
}

function saveGeneratorOptions() {
  try {
    localStorage.setItem('vault-gen-options', JSON.stringify(state.generatorOptions));
  } catch (err) {}
}

function readGeneratorOptions() {
  return {
    length: Number($('#genLength').value) || 20,
    lower: $('#genLower').checked,
    upper: $('#genUpper').checked,
    digits: $('#genDigits').checked,
    symbols: $('#genSymbols').checked,
    excludeSimilar: $('#genExcludeSimilar').checked
  };
}

function syncGeneratorControls() {
  const options = state.generatorOptions;
  $('#genLength').value = String(options.length);
  $('#genLengthValue').textContent = String(options.length);
  $('#genLower').checked = !!options.lower;
  $('#genUpper').checked = !!options.upper;
  $('#genDigits').checked = !!options.digits;
  $('#genSymbols').checked = !!options.symbols;
  $('#genExcludeSimilar').checked = !!options.excludeSimilar;
}

function openGenerator() {
  state.generatorUserInputs = entryUserInputs();
  state.generatorPassword = '';
  $('#genError').textContent = '';
  $('#genPreview').textContent = '—';
  resetStrengthUI('gen');
  syncGeneratorControls();
  openModal('generatorModal');
  setTimeout(generateNow, 120);
}

async function generateNow() {
  const options = readGeneratorOptions();
  state.generatorOptions = options;
  saveGeneratorOptions();
  const error = $('#genError');
  error.textContent = '';

  if (!options.lower && !options.upper && !options.digits && !options.symbols) {
    error.textContent = 'Выберите хотя бы один набор символов.';
    return;
  }

  const sequence = ++state.generatorSeq;
  const button = $('#genGenerate');
  setButtonBusy(button, true, 'Генерация…');
  const result = await call('generate_password', {
    ...options,
    userInputs: state.generatorUserInputs
  });
  if (sequence !== state.generatorSeq) return;
  setButtonBusy(button, false);

  if (!result.ok) {
    error.textContent = result.error || 'Не удалось сгенерировать пароль.';
    return;
  }

  state.generatorPassword = result.password;
  $('#genPreview').textContent = result.password;
  renderStrengthUI('gen', result.strength);
  if (!result.scoreOk) {
    error.textContent = 'При выбранных ограничениях максимум — оценка ' +
      (result.strength ? result.strength.score : 0) + '/4. Увеличьте длину или включите больше наборов.';
  }
}

function useGeneratedPassword() {
  if (!state.generatorPassword) return;
  $('#fPassword').value = state.generatorPassword;
  setPasswordVisibility(true);
  $('#genPreview').textContent = '—';
  state.generatorPassword = '';
  closeModal('generatorModal');
  scheduleEntryStrength(40);
  toast('Пароль подставлен');
}

/* ============================================================
   История паролей
   ============================================================ */

async function openHistory(entry) {
  state.historyEntryId = entry.id;
  state.historyRevealed.clear();
  $('#historyList').innerHTML = '<div class="history-empty">Загрузка…</div>';
  openModal('historyModal');

  const result = await call('get_history', entry.id);
  if (!result.ok) {
    $('#historyList').innerHTML = '<div class="history-empty">' + esc(result.error || 'Не удалось загрузить историю') + '</div>';
    return;
  }
  renderHistory(result.history || []);
}

function renderHistory(items) {
  const list = $('#historyList');
  if (!items.length) {
    list.innerHTML = '<div class="history-empty">История пуста. Предыдущие версии появятся здесь после смены пароля.</div>';
    return;
  }
  list.innerHTML = items.map(item =>
    '<div class="history-item" data-history-id="' + esc(item.id) + '">' +
      '<div class="history-top">' +
        '<span class="history-date">' + esc(formatDate(item.changedAt)) + '</span>' +
        '<div class="history-actions">' +
          '<button class="icon-btn" data-act="reveal-history" title="Показать версию"><svg class="ic"><use href="#i-eye"/></svg></button>' +
          '<button class="btn-small" data-act="copy-history"><svg class="ic"><use href="#i-copy"/></svg> Копировать</button>' +
        '</div>' +
      '</div>' +
      '<span class="history-pass">••••••••••</span>' +
    '</div>'
  ).join('');
}

async function toggleHistory(historyId, row) {
  const passwordElement = row.querySelector('.history-pass');
  const button = row.querySelector('[data-act="reveal-history"] use');
  if (state.historyRevealed.has(historyId)) {
    state.historyRevealed.delete(historyId);
    passwordElement.textContent = '••••••••••';
    passwordElement.classList.remove('revealed');
    if (button) button.setAttribute('href', '#i-eye');
    return;
  }
  const result = await call('reveal_history', historyId);
  if (!result.ok) {
    toast(result.error || 'Не удалось показать версию', 'error');
    return;
  }
  state.historyRevealed.set(historyId, result.password);
  passwordElement.textContent = result.password;
  passwordElement.classList.add('revealed');
  if (button) button.setAttribute('href', '#i-eye-off');
}

async function copyHistory(historyId, button) {
  const result = await call('copy_history', historyId);
  if (!result.ok) {
    toast(result.error || 'Не удалось скопировать версию', 'error');
    return;
  }
  flashCopy(button, 'Готово');
  toast(result.clearAfter
    ? 'Пароль скопирован · очистится через ' + result.clearAfter + ' с'
    : 'Пароль скопирован');
}

/* ============================================================
   Настройки и PIN
   ============================================================ */

function renderSettingsUI() {
  const settings = state.settings;
  $$('#themeControl button').forEach(button => {
    button.classList.toggle('active', button.dataset.theme === settings.theme);
  });
  $$('#accentPalette .accent-swatch').forEach(btn => {
    btn.classList.toggle('active', String(btn.dataset.accent).toUpperCase() === String(settings.accentColor || '#007AFF').toUpperCase());
  });
  setSwitch($('#pinToggle'), !!settings.pinEnabled);
  $('#pinStatusText').textContent = settings.pinEnabled ? 'Включён' : 'Не задан';
  setSwitch($('#minimizeToggle'), !!settings.lockOnMinimize);
  $('#minimizeToggle').disabled = !settings.pinEnabled;
  $('#clipboardSelect').value = String(settings.clipboardClearSeconds || 0);
  $('#dataPath').textContent = settings.dataPath || '';
  $('#appVersion').textContent = settings.version || '2.0';

  const info = $('#pinInfo');
  if (settings.pinEnabled) {
    info.innerHTML =
      '<span class="pin-info-text">' +
        (settings.pinHint ? 'Подсказка: «' + esc(settings.pinHint) + '»' : 'Подсказка не задана') +
      '</span>' +
      '<button type="button" class="btn-small" data-act="change-pin">Изменить PIN</button>' +
      '<button type="button" class="btn-small" data-act="disable-pin">Отключить PIN</button>';
  } else {
    info.innerHTML = '<span class="pin-info-text">Включите PIN, чтобы входить без мастер-пароля и блокировать сейф при сворачивании.</span>';
  }

  renderTagManage();
}

async function openSettings() {
  const result = await call('get_settings');
  if (!result.ok) {
    toast(result.error || 'Не удалось открыть настройки', 'error');
    return;
  }
  state.settings = { ...state.settings, ...normalizeSettings(result) };
  applyTheme(state.settings.theme);
  renderSettingsUI();
  openModal('settingsModal');
}

function normalizeSettings(source) {
  if (!source || typeof source !== 'object') return {};
  const out = {};
  if ('theme' in source) out.theme = source.theme;
  if ('clipboardClearSeconds' in source || 'clipboard_clear_seconds' in source) {
    const v = Number(source.clipboardClearSeconds ?? source.clipboard_clear_seconds);
    if ([0, 15, 30, 60, 120].includes(v)) out.clipboardClearSeconds = v;
  }
  if ('lockOnMinimize' in source || 'lock_on_minimize' in source) {
    out.lockOnMinimize = !!(source.lockOnMinimize ?? source.lock_on_minimize);
  }
  if ('pinEnabled' in source || 'pin_enabled' in source) {
    out.pinEnabled = !!(source.pinEnabled ?? source.pin_enabled);
  }
  if ('pinHint' in source || 'pin_hint' in source) out.pinHint = String(source.pinHint ?? source.pin_hint ?? '');
  Object.assign(out, normalizeAppearance(source));
  return out;
}

async function patchSettings(values) {
  const result = await call('update_settings', values);
  if (!result.ok) {
    toast(result.error || 'Не удалось сохранить настройки', 'error');
    return false;
  }
  state.settings = { ...state.settings, ...normalizeSettings(result) };
  applyTheme(state.settings.theme);
  renderSettingsUI();
  return true;
}

function setPinModalMode(mode) {
  state.pinModalMode = mode;
  const isEnable = mode === 'enable';
  const isDisable = mode === 'disable';

  $('#pinModalTitle').textContent = isEnable ? 'Включить PIN' : (isDisable ? 'Отключить PIN' : 'Изменить PIN');
  $('#pinModalDesc').textContent = isEnable
    ? 'PIN из 4–8 цифр будет запрашиваться при запуске и при возврате в окно. После 5 неверных попыток потребуется мастер-пароль.'
    : (isDisable
      ? 'Введите текущий PIN, чтобы отключить вход по PIN и блокировку при сворачивании.'
      : 'Сначала подтвердите текущий PIN, затем задайте новый.');

  $('#currentPinField').hidden = isEnable;
  $('#newPinField').hidden = isDisable;
  $('#newPinRepeatField').hidden = isDisable;
  $('#pinHintField').hidden = isDisable;
  $('#masterFallbackField').hidden = isEnable;
  $('#pinSettingsSubmit').textContent = isEnable ? 'Включить PIN' : (isDisable ? 'Отключить PIN' : 'Сохранить');
  $('#pinSettingsSubmit').className = isDisable ? 'btn-danger' : 'btn-primary';

  $('#pinCurrent').value = '';
  $('#pinNew').value = '';
  $('#pinNewRepeat').value = '';
  $('#pinHintInput').value = isEnable || mode === 'change' ? state.settings.pinHint || '' : '';
  $('#useMasterForPin').checked = false;
  $('#pinMasterPassword').value = '';
  $('#pinMasterPassword').hidden = true;
  $('#currentPinField').hidden = isEnable;
  $('#pinSettingsError').textContent = '';

  openModal('pinModal');
  setTimeout(() => {
    if (isEnable) $('#pinNew').focus();
    else $('#pinCurrent').focus();
  }, 80);
}

async function savePinSettings() {
  const mode = state.pinModalMode;
  const error = $('#pinSettingsError');
  error.textContent = '';
  const useMaster = $('#useMasterForPin').checked;
  const currentPin = useMaster ? '' : $('#pinCurrent').value;
  const masterPassword = useMaster ? $('#pinMasterPassword').value : '';
  const newPin = $('#pinNew').value;
  const repeat = $('#pinNewRepeat').value;
  const hint = $('#pinHintInput').value.trim();

  if (mode !== 'enable' && !useMaster && !/^\d{4,8}$/.test(currentPin)) {
    error.textContent = 'Введите текущий PIN (4–8 цифр).';
    shake($('#pinCurrent'));
    return;
  }
  if (mode !== 'enable' && useMaster && !masterPassword) {
    error.textContent = 'Введите мастер-пароль.';
    shake($('#pinMasterPassword'));
    return;
  }
  if (mode !== 'disable') {
    if (!/^\d{4,8}$/.test(newPin)) {
      error.textContent = 'Новый PIN должен состоять из 4–8 цифр.';
      shake($('#pinNew'));
      return;
    }
    if (newPin !== repeat) {
      error.textContent = 'PIN-коды не совпадают.';
      shake($('#pinNewRepeat'));
      return;
    }
  }

  const button = $('#pinSettingsSubmit');
  setButtonBusy(button, true, 'Сохранение…');

  let result;
  if (mode === 'enable') {
    result = await call('set_pin', newPin, hint);
  } else if (mode === 'change') {
    result = await call('change_pin', currentPin, newPin, hint, masterPassword);
  } else {
    result = await call('disable_pin', currentPin, masterPassword);
  }

  setButtonBusy(button, false);
  if (!result.ok) {
    error.textContent = result.error || 'Не удалось сохранить PIN.';
    return;
  }

  state.settings = { ...state.settings, ...normalizeSettings(result) };
  applyTheme(state.settings.theme);
  closeModal('pinModal');
  renderSettingsUI();
  toast(mode === 'enable' ? 'PIN включён' : (mode === 'disable' ? 'PIN отключён' : 'PIN изменён'));
}

function syncCategoryEditUi() {
  const btn = $('#editCategoriesBtn');
  const textEl = $('#editCategoriesBtnText');
  if (!btn) return;
  const active = !!state.categoryEditMode;
  btn.classList.toggle('active', active);
  btn.disabled = !state.categories.length;
  if (textEl) textEl.textContent = active ? 'Готово' : 'Изменить категории';
}

function toggleCategoryEditMode(force) {
  const next = typeof force === 'boolean' ? force : !state.categoryEditMode;
  if (next && !state.categories.length) return;
  state.categoryEditMode = next;
  if (!next && state.categorySortable) {
    state.categorySortable.option('disabled', true);
  }
  renderCategories();
  initCategorySortable();
  if (state.categorySortable) {
    state.categorySortable.option('disabled', !state.categoryEditMode || !!$('#categorySearch').value.trim());
  }
}

function initCategorySortable() {
  if (typeof Sortable === 'undefined') return;
  const list = $('#categoryList');
  if (!list) return;
  if (state.categorySortable) return;
  state.categorySortable = new Sortable(list, {
    handle: '.cat-drag-handle',
    animation: 120,
    ghostClass: 'drag-ghost',
    dragClass: 'dragging',
    disabled: !state.categoryEditMode,
    onEnd: async event => {
      if (event.oldIndex === event.newIndex) return;
      if ($('#categorySearch').value.trim()) {
        renderCategories();
        return;
      }
      const ids = $$('#categoryList .cat-item').map(el => el.dataset.id).filter(Boolean);
      if (!ids.length || ids.length !== state.categories.length) {
        renderCategories();
        return;
      }
      const byId = new Map(state.categories.map(c => [c.id, c]));
      const ordered = ids.map(id => byId.get(id)).filter(Boolean);
      if (ordered.length !== state.categories.length) {
        renderCategories();
        return;
      }
      state.categories = ordered.map((c, i) => ({ ...c, position: i }));
      renderCategories();
      const result = await call('reorder_categories', ids);
      if (!result.ok) {
        toast(result.error || 'Не удалось сохранить порядок категорий', 'error');
        await refreshData();
      }
    }
  });
}

/* ============================================================
   Сортировка записей
   ============================================================ */

function initSortable() {
  if (state.sortable || typeof Sortable === 'undefined') return;
  state.sortable = new Sortable($('#entryList'), {
    handle: '.drag-handle',
    animation: 120,
    ghostClass: 'drag-ghost',
    dragClass: 'dragging',
    onEnd: async event => {
      if (event.oldIndex === event.newIndex) return;
      const query = $('#entrySearch').value.trim();
      if (query) {
        renderEntries();
        return;
      }

      const visibleOld = visibleEntries().map(entry => entry.id);
      const visibleSet = new Set(visibleOld);
      const fullOrder = categoryEntries(state.currentCategoryId).map(entry => entry.id);
      const visibleNew = $$('#entryList .entry').map(element => element.dataset.id);
      if (visibleNew.length !== visibleOld.length) return;

      let cursor = 0;
      const merged = fullOrder.map(id => visibleSet.has(id) ? visibleNew[cursor++] : id);
      const byId = new Map(categoryEntries(state.currentCategoryId).map(entry => [entry.id, entry]));
      const ordered = merged.map(id => byId.get(id)).filter(Boolean);
      const others = state.entries.filter(entry => entry.categoryId !== state.currentCategoryId);
      state.entries = others.concat(ordered);
      ordered.forEach((entry, index) => { entry.position = index; });

      const result = await call('reorder_entries', merged);
      if (!result.ok) {
        toast(result.error || 'Не удалось сохранить порядок', 'error');
        await refreshData();
      }
    }
  });
}

/* ============================================================
   События
   ============================================================ */

function bindCapsHints() {
  [
    ['masterPassword', 'masterCapsHint'],
    ['setupPassword', 'setupCapsHint'],
    ['setupPassword2', 'setupCapsHint2'],
  ].forEach(([inputId, hintId]) => {
    const input = document.getElementById(inputId);
    const hint = document.getElementById(hintId);
    if (!input || !hint) return;
    const update = event => { hint.hidden = !(event.getModifierState && event.getModifierState('CapsLock')); };
    input.addEventListener('keydown', update);
    input.addEventListener('keyup', update);
    input.addEventListener('click', update);
    input.addEventListener('blur', () => { hint.hidden = true; });
  });
}

function bindEvents() {
  initAuthEvents();
  bindCapsHints();

  /* --- тема --- */
  $('#themeControl').addEventListener('click', event => {
    const button = event.target.closest('button[data-theme]');
    if (!button) return;
    setTheme(button.dataset.theme);
  });

  const media = window.matchMedia('(prefers-color-scheme: dark)');
  const onSystemTheme = () => {
    if (document.documentElement.dataset.themeSetting === 'system') applyTheme('system');
  };
  if (media.addEventListener) media.addEventListener('change', onSystemTheme);
  else if (media.addListener) media.addListener(onSystemTheme);

  $('#accentPalette').addEventListener('click', event => {
    const swatch = event.target.closest('[data-accent]');
    if (!swatch) return;
    updateAppearance({ accentColor: String(swatch.dataset.accent).toUpperCase() });
  });

  /* --- категории --- */
  $('#addCategoryBtn').addEventListener('click', () => openCategoryModal());
  $('#editCategoriesBtn').addEventListener('click', () => toggleCategoryEditMode());
  $('#categorySearch').addEventListener('input', () => {
    renderCategories();
    if (state.categorySortable) state.categorySortable.option('disabled', !state.categoryEditMode || !!$('#categorySearch').value.trim());
  });

  $('#categoryList').addEventListener('click', async event => {
    const item = event.target.closest('.cat-item');
    if (!item) return;
    const category = categoryById(item.dataset.id);
    if (!category) return;
    const action = event.target.closest('[data-act]');

    if (action && action.dataset.act === 'edit-category') {
      event.stopPropagation();
      openCategoryModal(category);
      return;
    }
    if (action && action.dataset.act === 'delete-category') {
      event.stopPropagation();
      await deleteCategory(category);
      return;
    }

    state.currentCategoryId = category.id;
    state.tagFilter = null;
    $('#entrySearch').value = '';
    renderAll();
  });

  $('#categoryForm').addEventListener('submit', event => {
    event.preventDefault();
    saveCategory();
  });

  $('#categoryColors').addEventListener('click', event => {
    const swatch = event.target.closest('.color-swatch');
    if (!swatch) return;
    state.categoryColor = swatch.dataset.color;
    paintColors('#categoryColors', state.categoryColor);
  });
  const categoryIconsGrid = $('#categoryIcons');
  if (categoryIconsGrid) categoryIconsGrid.addEventListener('click', event => {
    const btn = event.target.closest('[data-icon]');
    if (!btn) return;
    state.categoryIcon = btn.dataset.icon || 'folder';
    paintCategoryIcons(state.categoryIcon);
  });

  $('#fCategoryName').addEventListener('input', () => { $('#categoryError').textContent = ''; });

  /* --- записи --- */
  $('#addEntryBtn').addEventListener('click', () => openEntryModal());
  $('#emptyBtn').addEventListener('click', () => { if (emptyAction) emptyAction(); });
  $('#entrySearch').addEventListener('input', renderEntries);

  $('#entryList').addEventListener('click', async event => {
    const card = event.target.closest('.entry');
    if (!card) return;
    const entry = entryById(card.dataset.id);
    if (!entry) return;
    const actionButton = event.target.closest('[data-act]');
    if (!actionButton) return;
    const action = actionButton.dataset.act;

    if (action === 'copy-password') {
      await copyEntryPassword(entry, actionButton);
    } else if (action === 'copy-login') {
      const ok = await copyText(entry.login, 'Логин скопирован');
      if (ok) flashCopy(actionButton, 'Готово');
    } else if (action === 'reveal') {
      await toggleReveal(entry);
    } else if (action === 'edit') {
      await openEntryModal(entry);
    } else if (action === 'history') {
      await openHistory(entry);
    } else if (action === 'delete') {
      const ok = await confirmDialog({
        title: 'Удалить запись?',
        html: entry.login
          ? 'Запись <b>' + esc(entry.login) + '</b> будет удалена навсегда.'
          : 'Эта запись будет удалена навсегда.',
        okLabel: 'Удалить'
      });
      if (!ok) return;
      const result = await call('delete_entry', entry.id);
      if (!result.ok) {
        toast(result.error || 'Не удалось удалить запись', 'error');
        return;
      }
      state.revealed.delete(entry.id);
      state.passwordCache.delete(entry.id);
      await refreshData();
      toast('Запись удалена');
    }
  });

  $('#tagBar').addEventListener('click', event => {
    const button = event.target.closest('[data-tag-id]');
    if (!button) return;
    state.tagFilter = button.dataset.tagId || null;
    renderTagBar();
    renderEntries();
  });

  /* --- форма записи --- */
  $('#entryForm').addEventListener('submit', event => {
    event.preventDefault();
    saveEntry();
  });
  $('#fPassword').addEventListener('input', () => scheduleEntryStrength(200));
  $('#fLogin').addEventListener('input', () => scheduleEntryStrength(260));
  $('#fService').addEventListener('input', () => {
    updateServicePreview();
    scheduleEntryStrength(260);
  });
  $('#fCategory').addEventListener('change', () => {
    const category = categoryById($('#fCategory').value);
    if (!$('#fService').value.trim() && category) $('#fService').value = category.name;
    updateServicePreview();
    scheduleEntryStrength(120);
  });
  $('#fReveal').addEventListener('click', () => setPasswordVisibility($('#fPassword').type === 'password'));
  $('#fGenerate').addEventListener('click', openGenerator);

  $('#entryTags').addEventListener('click', async event => {
    const newTag = event.target.closest('[data-new-tag]');
    if (newTag) {
      const tag = await openTagModal();
      if (tag) {
        state.entryTagsSelected.add(tag.id);
        renderEntryTagPicker();
        renderTagBar();
      }
      return;
    }
    const option = event.target.closest('[data-tag-id]');
    if (!option) return;
    const tagId = option.dataset.tagId;
    if (state.entryTagsSelected.has(tagId)) state.entryTagsSelected.delete(tagId);
    else state.entryTagsSelected.add(tagId);
    renderEntryTagPicker();
  });

  /* --- теги --- */
  $('#tagForm').addEventListener('submit', event => {
    event.preventDefault();
    saveTag();
  });
  $('#fTagName').addEventListener('input', () => { $('#tagError').textContent = ''; });
  $('#tagColors').addEventListener('click', event => {
    const swatch = event.target.closest('.color-swatch');
    if (!swatch) return;
    state.tagColor = swatch.dataset.color;
    paintColors('#tagColors', state.tagColor);
  });

  /* --- генератор --- */
  $('#genLength').addEventListener('input', event => {
    $('#genLengthValue').textContent = event.target.value;
  });
  $('#genLength').addEventListener('change', () => {
    state.generatorOptions = readGeneratorOptions();
    saveGeneratorOptions();
    generateNow();
  });
  ['genLower', 'genUpper', 'genDigits', 'genSymbols', 'genExcludeSimilar'].forEach(id => {
    $('#' + id).addEventListener('change', () => {
      state.generatorOptions = readGeneratorOptions();
      saveGeneratorOptions();
      generateNow();
    });
  });
  $('#genGenerate').addEventListener('click', generateNow);
  $('#genUse').addEventListener('click', useGeneratedPassword);
  $('#genCopy').addEventListener('click', async () => {
    if (!state.generatorPassword) return;
    await copyText(state.generatorPassword, 'Пароль скопирован');
  });

  /* --- история --- */
  $('#historyList').addEventListener('click', async event => {
    const row = event.target.closest('.history-item');
    if (!row) return;
    const historyId = row.dataset.historyId;
    const action = event.target.closest('[data-act]');
    if (!action) return;
    if (action.dataset.act === 'reveal-history') {
      await toggleHistory(historyId, row);
    } else if (action.dataset.act === 'copy-history') {
      await copyHistory(historyId, action);
    }
  });

  /* --- настройки --- */
  $('#settingsBtn').addEventListener('click', openSettings);
  $('#pinToggle').addEventListener('click', () => {
    if (state.settings.pinEnabled) setPinModalMode('disable');
    else setPinModalMode('enable');
  });
  $('#pinInfo').addEventListener('click', event => {
    const button = event.target.closest('[data-act]');
    if (!button) return;
    if (button.dataset.act === 'change-pin') setPinModalMode('change');
    if (button.dataset.act === 'disable-pin') setPinModalMode('disable');
  });
  $('#minimizeToggle').addEventListener('click', async () => {
    await patchSettings({ lockOnMinimize: !state.settings.lockOnMinimize });
  });
  $('#clipboardSelect').addEventListener('change', async event => {
    await patchSettings({ clipboardClearSeconds: Number(event.target.value) });
  });
  $('#settingsAddTag').addEventListener('click', async () => {
    const tag = await openTagModal();
    if (tag) {
      renderSettingsUI();
      renderTagBar();
      toast('Тег создан');
    }
  });
  $('#tagManage').addEventListener('click', async event => {
    const button = event.target.closest('[data-tag-delete]');
    if (!button) return;
    const tag = tagById(button.dataset.tagDelete);
    if (tag) await deleteTag(tag);
  });
  $('#exportBtn').addEventListener('click', async () => {
    const result = await call('export_backup');
    if (!result.ok) {
      toast(result.error || 'Не удалось создать резервную копию', 'error');
      return;
    }
    toast('Копия создана: ' + basename(result.path));
  });
  $('#importBtn').addEventListener('click', () => $('#importFile').click());
  $('#importFile').addEventListener('change', async event => {
    const file = event.target.files && event.target.files[0];
    event.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const ok = await confirmDialog({
        title: 'Импорт старого JSON',
        html: 'Категории и записи из файла <b>' + esc(file.name) + '</b> будут добавлены в текущий сейф.',
        okLabel: 'Импортировать',
        danger: false
      });
      if (!ok) return;
      const result = await call('import_legacy', text);
      if (!result.ok) {
        toast(result.error || 'Не удалось импортировать данные', 'error');
        return;
      }
      await refreshData();
      renderSettingsUI();
      toast('Импортировано: ' + entriesLabel(result.entries || 0) + ' · ' + categoriesLabel(result.categories || 0));
    } catch (err) {
      toast('Не удалось прочитать файл', 'error');
    }
  });

  /* --- PIN --- */
  $('#pinSettingsForm').addEventListener('submit', event => {
    event.preventDefault();
    savePinSettings();
  });
  $('#useMasterForPin').addEventListener('change', event => {
    const useMaster = event.target.checked;
    $('#pinMasterPassword').hidden = !useMaster;
    const currentField = $('#currentPinField');
    if (state.pinModalMode !== 'enable') currentField.hidden = useMaster;
    if (useMaster) setTimeout(() => $('#pinMasterPassword').focus(), 40);
  });

  /* --- блокировка --- */
  $('#lockBtn').addEventListener('click', lockVault);

  /* --- общие модалки --- */
  $$('[data-close]').forEach(button => {
    button.addEventListener('click', () => {
      const backdrop = button.closest('.backdrop');
      if (backdrop) closeModal(backdrop.id);
    });
  });
  $$('.backdrop').forEach(backdrop => {
    backdrop.addEventListener('mousedown', event => {
      if (event.target === backdrop) closeModal(backdrop.id);
    });
  });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    const open = $$('.backdrop.open');
    if (open.length) closeModal(open[open.length - 1].id);
  });

  window.addEventListener('beforeunload', () => {
    clearSensitiveState();
  });
}

/* ============================================================
   Запуск
   ============================================================ */

window.__vaultOnMinimized = function () {
  if (!state.unlocked) return;
  clearSensitiveState();
  state.unlocked = false;
  $('#appShell').hidden = true;
  $('#lockScreen').hidden = false;
  refreshStatus().then(status => {
    if (status) showUnlock(status);
    else showFatal('Сейф заблокирован. Перезапустите приложение.');
  });
};

window.__vaultOnRestored = function () {
  if (state.unlocked) return;
  $('#appShell').hidden = true;
  $('#lockScreen').hidden = false;
  showUnlock(state.status || { pinEnabled: false, locked: true });
};

async function boot() {
  bindEvents();
  applyTheme(document.documentElement.dataset.themeSetting || 'system');
  const ready = await waitForApi(6000);
  if (!ready) {
    showFatal('Не удалось подключиться к приложению. Запустите Сейф.exe на этом компьютере.');
    return;
  }
  await showInitial();
}

boot();
