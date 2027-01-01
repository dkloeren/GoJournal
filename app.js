'use strict';
// Der Kern dieser App speichert in IndexedDB. Ein Kern ohne das würde leer starten und Daten verdecken.
if (typeof bigStore !== 'function') { document.body.textContent = 'Falscher Kern: Bitte App aktualisieren. Deine Daten sind unverändert.'; throw new Error('core ohne bigStore'); }
const blank = () => ({ id: uid(), date: today(), title: '', text: '' });
const testDraft = () => ({ id: uid(), date: today(), title: 'Testeintrag',
  text: 'Heute war ich mit Yannik in der Boulder Welt. Danach haben wir Lea im Lindenweg 12 besucht. Herr Sommer hat angerufen, am 14. März fahren wir zur Zugspitze.' });
const draft = () => Go.get(Go.key('draft'), null) || (Go.db.test ? testDraft() : blank());
const setDraft = d => Go.put(Go.key('draft'), d);
const settings = () => ({ vault: '', folder: 'Journal', shortcut: 'GoJournal Korrektur', prompt: false, ...Go.db.settings });
let run = null;      // aktueller Anonymisierungs-Durchlauf
let skipped = [];    // in dieser Sitzung abgelehnte Vorschläge
const open = v => { Go.open = v; Go.render(); };
const back = () => actionbar(ibtn('back', 'Zurück zum Diktat', () => { run = null; open(null); }));
document.head.append(el('style', {}, 'textarea { font:inherit; color:inherit; } textarea.journal { font-size:17px; flex:1 0 30dvh; } #toast { bottom:calc(270px + env(safe-area-inset-bottom)); }'));
// Erklärungen nur auf Wunsch, als Blase
const info = text => ibtn('info', 'Erklärung', () => say(text));
const heading = (text, help) => row(el('h2', { className: 'grow' }, text), info(help));

// ---------- Sprachbefehle ----------
// sicher: gilt überall. lose: häufige Hörfehler, nur wenn der Befehl für sich steht (Satzzeichen oder Rand davor und danach).
const BREAK_COMMANDS = [
  ['section', '(?:neue[rnsm]?|neu|nächste[rn]?) ?(?:ab ?schnitt|abschnit|abschritt|absatz)', '(?:neue[rnsm]?|neu) ?(?:ausschnitt|abschied|aufschnitt|umsatz)'],
  ['bullet', '(?:neue[rnsm]?|neu|nächste[rn]?) ?(?:stich|strich|stick|stift) ?-?(?:punkt|punk|bunt)|(?:neuer )?(?:spiegelstrich|aufzählungspunkt)', '(?:neue[rnsm]?|neu) ?(?:stich|strich|stichwort|standpunkt|tief ?punkt)'],
  ['line', '(?:neue[rn]?|neu|nächste) ?zeile[n]?', '(?:neue[rn]?|neu|neun) ?(?:ziele|zeil|teile|seile|zelle|säule)'],
];
const COMMAND_RE = new RegExp(BREAK_COMMANDS.map(([, sure, loose]) =>
  `((?<![\\p{L}])(?:${sure})(?![\\p{L}])|(?<=^|[.!?,;:\\n]\\s*)(?:${loose})(?=\\s*(?:[.!?,;:\\n]|$)))`).join('|'), 'giu');
// Hörfehler der Umbruch-Befehle auf die feste Form bringen.
const normalize = chunk => chunk.replace(COMMAND_RE, (m, section, bullet) => section ? 'neuer Absatz' : bullet ? 'neuer Stichpunkt' : 'neue Zeile');
const join = (a, b) => !b ? a : a && !/\s$/.test(a) ? `${a} ${b}` : a + b;
const isBullet = text => /(^|\n)- [^\n]*$/.test(text);
// Hängt Gesprochenes an; Befehle wirken wie Tasten (neue Zeile im Stichpunkt = neuer Stichpunkt).
function speak(before, chunk) {
  let out = before, last = 0, broke = false;
  const add = t => {
    if (broke) t = t.replace(/^[\s.,;:]+/, '').replace(/^\p{Ll}/u, c => c.toUpperCase());
    if (!t.trim()) return;
    out += (out && !/\s$/.test(out) && !/^[\s.,;:!?]/.test(t) ? ' ' : '') + t;
    broke = false;
  };
  for (const m of chunk.matchAll(COMMAND_RE)) {
    add(chunk.slice(last, m.index));
    const kind = BREAK_COMMANDS[m.slice(1).findIndex(Boolean)][0];
    const bullet = kind === 'bullet' || kind === 'line' && isBullet(out);
    out = out.replace(/[ \t]*,?[ \t]*$/, '').replace(/\n- $/, '');
    out += (kind === 'section' ? '\n\n' : out || bullet ? '\n' : '') + (bullet ? '- ' : '');
    last = m.index + m[0].length; broke = true;
  }
  add(chunk.slice(last));
  return out;
}
// Enter auf der Tastatur: im Stichpunkt den nächsten beginnen, ein leerer Stichpunkt endet.
function enterKey(e) {
  if (!['insertLineBreak', 'insertParagraph'].includes(e.inputType)) return;
  const ta = e.target, at = ta.selectionStart, line = ta.value.slice(0, at).split('\n').pop();
  if (!line.startsWith('- ')) return;
  e.preventDefault();
  if (line === '- ') ta.setRangeText('', at - 2, at, 'end'); else ta.setRangeText('\n- ', at, ta.selectionEnd, 'end');
  ta.dispatchEvent(new Event('input'));
}

async function copy(text, note) {
  try { await navigator.clipboard.writeText(text); if (note) say(note); return true; }
  catch { say('Kopieren ist in dieser Ansicht nicht möglich. Bitte den Text markieren und kopieren.'); return false; }
}
const dayName = d => `${d} (${new Date(d + 'T12:00').toLocaleDateString('de-DE', { weekday: 'short' }).replace('.', '')}.)`;
const body = d => `${d.title ? `## ${d.title}\n\n` : ''}${d.text.trim()}\n`;
const markdown = d => `---\ndate: ${d.date}\ntags: [journal]\n---\n\n${body(d)}`;
const clean = s => s.replace(/[\\/:*?"<>|#^[\]]/g, '-');
const names = s => s.split(',').map(x => x.trim()).filter(Boolean);
// Ein Tag = eine Notiz: die erste Übergabe legt Ziel und Namen fest, spätere hängen dort an.
const target = d => Go.db.days[d.date] || {
  vault: d.vault ?? names(settings().vault)[0] ?? '', folder: d.folder ?? names(settings().folder)[0] ?? '', file: d.file || dayName(d.date),
};
const fileName = d => clean(target(d).file);

function store(d) {
  if (!d.text.trim()) { say('Noch kein Text.'); return false; }
  const i = Go.db.entries.findIndex(e => e.id === d.id);
  i < 0 ? Go.db.entries.push({ ...d }) : Go.db.entries[i] = { ...d };
  setDraft(d); Go.save();
  return true;
}

function toObsidian(d) {
  const send = async () => {
    const t = target(d), again = !!Go.db.days[d.date];
    if (!store(d) || !await copy(again ? '\n' + body(d) : markdown(d))) return;
    d.sentAt = Date.now(); Go.db.days[d.date] = t; store(d);
    const q = [t.vault && 'vault=' + encodeURIComponent(t.vault),
      'file=' + encodeURIComponent([t.folder.replace(/^\/|\/$/g, ''), clean(t.file)].filter(Boolean).join('/')), 'clipboard', 'append=true'];
    location.href = 'obsidian://new?' + q.filter(Boolean).join('&');
  };
  d.sentAt ? ask('Dieser Eintrag wurde schon übergeben. Noch einmal an die Notiz anhängen?', send) : send();
}

function saveSheet() {
  sheet('Speichern', (close, redraw) => {
    const d = draft(), s = settings(), t = target(d), fixed = Go.db.days[d.date];
    const choose = (key, label, list) => list.length > 1 ? field(label, (() => {
      const x = select(key, list, t[key]); x.onchange = () => { d[key] = x.value; setDraft(d); }; return x;
    })()) : null;
    const done = fn => () => { close(); fn(); };
    return [
      fixed ? [row(dim(`Wird an die Notiz „${t.file}“ dieses Tages angehängt.`), btn('Anderes Ziel', () => { delete Go.db.days[d.date]; Go.save(); redraw(); }))] : [
        field('Dateiname', input('file', { value: d.file || '', placeholder: dayName(d.date), onchange: e => { d.file = e.target.value.trim(); setDraft(d); } })),
        choose('vault', 'Vault', names(s.vault)), choose('folder', 'Ordner', names(s.folder)),
      ],
      btn('In Obsidian', done(() => toObsidian(d)), 'primary'),
      row(btn('Kopieren', done(() => { if (store(d)) copy(markdown(d), 'Kopiert.'); }), 'grow'), btn('Als .md teilen', done(() => shareFile(d)), 'grow')),
      btn('Nur in der App', done(() => { if (store(d)) toast('Gespeichert'); })),
    ];
  });
}

async function shareFile(d) {
  if (!store(d)) return;
  const file = new File([markdown(d)], fileName(d) + '.md', { type: 'text/markdown' });
  if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file] }); } catch { /* abgebrochen */ } }
  else copy(markdown(d), 'Teilen ist hier nicht möglich. Der Text liegt in der Zwischenablage.');
}

// Spracherkennung (Safari). mic: null = aus, sonst die laufende Aufnahme.
let mic = null, micNote = '';
const micLabel = () => !mic ? 'Aufnahme' : mic.stopping ? '…' : 'Stopp';

function paintMic() {
  const b = document.getElementById('mic');
  document.body.classList.toggle('recording', !!mic && !mic.stopping);
  if (b) { b.replaceChildren(icon(mic ? 'pause' : 'mic'), micLabel()); document.getElementById('micinfo').textContent = mic?.live || micNote; }
}

// Angesagte Satzzeichen und Umbrüche. Nach Artikeln u. Ä. bleiben „Punkt“ und „Komma“ normale Wörter.
const COMMANDS = /(?<![\p{L}\p{N}-])(neue[rn]? (?:Satz|Absatz|Zeile|Stichpunkt)|Fragezeichen|Ausrufezeichen|Doppelpunkt|Semikolon|Komma|Punkt)(?![\p{L}\p{N}-])/giu;
const MARKS = { komma: ',', punkt: '.', satz: '.', fragezeichen: '?', ausrufezeichen: '!', doppelpunkt: ':', semikolon: ';' };
const LITERAL = /(?<!\p{L})(der|die|das|den|dem|des|ein|eine|einen|einem|einer|am|im|zum|beim|vom|kein|keinen|dieser|diesen|diesem|jeder|jeden|erste[rn]?|letzte[rn]?|wichtige[rn]?|gute[rn]?|wunde[rn]?|springende[rn]?) $/iu;

// Hängt das Gehörte an den Text davor an und führt die Befehle darin aus.
function dictate(before, heard) {
  let out = before, command = false;
  heard.split(COMMANDS).forEach((part, i) => {
    if (i % 2) {
      const word = part.toLowerCase().split(' ').pop();
      const literal = (word === 'punkt' || word === 'komma') && !part.includes(' ') && LITERAL.test(out + ' ');
      if (literal) { out = join(out, part); command = false; return; }
      command = true;
      const br = { zeile: 0, stichpunkt: 1, absatz: 2 }[word];
      if (br !== undefined) { out = BREAKS[br][1](out).join(''); return; }
      const b = out.replace(/[ \t]+$/, '');
      // Safari setzt manchmal selbst ein Zeichen: nicht verdoppeln
      if (!b || b.endsWith('\n') || b.endsWith('-')) return;
      if (word === 'satz' && /[.!?]$/.test(b)) { out = b; return; }
      out = b.replace(/[.,;:!?]$/, '') + MARKS[word];
      return;
    }
    let t = part.trim();
    if (command) t = t.replace(/^[.,;:!?]+\s*/, '');
    if (!t) return;
    if (command && /\d,$/.test(out) && /^\d/.test(t)) { out += t; command = false; return; } // „3 Komma 5“
    if (!out || /([.!?]|\n|(^|\n)- )\s*$/.test(out)) t = t[0].toUpperCase() + t.slice(1);
    out = join(out, t);
    command = false;
  });
  return out;
}

// Rückgängig: Stand vor jedem diktierten Abschnitt oder Umbruch.
let history = [];
const remember = ta => { history.push([ta.value, ta.selectionStart]); if (history.length > 50) history.shift(); };
function undo(ta) {
  const last = history.pop();
  if (!last) return;
  ta.value = last[0]; ta.selectionStart = ta.selectionEnd = last[1];
  ta.dispatchEvent(new Event('input'));
}
// Schon einmal bestätigte Hörfehler gleich richtig schreiben.
const fixNames = text => (Go.db.list || []).reduce((t, e) =>
  (e.aliases || []).reduce((u, a) => u.replace(wordRe(a, 'i'), () => e.term), t), text);

// Wachbleiben und Signalton
let wake = null, audio = null;
async function stayAwake(on) {
  try {
    if (on) { const w = await navigator.wakeLock?.request('screen'); if (mic) wake = w; else w?.release(); }
    else { const w = wake; wake = null; await w?.release(); }
  } catch { /* nicht verfügbar */ }
}
function prepareSound() {
  try { audio ||= new (window.AudioContext || window.webkitAudioContext)(); audio.resume(); } catch { audio = null; }
}
function beep() {
  try {
    audio.resume();
    [[660, 0], [440, .25]].forEach(([freq, at]) => {
      const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + at;
      o.frequency.value = freq; g.gain.value = .25;
      o.connect(g).connect(audio.destination); o.start(t); o.stop(t + .2);
    });
  } catch { /* ohne Ton */ }
}

function addSpoken(id, text) {
  text = text.trim();
  const d = draft();
  if (!text || d.id !== id) return;
  const ta = document.querySelector('textarea.journal');
  const strike = /(^|\s)streiche? das[.!]?$/i;
  const cancel = strike.test(text);
  text = fixNames(text.replace(strike, '').trim());
  if (cancel) { if (!text && ta) undo(ta); return; } // „… streich das“ verwirft den laufenden Abschnitt
  if (ta) remember(ta);
  if (ta) insertAtCursor(ta, (before, after) => {
    const out = dictate(before, normalize(text));
    return [out, /^[\p{L}\p{N}]/u.test(after) && !/\s$/.test(out) ? ' ' : ''];
  });
  else { d.text = dictate(d.text, normalize(text)); delete d.sentAt; setDraft(d); }
}

// Fügt an der Schreibmarke ein (ohne Antippen des Textes ist das das Ende). make liefert [Text davor, Einschub].
function insertAtCursor(ta, make) {
  const atEnd = ta.selectionEnd === ta.value.length;
  const after = ta.value.slice(ta.selectionEnd);
  const [before, piece] = make(ta.value.slice(0, ta.selectionStart), after);
  ta.value = before + piece + (/[\n ]$/.test(piece) ? after.replace(/^[ \t]+/, '') : after);
  ta.selectionStart = ta.selectionEnd = before.length + piece.length;
  ta.dispatchEvent(new Event('input'));
  if (atEnd) ta.scrollTop = ta.scrollHeight;
}

const BREAKS = [
  ['↵ Zeile', before => { // im Stichpunkt wie Enter: nächster Stichpunkt
    const b = before.replace(/[ \t]+$/, '');
    return isBullet(before) ? [b, /(^|\n)-$/.test(b) ? ' ' : '\n- '] : [b, '\n']; }],
  ['• Punkt', before => { const b = before.replace(/[ \t]+$/, ''); return [b, (!b || b.endsWith('\n') ? '' : '\n') + '- ']; }],
  ['¶ Absatz', before => { const b = before.replace(/(^|\n)- *$/, '').replace(/\s+$/, '');
    return [b, b ? '\n\n' : '']; }], // ein leerer Stichpunkt fällt dabei weg
];
const breakKeys = () => {
  const ta = () => document.querySelector('textarea.journal');
  const key = (label, onclick, props = {}) => el('button', { type: 'button', className: 'btn', ...props,
    onmousedown: e => e.preventDefault(), onclick }, label); // Schreibmarke und Tastatur bleiben, wie sie sind
  return [
    key('↶', () => { mic?.flush(); undo(ta()); }, { 'aria-label': 'Rückgängig' }),
    ...BREAKS.map(([label, make]) => key(label, () => { mic?.flush(); remember(ta()); insertAtCursor(ta(), make); })),
  ];
};
// Feste Leiste über den Tabs, nur im Diktat.
function paintDock(show) {
  let dock = document.getElementById('dock');
  if (!dock) document.getElementById('bar').before(dock = el('div', { id: 'dock', className: 'breaks' }));
  dock.hidden = !show;
  if (!show) return;
  dock.replaceChildren(...breakKeys());
}

function toggleMic(d) {
  if (mic) { mic.stopping ? mic.end() : mic.stop(); return; }
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const failed = 'Spracherkennung klappt hier nicht. Bitte das 🎤 der Tastatur benutzen.';
  if (!SR) { micNote = failed; return paintMic(); }
  setDraft(d); prepareSound();
  if (navigator.audioSession) navigator.audioSession.type = 'auto';
  const m = mic = { live: 'Ich höre zu …', stopping: false };
  let r, pending = '', silent = 0, open = [], taken = [];
  m.end = (note = '') => {
    if (mic !== m) return;
    clearTimeout(m.timer); addSpoken(d.id, pending); pending = '';
    mic = null; micNote = note; r.onresult = r.onend = r.onerror = null; r.abort(); paintMic(); stayAwake(false);
    if (note && !m.stopping) { // nicht selbst gestoppt: Ton und Meldung
      beep();
      dialog(note, [['Später', ''], ['Weiter aufnehmen', 'primary', () => { micNote = ''; toggleMic(draft()); }]]);
    }
  };
  // Vor einem Umbruch das schon Gehörte übernehmen und merken, damit es nicht doppelt ankommt.
  m.flush = () => {
    addSpoken(d.id, pending); pending = '';
    open.forEach(([i, words]) => { taken[i] = words; });
    open = []; m.live = 'Ich höre zu …'; paintMic();
  };
  m.stop = () => {
    m.stopping = true; r.stop(); paintMic();
    m.timer = setTimeout(m.end, 5000); // falls Safari das Ende nie meldet
  };
  const listen = () => {
    r = new SR(); open = []; taken = [];
    Object.assign(r, { lang: 'de-DE', continuous: true, interimResults: true });
    r.onresult = e => {
      silent = 0; pending = ''; open = [];
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const words = e.results[i][0].transcript.trim().split(/\s+/);
        const t = words.slice(taken[i] || 0).join(' ');
        if (e.results[i].isFinal) addSpoken(d.id, t);
        else { pending = join(pending, t); open.push([i, words.length]); }
      }
      m.live = pending || 'Ich höre zu …'; paintMic();
    };
    r.onerror = e => { if (['not-allowed', 'service-not-allowed', 'audio-capture', 'network'].includes(e.error)) m.end(failed); };
    // Safari beendet nach Sprechpausen selbst; dann neu starten, aber nicht endlos.
    r.onend = () => {
      addSpoken(d.id, pending); pending = ''; open = [];
      if (m.stopping) m.end();
      else if (++silent > 12) m.end('Aufnahme nach längerer Stille beendet.');
      else try { listen(); } catch { m.end('Aufnahme beendet. Zum Weitersprechen erneut tippen.'); }
    };
    r.start();
  };
  try { listen(); } catch { m.end(failed); }
  if (mic) stayAwake(true);
  paintMic();
}

// Während der Aufnahme stoppt jeder andere Knopf zuerst das Mikrofon, damit kein Text verloren geht.
document.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!mic || !b || b.id === 'mic' || b.closest('dialog, .breaks')) return;
  e.preventDefault(); e.stopPropagation();
  if (!mic.stopping) mic.stop();
  micNote = 'Aufnahme wird beendet. Danach bitte noch einmal tippen.';
}, true);
document.addEventListener('visibilitychange', () => { if (document.hidden) mic?.end('Aufnahme beendet.'); });

const QUESTIONS = ['Was war heute das Beste?', 'Was hat dich beschäftigt?', 'Worauf bist du stolz?', 'Was hast du gelernt?', 'Mit wem hattest du eine gute Zeit?', 'Was nimmst du dir für morgen vor?'];
function write() {
  const d = draft();
  const date = input('date', { type: 'date', value: d.date, onchange: e => { d.date = e.target.value || today(); setDraft(d); Go.render(); } });
  const title = input('title', { placeholder: 'Titel (optional)', value: d.title, oninput: e => { d.title = e.target.value; setDraft(d); } });
  const text = el('textarea', { className: 'journal', 'aria-label': 'Journaltext', placeholder: 'Aufnehmen oder tippen …',
    value: d.text, oninput: e => { if (e.isTrusted) history = []; d.text = e.target.value; delete d.sentAt; setDraft(d); } });
  text.addEventListener('beforeinput', enterKey);
  const need = fn => () => { d.text.trim() ? fn() : say('Noch kein Text.'); };
  const step = (label, fn) => el('button', { type: 'button', className: 'btn grow', onclick: need(fn) }, label);
  const fresh = () => {
    const saved = Go.db.entries.find(e => e.id === d.id);
    setDraft(blank()); skipped = []; history = []; Go.render();
    if (d.text.trim() && saved?.text !== d.text) toast('Entwurf verworfen', () => { setDraft(d); Go.render(); });
  };
  return [
    row(el('h1', { className: 'grow' }, 'Diktat'), info('Befehle beim Sprechen: „Punkt“, „Komma“, „Fragezeichen“, „neuer Satz“, „neue Zeile“, „neuer Stichpunkt“, „neuer Absatz“ oder „neuer Abschnitt“, „streich das“. In einem Stichpunkt beginnt „neue Zeile“ den nächsten. Die Aufnahme nutzt die Spracherkennung von Safari, dabei kann Audio an Apple gehen. Beim Tastatur-Mikrofon setzt „Korrigieren“ die Befehle um.')),
    el('div', { className: 'cols' }, date, title),
    settings().prompt ? dim(QUESTIONS[new Date(d.date).getDate() % QUESTIONS.length]) : null,
    text,
    el('div', { id: 'micinfo', className: 'dim', role: 'status' }, mic?.live || micNote),
    row(step('1 Korrigieren', () => open('fix')), step('2 Speichern', saveSheet),
      step('3 KI', () => { run = { extra: [], keep: new Set(), seed: Math.floor(Math.random() * 900), task: 'Zusammenfassen' }; open('anon'); })),
    actionbar(ibtn('plus', 'Neuer Eintrag', fresh, 'tall'),
      window.GO_ARTIFACT ? null : el('button', { type: 'button', id: 'mic', className: 'btn mic grow tall', onclick: () => { micNote = ''; toggleMic(d); } }, icon(mic ? 'pause' : 'mic'), micLabel())),
  ];
}

function fix() {
  const d = draft();
  const std = STD_TERMS.filter(t => t.length >= 6 && !t.includes(' ')).map(term => ({ term, aliases: [] }));
  const spoken = speak('', d.text);
  const hits = suggest(d.text, [...Go.db.list, ...std]).filter(h => !skipped.includes(h.heard + '>' + h.term));
  const accept = h => {
    d.text = replaceWord(d.text, h.heard, h.term); delete d.sentAt; setDraft(d);
    const heard = h.heard.toLowerCase();
    if (Go.db.list.includes(h.entry)) h.entry.aliases = [...new Set([...(h.entry.aliases || []), heard])]; // merkt sich den Hörfehler
    else Go.db.list.push({ id: uid(), term: h.term, kind: 'Begriff', aliases: [heard] });
    Go.save(); Go.render();
  };
  return [
    back(), h1('Korrigieren'),
    spoken !== d.text.trim() && d.text.search(COMMAND_RE) >= 0 ? btn('Sprachbefehle umsetzen', () => {
      const old = d.text; d.text = spoken; delete d.sentAt; setDraft(d); Go.render();
      toast('Befehle umgesetzt', () => { d.text = old; setDraft(d); Go.render(); });
    }, 'primary') : null,
    hits.map(h => card(`${h.heard} → ${h.term}`, h.alias ? 'Schon einmal bestätigt' : 'Klingt ähnlich', null,
      btn('Ja', () => accept(h), 'primary'), btn('Nein', () => { skipped.push(h.heard + '>' + h.term); Go.render(); }))),
    hits.length ? null : dim('Keine Vorschläge (mehr). Neue Namen kannst du im Reiter „Liste“ eintragen.'),
    h2('Text'), el('div', { className: 'preview' }, d.text),
    heading('Apple-KI (experimentell)', `Braucht den Kurzbefehl „${settings().shortcut}“ (Anleitung unter Mehr). Der Text bleibt auf dem iPhone, wenn dort „Auf dem Gerät“ gewählt ist.`),
    btn('An Kurzbefehl senden', async () => {
      const terms = Go.db.list.map(e => e.term).join(', ');
      const prompt = `Korrigiere nur Hörfehler, Rechtschreibung und Zeichensetzung in diesem diktierten Journaltext. Ändere weder Inhalt noch Stil. Richtige Schreibweisen von Namen und Begriffen: ${terms || '-'}. Gib nur den korrigierten Text zurück.\n\n${d.text}`;
      if (await copy(prompt)) location.href = 'shortcuts://run-shortcut?name=' + encodeURIComponent(settings().shortcut) + '&input=clipboard';
    }),
    answerBox('Ergebnis des Kurzbefehls hier einfügen', value => [
      btn('Text damit ersetzen', () => {
        const v = value(), old = d.text; if (!v) return;
        d.text = v; delete d.sentAt; setDraft(d); Go.render();
        toast('Text ersetzt', () => { d.text = old; setDraft(d); Go.render(); });
      }),
    ]),
  ];
}

function answerBox(label, actions) {
  const a = el('textarea', { 'aria-label': label, placeholder: label });
  return [a, actions(() => a.value.trim())];
}

const TASKS = {
  Zusammenfassen: 'Fasse den folgenden Journaleintrag auf Deutsch kurz zusammen.',
  Verbessern: 'Verbessere den folgenden Journaleintrag sprachlich, ohne den Inhalt zu ändern.',
  'Nur Text': '',
};
function anon() {
  const d = draft();
  const a = anonymize(d.text, Go.db.list, run.extra, run.keep, run.seed);
  const mark = word => dialog(`„${word}“ anonymisieren und in die Liste aufnehmen als …`,
    [...['Name', 'Ort', 'Begriff'].map(kind => [kind, 'primary', () => {
      run.keep.delete(word.toLowerCase());
      if (!Go.db.list.some(e => e.term.toLowerCase() === word.toLowerCase())) { Go.db.list.push({ id: uid(), term: word, kind, aliases: [] }); Go.save(); }
      Go.render();
    }]), ['✕', '']]);
  const pieces = a.parts.map(p => isText(p)
    ? p.split(/([\p{L}\p{N}-]+)/u).map((s, i) => i % 2 ? el('span', { className: 'word-tap', onclick: () => mark(s) }, s) : s)
    : el('span', { className: 'token', title: p.str, onclick: () => ask(`${p.token} steht für „${p.str}“. Diesmal im Klartext lassen?`, () => { run.keep.add(p.str.toLowerCase()); Go.render(); }) }, p.token));
  const head = TASKS[run.task];
  const out = head ? `${head} Platzhalter in eckigen Klammern (z. B. [PERSON_123]) unverändert übernehmen.\n\n${a.text}` : a.text;
  const saved = Go.get(Go.key('map'), null);
  const restored = el('div');
  return [
    back(), h1('Anonymisieren'),
    row(el('div', { className: 'card warn grow' }, 'Bitte prüfen'), info('Unbekannte Namen und Orte findet die App nicht sicher. Wort antippen zum Anonymisieren, Platzhalter antippen zum Freigeben.')),
    AMBIGUOUS.some(w => a.text.split(/[^\p{L}]+/u).includes(w)) ? dim('Doppeldeutig, nicht ersetzt: ' + AMBIGUOUS.filter(w => a.text.split(/[^\p{L}]+/u).includes(w)).join(', ') + '. Antippen, falls gemeint.') : null,
    el('div', { className: 'preview' }, pieces),
    seg(Object.keys(TASKS), run.task, t => { run.task = t; Go.render(); }),
    btn('Anonymen Text kopieren', async () => {
      if (await copy(out, 'Kopiert. In der Claude-App einfügen und die Antwort unten zurückholen.')) Go.put(Go.key('map'), { id: d.id, map: a.map });
    }, 'primary'),
    h2('Antwort der KI'),
    saved?.id === d.id ? [
      answerBox('Antwort hier einfügen', value => btn('Namen zurücksetzen', () => {
        if (!value()) return;
        const result = restore(value(), saved.map);
        restored.replaceChildren(el('div', { className: 'form' }, el('div', { className: 'preview' }, result),
          btn('An den Eintrag anhängen', () => { d.text = `${d.text.trim()}\n\n### KI (${run.task})\n${result}`; delete d.sentAt; run = null; setDraft(d); open(null); }, 'primary'),
          btn('Kopieren', () => copy(result, 'Kopiert.'))));
      })), restored,
    ] : dim('Erst den anonymen Text kopieren. Die Zuordnung bleibt auf dem Gerät.'),
  ];
}

function entries() {
  const box = el('div', { className: 'form' });
  const draw = q => box.replaceChildren(...[...Go.db.entries].sort((a, b) => b.date.localeCompare(a.date))
    .filter(e => (e.title + ' ' + e.text).toLowerCase().includes(q))
    .map(e => card(`${fmtDate(e.date)}${e.title ? ' · ' + e.title : ''}`, e.text.slice(0, 90) + (e.text.length > 90 ? ' …' : ''),
      () => { setDraft({ ...e }); skipped = []; history = []; Go.go('write'); },
      del('Eintrag löschen', () => Go.change('Eintrag gelöscht (Obsidian bleibt)', () => { Go.db.entries = Go.db.entries.filter(x => x.id !== e.id); })))));
  let timer;
  const search = input('q', { type: 'search', placeholder: 'Suchen', oninput: e => { clearTimeout(timer); timer = setTimeout(() => draw(e.target.value.toLowerCase()), 250); } });
  draw('');
  return [h1('Einträge'), search, box, Go.db.entries.length ? null : dim('Noch keine Einträge.')];
}

function listView() {
  const e = Go.db.list.find(x => x.id === Go.open);
  if (e) return [
    h1('Eintrag'), actionbar(ibtn('back', 'Zurück zur Liste', () => open(null))),
    form([
      field('Richtige Schreibweise', input('term', { value: e.term, required: true })),
      field('Art', select('kind', Object.keys(KINDS), e.kind)),
      field('Typische Hörfehler (mit Komma)', input('aliases', { value: (e.aliases || []).join(', '), autocapitalize: 'off' })),
    ], 'Speichern', v => { Object.assign(e, { term: v.term, kind: v.kind, aliases: v.aliases.split(',').map(s => s.trim()).filter(Boolean) }); Go.save(); open(null); }),
    btn('Löschen', () => Go.change('Eintrag gelöscht', () => { Go.db.list = Go.db.list.filter(x => x.id !== e.id); Go.open = null; }), 'danger'),
  ];
  return [
    row(el('h1', { className: 'grow' }, 'Liste'), info(`Deine Namen, Orte, Adressen und Begriffe. Fest eingebaut sind außerdem ${STD_TERMS.length} Kletterbegriffe (bleiben stehen), ${STD_PLACES.length} Orte und ${STD_NAMES.length} Vornamen (werden ersetzt).`)),
    form([row(el('div', { className: 'grow' }, input('term', { placeholder: 'Neuer Eintrag', required: true })), select('kind', Object.keys(KINDS)))], 'Hinzufügen',
      v => { Go.db.list.push({ id: uid(), term: v.term, kind: v.kind, aliases: [] }); Go.save(); Go.render(); }),
    [...Go.db.list].sort((a, b) => a.term.localeCompare(b.term, 'de')).map(x => card(x.term, [x.kind, ...(x.aliases || [])].join(' · '), () => open(x.id), dim('›'))),
  ];
}

function settingsView() {
  const s = settings();
  const set = (k, v) => { Go.db.settings = { ...Go.db.settings, [k]: v }; Go.save(); };
  return [
    heading('Obsidian', 'Eine Web-App kann den Vault nicht durchsuchen. Trage Vaults und Ordner deshalb einmal ein, mehrere mit Komma. Beim Speichern wählst du dann aus. Alle Einträge eines Tages landen in derselben Notiz.'),
    form([
      field('Vaults (leer = zuletzt geöffneter)', input('vault', { value: s.vault })),
      field('Ordner im Vault', input('folder', { value: s.folder })),
      field('Name des Kurzbefehls (Apple-KI)', input('shortcut', { value: s.shortcut })),
    ], 'Einstellungen speichern', v => { Object.entries(v).forEach(([k, x]) => set(k, x)); toast('Gespeichert'); }),
    el('label', { className: 'card' }, el('span', { className: 'grow' }, 'Leitfrage anzeigen'),
      el('input', { type: 'checkbox', className: 'check', checked: s.prompt, onchange: e => set('prompt', e.target.checked) })),
    heading('Anleitungen', 'Kurzbefehl für Apple-KI: In „Kurzbefehle“ neu anlegen, mit dem Namen von oben. 1. Aktion „Modell verwenden“, Modell „Auf dem Gerät“, als Anfrage die Kurzbefehleingabe. 2. Aktion „In die Zwischenablage kopieren“ mit der Antwort. Diktat verbessern: Namen als Kontakte mit phonetischem Vornamen anlegen und unter Einstellungen › Allgemein › Tastatur › Textersetzung Kürzel anlegen.'),
  ];
}

Go.start({
  name: 'GoJournal',
  version: '0.6.0',
  changelog: [['0.6.0', '2027-01-01', 'Aufnahme-Knopf unten, drei Schritte, Hörfehler bei Befehlen, eine Notiz je Tag, Vaults und Ordner wählbar, Standardlisten, Leitfrage.'], ['0.5.0', '2027-01-01', 'Feste Leiste mit Rückgängig, „streich das“, Bildschirm bleibt an, Signal beim Stopp, Namenskorrektur, mehr Speicher.'], ['0.4.0', '2027-01-01', 'Angesagte Satzzeichen, Zeilen, Absätze und Stichpunkte werden umgesetzt.'], ['0.3.0', '2027-01-01', 'Schmale Tab-Leiste nur mit Icons. Knöpfe für Zeilenumbruch, Stichpunkt und Absatz.'], ['0.2.0', '2027-01-01', 'Großer Aufnahme-Knopf mit Spracherkennung und Live-Anzeige.'], ['0.1.0', '2027-01-01', 'Erste Version: Diktat, Korrektur mit eigener Liste, Obsidian-Übergabe, Anonymisierung mit Rückersetzung.']],
  empty: () => ({ entries: [], list: [], settings: {}, days: {} }),
  testData: () => ({
    test: true,
    settings: {},
    entries: [{ id: uid(), date: day(Date.now() - 864e5), title: 'Test: Klettern', text: 'Mit Jannik draußen geklettert. Zwei neue Routen geschafft.' }],
    list: [['Jannik', 'Name', ['janik']], ['Lea', 'Name', []], ['Boulderwelt', 'Ort', []], ['Zugspitze', 'Ort', []]]
      .map(([term, kind, aliases]) => ({ id: uid(), term, kind, aliases })),
  }),
  valid: d => isList(d.entries, e => isText(e.date) && isText(e.text)) && isList(d.list, e => isText(e.term) && isText(e.kind)),
  onModeChange: () => { run = null; skipped = []; history = []; },
  settings: settingsView,
  onRender: tab => paintDock(tab === 'write' && !Go.open),
  tabs: [['write', 'mic', 'Diktat'], ['entries', 'list', 'Einträge'], ['list', 'star', 'Liste']],
  views: {
    write: () => Go.open === 'fix' ? fix() : Go.open === 'anon' && run ? anon() : write(),
    entries,
    list: listView,
  },
});
