'use strict';
// Der Kern dieser App speichert in IndexedDB. Ein Kern ohne das würde leer starten und Daten verdecken.
if (typeof bigStore !== 'function') { document.body.textContent = 'Falscher Kern: Bitte App aktualisieren. Deine Daten sind unverändert.'; throw new Error('core ohne bigStore'); }
const blank = () => ({ id: uid(), date: today(), title: '', text: '' });
const testDraft = () => ({ id: uid(), date: today(), title: 'Testeintrag',
  text: 'Heute war ich mit Yannik in der Boulder Welt. Danach haben wir Lea im Lindenweg 12 besucht. Herr Sommer hat angerufen, am 14. März fahren wir zur Zugspitze.' });
const draft = () => Go.get(Go.key('draft'), null) || (Go.db.test ? testDraft() : blank());
const setDraft = d => Go.put(Go.key('draft'), d);
const settings = () => ({ vault: '', folder: 'Journal', shortcut: 'GoJournal Korrektur', prompt: false, ...Go.db.settings });
// Kurzbefehle: Liste mit fester ID, je Stelle wählbar. Sie bekommen nur den Text; der Auftrag steht im Kurzbefehl.
// CORRECT und FIND sind die Anfragen zum Abschreiben in „Modell verwenden“.
const CORRECT = 'Korrigiere nur Hörfehler, Rechtschreibung und Zeichensetzung in diesem diktierten Journaltext. Ändere weder Inhalt noch Stil. Gib nur den korrigierten Text zurück.';
const FIND = 'Finde im folgenden Text alle Personennamen, Orte, Adressen und identifizierenden Begriffe (z. B. Firmen, Vereine). Antworte nur mit JSON in genau dieser Form: {"namen":[],"orte":[],"adressen":[],"daten":[],"zahlen":[],"organisationen":[],"kontakte":[],"gesundheit":[],"finanzen":[],"begriffe":[]}. Unter "daten" stehen Datumsangaben. Schreibe jeden Eintrag exakt so wie im Text.';
const shortcuts = () => Go.db.settings.shortcuts || [
  { id: 'K1', name: settings().shortcut, input: true }, { id: 'K2', name: 'GoJournal Begriffe', input: true }];
const PLACES = { fix: 'K1', entries: 'K1' };
const chosen = place => { const list = shortcuts(), id = Go.db.settings.use?.[place] || PLACES[place]; return list.find(k => k.id === id) || list[0]; };
const setSettings = patch => { Go.db.settings = { ...Go.db.settings, ...patch }; Go.save(); };
let run = null;      // aktueller Anonymisierungs-Durchlauf
let skipped = [];    // in dieser Sitzung abgelehnte Vorschläge
const open = v => { Go.open = v; Go.render(); };
const back = () => actionbar(ibtn('back', 'Zurück zum Diktat', () => { run = null; open(null); }));
document.head.append(el('style', {}, `.preview.anon { flex:1 1 auto; min-height:35dvh; overflow-y:auto; font-size:15px; font-weight:300; line-height:1.8; }
.pastefield { border:1px dashed var(--accent); border-radius:12px; padding:12px; min-height:48px; flex:none; overflow:hidden; }
.pastefield:empty::before { content:attr(data-label); color:var(--dim); }
.preview.clip { max-height:24dvh; overflow-y:auto; font-size:14px; line-height:1.4; flex:none; }
.seg.three { grid-template-columns:repeat(3,1fr); }
.preview.anon [data-raw] { touch-action:pan-y; -webkit-user-select:none; user-select:none; -webkit-touch-callout:none; }
.peek { position:relative; display:flex; flex-direction:column; flex:1 0 35dvh; }
.peek .preview.anon { padding-bottom:72px; max-height:58dvh; }
.btn.fab { position:absolute; right:10px; bottom:10px; width:52px; height:52px; border-radius:50%; padding:0; }
dialog.sheet h1 { min-width:0; overflow-wrap:anywhere; }
dialog.sheet .btn[aria-label=Schliessen] { flex:none; width:44px; height:44px; border-radius:50%; padding:0; background:var(--text); border-color:var(--text); color:var(--bg); }
dialog.sheet .btn[aria-label=Schliessen] svg { stroke-width:3; }
textarea.result { min-height:30dvh; }
.btn.flash { animation:flash 1s ease-out; }
@keyframes flash { 0%, 25% { background:var(--accent); border-color:var(--accent); color:#0b0d10; } }
#bar .btn.tall, #bar .btn.mic { min-height:72px; border-radius:22px; }
#bar .btn.mic .icon { width:34px; height:34px; }
.token.soft { background:color-mix(in srgb, var(--accent) 16%, transparent); box-shadow:inset 0 0 0 1px color-mix(in srgb, var(--accent) 55%, transparent); color:var(--text); font-size:inherit; font-weight:inherit; }
.form[hidden] { display:none; }
.chips { display:flex; flex-wrap:wrap; gap:6px; }
.chip { background:var(--card); border:1px solid var(--line); border-radius:18px; min-height:36px; padding:6px 12px; font-size:13px; }
.chips.filters .chip { min-height:32px; padding:4px 10px; font-size:12px; }
.chip.word.hard { border-color:#ff9f43; }
.chip.on { background:var(--accent); border-color:var(--accent); color:#0b0d10; font-weight:700; }
.card.slim { padding:8px 12px; }
.preview.anon .picked { background:color-mix(in srgb, var(--accent) 28%, transparent); color:var(--accent); border-radius:4px; }
.seg.kinds { grid-template-columns:repeat(3,1fr); }
.seg.three button, .seg.kinds button { min-height:44px; color:var(--text); }
textarea { font:inherit; color:inherit; } .journal { flex:1 0 22dvh; min-height:22dvh; } #micinfo:empty { display:none; } #toast { bottom:calc(270px + env(safe-area-inset-bottom)); }
.btn.mic .icon { width:44px; height:44px; }
#dock { flex-direction:column; gap:6px; }
#dock[hidden], #edit[hidden] { display:none; }
#edit { display:flex; flex-direction:column; gap:6px; }
#dock .btn, #dock .btn:first-child { display:flex; align-items:center; justify-content:center; min-height:48px; flex:1; }
#dock .row > .btn.icononly:not(.grow) { flex:1; }
#dock select.grow { flex:1; min-width:0; }
.live { position:relative; display:flex; flex-direction:column; flex:1 0 20dvh; }
.live .journal { flex:1 0 20dvh; min-height:20dvh; }
.ghost { display:none; position:absolute; inset:0; padding:12px; border:1px solid transparent; overflow:hidden; pointer-events:none; }
.ghosting .ghost { display:block; }
/* Eine Regel für Textfeld und Live-Anzeige, damit die Schrift beim Sprechen und danach gleich aussieht */
.live .journal, .live .ghost { font:300 15px/1.5 -apple-system,system-ui,sans-serif; letter-spacing:0; -webkit-text-size-adjust:100%; -webkit-font-smoothing:antialiased; }
.ghosting .journal, .ghosting .journal * { color:transparent !important; }
.journal { background:var(--card); border:1px solid var(--line); border-radius:12px; padding:12px; overflow-y:auto; outline:none; min-width:0; -webkit-user-select:text; user-select:text; caret-color:var(--accent); }
.journal.empty::before { content:attr(data-placeholder); color:var(--dim); position:absolute; pointer-events:none; }
.live { margin:0 -12px; }
.journal { touch-action:pan-y; }
.md { white-space:pre-wrap; overflow-wrap:break-word; }
.md-line { min-height:1.5em; }
.md-li { padding-left:calc(var(--indent, 0px) + 1.1em); text-indent:calc(-1.1em - var(--indent, 0px)); }
.md-bullet { color:var(--accent); }
.md-mark { color:var(--dim); opacity:.65; }
.md-h { font-weight:700; } .md-h1 { font-size:21px; } .md-h2 { font-size:18px; } .md-h3 { font-size:16px; }
#dock .row > .btn.icononly.jump { flex:0 0 40px; min-width:40px; padding:0; }
#dock .split { flex:1; display:flex; min-width:0; }
#dock .split .btn { border-radius:0; }
#dock .split .btn:first-child { border-radius:12px 0 0 12px; font-size:13px; flex:1; }
#dock .split .btn:last-child { border-radius:0 12px 12px 0; border-left:0; }
.float { position:absolute; bottom:16px; display:flex; gap:6px; z-index:1; }
.float[hidden] { display:none; }
.float.keys { left:22px; } .float.formats { right:82px; }
.float .btn.round { width:40px; height:40px; min-height:40px; border-radius:50%; padding:0; flex:none; background:rgba(200,205,215,.16); border-color:rgba(220,225,235,.25); color:rgba(255,255,255,.85); -webkit-backdrop-filter:blur(6px); backdrop-filter:blur(6px); }
.live .journal, .live .ghost { padding-bottom:68px; }
.btn.swap { position:absolute; right:22px; bottom:10px; width:52px; height:52px; border-radius:50%; padding:0; background:#ff9f43; border-color:#ff9f43; color:#0b0d10; z-index:1; }
.btn.swap[hidden] { display:none; }
#bar .btn:not(.icononly):not(.mic) { min-height:48px; font-size:15px; }
.btn.flag { min-width:40px; min-height:36px; padding:0 8px; color:var(--dim); flex:none; }
.btn.flag.on { color:#ff9f43; border-color:#ff9f43; }
.md-name { color:#f0b866; font-style:italic; }
.md-b { font-weight:700; } .md-i { font-style:italic; }
.md-quote { border-left:3px solid var(--line); padding-left:8px; color:var(--dim); }
button { touch-action:manipulation; }
dialog .row:has(> :nth-child(3)) { flex-direction:column; align-items:stretch; }
.btn:disabled { opacity:.3; }
#bar .btn.save, #bar #pen { min-width:72px; flex:none; }
#name { font-size:13px; line-height:1.3; overflow:hidden; }
#name div { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
dialog.lock { width:100%; height:100%; max-width:none; max-height:none; border:0; border-radius:0; background:var(--bg); padding:32px; }
dialog.lock[open] { display:flex; flex-direction:column; justify-content:center; gap:16px; text-align:center; }
dialog.lock::backdrop { background:var(--bg); }
.movable { touch-action:none; -webkit-touch-callout:none; -webkit-user-select:none; user-select:none; }
#bar .btn.dragging, #dock .btn.dragging { outline:2px dashed var(--accent); transform:scale(1.08); opacity:.85; }
#dock .row > .btn.share { flex:none; font-size:13px; padding:8px 10px; }
.btn.share { flex:none; }
.ghost mark { background:rgba(99,210,182,.18); color:var(--accent); border-radius:4px; }
.returned .btn.paste { background:var(--accent); border-color:var(--accent); color:#0b0d10; animation:rec2 1.4s ease-in-out infinite; }
.returned .pastehere { border:2px solid var(--accent); }
@keyframes rec2 { 50% { box-shadow:0 0 0 6px rgba(99,210,182,.35) } }
@media (prefers-reduced-motion:reduce) { .returned .btn.paste { animation:none; } }`));
Object.assign(ICONS, {
  redo: 'M15 14l5-5-5-5M20 9H9a5 5 0 0 0 0 10h4',
  flag: 'M5 21V4h13l-2.500 4.500L18 13H5',
  swap: 'M4 8h13M13 4l4 4-4 4M20 16H7M11 12l-4 4 4 4',
  left: 'M15 5l-7 7 7 7', right: 'M9 5l7 7-7 7',
  heading: 'M6 5v14M18 5v14M6 12h12', bold: 'M7 5h6a3.500 3.500 0 010 7H7zM7 12h7a3.500 3.500 0 010 7H7z', italic: 'M11 5h6M7 19h6M14 5l-4 14',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 100 6 3 3 0 000-6z',
  erase: 'M21 5H9l-6 7 6 7h12zM18 9l-6 6M12 9l6 6',
  wand: 'M4 20L16 8M14 6l4 4M6 3v4M4 5h4M19 14v4M17 16h4', save: 'M5 3h11l3 3v15H5zM8 3v5h7V3M8 21v-7h8v7',
  spark: 'M12 3l2 7 7 2-7 2-2 7-2-7-7-2 7-2z', newline: 'M20 5v7a3 3 0 01-3 3H5M9 11l-4 4 4 4',
  bullet: 'M6 10a2 2 0 100 4 2 2 0 000-4zM13 12h8', pilcrow: 'M13 4v16M17 4v16M20 4H9.5a4.5 4.5 0 000 9H13',
  selectall: 'M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M8 10h8M8 14h8', copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  paste: 'M9 3h6v4H9zM9 5H6v16h12V5h-3M12 10v7M9 14l3 3 3-3', keyboard: 'M3 6h18v12H3zM7 10h.01M11 10h.01M15 10h.01M17 10h.01M8 14h8',
  mask: 'M3 7c3 0 5-1 9-1s6 1 9 1c0 7-3 11-6 11-1.5 0-2-2-3-2s-1.500 2-3 2c-3 0-6-4-6-11zM8 11h.01M16 11h.01', bolt: 'M13 2L4 14h6l-1 8 9-12h-6z', pen: 'M4 20l1-4L16 5l3 3L8 19zM14 7l3 3', find: 'M10 4a6 6 0 100 12 6 6 0 000-12zM15 15l5 5',
});
// Erklärungen nur auf Wunsch, als Blase
const info = text => ibtn('info', 'Erklärung', () => say(text));
const heading = (text, help) => row(el('h2', { className: 'grow' }, text), info(help));

// Löschen ohne Meldung; bei Übergeordnetem vorher nachfragen (ask)
const wipe = fn => { fn(); Go.save(); Go.render(); };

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
function enterKey(ta) {
  const at = ta.selectionStart, line = ta.value.slice(0, at).split('\n').pop();
  const item = line.match(/^([ \t]*)([-*+] |(\d{1,3})\. )/);
  if (!item) return false;
  const next = item[3] ? `${+item[3] + 1}. ` : item[2];
  // Enter auf einem leeren Punkt beendet die Liste
  if (line === item[0]) ta.setRangeText('', at - line.length, at, 'end'); else ta.setRangeText('\n' + item[1] + next, at, ta.selectionEnd, 'end');
  ta.dispatchEvent(new InputEvent('input', { inputType: 'insertText' }));
  return true;
}

async function copy(text, note) {
  try {
    await navigator.clipboard.writeText(text);
    // Anzeige unter „Anonymisieren“: das liegt jetzt in der Zwischenablage
    lastClip = { at: new Date(), types: ['text/plain'], text, error: '', copied: true };
    if (note) say(note); return true;
  }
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

// Verworfene und überschriebene Fassungen: die letzten 10, unter „Einträge“ zurückholbar (nicht im Export).
const binned = () => Go.get(Go.key('bin'), []);
function bin(d) {
  if (d.text.trim()) Go.put(Go.key('bin'), [{ ...d, binAt: Date.now() }, ...binned().filter(x => x.text !== d.text)].slice(0, 10));
}
const isSaved = d => !!d.sentAt || Go.db.entries.some(e => e.id === d.id && e.text === d.text && e.title === d.title);
// Ersetzt den Entwurf; Ungesichertes nur nach Rückfrage.
function replaceDraft(next) {
  const d = draft();
  const go = () => { setDraft(next); skipped = []; history = []; future = []; editing = false; done(); Go.go('write'); };
  if (!d.text.trim() || isSaved(d)) return go();
  dialog('Der aktuelle Text ist noch nicht gespeichert.', [
    ['Speichern (lokal)', 'primary', () => { store(d); go(); }], ['Verwerfen', 'danger', () => { bin(d); go(); }], ['Abbrechen', '']]);
}

function store(d) {
  if (!d.text.trim()) { say('Noch kein Text.'); return false; }
  const i = Go.db.entries.findIndex(e => e.id === d.id);
  if (i >= 0 && Go.db.entries[i].text !== d.text) bin(Go.db.entries[i]);
  i < 0 ? Go.db.entries.push({ ...d }) : Go.db.entries[i] = { ...d };
  setDraft(d); Go.save();
  return true;
}

function toObsidian(d) {
  const send = async () => {
    const t = target(d), again = !!Go.db.days[d.date];
    if (!store(d) || !await copy(again ? '\n' + body(d) : markdown(d))) return;
    d.sentAt = Date.now(); Go.db.days[d.date] = t; store(d); paintName();
    const q = [t.vault && 'vault=' + encodeURIComponent(t.vault),
      'file=' + encodeURIComponent([t.folder.replace(/^\/|\/$/g, ''), clean(t.file)].filter(Boolean).join('/')), 'clipboard', 'append=true'];
    leaveFor('obsidian://new?' + q.filter(Boolean).join('&'));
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
      el('div', { className: 'cols' },
        input('date', { type: 'date', value: d.date, onchange: e => { d.date = e.target.value || today(); setDraft(d); redraw(); } }),
        input('title', { placeholder: 'Titel (optional)', value: d.title, oninput: e => { d.title = e.target.value; setDraft(d); } })),
      fixed ? [row(dim(`Wird an die Notiz „${t.file}“ dieses Tages angehängt.`), btn('Anderes Ziel', () => { delete Go.db.days[d.date]; Go.save(); redraw(); }))] : [
        field('Dateiname', input('file', { value: d.file || '', placeholder: dayName(d.date), onchange: e => { d.file = e.target.value.trim(); setDraft(d); } })),
        choose('vault', 'Vault', names(s.vault)), choose('folder', 'Ordner', names(s.folder)),
      ],
      el('details', {}, el('summary', { className: 'btn' }, 'Weitere Möglichkeiten'),
        row(btn('Text kopieren', done(() => { if (store(d)) copy(markdown(d)); }), 'grow'), btn('Als .md teilen', done(() => shareFile(d)), 'grow'))),
      row(btn('Lokal', done(() => { store(d); }), 'grow'), btn('Obsidian', done(() => toObsidian(d)), 'grow primary')),
    ];
  }, () => Go.render());
}

async function shareFile(d) {
  if (!store(d)) return;
  const file = new File([markdown(d)], fileName(d) + '.md', { type: 'text/markdown' });
  if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file] }); } catch { /* abgebrochen */ } }
  else copy(markdown(d), 'Teilen ist hier nicht möglich. Der Text liegt in der Zwischenablage.');
}

// Spracherkennung (Safari). mic: null = aus, sonst die laufende Aufnahme.
let mic = null, micNote = '';
const micLabel = () => !mic ? 'Aufnahme starten' : mic.stopping ? 'Wird beendet' : 'Aufnahme stoppen';

function paintMic() {
  const b = document.getElementById('mic');
  document.body.classList.toggle('recording', !!mic && !mic.stopping);
  if (b) { b.replaceChildren(icon(mic ? 'pause' : 'mic')); b.setAttribute('aria-label', micLabel()); document.getElementById('micinfo').textContent = micNote; }
  paintLive();
  paintErase();
}
// Bei Aufnahme, Stift oder Markierung wird aus „Speichern“ „Löschen“: Markierung, sonst das Wort vor der Schreibmarke.
function paintErase() {
  const b = document.querySelector('#bar .save'), ta = document.querySelector('.journal');
  if (!b || !ta) return;
  const marked = ta.selectionStart !== ta.selectionEnd, on = !!mic || editing || marked;
  if (b.classList.contains('erasing') !== on) {
    b.classList.toggle('erasing', on);
    b.classList.toggle('breaks', on); // stoppt die Aufnahme nicht
    b.replaceChildren(icon(on ? 'erase' : 'save'));
    b.setAttribute('aria-label', on ? 'Löschen' : 'Speichern');
    b.title = on ? 'Löschen' : 'Speichern';
  }
  b.disabled = on && !marked && !(document.activeElement === ta && ta.selectionStart > 0);
}
function erase() {
  const ta = document.querySelector('.journal');
  mic?.flush(); // schon Gehörtes erst übernehmen
  let from = ta.selectionStart;
  const to = ta.selectionEnd;
  if (from === to) from -= (ta.value.slice(0, to).match(/(?:[ \t]*\S+[ \t]*|\s)$/)?.[0].length || 0);
  if (from === to) return;
  remember(ta);
  ta.setRangeText('', from, to, 'end');
  ta.dispatchEvent(new Event('input'));
  paintErase();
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
      if (br !== undefined) { out = BREAKS[br][2](out).join(''); return; }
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
let history = [], future = [];
const remember = ta => { future = []; history.push([ta.value, ta.selectionStart]); if (history.length > 50) history.shift(); };
// Ein Schritt zurück (history → future) oder wieder vor (future → history).
function undo(ta, back = true) {
  const last = (back ? history : future).pop();
  if (!last) return;
  (back ? future : history).push([ta.value, ta.selectionStart]);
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

const STRIKE = /(^|\s)streiche? das[.!]?$/i;
// So fügt sich Gehörtes zwischen before und after ein: [Text davor samt Neuem, Einschub]
const merge = (text, before, after) => {
  const out = dictate(before, normalize(text));
  return [out, /^[\p{L}\p{N}]/u.test(after) && !/\s$/.test(out) ? ' ' : ''];
};
function addSpoken(id, text) {
  text = text.trim();
  const d = draft();
  if (!text || d.id !== id) return;
  const ta = document.querySelector('.journal');
  const cancel = STRIKE.test(text);
  text = fixNames(text.replace(STRIKE, '').trim());
  if (cancel) { if (!text && ta) undo(ta); return; } // „… streich das“ verwirft den laufenden Abschnitt
  if (ta) { remember(ta); insertAtCursor(ta, (before, after) => merge(text, before, after)); }
  else { d.text = dictate(d.text, normalize(text)); delete d.sentAt; setDraft(d); }
}
// Noch Vorläufiges steht farbig in einer Ebene über dem Textfeld; gespeichert wird erst das Endgültige.
function paintLive() {
  const ta = document.querySelector('.journal'), layer = document.querySelector('.ghost');
  if (!ta || !layer) return;
  const heard = fixNames((mic?.live || '').replace(STRIKE, '').trim());
  ta.parentNode.classList.toggle('ghosting', !!heard);
  if (!heard) return layer.replaceChildren();
  const after = ta.value.slice(ta.selectionEnd);
  const [out, space] = merge(heard, ta.value.slice(0, ta.selectionStart), after);
  let from = 0;
  while (from < out.length && out[from] === ta.value[from]) from++;
  mdRender(layer, out + space + after, from, out.length);
  const fresh = layer.querySelector('mark') || layer.lastChild;
  layer.scrollTop = Math.max(ta.scrollTop, fresh.offsetTop + fresh.offsetHeight - layer.clientHeight + 12);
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
  ['newline', 'Neue Zeile', before => { // im Stichpunkt wie Enter: nächster Stichpunkt
    const b = before.replace(/[ \t]+$/, '');
    return isBullet(before) ? [b, /(^|\n)-$/.test(b) ? ' ' : '\n- '] : [b, '\n']; }],
  ['bullet', 'Neuer Bindestrich-Punkt', before => { const b = before.replace(/[ \t]+$/, ''); return [b, (!b || b.endsWith('\n') ? '' : '\n') + '- ']; }],
  ['pilcrow', 'Neuer Absatz', before => { const b = before.replace(/(^|\n)- *$/, '').replace(/\s+$/, '');
    return [b, b ? '\n\n' : '']; }], // ein leerer Stichpunkt fällt dabei weg
];
const keep = e => e.preventDefault(); // Markierung und Tastatur bleiben, wie sie sind
const tool = (pic, label, onclick, cls = 'grow') => { const b = ibtn(pic, label, onclick, cls); b.onmousedown = keep; return b; };
const breakKeys = () => {
  const ta = () => document.querySelector('.journal');
  // Rückgängig und Wiederholen teilen sich einen Platz.
  const step = (pic, label, back) => { const b = tool(pic, label, () => { mic?.flush(); undo(ta(), back); }, ''); b.id = pic; return b; };
  return [
    el('div', { className: 'split' }, step('undo', 'Rückgängig', true), step('redo', 'Wiederholen', false)),
    ...BREAKS.map(([pic, label, make]) => tool(pic, label, () => {
      mic?.flush(); const t = ta(); remember(t); t.selectionStart = t.selectionEnd; insertAtCursor(t, make); // Umbruch löscht nie Markiertes
    }, '')),
  ];
};

// ---------- Textfelder, Zwischenablage, Kurzbefehle ----------
function wordAt(text, at) {
  for (const m of text.matchAll(/[\p{L}\p{N}'’-]+/gu)) if (m.index <= at && at <= m.index + m[0].length) return [m.index, m.index + m[0].length];
  return null;
}
// Listenpunkt und Überschrift sind eine Zeile, ein Absatz reicht bis zur Leerzeile oder zum nächsten solchen Block.
function blockAt(text, at) {
  const lines = text.split('\n');
  const single = l => /^[ \t]*([-*+] |\d{1,3}\. )|^#{1,3} /.test(l);
  let i = text.slice(0, at).split('\n').length - 1, from = i, to = i;
  if (lines[i].trim() && !single(lines[i])) {
    while (from > 0 && lines[from - 1].trim() && !single(lines[from - 1])) from--;
    while (to < lines.length - 1 && lines[to + 1].trim() && !single(lines[to + 1])) to++;
  }
  const start = lines.slice(0, from).reduce((n, l) => n + l.length + 1, 0);
  return [start, start + lines.slice(from, to + 1).join('\n').length];
}
// Tastatur nur auf Wunsch; ein Tipp markiert das ganze Wort, ein zweiter setzt nur die Schreibmarke.
function editor(ta) {
  let last = '', tap = null;
  ta.inputMode = 'none';
  ta.addEventListener('pointerdown', () => mic?.flush());
  ta.addEventListener('blur', () => { ta.inputMode = 'none'; });
  // Auf einem Wort drücken und ziehen markiert alle überstrichenen Wörter.
  let from = null, dragging = false;
  const wordAtPoint = e => {
    const at = ta.offsetAt(e.clientX, e.clientY);
    return at === null ? null : wordAt(ta.value, at) || [at, at];
  };
  ta.addEventListener('pointerdown', e => {
    dragging = false;
    from = ta.inputMode === 'none' ? { x: e.clientX, y: e.clientY, word: wordAtPoint(e) } : null;
  });
  ta.addEventListener('pointermove', e => {
    if (!from?.word) return;
    if (!dragging) {
      const dx = Math.abs(e.clientX - from.x), dy = Math.abs(e.clientY - from.y);
      if (dx < 10 && dy < 10) return;
      if (dy > dx) { from = null; return; } // senkrecht: scrollen
      dragging = true; tap = null; ta.focus();
      ta.setPointerCapture?.(e.pointerId);
    }
    const to = wordAtPoint(e);
    if (to && to[1] > to[0]) ta.setSelectionRange(Math.min(from.word[0], to[0]), Math.max(from.word[1], to[1]));
  });
  ['pointerup', 'pointercancel'].forEach(n => ta.addEventListener(n, () => { from = null; }));
  ta.addEventListener('touchmove', e => { if (dragging) e.preventDefault(); }, { passive: false });
  ta.addEventListener('click', e => {
    if (dragging) { dragging = false; return; }
    // Doppeltipp: ganzer Listenpunkt oder Absatz
    const now = { time: Date.now(), x: e.clientX, y: e.clientY, at: ta.selectionStart };
    if (tap && now.time - tap.time < 400 && Math.hypot(now.x - tap.x, now.y - tap.y) < 30) {
      ta.setSelectionRange(...blockAt(ta.value, tap.at));
      tap = null; last = ''; return;
    }
    tap = now;
    if (ta.inputMode !== 'none' || ta.selectionStart !== ta.selectionEnd) return;
    const w = wordAt(ta.value, ta.selectionStart);
    if (!w || String(w) === last) { last = ''; return; }
    last = String(w); ta.setSelectionRange(...w);
  });
  return ta;
}
function keyboard(ta) {
  const on = ta.inputMode !== 'none';
  ta.blur();
  ta.inputMode = on ? 'none' : 'text';
  if (!on) ta.focus();
}
const selectAll = ta => { ta.focus(); ta.setSelectionRange(0, ta.value.length); };
const marked = ta => ta.value.slice(ta.selectionStart, ta.selectionEnd) || ta.value;

// Läuft gerade ein Kurzbefehl? sent erkennt, ob er schon etwas Neues abgelegt hat.
let waiting = null;
const done = () => { waiting = null; document.body.classList.remove('returned'); paintEdit(); };
document.addEventListener('visibilitychange', () => {
  if (!waiting) return;
  if (document.hidden) waiting.left = true;
  else if (waiting.left) { document.body.classList.add('returned'); paintEdit(); }
});
// Liest die Zwischenablage mit allen Formaten. Kurzbefehle legen Modell-Antworten oft nur als formatierten Text ab,
// dann liefert readText() nichts, obwohl etwas da ist.
let lastClip = null; // für die Testanzeige
const fromHtml = html => new DOMParser().parseFromString(html.replace(/<br\s*\/?>|<\/(p|div|li|h\d|tr)>/gi, '$&\n'), 'text/html').body.textContent.trim();
async function inspectClip() {
  const info = { at: new Date(), types: [], text: '', error: '' };
  try {
    if (navigator.clipboard.read) {
      const parts = {};
      for (const item of await navigator.clipboard.read())
        for (const type of item.types) { info.types.push(type); if (type.startsWith('text/')) parts[type] = await (await item.getType(type)).text(); }
      info.text = parts['text/plain']?.trim() ? parts['text/plain'] : parts['text/html'] ? fromHtml(parts['text/html']) : parts['text/uri-list'] || '';
    } else info.text = await navigator.clipboard.readText();
  } catch (e) { info.error = `${e.name}: ${e.message}`; }
  return lastClip = info;
}
const clipSummary = c => c.error ? `Lesen fehlgeschlagen (${c.error})` : `${c.text.length} Zeichen, Formate: ${c.types.join(', ') || (c.text ? 'nur Text' : 'keine lesbaren')}`;
// Ohne Auslese-Recht: lange drücken, „Einsetzen“. Nimmt auch formatierten Text an.
function pasteField(label, onText) {
  const box = el('div', { className: 'pastefield', role: 'textbox', 'aria-label': label });
  box.setAttribute('contenteditable', 'true');
  box.setAttribute('inputmode', 'none');
  box.dataset.label = label;
  box.addEventListener('paste', e => {
    const types = [...(e.clipboardData?.types || [])];
    setTimeout(() => {
      const text = box.innerText.trim();
      box.textContent = ''; box.blur();
      lastClip = { at: new Date(), types, text, error: '' };
      if (text) onText(text); else say(`Beim Einsetzen kam kein Text an (Formate: ${types.join(', ') || 'keine'}). Der Kurzbefehl hat nichts kopiert.`);
    }, 50);
  });
  return box;
}
// Testanzeige: was liegt gerade in der Zwischenablage?
function clipSheet() {
  sheet('Zwischenablage', (close, redraw) => {
    const c = lastClip;
    const probe = input('probe', { placeholder: 'Probe: lange drücken, „Einsetzen“' });
    const result = dim();
    probe.addEventListener('paste', e => {
      const t = e.clipboardData;
      result.textContent = `System-Einsetzen: ${t.getData('text/plain').length} Zeichen, Formate: ${[...t.types].join(', ') || 'keine'}`;
    });
    return [
      btn('Jetzt lesen', async () => { await inspectClip(); redraw(); }, 'primary'),
      c ? [dim(`${c.copied ? 'Zuletzt kopiert' : 'Zuletzt gelesen'} ${c.at.toLocaleTimeString('de-DE')}: ${clipSummary(c)}`),
        waiting?.sent && c.text === waiting.sent ? dim('Das ist noch die Eingabe an den Kurzbefehl, kein Ergebnis.') : null,
        el('div', { className: 'preview' }, c.text.slice(0, 3000) || '(leer)')] : dim('Noch nicht gelesen.'),
      probe, result,
    ];
  });
}
async function readClip() {
  const c = await inspectClip(), t = c.text;
  const problem = c.error ? `Einsetzen ging nicht (${c.error}). Bitte noch einmal tippen und „Einsetzen“ bestätigen.`
    : !t.trim() ? `Kein lesbarer Text in der Zwischenablage (Formate: ${c.types.join(', ') || 'keine'}). Im Kurzbefehl bei „Modell verwenden“ die Ausgabe auf „Text“ stellen, danach „In die Zwischenablage kopieren“.`
    : waiting && t === waiting.sent ? 'In der Zwischenablage liegt noch der Text, den die App hingeschickt hat. Der Kurzbefehl hat kein Ergebnis kopiert oder war noch nicht fertig.' : null;
  if (!problem) return t;
  dialog(problem, [['Schließen', ''], ['Ansehen', 'primary', clipSheet]]);
  return null;
}
async function runShortcut(place, text, extra = {}) {
  const k = chosen(place);
  if (!k) return say('Unter „Mehr“ ist kein Kurzbefehl eingetragen.');
  const sent = k.input ? text : null;
  if (k.input && !await copy(sent)) return;
  done(); waiting = { place, sent, ...extra };
  // Nur der Text: direkt als „Kurzbefehleingabe“ und zusätzlich in der Zwischenablage.
  leaveFor('shortcuts://run-shortcut?name=' + encodeURIComponent(k.name) + (sent ? '&input=text&text=' + encodeURIComponent(sent) : ''));
}
// Auswahl, welcher Kurzbefehl an dieser Stelle läuft.
function shortcutRow(place, run, ...more) {
  const pick = shortcutPick(place);
  return pick && row(pick, tool('bolt', 'Kurzbefehl ausführen', run, ''), ...more);
}
function shortcutPick(place) {
  const list = shortcuts();
  if (!list.length) return null;
  const pick = el('select', { className: 'grow', 'aria-label': 'Kurzbefehl' }, list.map(k => el('option', { value: k.id }, `${k.id} · ${k.name}`)));
  pick.value = chosen(place).id;
  pick.onchange = () => setSettings({ use: { ...Go.db.settings.use, [place]: pick.value } });
  return pick;
}

// Kurz aufleuchten statt einer Meldung, die Knöpfe verdeckt.
function flash(b) {
  if (!b) return;
  b.classList.remove('flash'); void b.offsetWidth; b.classList.add('flash');
}
const allMarked = ta => !!ta.value && ta.selectionStart === 0 && ta.selectionEnd === ta.value.length;
// Alles markieren, noch einmal tippen hebt es wieder auf.
function selectButton(ta) {
  const b = tool('selectall', 'Alles markieren', () => {
    mic?.flush();
    if (allMarked(ta)) { ta.selectionStart = ta.selectionEnd; ta.blur(); } else selectAll(ta);
    paintEdit();
  });
  b.id = 'selall';
  return b;
}
// Werkzeuge unter dem Diktat: alles markieren, kopieren, einsetzen, Tastatur.
// Fett/kursiv um die Markierung (oder das Wort an der Schreibmarke), noch einmal tippen nimmt es weg.
function wrap(ta, sign) {
  mic?.flush();
  let a = ta.selectionStart, b = ta.selectionEnd;
  if (a === b) { const w = wordAt(ta.value, a); if (w) [a, b] = w; }
  while (a < b && /\s/.test(ta.value[a])) a++;
  while (b > a && /\s/.test(ta.value[b - 1])) b--;
  if (a === b) return;
  remember(ta);
  const n = sign.length, inner = ta.value.slice(a, b);
  const on = ta.value.slice(a - n, a) === sign && ta.value.slice(b, b + n) === sign;
  ta.setRangeText(on ? inner : sign + inner + sign, on ? a - n : a, on ? b + n : b);
  ta.setSelectionRange(on ? a - n : a + n, on ? b - n : b + n);
  ta.dispatchEvent(new Event('input'));
}
// Überschrift: Zeile an der Schreibmarke bekommt „## “, noch einmal tippen nimmt es weg.
function headline(ta) {
  mic?.flush();
  const at = ta.selectionStart, from = ta.value.lastIndexOf('\n', at - 1) + 1;
  const mark = ta.value.slice(from).match(/^#{1,3} /)?.[0] || '';
  remember(ta);
  ta.setRangeText(mark ? '' : '## ', from, from + mark.length);
  ta.dispatchEvent(new Event('input'));
}
// Schreibmarke elementweise bewegen (Wort, Teilwort am Bindestrich, Lücke, Satzzeichen). Eine Markierung springt zuerst an ihr Ende.
function jump(ta, dir) {
  mic?.flush();
  const edges = [0, ...[...ta.value.matchAll(/[\p{L}\p{N}'’]+|\n|[^\S\n]+|[^\p{L}\p{N}'’\s]+/gu)].map(m => m.index + m[0].length)];
  let at = dir < 0 ? ta.selectionStart : ta.selectionEnd;
  if (ta.selectionStart === ta.selectionEnd) at = (dir < 0 ? edges.findLast(e => e < at) : edges.find(e => e > at)) ?? at;
  ta.focus();
  ta.setSelectionRange(at, at);
  paintEdit();
}
// Über dem unteren Rand des Textfelds: links die Tastatur, rechts H, B, I (nur mit Markierung).
function paintFloats(ta) {
  const live = ta.parentNode;
  if (!live.querySelector('.float')) live.append(
    el('div', { className: 'float keys' }, tool('keyboard', 'Tastatur ein oder aus', () => keyboard(ta), 'round')),
    el('div', { className: 'float formats' },
      tool('heading', 'Überschrift', () => headline(ta), 'round'), tool('bold', 'Fett', () => wrap(ta, '**'), 'round'), tool('italic', 'Kursiv', () => wrap(ta, '*'), 'round')));
  const marked = ta.selectionStart !== ta.selectionEnd;
  live.querySelector('.formats').hidden = !marked;
  live.querySelector('.keys').hidden = !(marked || document.activeElement === ta);
}
function tools(ta) {
  return el('div', { className: 'row breaks' },
    selectButton(ta),
    tool('copy', 'Kopieren', e => { const b = e.currentTarget; mic?.flush(); if (ta.value) copy(marked(ta)).then(ok => ok && flash(b)); }),
    tool('paste', 'Einsetzen', async () => {
      mic?.flush();
      const t = await readClip();
      if (t === null) return;
      done(); remember(ta);
      insertAtCursor(ta, before => [before + t, '']);
    }, 'grow paste'));
}
// Feste Leiste über den Tabs, nur im Diktat. Bearbeiten: Stift, oder von selbst, sobald Text markiert wird.
let editing = false;
const needText = fn => () => { draft().text.trim() ? fn() : say('Noch kein Text.'); };
// Eigener Reiter, arbeitet immer am aktuellen Entwurf. Beim erneuten Betreten neue Platzhalter-Nummern.
const newSeed = () => Math.floor(Math.random() * 900);
function anonTab() {
  const d = draft();
  if (!d.text.trim()) return [el('h1', {}, 'KI-Bearbeitung'), dim('Das Diktat ist leer. Sprich erst einen Text ein oder öffne unter „Einträge“ einen.'), btn('Zum Diktat', () => Go.go('write'), 'primary')];
  if (run?.id !== d.id) run = { id: d.id, keep: new Set(d.keep || []), seed: newSeed(), task: 'Zusammenfassen' };
  else if (run.left) { run.seed = newSeed(); run.left = false; }
  return anon();
}
function paintDock(show) {
  let dock = document.getElementById('dock');
  if (!dock) document.getElementById('bar').before(dock = el('div', { id: 'dock', className: 'breaks' }));
  dock.hidden = !show;
  if (!show) return;
  const ta = document.querySelector('.journal');
  // „stops“: beendet wie die übrigen Knöpfe erst die Aufnahme
  const step = (pic, label, fn) => ibtn(pic, label, needText(fn), 'stops');
  const steps = [step('wand', 'Korrigieren', () => open('fix'))];
  const bar1 = tools(ta);
  bar1.append(...steps);
  const panel = el('div', { id: 'edit' }, bar1);
  const [steps2, ...breaks] = breakKeys();
  // Schließen hebt die Markierung auf, sonst ginge die Leiste gleich wieder auf.
  const pen = tool('pen', 'Text bearbeiten', () => { editing = !editing; if (!editing) ta.selectionStart = ta.selectionEnd; paintEdit(); }, '');
  pen.id = 'pen';
  pen.classList.add('tall', 'breaks'); // „breaks“: stoppt eine laufende Aufnahme nicht
  const bar = document.getElementById('bar');
  bar.querySelector('#pen')?.remove();
  bar.append(pen);
  dock.replaceChildren(panel, row(steps2, ...breaks));
  movable(bar1, 'tools'); movable(dock.lastChild, 'breaks2'); movable(bar, 'bar2'); // neue Namen: alte Reihenfolgen gelten nicht mehr
  // Die Sprung-Pfeile bleiben fest an den beiden Enden der Werkzeugreihe.
  bar1.prepend(tool('left', 'An den Anfang springen', () => jump(ta, -1), 'jump'));
  bar1.append(tool('right', 'Ans Ende springen', () => jump(ta, 1), 'jump'));
  ['select', 'click', 'input', 'focus', 'blur'].forEach(n => ta.addEventListener(n, paintEdit));
  paintEdit();
}
// Name, unter dem gespeichert wird, und ob der Stand schon gesichert ist
function paintName() {
  const label = document.getElementById('name');
  if (!label) return;
  const d = draft(), saved = Go.db.entries.find(e => e.id === d.id);
  const state = d.sentAt ? 'in Obsidian' : saved && saved.text === d.text && saved.title === d.title ? 'lokal gespeichert' : 'nicht gespeichert';
  label.replaceChildren(el('div', {}, fileName(d) + (d.title ? ` · ${d.title}` : '')), el('div', {}, state));
}
// Ein bis zwei markierte Wörter lassen sich durch einen Listeneintrag ersetzen.
function paintSwap(ta) {
  const live = ta.parentNode, heard = ta.value.slice(ta.selectionStart, ta.selectionEnd).trim();
  let b = live.querySelector('.swap');
  if (!b) {
    live.append(b = tool('swap', 'Durch Listeneintrag ersetzen', () => swapSheet(ta), 'swap'));
  }
  b.hidden = !(/\p{L}/u.test(heard) && !heard.includes('\n') && heard.split(/\s+/).length <= 2);
}
// Wie ähnlich ein Listeneintrag dem Gehörten ist: Schreibweise, Klang und schon gelernte Hörfehler.
function likeness(heard, e) {
  const a = heard.toLowerCase(), code = cologne(heard);
  return Math.max(...[e.term, ...(e.aliases || [])].map(t => {
    const b = t.toLowerCase();
    return a === b ? 2 : 1 - distance(a, b) / Math.max(a.length, b.length) + (code && cologne(t) === code ? 0.5 : 0);
  }));
}
function swapSheet(ta) {
  mic?.flush();
  let from = ta.selectionStart, to = ta.selectionEnd;
  while (from < to && /\s/.test(ta.value[from])) from++;
  while (to > from && /\s/.test(ta.value[to - 1])) to--;
  const heard = ta.value.slice(from, to);
  if (!heard) return;
  sheet(`„${heard}“ ersetzen`, close => {
    const ranked = Go.db.list.map(e => [likeness(heard, e), e]).sort((x, y) => y[0] - x[0] || x[1].term.localeCompare(y[1].term, 'de')).map(x => x[1]);
    // Nur auf Wunsch merkt sich die App das Gehörte und ersetzt es künftig von selbst.
    const always = el('input', { type: 'checkbox', className: 'check' });
    const use = e => {
      close(); remember(ta);
      ta.setRangeText(e.term, from, to);
      ta.setSelectionRange(from, from + e.term.length);
      const low = heard.toLowerCase();
      if (always.checked && low !== e.term.toLowerCase()) e.aliases = [...new Set([...(e.aliases || []), low])];
      Go.save();
      ta.dispatchEvent(new Event('input'));
    };
    // Neuer Eintrag: Schreibweise prüfen, dann die Art antippen.
    const word = input('word', { value: heard, 'aria-label': 'Richtige Schreibweise', autocorrect: 'off' });
    const kinds = seg(STORED_KINDS, null, kind => {
      const term = word.value.trim();
      if (!term) return word.focus();
      let e = Go.db.list.find(x => x.term.toLowerCase() === term.toLowerCase());
      if (!e) Go.db.list.push(e = { id: uid(), term, kind, aliases: [], anon: kind !== 'Begriff' });
      use(e);
    });
    kinds.classList.add('kinds');
    const adding = el('div', { className: 'form', hidden: !!ranked.length }, word, kinds);
    const add = btn('+ Neuer Eintrag', () => { adding.hidden = !adding.hidden; });
    let filter = null, query = '';
    const filters = el('div', { className: 'chips filters' }), box = el('div', { className: 'chips' });
    const draw = () => {
      const chip = (label, key) => el('button', { type: 'button', className: 'chip' + (filter === key ? ' on' : ''), onclick: () => { filter = key; draw(); } }, label);
      filters.replaceChildren(...[chip('Alle', null), ranked.some(e => e.hard) && chip('⚑ Oft falsch', 'hard'),
        ...Object.keys(KINDS).filter(k => ranked.some(e => e.kind === k)).map(k => chip(k, k))].filter(Boolean));
      const hits = ranked.filter(e => (!filter || (filter === 'hard' ? e.hard : e.kind === filter))
        && [e.term, ...(e.aliases || [])].some(t => t.toLowerCase().includes(query)));
      // Oft falsch Verstandenes steht immer vorne.
      box.replaceChildren(...[...hits.filter(e => e.hard), ...hits.filter(e => !e.hard)].map(e =>
        el('button', { type: 'button', className: 'chip word' + (e.hard ? ' hard' : ''), onclick: () => use(e) }, e.hard ? `⚑ ${e.term}` : e.term)));
    };
    const search = input('q', { type: 'search', placeholder: 'In der Liste suchen', autocorrect: 'off' });
    search.addEventListener('input', debounce(() => { query = search.value.trim().toLowerCase(); draw(); }));
    draw();
    return [
      el('label', { className: 'card slim' }, el('span', { className: 'grow' }, 'Künftig immer ersetzen'), always),
      add, adding, search, filters, box,
    ];
  });
}
function paintEdit() {
  const ta = document.querySelector('.journal'), panel = document.getElementById('edit');
  if (!ta || !panel) return;
  panel.hidden = !editing;
  document.getElementById('pen')?.classList.toggle('primary', editing);
  document.getElementById('selall')?.classList.toggle('primary', allMarked(ta));
  for (const [id, stack] of [['undo', history], ['redo', future]]) {
    const b = document.getElementById(id);
    if (b) b.disabled = !stack.length;
  }
  paintName();
  paintErase();
  paintSwap(ta);
  paintFloats(ta);
}
document.addEventListener('selectionchange', paintEdit);

function toggleMic(d) {
  if (mic) { mic.stopping ? mic.end() : mic.stop(); return; }
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const failed = 'Spracherkennung klappt hier nicht. Bitte das 🎤 der Tastatur benutzen.';
  if (!SR) { micNote = failed; return paintMic(); }
  setDraft(d); prepareSound();
  if (navigator.audioSession) navigator.audioSession.type = 'auto';
  const m = mic = { live: '', stopping: false };
  let r, pending = '', silent = 0, open = [], taken = [];
  const denied = () => {
    m.stopping = true; m.end(); // still beenden, dann erklären statt nur zu scheitern
    dialog('Die Spracherkennung ist blockiert. Tippe auf „Nochmal fragen“. Kommt keine Abfrage: App ganz schließen und neu öffnen. Sonst in den iOS-Einstellungen unter Datenschutz & Sicherheit › Mikrofon und › Spracherkennung erlauben und unter Allgemein › Tastatur die Diktierfunktion einschalten. Das App-Symbol nicht löschen, sonst sind die Einträge weg.',
      [['Schließen', ''], ['Nochmal fragen', 'primary', () => toggleMic(draft())]]);
  };
  m.end = (note = '') => {
    if (mic !== m) return;
    clearTimeout(m.timer); addSpoken(d.id, pending); pending = '';
    mic = null; micNote = note; r.onresult = r.onend = r.onerror = null; r.abort(); paintMic(); stayAwake(false);
    if (m.after) setTimeout(m.after);
    if (note && !m.stopping) { // nicht selbst gestoppt: Ton und Meldung
      beep();
      dialog(note, [['Später', ''], ['Weiter aufnehmen', 'primary', () => { micNote = ''; toggleMic(draft()); }]]);
    }
  };
  // Vor einem Umbruch das schon Gehörte übernehmen und merken, damit es nicht doppelt ankommt.
  m.flush = () => {
    addSpoken(d.id, pending); pending = '';
    open.forEach(([i, words]) => { taken[i] = words; });
    open = []; m.live = ''; paintMic();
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
      m.live = pending; paintMic();
    };
    r.onerror = e => {
      if (['not-allowed', 'service-not-allowed'].includes(e.error)) denied();
      else if (['audio-capture', 'network'].includes(e.error)) m.end(failed);
    };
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

// Gedrückt halten, dann seitlich ziehen: ordnet die Knöpfe einer Reihe um. Die Reihenfolge bleibt auf dem Gerät.
let dragged = 0;
function movable(box, name) {
  const items = [...box.children].filter(c => c.tagName === 'BUTTON');
  const key = b => b.id || b.dataset.key || b.getAttribute('aria-label');
  const order = Go.get('order.' + name, []);
  const rank = b => { const i = order.indexOf(key(b)); return i < 0 ? order.length + items.indexOf(b) : i; };
  box.append(...[...items].sort((a, b) => rank(a) - rank(b)));
  items.forEach(b => {
    b.classList.add('movable', 'holdable');
    b.addEventListener('contextmenu', e => e.preventDefault());
    b.addEventListener('pointerdown', start => {
      let active = false, moved = false;
      const timer = setTimeout(() => { active = true; b.classList.add('dragging'); navigator.vibrate?.(20); }, 600);
      const move = e => {
        if (!active) { if (Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY) > 12) clearTimeout(timer); return; }
        if (Math.abs(e.clientX - start.clientX) > 12) moved = true;
        // Nicht den gezogenen Knopf verschieben, sondern den Nachbarn an ihm vorbei
        for (const other of box.querySelectorAll(':scope > button')) {
          if (other === b) continue;
          const r = other.getBoundingClientRect(), mid = r.left + r.width / 2;
          const before = !!(other.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
          if (before && e.clientX < mid) { b.after(other); } else if (!before && e.clientX > mid) { b.before(other); }
        }
      };
      const end = () => {
        clearTimeout(timer);
        ['pointermove', 'pointerup', 'pointercancel'].forEach((n, i) => removeEventListener(n, i ? end : move));
        if (!active) return;
        b.classList.remove('dragging');
        if (moved) dragged = Date.now(); // nur lange gedrückt: zählt als normaler Tipp
        Go.put('order.' + name, [...box.querySelectorAll(':scope > button')].map(key));
      };
      addEventListener('pointermove', move); addEventListener('pointerup', end); addEventListener('pointercancel', end);
    });
  });
}

// Während der Aufnahme stoppt jeder andere Knopf zuerst das Mikrofon, damit kein Text verloren geht.
document.addEventListener('click', e => {
  if (Date.now() - dragged < 500) { e.preventDefault(); e.stopPropagation(); return; } // Verschieben löst nichts aus
  const b = e.target.closest('button');
  if (!mic || !b || b.id === 'mic' || (b.closest('dialog, .breaks') && !b.classList.contains('stops'))) return;
  e.preventDefault(); e.stopPropagation();
  // Reiter und Speichern laufen nach dem Stoppen von selbst; Kopieren und Kurzbefehle brauchen auf iOS einen echten Tipp.
  if (b.closest('nav') || b.classList.contains('save')) mic.after = () => { const now = b.isConnected ? b : document.querySelector('#bar .save'); now?.click(); };
  else micNote = 'Aufnahme wird beendet. Danach bitte noch einmal tippen.';
  if (!mic.stopping) mic.stop();
}, true);
document.addEventListener('visibilitychange', () => { if (document.hidden) mic?.end('Aufnahme beendet.'); });

// ---------- Sperre: Face ID per Passkey. Nur Sichtschutz, die Daten werden nicht verschlüsselt. ----------
// Liegt außerhalb der Daten: gilt auch im Testmodus und kommt nie über einen Import herein.
const LOCK = 'gojournal.lock', PASS = 'gojournal.pass', GRACE = 2 * 60e3;
const lockId = () => localStorage.getItem(LOCK);
const random = n => crypto.getRandomValues(new Uint8Array(n));
async function newPasskey() {
  const c = await navigator.credentials.create({ publicKey: {
    challenge: random(32), rp: { name: 'GoJournal' }, timeout: 60000,
    user: { id: new TextEncoder().encode('gojournal-lock'), name: 'GoJournal', displayName: 'GoJournal Sperre' },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
    authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
  } });
  localStorage.setItem(LOCK, btoa(String.fromCharCode(...new Uint8Array(c.rawId))));
}
const verify = () => navigator.credentials.get({ publicKey: { challenge: random(32), userVerification: 'required', timeout: 60000,
  allowCredentials: [{ type: 'public-key', id: Uint8Array.from(atob(lockId()), c => c.charCodeAt(0)) }] } });
function lock() {
  if (!lockId() || !window.PublicKeyCredential || document.querySelector('dialog.lock')) return;
  let busy = false;
  const unlock = async how => {
    if (busy) return;
    busy = true;
    try { await how(); d.dataset.ok = '1'; d.close(); d.remove(); } catch { /* abgebrochen: bleibt gesperrt */ }
    busy = false;
  };
  const d = el('dialog', { className: 'lock', oncancel: e => e.preventDefault(), onclose: () => { if (!d.dataset.ok) d.showModal(); } },
    el('h1', {}, 'GoJournal'), btn('Mit Face ID öffnen', () => unlock(verify), 'primary'),
    // Auch das verlangt Face ID oder den Gerätecode: niemand sperrt sich aus, Fremde kommen nicht rein.
    btn('Passkey gelöscht? Neu einrichten', () => unlock(newPasskey)));
  document.body.append(d); d.showModal();
  unlock(verify);
}
// Kurz weg (Kurzbefehl, Obsidian) sperrt nicht.
const leaveFor = url => { localStorage.setItem(PASS, Date.now()); location.href = url; };
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); return; }
  localStorage.removeItem(PASS);
  if (hiddenAt && Date.now() - hiddenAt > GRACE) lock();
});
function lockSettings() {
  if (!window.PublicKeyCredential) return [];
  return [
    heading('Sperre', 'Face ID beim Öffnen und nach mehr als 2 Minuten im Hintergrund. Schlägt Face ID fehl, geht der Gerätecode. Die Daten werden nicht verschlüsselt.'),
    lockId()
      ? btn('Face-ID-Sperre ausschalten', async () => { try { await verify(); } catch { return; } localStorage.removeItem(LOCK); Go.render(); })
      : btn('Face-ID-Sperre einrichten', async () => { try { await newPasskey(); } catch { return say('Die Sperre wurde nicht eingerichtet.'); } Go.render(); toast('Sperre ist aktiv'); }),
  ];
}

const QUESTIONS = ['Was war heute das Beste?', 'Was hat dich beschäftigt?', 'Worauf bist du stolz?', 'Was hast du gelernt?', 'Mit wem hattest du eine gute Zeit?', 'Was nimmst du dir für morgen vor?'];
// Namen aus der eigenen Liste im Textfeld farbig und kursiv; am Text selbst ändert sich nichts.
mdHighlight = text => (Go.db?.list || []).filter(e => e.kind === 'Name')
  .flatMap(e => [e.term, ...(e.aliases || []), ...e.term.split(/\s+/).filter(p => p.length > 2)])
  .flatMap(t => [...text.matchAll(wordRe(t, 'i'))].map(m => [m.index, m.index + m[1].length]));
function saveButton() {
  const b = ibtn('save', 'Speichern', () => { if (b.classList.contains('erasing')) erase(); else needText(saveSheet)(); }, 'tall save');
  b.id = 'save'; // fester Name für die gespeicherte Reihenfolge, auch während er „Löschen“ zeigt
  b.onmousedown = e => { if (b.classList.contains('erasing')) e.preventDefault(); }; // Schreibmarke und Markierung bleiben
  return b;
}
function write() {
  const d = draft();
  const text = editor(mdEditor({ value: d.text, label: 'Journaltext', placeholder: 'Aufnehmen oder einsetzen …', onEnter: enterKey }));
  text.classList.add('journal', 'pastehere', 'md');
  // „insertText“ kommt nur von der Tastatur: dann passt der Rückgängig-Stapel nicht mehr.
  text.addEventListener('input', e => { if (e.inputType) { history = []; future = []; } d.text = text.value; delete d.sentAt; setDraft(d); });
  text.addEventListener('scroll', () => { const g = text.nextSibling; if (g) g.scrollTop = text.scrollTop; });
  return [
    row(el('h1', {}, 'Diktat'), el('div', { id: 'name', className: 'grow dim' }),
      ibtn('plus', 'Neuer Eintrag', () => replaceDraft(blank())), info('Befehle beim Sprechen: „Punkt“, „Komma“, „Fragezeichen“, „neuer Satz“, „neue Zeile“, „neuer Stichpunkt“, „neuer Absatz“, „streich das“. Ein Tipp in den Text markiert das Wort, ein Doppeltipp den Listenpunkt oder Absatz, Sprache ersetzt die Markierung. Der Stift zeigt Markieren, Kopieren, Einsetzen, Tastatur und Korrigieren. Bei Aufnahme, Stift oder Markierung wird Speichern zu Löschen. Die KI-Bearbeitung hat unten einen eigenen Reiter. Die Aufnahme nutzt die Spracherkennung von Safari, dabei kann Audio an Apple gehen.')),
    settings().prompt ? dim(QUESTIONS[new Date(d.date).getDate() % QUESTIONS.length]) : null,
    el('div', { className: 'live' }, text, el('div', { className: 'ghost md', 'aria-hidden': 'true' })),
    el('div', { id: 'micinfo', className: 'dim', role: 'status' }, micNote),
    actionbar(saveButton(),
      window.GO_ARTIFACT ? null : el('button', { type: 'button', id: 'mic', className: 'btn mic grow tall', 'aria-label': micLabel(), onmousedown: keep, onclick: () => { micNote = ''; toggleMic(d); } }, icon(mic ? 'pause' : 'mic'))),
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
    else Go.db.list.push({ id: uid(), term: h.term, kind: 'Begriff', aliases: [heard], anon: false });
    Go.save(); Go.render();
  };
  const replaceText = input => {
    const old = d.text, v = input;
    done(); d.text = v; delete d.sentAt; setDraft(d); Go.render();
    toast('Text ersetzt', () => { d.text = old; setDraft(d); Go.render(); });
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
    heading('Kurzbefehl', 'Der Kurzbefehl bekommt nur den Text, der Auftrag steht im Kurzbefehl. Zurück in der App ersetzt „Einsetzen“ den Text durch das Ergebnis. Anleitung unter Mehr.'),
    shortcutRow('fix', () => runShortcut('fix', d.text), tool('paste', 'Text durch Zwischenablage ersetzen', async () => {
      const v = (await readClip())?.trim();
      if (v) replaceText(v);
    }, 'paste')),
    pasteField('Oder hier lange drücken und „Einsetzen“', replaceText),
  ];
}

const TASKS = {
  Zusammenfassen: 'Fasse den folgenden Journaleintrag auf Deutsch kurz zusammen.',
  Verbessern: 'Verbessere den folgenden Journaleintrag sprachlich, ohne den Inhalt zu ändern.',
  'Nur Text': '',
};
// Antippen wählt ein Wort, darüberziehen mehrere (z. B. Vor- und Nachname). done(erstes, letztes) bekommt die Auswahl.
function wordSelect(view, done) {
  const units = () => [...view.querySelectorAll('[data-raw]')];
  const unitAt = (x, y) => { const n = document.elementFromPoint(x, y)?.closest('[data-raw]'); return view.contains(n) ? n : null; };
  const span = (a, b) => { const all = units(), i = all.indexOf(a), j = all.indexOf(b); return all.slice(Math.min(i, j), Math.max(i, j) + 1); };
  const paint = list => units().forEach(u => u.classList.toggle('picked', list.includes(u)));
  let from = null, to = null, dragged = false;
  view.addEventListener('pointerdown', e => { from = to = e.target.closest('[data-raw]'); dragged = false; });
  view.addEventListener('pointermove', e => {
    const u = from && unitAt(e.clientX, e.clientY);
    if (!u || u === to) return;
    to = u; dragged = true; paint(span(from, to));
  });
  view.addEventListener('pointercancel', () => { from = null; paint([]); }); // senkrecht gewischt: nur gescrollt
  view.addEventListener('pointerup', () => {
    if (!from || !dragged || to === from) return;
    const list = span(from, to);
    setTimeout(() => { paint([]); done(list[0], list.at(-1)); });
  });
  view.addEventListener('click', e => {
    const u = e.target.closest('[data-raw]');
    if (u && !dragged) done(u, u);
  });
}
// Der Text zwischen zwei Einheiten, Platzhalter als das Wort, für das sie stehen.
function rawBetween(first, last) {
  let out = '';
  for (let n = first; n; n = n.nextSibling) {
    out += n.dataset?.raw ?? n.textContent;
    if (n === last) break;
  }
  return out.replace(/\s+/g, ' ').trim();
}
const keptOff = () => new Set(Go.db.list.filter(e => !isAnon(e)).map(e => e.term.toLowerCase()));
// Ausnahmen gelten je Eintrag und werden mit ihm gespeichert.
function setKeep(d, word, keepIt) {
  run.keep[keepIt ? 'add' : 'delete'](word.toLowerCase());
  d.keep = [...run.keep]; setDraft(d);
}
function replaceNow(d, word, kind) {
  [word, ...word.split(' ')].forEach(w => setKeep(d, w, false));
  const e = Go.db.list.find(x => x.term.toLowerCase() === word.toLowerCase());
  if (e) e.anon = true; else Go.db.list.push({ id: uid(), term: word, kind, aliases: [], anon: true });
  Go.save(); Go.render();
}
function mark(d, word) {
  if (Go.db.list.some(e => e.term.toLowerCase() === word.toLowerCase())) return replaceNow(d, word);
  sheet(word, close => [
    el('div', { className: 'cols' }, STORED_KINDS.map(kind => btn(kind, () => { close(); replaceNow(d, word, kind); }))),
  ], () => document.querySelectorAll('.preview.anon .picked').forEach(n => n.classList.remove('picked')));
}
// Filter nach Kategorie mit Anzahl; ohne Filter alle, je Kategorie unter einer Überschrift und alphabetisch.
function byKind(items, active, name, render, onpick) {
  const count = k => items.filter(x => x.kind === k).length;
  const kinds = Object.keys(KINDS).filter(count);
  if (!kinds.includes(active)) active = null;
  const chip = (label, kind) => el('button', { type: 'button', className: 'chip' + (active === kind ? ' on' : ''), onclick: () => onpick(kind) }, label);
  return [
    kinds.length > 1 ? el('div', { className: 'chips' }, chip(`Alle ${items.length}`, null), kinds.map(k => chip(`${k} ${count(k)}`, k))) : null,
    (active ? [active] : kinds).map(k => [h2(k), items.filter(x => x.kind === k).sort((a, b) => name(a).localeCompare(name(b), 'de')).map(render)]),
  ];
}
// Alle ersetzten Wörter dieses Textes, je Wort ein Schalter.
function replacedWords(d) {
  const a = anonymize(d.text, Go.db.list.filter(isAnon), [], keptOff(), 0);
  const found = new Map();
  for (const p of a.parts) if (!isText(p) && !found.has(p.str.toLowerCase()))
    found.set(p.str.toLowerCase(), { str: p.str, kind: Object.keys(KINDS).find(k => p.token.startsWith(`[${KINDS[k]}_`)) });
  return [...found.values()];
}
function wordsSheet(d) {
  let only = null;
  sheet('Ersetzte Wörter', (close, redraw) => {
    const list = replacedWords(d);
    return [
      list.length ? null : dim('In diesem Text wird nichts ersetzt.'),
      byKind(list, only, w => w.str, w => el('label', { className: 'card slim' }, el('span', { className: 'grow' }, w.str),
        el('input', { type: 'checkbox', className: 'check', 'aria-label': `${w.str} ersetzen`, checked: !run.keep.has(w.str.toLowerCase()),
          onchange: e => { setKeep(d, w.str, !e.target.checked); Go.render(); } })), k => { only = k; redraw(); }),
    ];
  });
}
function anon() {
  const d = draft();
  // Ausgeschaltete Einträge bleiben stehen, auch wenn die App sie sonst selbst erkennen würde.
  const a = anonymize(d.text, Go.db.list.filter(isAnon), [], new Set([...run.keep, ...keptOff()]), run.seed);
  const unit = (cls, raw, label, title) => el('span', { className: cls, 'data-raw': raw, title: title || '' }, label);
  const words = t => t.split(/([\p{L}\p{N}-]+)/u).map((s, i) => i % 2 ? unit('word-tap', s, s) : document.createTextNode(s));
  // Im Klartext bleiben die ersetzten Wörter umrahmt, nur dezenter.
  const pieces = a.parts.flatMap(p => isText(p) ? words(p) : [run.clear ? unit('token soft', p.str, p.str, p.token) : unit('token', p.str, p.token, p.str)]);
  const view = el('div', { className: 'preview anon', onscroll: e => { run.scroll = e.target.scrollTop; } }, pieces);
  wordSelect(view, (first, last) => {
    if (first !== last || first.classList.contains('word-tap')) {
      // sofort gekennzeichnet, auch während die Kategorie noch gewählt wird
      for (let n = first; n; n = n === last ? null : n.nextSibling) n.classList?.add('picked');
      return mark(d, rawBetween(first, last));
    }
    const str = first.dataset.raw;
    ask(run.clear ? `„${str}“ in diesem Text nicht ersetzen?` : `${first.textContent} steht für „${str}“. Diesmal im Klartext lassen?`, () => { setKeep(d, str, true); Go.render(); });
  });
  setTimeout(() => { view.scrollTop = run?.scroll || 0; });
  const peek = ibtn(run.clear ? 'eye' : 'mask', run.clear ? 'Klartext wird angezeigt' : 'Pseudonyme werden angezeigt',
    () => { run.clear = !run.clear; Go.render(); }, 'fab' + (run.clear ? '' : ' primary'));
  peek.setAttribute('aria-pressed', !run.clear);
  const unclear = AMBIGUOUS.filter(w => a.text.split(/[^\p{L}]+/u).includes(w));
  const count = replacedWords(d).filter(w => !run.keep.has(w.str.toLowerCase())).length;
  return [
    actionbar(btn('Sicher Kopieren', async e => { const b = e.currentTarget; if (await copyAnon(d, a.map, a.text)) flash(b); }, 'grow primary'),
      btn('KI Bearbeiten', () => aiSheet(d, a), 'grow')),
    row(el('h1', { className: 'grow' }, 'KI-Bearbeitung'), info('Bitte prüfen: Unbekannte Namen und Orte findet die App nicht sicher. Wort antippen oder über mehrere Wörter ziehen, um sie zu ersetzen. Platzhalter antippen, um ihn im Klartext zu zeigen. Der runde Knopf wechselt zwischen Pseudonymen und Klartext; im Klartext sind die ersetzten Wörter umrahmt. „Sicher Kopieren“ kopiert immer die Fassung mit Pseudonymen.')),
    el('div', { className: 'peek' }, view, peek),
    unclear.length ? dim('Doppeldeutig, nicht ersetzt: ' + unclear.join(', ')) : null,
    btn(`Ersetzte Wörter (${count})`, () => wordsSheet(d)),
  ];
}
// Zuordnung je Eintrag, damit auch spätere Antworten noch zurückübersetzt werden
async function copyAnon(d, map, text) {
  if (!await copy(text)) return false;
  const maps = Go.get(Go.key('maps'), {});
  delete maps[d.id]; Go.put(Go.key('maps'), Object.fromEntries([...Object.entries(maps), [d.id, map]].slice(-30)));
  return true;
}
// Liste eines Sprachmodells gesammelt in die eigene Liste übernehmen.
function importTerms(raw) {
  const found = parseTerms(raw);
  if (!found) { say('Darin steckt kein lesbares JSON. Erwartet wird z. B. {"namen":[],"orte":[],"organisationen":[]}.'); return false; }
  const known = new Set(Go.db.list.flatMap(e => [e.term, ...(e.aliases || [])]).map(t => t.toLowerCase()));
  const fresh = found.filter(f => {
    const t = f.term.toLowerCase();
    if (f.kind === 'Zahl' || known.has(t) || (f.kind === 'Begriff' && SAFE.has(t))) return false;
    return known.add(t);
  });
  if (!fresh.length) { toast('Nichts Neues gefunden'); return true; }
  Go.change(`${fresh.length} neu in der Liste`, () => { Go.db.list.push(...fresh.map(f => ({ id: uid(), term: f.term, kind: f.kind, aliases: [], anon: true }))); });
  return true;
}
function termsSheet() {
  sheet('Wörter importieren', close => {
    const box = el('textarea', { 'aria-label': 'Liste einsetzen', placeholder: 'Oder hier lange drücken, „Einsetzen“' });
    const add = raw => { if (importTerms(raw)) close(); };
    box.addEventListener('paste', () => setTimeout(() => { if (box.value.trim()) add(box.value); }, 50));
    return [
      btn('Aus Zwischenablage übernehmen', async () => { const t = await readClip(); if (t !== null) add(t); }, 'primary'),
      box,
      btn('Zur Liste hinzufügen', () => { if (box.value.trim()) add(box.value); }),
      dim('Erwartet wird die JSON-Antwort mit Kategorien. Der Auftrag dafür steht unter ⋯ („Anfrage Begriffe“).'),
    ];
  });
}
function aiSheet(d, a) {
  const restored = el('div');
  sheet('KI Bearbeiten', (close, redraw) => {
    const head = TASKS[run.task];
    const out = head ? `${head} Platzhalter in eckigen Klammern (z. B. [PERSON_123]) unverändert übernehmen.\n\n${a.text}` : a.text;
    const old = Go.get(Go.key('map'), null); // Stand bis 0.7.0
    const saved = Go.get(Go.key('maps'), {})[d.id] || (old?.id === d.id ? old.map : null);
    const answer = el('textarea', { 'aria-label': 'Antwort der KI', placeholder: 'Antwort hier einsetzen' });
    return [
      seg(Object.keys(TASKS), run.task, t => { run.task = t; redraw(); }),
      btn(head ? 'Mit Auftrag kopieren (anonym)' : 'Anonym kopieren', async () => { if (await copyAnon(d, a.map, out)) { redraw(); flash(document.querySelector('dialog[open] .btn.primary')); } }, 'primary'),
      h2('Antwort der KI'),
      saved ? [
        answer,
        row(btn('Einsetzen', async () => { const t = await readClip(); if (t !== null) { done(); answer.value = t; } }, 'grow'),
          btn('Namen zurücksetzen', () => {
            if (!answer.value.trim()) return;
            const result = restore(answer.value.trim(), saved);
            restored.replaceChildren(el('div', { className: 'form' }, el('div', { className: 'preview' }, result),
              btn('An den Eintrag anhängen', () => { d.text = `${d.text.trim()}\n\n### KI (${run.task})\n${result}`; delete d.sentAt; close(); run = null; setDraft(d); Go.go('write'); }, 'primary'),
              btn('Kopieren', e => { const b = e.currentTarget; copy(result).then(ok => ok && flash(b)); })));
          }, 'grow')),
        restored,
      ] : dim('Erst den anonymen Text kopieren. Die Zuordnung bleibt auf dem Gerät.'),
    ];
  });
}
// Schalter „anonymisieren“ eines Listeneintrags
const anonSwitch = e => el('input', { type: 'checkbox', className: 'check', 'aria-label': `${e.term} anonymisieren`, checked: isAnon(e),
  onclick: ev => ev.stopPropagation(), onchange: ev => { e.anon = ev.target.checked; run?.keep.delete(e.term.toLowerCase()); Go.save(); Go.render(); } });

let picking = false, result = '';
const picked = new Set();
const chosenEntries = () => Go.db.entries.filter(e => picked.has(e.id)).sort((a, b) => a.date.localeCompare(b.date));
// Mehrere Einträge als ein Text; ein einzelner geht ohne Überschrift raus.
const joined = list => list.length === 1 ? list[0].text : list.map(e => `## ${e.date}${e.title ? ' ' + e.title : ''}\n\n${e.text.trim()}`).join('\n\n');
// Ein Tag = eine Datei, so wie die Notizen im Vault.
function mdFiles(list) {
  const days = new Map();
  for (const e of list) {
    const name = fileName(e) + '.md';
    days.set(name, days.has(name) ? days.get(name) + '\n' + body(e) : markdown(e));
  }
  return [...days].map(([name, text]) => new File([text], name, { type: 'text/markdown' }));
}
async function exportMd(list) {
  const files = mdFiles(list);
  if (navigator.canShare?.({ files })) { try { await navigator.share({ files }); } catch { /* abgebrochen */ } return; }
  for (const file of files) {
    const a = el('a', { href: URL.createObjectURL(file), download: file.name });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
}
// Notiz aus dem Vault lesen: Datum aus dem Kopf oder Dateinamen, erste Überschrift als Titel.
function parseNote(name, raw) {
  const head = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  const date = head?.[1].match(/^date:\s*(\d{4}-\d{2}-\d{2})/m)?.[1] || name.match(/\d{4}-\d{2}-\d{2}/)?.[0] || today();
  let text = raw.slice(head?.[0].length || 0).replace(/\r/g, '').trim(), title = '';
  const first = text.match(/^## (.+)\n*/);
  if (first) { title = first[1].trim(); text = text.slice(first[0].length).trim(); }
  return { id: uid(), date, title, text, file: name.replace(/\.(md|markdown|txt)$/i, '') };
}
async function loadNotes(files) {
  const notes = [];
  for (const f of files) notes.push(parseNote(f.name, await f.text()));
  const fresh = notes.filter(n => n.text && !Go.db.entries.some(e => e.date === n.date && e.text === n.text));
  if (!fresh.length) return say('Keine neuen Einträge in der Auswahl.');
  Go.change(`${fresh.length} ${fresh.length === 1 ? 'Eintrag' : 'Einträge'} geladen`, () => { Go.db.entries.push(...fresh); });
}
function resultSheet() {
  sheet('Ergebnis', () => {
    const box = el('textarea', { 'aria-label': 'Ergebnis', placeholder: 'Hier lange drücken, „Einsetzen“', value: result, className: 'result', oninput: e => { result = e.target.value; } });
    return [
      btn('Aus Zwischenablage holen', async () => { const t = await readClip(); if (t !== null) { done(); box.value = result = t; } }, 'primary'),
      box,
      btn('Kopieren', e => { const b = e.currentTarget; if (result) copy(result).then(ok => ok && flash(b)); }),
    ];
  });
}
function entries() {
  const box = el('div', { className: 'form' });
  let query = '';
  const toggle = id => { picked.has(id) ? picked.delete(id) : picked.add(id); Go.render(); };
  const draw = () => box.replaceChildren(...[...Go.db.entries].sort((a, b) => b.date.localeCompare(a.date))
    .filter(e => (e.title + ' ' + e.text).toLowerCase().includes(query))
    .map(e => {
      const c = card(`${fmtDate(e.date)}${e.title ? ' · ' + e.title : ''}`, e.text.slice(0, 90) + (e.text.length > 90 ? ' …' : ''),
        () => picking ? toggle(e.id) : draft().id === e.id ? Go.go('write') : replaceDraft({ ...e }),
        picking ? el('input', { type: 'checkbox', className: 'check', 'aria-label': `${e.title || e.date} auswählen`, checked: picked.has(e.id), onclick: ev => ev.stopPropagation(), onchange: () => toggle(e.id) })
          : del('Eintrag löschen', () => ask(`Eintrag vom ${fmtDate(e.date)}${e.title ? ' „' + e.title + '“' : ''} löschen? In Obsidian bleibt er.`, () => wipe(() => { Go.db.entries = Go.db.entries.filter(x => x.id !== e.id); }))));
      return c;
    }));
  let timer;
  const search = input('q', { type: 'search', placeholder: 'Suchen', oninput: e => { clearTimeout(timer); timer = setTimeout(() => { query = e.target.value.toLowerCase(); draw(); }, 250); } });
  draw();
  const old = binned();
  const file = el('input', { type: 'file', multiple: true, accept: '.md,.markdown,.txt,text/markdown,text/plain', hidden: true, onchange: e => { const list = [...e.target.files]; e.target.value = ''; loadNotes(list); } });
  const need = fn => () => picked.size ? fn() : say('Erst Einträge antippen.');
  const pick = shortcutRow('entries', need(() => { result = ''; runShortcut('entries', joined(chosenEntries())); }));
  return [
    h1('Einträge'),
    row(btn(picking ? `Fertig (${picked.size})` : 'Auswählen', () => { picking = !picking; picked.clear(); Go.render(); }, 'grow' + (picking ? ' primary' : '')),
      btn('Aus Vault laden', () => file.click(), 'grow'), file),
    picking ? [pick, row(btn('Ergebnis', resultSheet, 'grow'), btn('Ins Vault exportieren', need(() => exportMd(chosenEntries())), 'grow'))] : null,
    search, box, Go.db.entries.length ? null : dim('Noch keine Einträge.'),
    old.length && !picking ? [h2('Verworfen oder überschrieben'), old.map(x => card(`${fmtDate(x.date)}${x.title ? ' · ' + x.title : ''}`, x.text.slice(0, 90) + (x.text.length > 90 ? ' …' : ''),
      // als eigener Eintrag zurück, damit beim Speichern nichts überschrieben wird
      () => replaceDraft({ id: uid(), date: x.date, title: x.title, text: x.text })))] : null,
  ];
}

let listKind = null;
// Status „oft falsch verstanden“: steht beim Ersetzen im Text oben.
function hardSwitch(e) {
  const b = ibtn('flag', `${e.term}: oft falsch verstanden`, ev => { ev.stopPropagation(); e.hard = !e.hard; Go.save(); Go.render(); }, 'flag' + (e.hard ? ' on' : ''));
  b.setAttribute('aria-pressed', !!e.hard);
  return b;
}
// Gelöschtes lässt sich über den Pfeil im Kopf der Liste zurückholen, ohne Meldung.
let removed = [];
function listView() {
  const e = Go.db.list.find(x => x.id === Go.open);
  const note = dim('');
  if (e) return [
    h1('Eintrag'), actionbar(ibtn('back', 'Zurück zur Liste', () => open(null))),
    form([
      field('Richtige Schreibweise', input('term', { value: e.term, required: true })),
      field('Art', select('kind', STORED_KINDS, e.kind)),
      field('Falsch gehört als (mit Komma)', input('aliases', { value: (e.aliases || []).join(', '), autocapitalize: 'off' })),
      el('label', { className: 'card' }, el('span', { className: 'grow' }, 'Für die KI ersetzen'),
        el('input', { type: 'checkbox', className: 'check', name: 'anon', checked: isAnon(e) })),
      el('label', { className: 'card' }, el('span', { className: 'grow' }, 'Oft falsch verstanden (beim Ersetzen oben)'),
        el('input', { type: 'checkbox', className: 'check', name: 'hard', checked: !!e.hard })),
    ], 'Speichern', v => {
      if (Go.db.list.some(x => x !== e && x.term.toLowerCase() === v.term.toLowerCase())) { note.textContent = 'Steht schon in der Liste.'; return; }
      Object.assign(e, { term: v.term, kind: v.kind, anon: 'anon' in v, hard: 'hard' in v, aliases: v.aliases.split(',').map(s => s.trim()).filter(Boolean) }); Go.save(); open(null);
    }),
    note,
    btn('Löschen', () => { removed.push([Go.db.list.indexOf(e), e]); Go.db.list = Go.db.list.filter(x => x !== e); Go.save(); open(null); }, 'danger'),
  ];
  // Ein Feld zum Suchen und Anlegen: tippen, dann die Art antippen.
  const box = el('div', { className: 'form' });
  const field1 = input('term', { placeholder: 'Suchen oder neu eintragen', autocapitalize: 'words', autocorrect: 'off' });
  const draw = () => {
    const q = field1.value.trim().toLowerCase();
    const hits = Go.db.list.filter(x => [x.term, ...(x.aliases || [])].some(t => t.toLowerCase().includes(q)));
    box.replaceChildren(...byKind(hits, listKind, x => x.term, x => el('div', { className: 'card tap slim', onclick: () => open(x.id) },
      el('span', { className: 'grow' }, x.term, x.aliases?.length ? dim(x.aliases.join(' · ')) : null), hardSwitch(x), anonSwitch(x)),
      k => { listKind = k; draw(); }).flat(Infinity).filter(Boolean));
  };
  const add = kind => {
    const term = field1.value.trim();
    if (!term) { field1.focus(); return; }
    // Vorhandenes zeigt die gefilterte Liste darunter bereits.
    if (Go.db.list.some(x => x.term.toLowerCase() === term.toLowerCase())) return;
    Go.db.list.push({ id: uid(), term, kind, aliases: [], anon: kind !== 'Begriff' }); Go.save(); field1.value = ''; Go.render();
  };
  field1.addEventListener('input', debounce(draw));
  const kinds = seg(STORED_KINDS, null, add);
  kinds.classList.add('kinds');
  // Die Kategorien zum Anlegen erscheinen erst, wenn etwas im Feld steht.
  const adding = el('div', { className: 'form', hidden: true }, dim('Neu eintragen als:'), kinds);
  field1.addEventListener('input', () => { adding.hidden = !field1.value.trim(); });
  draw();
  return [
    row(el('h1', { className: 'grow' }, 'Liste'), removed.length ? ibtn('undo', `„${removed.at(-1)[1].term}“ wiederherstellen`, () => {
      const [i, x] = removed.pop(); Go.db.list.splice(i, 0, x); Go.save(); Go.render();
    }) : null, info(`Eine Liste für beides: Jeder Eintrag verbessert die Korrektur. Mit Haken wird er in der KI-Bearbeitung auch ersetzt (Begriffe sind ohne Haken). Fest eingebaut sind außerdem ${STD_TERMS.length} Kletterbegriffe (bleiben stehen), ${STD_PLACES.length} Orte und ${STD_NAMES.length} Vornamen (werden ersetzt).`)),
    field1,
    adding,
    btn('Wörter importieren', termsSheet),
    dim('Fahne = oft falsch verstanden · Haken = in der KI-Bearbeitung ersetzen'),
    box,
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
    ], 'Einstellungen speichern', v => { Object.entries(v).forEach(([k, x]) => set(k, x)); toast('Gespeichert'); }),
    el('label', { className: 'card' }, el('span', { className: 'grow' }, 'Leitfrage anzeigen'),
      el('input', { type: 'checkbox', className: 'check', checked: s.prompt, onchange: e => set('prompt', e.target.checked) })),
    ...lockSettings(),
    h2('Testen: Zwischenablage'), btn('Zwischenablage ansehen', clipSheet),
    ...shortcutSettings(),
    heading('Anfragen für die Kurzbefehle', 'In „Modell verwenden“ zuerst diesen Text einsetzen, dahinter die Variable „Kurzbefehleingabe“.'),
    [['Korrektur', CORRECT], ['Begriffe', FIND]].map(([label, task]) => [btn(`Anfrage ${label} kopieren`, e => { const b = e.currentTarget; copy(task).then(ok => ok && flash(b)); }), dim(task)]),
    heading('Anleitungen', 'Kurzbefehl anlegen (je Name einmal): In „Kurzbefehle“ auf +, den Namen genau wie oben vergeben. 1. „Modell verwenden“, Modell „Auf dem Gerät“, als Anfrage den Text von oben und dahinter „Kurzbefehleingabe“, Ausgabe „Text“. 2. „In die Zwischenablage kopieren“ mit „Antwort“. Für Starts von Hand in der ersten Zeile „Wenn es keine Eingabe gibt: Zwischenablage abrufen“ wählen. Erst zurückwechseln, wenn der Kurzbefehl fertig ist. Den Auftrag schickt GoJournal mit. Diktat verbessern: Namen als Kontakte mit phonetischem Vornamen anlegen und unter Einstellungen › Allgemein › Tastatur › Textersetzung Kürzel anlegen.'),
  ];
}
function shortcutSettings() {
  const list = shortcuts();
  const write = (next, extra) => setSettings({ shortcuts: next, ...extra });
  const edit = (k, patch) => write(shortcuts().map(x => x.id === k.id ? { ...x, ...patch } : x));
  return [
    heading('Kurzbefehle', 'Jeder Kurzbefehl hat eine feste ID. Wo ein Kurzbefehl läuft, wählst du aus dieser Liste.'),
    list.map(k => el('div', { className: 'block' },
      row(el('b', {}, k.id), el('div', { className: 'grow' }, input('name-' + k.id, { value: k.name, onchange: e => { const v = e.target.value.trim(); if (v) { edit(k, { name: v }); Go.render(); } } })),
        del('Kurzbefehl löschen', () => wipe(() => { Go.db.settings = { ...Go.db.settings, shortcuts: list.filter(x => x.id !== k.id) }; }))),
      el('label', { className: 'row' }, el('span', { className: 'grow' }, 'Bekommt den Text'),
        el('input', { type: 'checkbox', className: 'check', checked: k.input, onchange: e => edit(k, { input: e.target.checked }) })))),
    adder('Name eines weiteren Kurzbefehls', name => {
      const n = Math.max(Go.db.settings.lastShortcut || 2, ...shortcuts().map(k => +k.id.slice(1))) + 1;
      write([...shortcuts(), { id: 'K' + n, name, input: true }], { lastShortcut: n }); Go.render();
    }),
  ];
}

Go.start({
  name: 'GoJournal',
  version: '0.23.3',
  changelog: [['0.23.3', '2027-01-02', 'Vor dem Löschen von Plänen, Listen, Reisen und Einträgen wird nachgefragt; die Meldung „gelöscht · Rückgängig“ entfällt.'], ['0.23.2', '2027-01-02', 'Die Ansicht lässt sich nicht mehr versehentlich zoomen.'], ['0.23.1', '2027-01-02', 'Wort-Popup ohne „Ersetzen als“, deutlicheres Schließen-X.'], ['0.23.0', '2027-01-02', 'Ersetzen: kompakte Liste mit Filtern, neuer Eintrag, „immer ersetzen“ wählbar.'], ['0.22.0', '2027-01-02', 'Tastatur-Knopf schwebt im Textfeld, Pfeile in der Werkzeugreihe.'], ['0.21.0', '2027-01-02', 'Rückgängig und Wiederholen; H, B, I und Pfeile schweben über dem Textfeld.'], ['0.20.1', '2027-01-02', 'Liste: keine Meldungen mehr beim Ändern und Löschen.'], ['0.20.0', '2027-01-02', 'Status „oft falsch verstanden“ für Listeneinträge.'], ['0.19.0', '2027-01-02', 'Markiertes durch Listeneintrag ersetzen; KI-Bearbeitung in kleinerer Schrift.'], ['0.18.0', '2027-01-02', 'Sprung-Knöpfe links und rechts in der Formatierzeile.'], ['0.17.0', '2027-01-02', 'Namen aus der Liste im Textfeld farbig und kursiv.'], ['0.16.2', '2027-01-02', 'Drücken und Ziehen markiert mehrere Wörter.'], ['0.16.1', '2027-01-02', 'Doppeltipp markiert den ganzen Listenpunkt oder Absatz.'], ['0.16.0', '2027-01-02', 'Markdown im Textfeld: Einzug, Überschriften, fett, kursiv; Textfeld breiter.'], ['0.15.3', '2027-01-02', 'Wortlisten nach Kategorien gruppiert und filterbar.'], ['0.15.2', '2027-01-02', 'Änderungen in eigenem Fenster, ältere eingeklappt.'], ['0.15.1', '2027-01-02', 'Ersetzte Wörter im Klartext umrahmt, Markiertes sofort gekennzeichnet.'], ['0.15.0', '2027-01-02', 'KI-Bearbeitung neu, Diktat entschlackt, Einträge mit Auswahl, Kurzbefehl und Vault.'], ['0.14.1', '2027-01-02', 'Menü bis ganz unten (Statusleiste nicht mehr durchscheinend).'], ['0.14.0', '2027-01-02', 'Während der Aufnahme löscht der linke Knopf Markierung oder letztes Wort.'], ['0.13.1', '2027-01-02', 'Text im Diktat dünner und kleiner, mit und ohne Mikrofon gleich.'], ['0.13.0', '2027-01-01', 'Anonymisieren aufgeräumt, Wörter ziehen, „Neue Wörter“; Speichern, Mikrofon, Stift unten.'], ['0.12.0', '2027-01-01', 'Knöpfe reagieren zuverlässiger, untere Leiste bleibt unten.'], ['0.11.2', '2027-01-01', 'Liste erkennt beide Apostroph-Arten; Zurücksetzen nutzt die Schreibweise der Liste.'], ['0.11.1', '2027-01-01', 'Anzeige zeigt genau den Text in der Zwischenablage.'], ['0.11.0', '2027-01-01', 'Kurzbefehle wahlweise mit Klartext oder anonym, eigener Reiter Anonymisieren, Knöpfe verschiebbar, Hilfe bei blockierter Spracherkennung.'], ['0.10.6', '2027-01-01', 'Kurzbefehle bekommen nur den Text; Auftrag nur beim Kopieren für externe KI.'], ['0.10.5', '2027-01-01', 'Auftrag und Text gehen direkt als Kurzbefehleingabe mit.'], ['0.10.4', '2027-01-01', 'Namenssuche schickt immer den Suchauftrag mit, Nachricht an den Kurzbefehl sichtbar und kopierbar.'], ['0.10.3', '2027-01-01', 'Kurzbefehle starten wie von Hand und holen sich die Zwischenablage selbst.'], ['0.10.2', '2027-01-01', 'Feld zum Einsetzen von Hand, klarere Kurzbefehl-Anleitung.'], ['0.10.1', '2027-01-01', 'Zwischenablage direkt beim Anonymisieren ansehen.'], ['0.10.0', '2027-01-01', 'Anonymisieren mit großem Text und drei Bereichen, eine Liste mit Schalter „anonymisieren“, Hinzufügen mit einem Tipp auf die Art.'], ['0.9.0', '2027-01-01', 'Speichern neben dem Mikrofon (Lokal oder Obsidian), Korrigieren und KI beim Bearbeiten, Dateiname oben, Bearbeiten-Knopf repariert, Nachfrage vor neuem Eintrag, Verworfenes zurückholbar, normale Schrift.'], ['0.8.1', '2027-01-01', 'Liest auch formatierten Text aus der Zwischenablage, Testanzeige, Kopierknopf unter dem anonymen Text.'], ['0.8.0', '2027-01-01', 'Face-ID-Sperre unter Mehr, Live-Text farbig direkt im Textfeld, aufgeräumtes Diktat: Bearbeiten nur bei Bedarf, Datum und Titel beim Speichern.'], ['0.7.1', '2027-01-01', 'Begriffe-Suche findet auch Daten und Zahlen, Zahlen werden nicht gespeichert, keine doppelten Einträge, Zuordnung je Eintrag.'], ['0.7.0', '2027-01-01', 'Knöpfe nur mit Symbolen, Wort antippen markiert, Tastatur nur auf Wunsch, Einsetzen und Kopieren per Knopf, mehrere Kurzbefehle, Namen per Kurzbefehl finden.'], ['0.6.0', '2027-01-01', 'Aufnahme-Knopf unten, drei Schritte, Hörfehler bei Befehlen, eine Notiz je Tag, Vaults und Ordner wählbar, Standardlisten, Leitfrage.'], ['0.5.0', '2027-01-01', 'Feste Leiste mit Rückgängig, „streich das“, Bildschirm bleibt an, Signal beim Stopp, Namenskorrektur, mehr Speicher.'], ['0.4.0', '2027-01-01', 'Angesagte Satzzeichen, Zeilen, Absätze und Stichpunkte werden umgesetzt.'], ['0.3.0', '2027-01-01', 'Schmale Tab-Leiste nur mit Icons. Knöpfe für Zeilenumbruch, Stichpunkt und Absatz.'], ['0.2.0', '2027-01-01', 'Großer Aufnahme-Knopf mit Spracherkennung und Live-Anzeige.'], ['0.1.0', '2027-01-01', 'Erste Version: Diktat, Korrektur mit eigener Liste, Obsidian-Übergabe, Anonymisierung mit Rückersetzung.']],
  empty: () => ({ entries: [], list: [], settings: {}, days: {} }),
  testData: () => ({
    test: true,
    settings: {},
    entries: [{ id: uid(), date: day(Date.now() - 864e5), title: 'Test: Klettern', text: 'Mit Jannik draußen geklettert. Zwei neue Routen geschafft.' }],
    list: [['Jannik', 'Name', ['janik']], ['Lea', 'Name', []], ['Boulderwelt', 'Ort', []], ['Zugspitze', 'Ort', []]]
      .map(([term, kind, aliases]) => ({ id: uid(), term, kind, aliases })),
  }),
  valid: d => isList(d.entries, e => isText(e.date) && isText(e.text)) && isList(d.list, e => isText(e.term) && isText(e.kind)),
  onModeChange: () => { run = null; skipped = []; history = []; future = []; done(); },
  settings: settingsView,
  onRender: tab => { if (run && tab !== 'anon') run.left = true; paintDock(tab === 'write' && !Go.open); },
  tabs: [['write', 'mic', 'Diktat'], ['anon', 'mask', 'KI-Bearbeitung'], ['entries', 'list', 'Einträge'], ['list', 'star', 'Liste']],
  views: {
    write: () => Go.open === 'fix' ? fix() : write(),
    anon: anonTab,
    entries,
    list: listView,
  },
});
if (!(Date.now() - localStorage.getItem(PASS) < GRACE)) lock();
localStorage.removeItem(PASS);
