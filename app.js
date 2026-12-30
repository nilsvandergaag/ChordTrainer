// ---------- Music theory data ----------

// Pitch classes 0-11, display using sharps (common chord-chart convention).
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

// Base letter -> semitone, for parsing user input (handles sharps/flats/double accidentals lightly).
const LETTER_BASE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

// Chord type definitions. `enabled` is the DEFAULT state; actual state lives in settings (localStorage).
const CHORD_TYPES = [
  { id: 'maj',  label: 'Major',          suffix: '',     intervals: [0, 4, 7],     defaultEnabled: true },
  { id: 'min',  label: 'Minor',          suffix: 'm',    intervals: [0, 3, 7],     defaultEnabled: false },
  { id: 'dom7', label: 'Dominant 7th',   suffix: '7',    intervals: [0, 4, 7, 10], defaultEnabled: false },
  { id: 'maj7', label: 'Major 7th',      suffix: 'maj7', intervals: [0, 4, 7, 11], defaultEnabled: false },
  { id: 'min7', label: 'Minor 7th',      suffix: 'm7',   intervals: [0, 3, 7, 10], defaultEnabled: false },
  { id: 'dim',  label: 'Diminished',     suffix: 'dim',  intervals: [0, 3, 6],     defaultEnabled: false },
  { id: 'aug',  label: 'Augmented',      suffix: 'aug',  intervals: [0, 4, 8],     defaultEnabled: false },
  { id: 'sus2', label: 'Sus2',           suffix: 'sus2', intervals: [0, 2, 7],     defaultEnabled: false },
  { id: 'sus4', label: 'Sus4',           suffix: 'sus4', intervals: [0, 5, 7],     defaultEnabled: false },
];

function chordTypeById(id) {
  return CHORD_TYPES.find(t => t.id === id);
}

function chordNotes(rootPitch, chordType) {
  return chordType.intervals.map(iv => (rootPitch + iv) % 12);
}

function chordSymbol(rootPitch, chordType) {
  return NOTE_NAMES[rootPitch] + chordType.suffix;
}

// Parse a user-typed note token like "c", "C#", "Db", "a##", "bb" into a pitch class 0-11, or null if invalid.
function parseNote(token) {
  const t = token.trim();
  if (!t) return null;
  const m = t.match(/^([A-Ga-g])([#b]*)$/);
  if (!m) return null;
  const letter = m[1].toUpperCase();
  const accidentals = m[2];
  let pitch = LETTER_BASE[letter];
  for (const ch of accidentals) {
    if (ch === '#') pitch += 1;
    else if (ch === 'b') pitch -= 1;
  }
  return ((pitch % 12) + 12) % 12;
}

function parseNoteList(input) {
  return input
    .split(/[\s,;]+/)
    .map(s => s.trim())
    .filter(Boolean)
    .map(parseNote);
}

// ---------- Settings persistence ----------

const SETTINGS_KEY = 'chordQuiz.settings.v1';
const STATS_KEY = 'chordQuiz.stats.v1';

function loadSettings() {
  const raw = localStorage.getItem(SETTINGS_KEY);
  if (raw) {
    try { return JSON.parse(raw); } catch (e) { /* fall through */ }
  }
  // Defaults: all roots on, only chord types marked defaultEnabled.
  const roots = {};
  for (let i = 0; i < 12; i++) roots[i] = true;
  const types = {};
  CHORD_TYPES.forEach(t => { types[t.id] = t.defaultEnabled; });
  return { roots, types };
}

function saveSettings(settings) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

function loadStats() {
  const raw = localStorage.getItem(STATS_KEY);
  if (raw) {
    try { return JSON.parse(raw); } catch (e) { /* fall through */ }
  }
  return {}; // key `${rootPitch}-${typeId}` -> { attempts, correct }
}

function saveStats(stats) {
  localStorage.setItem(STATS_KEY, JSON.stringify(stats));
}

let settings = loadSettings();
let stats = loadStats();

// ---------- Quiz pool & weighted selection ----------

function enabledPool() {
  const pool = [];
  for (let root = 0; root < 12; root++) {
    if (!settings.roots[root]) continue;
    for (const type of CHORD_TYPES) {
      if (!settings.types[type.id]) continue;
      pool.push({ root, type });
    }
  }
  return pool;
}

function statKey(root, typeId) {
  return `${root}-${typeId}`;
}

function weightFor(root, typeId) {
  const s = stats[statKey(root, typeId)];
  if (!s || s.attempts === 0) return 1.0; // unseen: moderate priority
  const wrong = s.attempts - s.correct;
  // Laplace-smoothed error rate, scaled so weak chords show up more often but everything stays possible.
  const errorRate = (wrong + 1) / (s.attempts + 2);
  return 0.2 + errorRate * 1.8;
}

let lastKey = null;

function pickNext() {
  const pool = enabledPool();
  if (pool.length === 0) return null;
  let candidates = pool;
  if (pool.length > 1 && lastKey) {
    const filtered = pool.filter(c => statKey(c.root, c.type.id) !== lastKey);
    if (filtered.length > 0) candidates = filtered;
  }
  const weights = candidates.map(c => weightFor(c.root, c.type.id));
  const total = weights.reduce((a, b) => a + b, 0);
  let r = Math.random() * total;
  for (let i = 0; i < candidates.length; i++) {
    r -= weights[i];
    if (r <= 0) return candidates[i];
  }
  return candidates[candidates.length - 1];
}

// ---------- Quiz state ----------

let current = null; // { root, type }
let answered = false;

function newQuestion() {
  current = pickNext();
  answered = false;
  const chordNameEl = document.getElementById('chordName');
  const input = document.getElementById('answerInput');
  const feedback = document.getElementById('feedback');
  const nextBtn = document.getElementById('nextBtn');
  const submitBtn = document.getElementById('submitBtn');

  feedback.classList.remove('show', 'correct', 'wrong');
  nextBtn.style.display = 'none';
  submitBtn.style.display = 'block';
  input.value = '';
  input.disabled = false;
  document.getElementById('notePad').classList.remove('answered');

  if (!current) {
    chordNameEl.textContent = '—';
    input.placeholder = 'Enable at least one chord type in settings';
    submitBtn.disabled = true;
    return;
  }
  submitBtn.disabled = false;
  chordNameEl.textContent = chordSymbol(current.root, current.type);
  input.placeholder = 'e.g. C E G';
  if (!isTouch) setTimeout(() => input.focus(), 50);
}

function submitAnswer() {
  if (!current || answered) return;
  const input = document.getElementById('answerInput');
  const parsed = parseNoteList(input.value).filter(p => p !== null);
  const expected = chordNotes(current.root, current.type);
  const expectedSet = new Set(expected);
  const givenSet = new Set(parsed);

  const missing = [...expectedSet].filter(p => !givenSet.has(p));
  const extra = [...givenSet].filter(p => !expectedSet.has(p));
  const correct = missing.length === 0 && extra.length === 0 && givenSet.size === expectedSet.size;

  // Update stats
  const key = statKey(current.root, current.type.id);
  if (!stats[key]) stats[key] = { attempts: 0, correct: 0 };
  stats[key].attempts += 1;
  if (correct) stats[key].correct += 1;
  saveStats(stats);
  lastKey = key;

  // Render feedback
  const feedback = document.getElementById('feedback');
  const title = document.getElementById('feedbackTitle');
  const chips = document.getElementById('feedbackChips');
  chips.innerHTML = '';

  feedback.classList.add('show');
  if (correct) {
    feedback.classList.add('correct');
    feedback.classList.remove('wrong');
    title.textContent = '✓ Correct!';
    expected.forEach(p => chips.appendChild(makeChip(NOTE_NAMES[p], 'ok')));
  } else {
    feedback.classList.add('wrong');
    feedback.classList.remove('correct');
    title.textContent = '✗ Not quite — ' + chordSymbol(current.root, current.type) + ' = ' + expected.map(p => NOTE_NAMES[p]).join(', ');
    expected.forEach(p => {
      if (missing.includes(p)) chips.appendChild(makeChip(NOTE_NAMES[p], 'missing'));
      else chips.appendChild(makeChip(NOTE_NAMES[p], 'ok'));
    });
    extra.forEach(p => chips.appendChild(makeChip(NOTE_NAMES[p] + ' (extra)', 'extra')));
  }

  document.getElementById('submitBtn').style.display = 'none';
  document.getElementById('nextBtn').style.display = 'block';
  input.disabled = true;
  document.getElementById('notePad').classList.add('answered');
  answered = true;
}

function makeChip(text, cls) {
  const span = document.createElement('span');
  span.className = 'note-chip ' + cls;
  span.textContent = text;
  return span;
}

// ---------- On-screen note keys (touch devices) ----------

// Android shows an autofill bar (passwords, cards, addresses) above its keyboard that a page can't
// turn off. A read-only input never opens the keyboard, so touch devices get their own keys instead.
const isTouch = window.matchMedia('(pointer: coarse)').matches;

const NOTE_KEYS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', '#', '♭', '⌫'];
const KEY_LABELS = { '#': 'Sharp', '♭': 'Flat', '⌫': 'Delete' };

function pressNoteKey(key) {
  if (answered) return;
  const input = document.getElementById('answerInput');
  const text = input.value;
  if (key === '⌫') input.value = text.slice(0, -1).trimEnd();
  else if (key === '#' || key === '♭') {
    if (text) input.value = text + (key === '#' ? '#' : 'b');
  } else input.value = text ? text + ' ' + key : key; // a letter always starts a new note
}

function setupNotePad() {
  if (!isTouch) return;
  document.documentElement.classList.add('touch');
  document.getElementById('answerInput').readOnly = true;
  const pad = document.getElementById('notePad');
  NOTE_KEYS.forEach(key => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'note-key';
    btn.textContent = key;
    if (KEY_LABELS[key]) btn.setAttribute('aria-label', KEY_LABELS[key]);
    btn.addEventListener('click', () => pressNoteKey(key));
    pad.appendChild(btn);
  });
}

// ---------- Stats view ----------

function renderStats() {
  let totalAttempts = 0, totalCorrect = 0;
  const rows = [];
  for (let root = 0; root < 12; root++) {
    for (const type of CHORD_TYPES) {
      const s = stats[statKey(root, type.id)];
      if (!s || s.attempts === 0) continue;
      totalAttempts += s.attempts;
      totalCorrect += s.correct;
      rows.push({ name: chordSymbol(root, type), attempts: s.attempts, accuracy: s.correct / s.attempts });
    }
  }
  rows.sort((a, b) => a.accuracy - b.accuracy);

  document.getElementById('statAttempts').textContent = totalAttempts;
  document.getElementById('statAccuracy').textContent = totalAttempts ? Math.round((totalCorrect / totalAttempts) * 100) + '%' : '—';
  document.getElementById('statWeak').textContent = rows.length ? rows[0].name : '—';

  const tbody = document.querySelector('#statsTable tbody');
  tbody.innerHTML = '';
  rows.forEach(r => {
    const tr = document.createElement('tr');
    const pct = Math.round(r.accuracy * 100);
    tr.innerHTML = `
      <td>${r.name}</td>
      <td>${r.attempts}</td>
      <td>${pct}%
        <div class="acc-bar"><div class="acc-bar-fill" style="width:${pct}%; background:${pct < 60 ? '#ff5d5d' : pct < 85 ? '#ffba49' : '#3ddc84'}"></div></div>
      </td>`;
    tbody.appendChild(tr);
  });
}

// ---------- Settings view ----------

function renderSettings() {
  const typeWrap = document.getElementById('chordTypeChips');
  typeWrap.innerHTML = '';
  CHORD_TYPES.forEach(type => {
    const chip = document.createElement('div');
    chip.className = 'chip-toggle' + (settings.types[type.id] ? ' on' : '');
    chip.textContent = type.label;
    chip.addEventListener('click', () => {
      settings.types[type.id] = !settings.types[type.id];
      saveSettings(settings);
      renderSettings();
    });
    typeWrap.appendChild(chip);
  });

  const rootWrap = document.getElementById('rootChips');
  rootWrap.innerHTML = '';
  NOTE_NAMES.forEach((name, idx) => {
    const chip = document.createElement('div');
    chip.className = 'chip-toggle' + (settings.roots[idx] ? ' on' : '');
    chip.textContent = name;
    chip.addEventListener('click', () => {
      settings.roots[idx] = !settings.roots[idx];
      saveSettings(settings);
      renderSettings();
    });
    rootWrap.appendChild(chip);
  });
}

// ---------- View switching ----------

function showView(name) {
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  document.getElementById('view-' + name).classList.add('active');
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.view === name));
  if (name === 'stats') renderStats();
}

// ---------- Wiring ----------

document.querySelectorAll('.tab').forEach(tab => {
  tab.addEventListener('click', () => showView(tab.dataset.view));
});

document.getElementById('settingsBtn').addEventListener('click', () => {
  renderSettings();
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  document.getElementById('view-settings').classList.add('active');
});

document.getElementById('closeSettingsBtn').addEventListener('click', () => {
  showView('quiz');
  newQuestion();
});

document.getElementById('submitBtn').addEventListener('click', submitAnswer);
document.getElementById('nextBtn').addEventListener('click', newQuestion);

document.getElementById('answerInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    if (!answered) submitAnswer();
    else newQuestion();
  }
});

document.getElementById('resetStatsBtn').addEventListener('click', () => {
  if (confirm('Reset all progress? This cannot be undone.')) {
    stats = {};
    saveStats(stats);
    renderStats();
  }
});

// ---------- Init ----------

setupNotePad();
newQuestion();

// Register service worker for offline use (optional, fails silently if unsupported).
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  });
}
