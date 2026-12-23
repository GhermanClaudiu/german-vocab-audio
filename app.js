'use strict';
const $ = id => document.getElementById(id);
const audio = $('audio');
const store = {
  get(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode: nothing is kept */ } },
};
const RATES = [1, 0.8];
const name = lot => 'lot-' + String(lot).padStart(2, '0');
const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const german = w => `${w.article} ${w.singular}, die ${w.plural}`;

let lots = [], words = [], lot = null, track = 'learn', shown = '', wanted = 0, savedAt = 0, loadId = 0;

const positionKey = () => `position:${lot.lot}:${track}`;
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
  const state = `${lot.lot}:${track}:${i}:${answered}`;
  if (state === shown) return;
  shown = state;
  $('count').textContent = `${i + 1} din ${words.length}`;
  $('singular').textContent = `${w.article} ${w.singular}`;
  $('singular').className = w.article + (answered ? '' : ' hidden-answer');
  $('plural').textContent = `die ${w.plural}`;
  $('plural').className = answered ? '' : 'hidden-answer';
  $('ro').textContent = w.ro;
  document.querySelector('#words .current')?.classList.remove('current');
  $('words').children[i].firstChild.classList.add('current');
  [...$('jumps').children].forEach((b, k) => b.classList.toggle('on', k === Math.floor(i / 25)));
  if ('mediaSession' in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: answered ? `${german(w)} – ${w.ro}` : w.ro,
      artist: `Lot ${lot.lot} · ${track === 'learn' ? 'Învățare' : 'Test'}`,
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

function drawWords() {
  $('words').replaceChildren(...words.map((w, i) => {
    const li = document.createElement('li'), b = button('', () => { goTo(i); play(); });
    const de = document.createElement('span'), ro = document.createElement('span');
    de.textContent = track === 'learn' ? german(w) : w.ro;   // Test: the list must not give the answer away
    if (track === 'learn') { de.className = w.article; de.lang = 'de'; ro.textContent = w.ro; }
    b.append(de, ro); li.append(b);
    return li;
  }));
  const starts = words.map((_, i) => i).filter(i => i % 25 === 0);
  $('jumps').replaceChildren(...starts.map(i => button(`${i + 1}-${Math.min(i + 25, words.length)}`, () => goTo(i))));
}

async function open(newLot, newTrack) {
  const id = ++loadId, list = await load(`lots/${name(newLot.lot)}.json`);
  if (id !== loadId) return;   // another lot was tapped meanwhile
  if (lot) store.set(positionKey(), time());
  audio.pause();
  lot = newLot; track = newTrack; words = list; shown = '';
  wanted = store.get(positionKey(), 0);
  if (wanted > lot[track] - 1) wanted = 0;   // finished last time
  store.set('last', { lot: lot.lot, track });
  audio.src = `audio/${name(lot.lot)}-${track}.mp3`;
  audio.load();
  applyRate();
  $('seek').max = Math.floor(lot[track]);
  $('total').textContent = clock(lot[track]);
  [...$('lots').children].forEach((b, k) => b.classList.toggle('on', lots[k] === lot));
  document.querySelectorAll('[data-track]').forEach(b => {
    b.classList.toggle('on', b.dataset.track === track);
    b.setAttribute('aria-pressed', b.dataset.track === track);
    b.querySelector('small').textContent = `${Math.round(lot[b.dataset.track] / 60)} min`;
  });
  drawWords(); show(); fail('');
}
const openSafely = (l, t) => open(l, t).catch(() => fail('Lotul nu s-a încărcat. Verifică internetul și încearcă din nou.'));

async function load(path) {
  const response = await fetch(path, { cache: 'no-cache' });
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return response.json();
}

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
  if (Math.abs(audio.currentTime - savedAt) > 3) { savedAt = audio.currentTime; store.set(positionKey(), savedAt); }
});
for (const event of ['play', 'pause', 'ended']) audio.addEventListener(event, () => {
  document.body.classList.toggle('playing', !audio.paused);
  $('play').setAttribute('aria-label', audio.paused ? 'Pornește' : 'Pauză');
  if (audio.paused && lot) store.set(positionKey(), audio.ended ? 0 : time());
});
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

applyRate(); applyRepeat();
load('lots/index.json').then(list => {
  lots = list;
  $('lots').replaceChildren(...lots.map(l => button(`Lot ${l.lot}`, () => { if (l !== lot) openSafely(l, track); })));
  const last = store.get('last', {});
  return openSafely(lots.find(l => l.lot === last.lot) ?? lots[0], last.track === 'test' ? 'test' : 'learn');
}).catch(() => fail('Lista de loturi nu s-a încărcat. Reîncarcă pagina.'));
