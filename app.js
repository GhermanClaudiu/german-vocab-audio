'use strict';
const $ = id => document.getElementById(id);
const audio = $('audio');
const store = {
  get(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode: nothing is kept */ } },
};
const RATES = [1, 0.8];
const kindOf = l => l.kind ?? 'nouns';
const KINDS = {   // localStorage key, file name, label on the lock screen
  nouns: ['', 'lot', 'Lot'], verbs: ['v', 'verb', 'Verbe, lot'], adjectives: ['a', 'adj', 'Adjective, lot'],
};
const keyOf = l => KINDS[kindOf(l)][0] + l.lot;   // in localStorage; nouns keep the plain number
const name = l => KINDS[kindOf(l)][1] + '-' + String(l.lot).padStart(2, '0');
const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const file = (l, t) => `audio/${name(l)}-${t}.mp3?v=${l.version}`;
const list = l => `lots/${name(l)}.json?v=${l.version}`;
const headline = w => w.infinitive ?? w.positiv ?? `${w.article} ${w.singular}`;
const forms = w => w.infinitive ? `${w.prateritum}, ${w.perfekt}`
  : w.positiv ? [w.komparativ, w.superlativ].filter(Boolean).join(', ')   // some adjectives have only the basic form
  : `die ${w.plural}`;
const german = w => [headline(w), forms(w)].filter(Boolean).join(', ');

let lots = [], visible = [], words = [], lot = null, track = 'learn', shown = '', wanted = 0, savedAt = 0, loadId = 0, blobUrl = '';

const positionKey = () => `position:${keyOf(lot)}:${track}`;
const time = () => audio.readyState ? audio.currentTime : wanted;
/** Last word that has started; the small margin covers a jump that lands just before its start. */
function wordAt(t) {
  let i = 0;
  while (i + 1 < words.length && words[i + 1][track] <= t + 0.05) i++;
  return i;
}

function show() {
  if (!words.length) return;
  const t = time(), i = wordAt(t), w = words[i], answered = track === 'learn' || t + 0.05 >= w.answer;
  $('now').textContent = clock(t);
  $('seek').value = t;
  $('seek').setAttribute('aria-valuetext', `${clock(t)}, cuvântul ${i + 1}`);
  const state = `${keyOf(lot)}:${track}:${i}:${answered}`;
  if (state === shown) return;
  shown = state;
  $('count').textContent = `${i + 1} din ${words.length}`;
  $('singular').textContent = headline(w);
  $('singular').className = (w.article ?? '') + (answered ? '' : ' hidden-answer');
  $('plural').textContent = forms(w);
  $('plural').className = answered ? '' : 'hidden-answer';
  $('ro').textContent = w.ro;
  document.querySelector('#words .current')?.classList.remove('current');
  $('words').children[i].firstChild.classList.add('current');
  [...$('jumps').children].forEach((b, k) => b.classList.toggle('on', k === Math.floor(i / 25)));
  if ('mediaSession' in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: answered ? `${german(w)} – ${w.ro}` : w.ro,
      artist: `${KINDS[kindOf(lot)][2]} ${lot.lot} · ${track === 'learn' ? 'Învățare' : 'Test'}`,
      album: 'Vocabular german',
      artwork: [{ src: new URL('icon.png', location.href).href, sizes: '180x180', type: 'image/png' }],
    });
  }
}

function seek(t) {
  wanted = Math.max(0, t);
  if (audio.readyState) audio.currentTime = wanted;
  store.set(positionKey(), wanted);
  show();
}
const goTo = i => seek(words[Math.min(Math.max(i, 0), words.length - 1)][track]);
/** Like a music player: the first press returns to the start of the word, the next one goes back. */
function previous() {
  const i = wordAt(time());
  goTo(time() - words[i][track] > 1.5 ? i : i - 1);
}
const next = () => goTo(wordAt(time()) + 1);

function fail(message) { $('error').textContent = message; $('error').hidden = !message; }
function play() {
  fail('');
  audio.play().catch(e => { if (e.name !== 'AbortError') fail('Audio-ul nu a pornit. Verifică internetul și apasă din nou.'); });
}

function button(text, onClick) {
  const b = document.createElement('button');
  b.type = 'button'; b.textContent = text; b.onclick = onClick;
  return b;
}

/* ---- Last practised: a small second line in the lot button; kept only on this device ---- */
const PRACTISED_AFTER = 30000;   // ms of listening without a break; a short try does not count
let playingSince = 0;
function daysAgo(when) {
  const midnight = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.round((midnight(new Date()) - midnight(new Date(when))) / 86400000);
}
function practisedText(when) {
  const days = daysAgo(when);
  if (days <= 0) return 'azi';
  if (days === 1) return 'ieri';
  if (days < 7) return `acum ${days} zile`;
  const year = new Date(when).getFullYear() === new Date().getFullYear() ? {} : { year: '2-digit' };
  return new Date(when).toLocaleDateString('ro-RO', { day: 'numeric', month: 'short', ...year });
}
function drawPractised() {
  [...$('lots').children].forEach((b, k) => {
    const when = store.get(`practised:${keyOf(visible[k])}`, 0), text = when ? practisedText(when) : '';
    b.querySelector('small').textContent = text;
    b.setAttribute('aria-label', `Lot ${visible[k].lot}${text ? `, practicat ultima dată: ${text}` : ''}`);
  });
}
function notePractice() {
  if (!lot || audio.paused || Date.now() - playingSince < PRACTISED_AFTER) return;
  store.set(`practised:${keyOf(lot)}`, Date.now());
  drawPractised();
}

function drawWords() {
  $('words').replaceChildren(...words.map((w, i) => {
    const li = document.createElement('li'), b = button('', () => { goTo(i); play(); });
    const de = document.createElement('span'), ro = document.createElement('span');
    de.textContent = track === 'learn' ? german(w) : w.ro;   // Test: the list must not give the answer away
    if (track === 'learn') { de.className = w.article ?? ''; de.lang = 'de'; ro.textContent = w.ro; }
    b.append(de, ro); li.append(b);
    return li;
  }));
  const starts = words.map((_, i) => i).filter(i => i % 25 === 0);
  $('jumps').replaceChildren(...starts.map(i => button(`${i + 1}-${Math.min(i + 25, words.length)}`, () => goTo(i))));
}

async function open(newLot, newTrack) {
  const id = ++loadId;
  const [newWords, saved] = await Promise.all([load(list(newLot)), savedAudio(newLot, newTrack)]);
  if (id !== loadId) return;   // another lot was tapped meanwhile
  if (lot) store.set(positionKey(), time());
  audio.pause();
  lot = newLot; track = newTrack; words = newWords; shown = '';
  wanted = store.get(positionKey(), 0);
  if (wanted > lot[track] - 1) wanted = 0;   // finished last time
  store.set('last', { lot: keyOf(lot), track });
  store.set(`last:${kindOf(lot)}`, keyOf(lot));
  // A blob, not a service worker answering range requests: nothing can be suspended while the screen is locked.
  const oldUrl = blobUrl;
  blobUrl = saved ? URL.createObjectURL(saved) : '';
  audio.src = blobUrl || file(lot, track);
  audio.load();
  if (oldUrl) URL.revokeObjectURL(oldUrl);
  applyRate();
  $('seek').max = Math.floor(lot[track]);
  $('total').textContent = clock(lot[track]);
  [...$('lots').children].forEach((b, k) => b.classList.toggle('on', visible[k] === lot));
  document.querySelectorAll('[data-track]').forEach(b => {
    b.classList.toggle('on', b.dataset.track === track);
    b.setAttribute('aria-pressed', b.dataset.track === track);
    b.querySelector('small').textContent = `${Math.round(lot[b.dataset.track] / 60)} min`;
  });
  drawWords(); show(); fail(''); drawOffline();
}
const openSafely = (l, t) => open(l, t).catch(() => fail('Lotul nu s-a încărcat. Verifică internetul și încearcă din nou.'));

async function load(path) {
  const response = await fetch(path, { cache: 'no-cache' });
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return response.json();
}

/* ---- Offline: the MP3s of a lot are kept whole in the cache "gva-audio", its word list in "gva-page" ---- */
const canSave = 'caches' in window && 'serviceWorker' in navigator;
let saving = null;   // the lot being downloaded

async function savedAudio(l, t) {
  if (!canSave) return null;
  try { return await (await caches.match(file(l, t), { cacheName: 'gva-audio' }))?.blob() ?? null; } catch { return null; }
}
async function isSaved(l) { return !!(await savedAudio(l, 'learn') && await savedAudio(l, 'test')); }

async function drawOffline() {
  const l = lot, b = $('offline');
  if (!canSave) return;
  const saved = await isSaved(l);
  if (l !== lot || saving === l) return;
  b.hidden = false;
  b.disabled = !!saving;
  b.textContent = saved ? 'Descărcat pentru offline · Șterge' : 'Descarcă lotul pentru offline (11 MB)';
  b.onclick = () => saved ? removeLot(l) : saveLot(l);
}

async function saveLot(l) {
  saving = l;
  $('offline').disabled = true;
  try {
    navigator.storage?.persist?.().catch(() => {});
    const cache = await caches.open('gva-audio');
    for (const [k, t] of ['learn', 'test'].entries()) {
      const response = await fetch(file(l, t), { cache: 'no-store' });
      if (response.status !== 200) throw new Error(`status ${response.status}`);
      const total = Number(response.headers.get('content-length')) || 1, reader = response.body.getReader(), chunks = [];
      let size = 0;
      for (let r; !(r = await reader.read()).done;) {
        chunks.push(r.value); size += r.value.length;
        if (l === lot) $('offline').textContent = `Se descarcă… ${Math.min(100, Math.round((k + Math.min(1, size / total)) * 50))}%`;
      }
      await cache.put(file(l, t), new Response(new Blob(chunks, { type: 'audio/mpeg' })));
    }
    await (await caches.open('gva-page')).add(list(l));
    await dropOldVersions();
    saving = null;
    if (l === lot && audio.paused) await open(l, track);   // from now on play the saved copy
  } catch {
    fail('Descărcarea nu a reușit. Verifică internetul și spațiul liber, apoi încearcă din nou.');
  }
  saving = null;
  drawOffline();
}

async function removeLot(l) {
  const cache = await caches.open('gva-audio');
  await Promise.all(['learn', 'test'].map(t => cache.delete(file(l, t))));
  drawOffline();
}

/** Files of a lot that was rebuilt since the download. */
async function dropOldVersions() {
  const keep = new Set(lots.flatMap(l => [file(l, 'learn'), file(l, 'test'), list(l)]).map(u => new URL(u, location.href).href));
  for (const cacheName of ['gva-audio', 'gva-page']) {
    const cache = await caches.open(cacheName);
    for (const request of await cache.keys()) if (request.url.includes('?v=') && !keep.has(request.url)) await cache.delete(request);
  }
}
if (canSave) navigator.serviceWorker.register('sw.js').catch(() => {});

/* ---- Icon on the desktop / home screen ---- */
const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
let installPrompt = null;
addEventListener('beforeinstallprompt', event => { event.preventDefault(); installPrompt = event; $('install').hidden = false; });
addEventListener('appinstalled', () => { $('install').hidden = true; });
$('install').onclick = () => { installPrompt?.prompt(); installPrompt = null; $('install').hidden = true; };
// iPhone and iPad have no install button for pages, only the Share menu.
$('install-ios').hidden = installed || !('standalone' in navigator) || navigator.maxTouchPoints < 2;

function applyRate() {
  const rate = store.get('rate', 1);
  audio.defaultPlaybackRate = audio.playbackRate = rate;
  $('rate').textContent = `${String(rate).replace('.', ',')}×`;
}
function applyRepeat() {
  audio.loop = store.get('repeat', false);
  $('repeat').classList.toggle('on', audio.loop);
  $('repeat').setAttribute('aria-pressed', audio.loop);
}

audio.addEventListener('loadedmetadata', () => { if (wanted) audio.currentTime = wanted; show(); });
audio.addEventListener('timeupdate', () => {
  show();
  if (Math.abs(audio.currentTime - savedAt) > 3) { savedAt = audio.currentTime; store.set(positionKey(), savedAt); notePractice(); }
});
for (const event of ['play', 'pause', 'ended']) audio.addEventListener(event, () => {
  document.body.classList.toggle('playing', !audio.paused);
  $('play').setAttribute('aria-label', audio.paused ? 'Pornește' : 'Pauză');
  if (audio.paused && lot) store.set(positionKey(), audio.ended ? 0 : time());
});
audio.addEventListener('play', () => { playingSince = Date.now(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) drawPractised(); });   // «azi» may have become «ieri»
audio.addEventListener('error', () => fail('Fișierul audio nu s-a încărcat. Verifică internetul.'));
addEventListener('pagehide', () => { if (lot) store.set(positionKey(), audio.ended ? 0 : time()); });

$('play').onclick = () => audio.paused ? play() : audio.pause();
$('prev').onclick = previous;
$('next').onclick = next;
$('seek').oninput = e => seek(Number(e.target.value));
$('rate').onclick = () => { store.set('rate', RATES[(RATES.indexOf(audio.playbackRate) + 1) % RATES.length]); applyRate(); };
$('repeat').onclick = () => { store.set('repeat', !audio.loop); applyRepeat(); };
document.querySelectorAll('[data-track]').forEach(b => b.onclick = () => { if (lot && b.dataset.track !== track) openSafely(lot, b.dataset.track); });
if ('mediaSession' in navigator) {
  for (const [action, handler] of [['play', play], ['pause', () => audio.pause()], ['previoustrack', previous], ['nexttrack', next]])
    try { navigator.mediaSession.setActionHandler(action, handler); } catch { /* not supported */ }
}

/** The lot buttons of one kind; drawn before the lot is loaded, so that a saved lot can be chosen without internet. */
function drawLots(kind) {
  visible = lots.filter(l => kindOf(l) === kind);
  $('lots').replaceChildren(...visible.map(l => {
    const b = button(`Lot ${l.lot}`, () => { if (l !== lot) openSafely(l, track); });
    b.append(document.createElement('small'));
    b.classList.toggle('on', l === lot);
    return b;
  }));
  document.querySelectorAll('[data-kind]').forEach(b => {
    b.classList.toggle('on', b.dataset.kind === kind);
    b.setAttribute('aria-pressed', b.dataset.kind === kind);
  });
  drawPractised();
}
const byKey = key => lots.find(l => keyOf(l) === String(key));
document.querySelectorAll('[data-kind]').forEach(b => b.onclick = () => {
  const kind = b.dataset.kind;
  if (visible.length && kindOf(visible[0]) === kind) return;
  drawLots(kind);
  if (!lot || kindOf(lot) !== kind) openSafely(byKey(store.get(`last:${kind}`)) ?? visible[0], track);
});

applyRate(); applyRepeat();
load('lots/index.json').then(all => {
  lots = all;
  $('kinds').hidden = new Set(lots.map(kindOf)).size < 2;
  const last = store.get('last', {});
  const first = byKey(last.lot) ?? lots[0];
  drawLots(kindOf(first));
  return openSafely(first, last.track === 'test' ? 'test' : 'learn');
}).catch(() => fail('Lista de loturi nu s-a încărcat. Reîncarcă pagina.'));
