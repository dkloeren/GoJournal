'use strict';
const blank = () => ({ id: uid(), date: today(), title: '', text: '' });
const testDraft = () => ({ id: uid(), date: today(), title: 'Testeintrag',
  text: 'Heute war ich mit Yannik in der Boulder Welt. Danach haben wir Lea im Lindenweg 12 besucht. Herr Sommer hat angerufen, am 14. März fahren wir zur Zugspitze.' });
const draft = () => Go.get(Go.key('draft'), null) || (Go.db.test ? testDraft() : blank());
const setDraft = d => Go.put(Go.key('draft'), d);
const settings = () => ({ vault: '', folder: 'Journal', mode: 'Datei je Eintrag', shortcut: 'GoJournal Korrektur', ...Go.db.settings });
let run = null;      // aktueller Anonymisierungs-Durchlauf
let skipped = [];    // in dieser Sitzung abgelehnte Vorschläge
const open = v => { Go.open = v; Go.render(); };
const back = () => row(btn('‹ Diktat', () => { run = null; open(null); }));

async function copy(text, note) {
  try { await navigator.clipboard.writeText(text); if (note) say(note); return true; }
  catch { say('Kopieren ist in dieser Ansicht nicht möglich. Bitte den Text markieren und kopieren.'); return false; }
}
const markdown = d => `---\ndate: ${d.date}\ntags: [journal]\n---\n\n${d.title ? `## ${d.title}\n\n` : ''}${d.text.trim()}\n`;
const fileName = d => [d.date, settings().mode === 'Datei je Eintrag' ? d.title : ''].filter(Boolean).join(' ').replace(/[\\/:*?"<>|#^[\]]/g, '-');

function store(d) {
  if (!d.text.trim()) { say('Noch kein Text.'); return false; }
  const i = Go.db.entries.findIndex(e => e.id === d.id);
  i < 0 ? Go.db.entries.push({ ...d }) : Go.db.entries[i] = { ...d };
  setDraft(d); Go.save();
  return true;
}

function toObsidian(d) {
  const send = async () => {
    d.sentAt = Date.now();
    if (!store(d) || !await copy(markdown(d))) return;
    const s = settings();
    const q = [s.vault && 'vault=' + encodeURIComponent(s.vault),
      'file=' + encodeURIComponent([s.folder.replace(/^\/|\/$/g, ''), fileName(d)].filter(Boolean).join('/')), 'clipboard', 'append=true'];
    location.href = 'obsidian://new?' + q.filter(Boolean).join('&');
  };
  d.sentAt ? ask('Dieser Eintrag wurde schon übergeben. Noch einmal an die Notiz anhängen?', send) : send();
}

async function shareFile(d) {
  if (!store(d)) return;
  const file = new File([markdown(d)], fileName(d) + '.md', { type: 'text/markdown' });
  if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file] }); } catch { /* abgebrochen */ } }
  else copy(markdown(d), 'Teilen ist hier nicht möglich. Der Text liegt in der Zwischenablage.');
}

// Spracherkennung (Safari). mic: null = aus, sonst die laufende Aufnahme.
let mic = null, micNote = '';
const join = (a, b) => !b ? a : a && !/\s$/.test(a) ? `${a} ${b}` : a + b;
const micLabel = () => !mic ? '🎙️ Aufnahme starten' : mic.stopping ? '… wird übertragen' : '⏹ Aufnahme stoppen';

function paintMic() {
  const b = document.getElementById('mic');
  document.body.classList.toggle('recording', !!mic && !mic.stopping);
  if (b) { b.textContent = micLabel(); document.getElementById('micinfo').textContent = mic?.live || micNote; }
  const k = document.getElementById('dockmic');
  if (k) k.textContent = !mic ? '🎙️ Start' : mic.stopping ? '…' : '⏹ Stopp';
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
    const out = dictate(before, text);
    return [out, /^[\p{L}\p{N}]/u.test(after) && !/\s$/.test(out) ? ' ' : ''];
  });
  else { d.text = dictate(d.text, text); delete d.sentAt; setDraft(d); }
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
  ['↵ Zeile', before => [before.replace(/[ \t]+$/, ''), '\n']],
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
  if (!dock) document.getElementById('tabs').before(dock = el('div', { id: 'dock', className: 'breaks' }));
  dock.hidden = !show;
  if (!show) return;
  const stop = window.GO_ARTIFACT ? null : el('button', { type: 'button', id: 'dockmic', className: 'btn',
    onclick: () => { micNote = ''; toggleMic(draft()); } }, mic ? '⏹ Stopp' : '🎙️ Start');
  dock.replaceChildren(...breakKeys(), ...(stop ? [stop] : []));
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

function write() {
  const d = draft();
  const date = input('date', { type: 'date', value: d.date, onchange: e => { d.date = e.target.value || today(); setDraft(d); } });
  const title = input('title', { placeholder: 'Titel (optional)', value: d.title, oninput: e => { d.title = e.target.value; setDraft(d); } });
  const text = el('textarea', { className: 'journal', 'aria-label': 'Journaltext', placeholder: 'Aufnahme starten oder hier tippen …',
    value: d.text, oninput: e => { if (e.isTrusted) history = []; d.text = e.target.value; delete d.sentAt; setDraft(d); } });
  const need = fn => () => { d.text.trim() ? fn() : say('Noch kein Text.'); };
  return [
    h1('Diktat'), el('div', { className: 'cols' }, date, title),
    window.GO_ARTIFACT ? dim('Zum Diktieren das 🎤 der Tastatur benutzen. Den Aufnahme-Knopf gibt es nur in der PWA.')
      : [el('button', { type: 'button', id: 'mic', className: 'btn mic', onclick: () => { micNote = ''; toggleMic(d); } }, micLabel()),
        el('div', { id: 'micinfo', className: 'dim', role: 'status' }, mic?.live || micNote)],
    window.GO_ARTIFACT ? null : dim('Ansagen: „Komma“, „Punkt“, „Fragezeichen“, „neuer Satz“, „neue Zeile“, „neuer Absatz“, „neuer Stichpunkt“, „streich das“'),
    text,
    h2('1 · Korrigieren'),
    btn('Mit meiner Liste prüfen', need(() => open('fix')), 'primary'),
    h2('2 · Speichern'),
    row(btn('In Obsidian', () => toObsidian(d), 'primary grow'), btn('Kopieren', () => { if (store(d)) copy(markdown(d), 'Kopiert. Jetzt z. B. in Apple Notes einfügen.'); }, 'grow')),
    row(btn('Als .md teilen', () => shareFile(d), 'grow'), btn('Nur in der App', () => { if (store(d)) say('Gespeichert.'); }, 'grow')),
    h2('3 · KI (anonym)'),
    btn('Anonymisieren …', need(() => { run = { extra: [], keep: new Set(), seed: Math.floor(Math.random() * 900), task: 'Zusammenfassen' }; open('anon'); })),
    btn('Neuer Eintrag', () => {
      const saved = Go.db.entries.find(e => e.id === d.id);
      const fresh = () => { setDraft(blank()); skipped = []; history = []; Go.render(); };
      !d.text.trim() || saved?.text === d.text ? fresh() : ask('Der Text ist nicht gespeichert. Verwerfen?', fresh);
    }),
  ];
}

function fix() {
  const d = draft();
  const hits = suggest(d.text, Go.db.list).filter(h => !skipped.includes(h.heard + '>' + h.term));
  const accept = h => {
    d.text = replaceWord(d.text, h.heard, h.term); delete d.sentAt; setDraft(d);
    const heard = h.heard.toLowerCase();
    h.entry.aliases = [...new Set([...(h.entry.aliases || []), heard])]; // merkt sich den Hörfehler
    Go.save(); Go.render();
  };
  return [
    back(), h1('Korrigieren'),
    hits.map(h => card(`${h.heard} → ${h.term}`, h.alias ? 'Schon einmal bestätigt' : 'Klingt ähnlich', null,
      btn('Ja', () => accept(h), 'primary'), btn('Nein', () => { skipped.push(h.heard + '>' + h.term); Go.render(); }))),
    hits.length ? null : dim('Keine Vorschläge (mehr). Neue Namen kannst du im Reiter „Liste“ eintragen.'),
    h2('Text'), el('div', { className: 'preview' }, d.text),
    h2('Apple-KI auf dem Gerät (experimentell)'),
    dim(`Braucht den Kurzbefehl „${settings().shortcut}“ (Anleitung unter Mehr). Der Text bleibt auf dem iPhone, wenn dort „Auf dem Gerät“ gewählt ist.`),
    btn('An Kurzbefehl senden', async () => {
      const terms = Go.db.list.map(e => e.term).join(', ');
      const prompt = `Korrigiere nur Hörfehler, Rechtschreibung und Zeichensetzung in diesem diktierten Journaltext. Ändere weder Inhalt noch Stil. Richtige Schreibweisen von Namen und Begriffen: ${terms || '-'}. Gib nur den korrigierten Text zurück.\n\n${d.text}`;
      if (await copy(prompt)) location.href = 'shortcuts://run-shortcut?name=' + encodeURIComponent(settings().shortcut) + '&input=clipboard';
    }),
    answerBox('Ergebnis des Kurzbefehls hier einfügen', value => [
      btn('Text damit ersetzen', () => ask('Den Journaltext durch das Ergebnis ersetzen?', () => {
        const v = value(); if (!v) return;
        d.text = v; delete d.sentAt; setDraft(d); Go.render();
      })),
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
    el('div', { className: 'card warn' }, 'Bitte prüfen: Unbekannte Namen und Orte findet die App nicht sicher. Wort antippen zum Anonymisieren, Platzhalter antippen zum Freigeben.'),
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
      del('Eintrag löschen', () => ask('Eintrag in der App löschen? Die Notiz in Obsidian bleibt.', () => { Go.db.entries = Go.db.entries.filter(x => x !== e); Go.save(); Go.render(); })))));
  let timer;
  const search = input('q', { type: 'search', placeholder: 'Suchen', oninput: e => { clearTimeout(timer); timer = setTimeout(() => draw(e.target.value.toLowerCase()), 250); } });
  draw('');
  return [h1('Einträge'), search, box, Go.db.entries.length ? null : dim('Noch keine Einträge.')];
}

function listView() {
  const e = Go.db.list.find(x => x.id === Go.open);
  if (e) return [
    row(btn('‹ Liste', () => open(null))), h1('Eintrag'),
    form([
      field('Richtige Schreibweise', input('term', { value: e.term, required: true })),
      field('Art', select('kind', Object.keys(KINDS), e.kind)),
      field('Typische Hörfehler (mit Komma)', input('aliases', { value: (e.aliases || []).join(', '), autocapitalize: 'off' })),
    ], 'Speichern', v => { Object.assign(e, { term: v.term, kind: v.kind, aliases: v.aliases.split(',').map(s => s.trim()).filter(Boolean) }); Go.save(); open(null); }),
    btn('Löschen', () => ask(`„${e.term}“ löschen?`, () => { Go.db.list = Go.db.list.filter(x => x !== e); Go.save(); open(null); }), 'danger'),
  ];
  return [
    h1('Liste'), dim('Namen, Orte, Adressen und Begriffe zum Korrigieren und Anonymisieren.'),
    form([row(el('div', { className: 'grow' }, input('term', { placeholder: 'Neuer Eintrag', required: true })), select('kind', Object.keys(KINDS)))], 'Hinzufügen',
      v => { Go.db.list.push({ id: uid(), term: v.term, kind: v.kind, aliases: [] }); Go.save(); Go.render(); }),
    [...Go.db.list].sort((a, b) => a.term.localeCompare(b.term, 'de')).map(x => card(x.term, [x.kind, ...(x.aliases || [])].join(' · '), () => open(x.id), dim('›'))),
  ];
}

function settingsView() {
  const s = settings();
  return [
    h2('Obsidian'),
    form([
      field('Name des Vaults (leer = zuletzt geöffneter)', input('vault', { value: s.vault })),
      field('Ordner im Vault', input('folder', { value: s.folder })),
      field('Ablage', select('mode', ['Datei je Eintrag', 'Datei je Tag'], s.mode)),
      field('Name des Kurzbefehls (Apple-KI)', input('shortcut', { value: s.shortcut })),
    ], 'Einstellungen speichern', v => { Go.db.settings = v; Go.save(); say('Gespeichert.'); }),
    h2('Kurzbefehl für Apple-KI'),
    dim('In der App „Kurzbefehle“ neu anlegen, mit dem Namen von oben: 1. Aktion „Modell verwenden“, Modell „Auf dem Gerät“, als Anfrage die Kurzbefehleingabe. 2. Aktion „In die Zwischenablage kopieren“ mit der Antwort des Modells. Danach zurück zu GoJournal wechseln und das Ergebnis einfügen.'),
    h2('Diktat verbessern'),
    dim('Der Aufnahme-Knopf nutzt die Spracherkennung von Safari. Dabei kann Audio an Apple übertragen werden.'),
    dim('Namen als Kontakte anlegen, bei schwierigen Namen mit phonetischem Vornamen. Unter Einstellungen › Allgemein › Tastatur › Textersetzung eigene Kürzel anlegen. Bestätigte Korrekturen merkt sich GoJournal selbst.'),
    window.GO_ARTIFACT ? dim('Artefakt-Ansicht: Obsidian und Kurzbefehle lassen sich von hier eventuell nicht öffnen. Dafür die PWA nutzen.') : null,
  ];
}

Go.start({
  name: 'GoJournal',
  version: '0.5.0',
  changelog: [['0.5.0', '2027-01-01', 'Feste Leiste mit Rückgängig, „streich das“, Bildschirm bleibt an, Signal beim Stopp, Namenskorrektur, mehr Speicher.'], ['0.4.0', '2027-01-01', 'Angesagte Satzzeichen, Zeilen, Absätze und Stichpunkte werden umgesetzt.'], ['0.3.0', '2027-01-01', 'Schmale Tab-Leiste nur mit Icons. Knöpfe für Zeilenumbruch, Stichpunkt und Absatz.'], ['0.2.0', '2027-01-01', 'Großer Aufnahme-Knopf mit Spracherkennung und Live-Anzeige.'], ['0.1.0', '2027-01-01', 'Erste Version: Diktat, Korrektur mit eigener Liste, Obsidian-Übergabe, Anonymisierung mit Rückersetzung.']],
  empty: () => ({ entries: [], list: [], settings: {} }),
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
  tabs: [['write', '🎙️', 'Diktat'], ['entries', '📚', 'Einträge'], ['list', '🗂️', 'Liste']],
  views: {
    write: () => Go.open === 'fix' ? fix() : Go.open === 'anon' && run ? anon() : write(),
    entries,
    list: listView,
  },
});
