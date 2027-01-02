'use strict';
// Reine Textlogik: Korrekturvorschläge und Anonymisierung. Alles lokal.
const KINDS = { Name: 'PERSON', Ort: 'ORT', Adresse: 'ADRESSE', Datum: 'DATUM', Organisation: 'ORGANISATION', Kontakt: 'KONTAKT', Gesundheit: 'GESUNDHEIT', Finanzen: 'FINANZEN', Begriff: 'BEGRIFF', Zahl: 'ZAHL' };
const STORED_KINDS = Object.keys(KINDS).filter(k => k !== 'Zahl'); // Zahlen gelten nur für den Durchlauf
// Eine Liste für Korrektur und Anonymisieren. Ohne eigene Wahl werden Begriffe nur korrigiert, alles andere auch ersetzt.
const isAnon = e => e.anon ?? e.kind !== 'Begriff';
const MONTHS = 'Januar|Februar|März|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember';
const FIRST_NAMES = ('Alexander Andreas Anja Anna Anne Antonia Ben Benjamin Bernd Birgit Carina Carolin Christian Christina Christoph ' +
  'Claudia Daniel Daniela David Dennis Dirk Dominik Elena Elias Elisabeth Emil Emilia Emma Eva Fabian Felix Finn Florian Frank ' +
  'Franziska Gabi Hanna Hannah Hannes Heike Henry Ines Jan Jana Janina Jannik Jens Jessica Johanna Johannes Jonas Julia Julian ' +
  'Jürgen Karin Katharina Kathrin Katja Kevin Klaus Kristin Lara Laura Lea Lena Leon Leonie Lina Lisa Louis Luca Lukas Luisa ' +
  'Manuel Manuela Marc Marcel Marco Maria Marie Mario Markus Martin Martina Matthias Max Maximilian Melanie Mia Michael Michaela ' +
  'Mila Miriam Moritz Nadine Nadja Nicole Niklas Nils Nina Noah Nora Oliver Pascal Patricia Patrick Paul Paula Peter Petra ' +
  'Philipp Pia Rebecca Ralf Robert Sabine Sabrina Sandra Sara Sarah Sebastian Silke Simon Simone Sofia Sophie Stefan Stefanie ' +
  'Steffen Stephan Susanne Sven Tanja Theo Thomas Tim Timo Tobias Tom Ulrike Uwe Vanessa Verena Victoria Wolfgang Yvonne').split(' ');

const SAFE = new Set(STD_TERMS.map(t => t.toLowerCase()));
const plain = s => s.toLowerCase().replace(/’/g, "'");
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const wordRe = (s, flags) => new RegExp(`(?<![\\p{L}\\p{N}])(${esc(s).replace(/['’]/g, "['’]")})(?=s?(?![\\p{L}\\p{N}]))`, 'gu' + flags);

// Kölner Phonetik: gleich klingende deutsche Wörter bekommen denselben Code.
function cologne(word) {
  const w = word.toLowerCase().replace(/ä/g, 'a').replace(/ö/g, 'o').replace(/ü/g, 'u').replace(/ß/g, 's').replace(/[^a-z]/g, '');
  let out = '';
  for (let i = 0; i < w.length; i++) {
    const c = w[i], p = w[i - 1] || '', n = w[i + 1] || '';
    let d = '';
    if ('aeijouy'.includes(c)) d = '0';
    else if (c === 'b') d = '1';
    else if (c === 'p') d = n === 'h' ? '3' : '1';
    else if ('dt'.includes(c)) d = n && 'csz'.includes(n) ? '8' : '2';
    else if ('fvw'.includes(c)) d = '3';
    else if ('gkq'.includes(c)) d = '4';
    else if (c === 'c') d = i === 0 ? (n && 'ahkloqrux'.includes(n) ? '4' : '8') : (!'sz'.includes(p) && n && 'ahkoqux'.includes(n) ? '4' : '8');
    else if (c === 'x') d = p && 'ckq'.includes(p) ? '8' : '48';
    else if (c === 'l') d = '5';
    else if ('mn'.includes(c)) d = '6';
    else if (c === 'r') d = '7';
    else if ('sz'.includes(c)) d = '8';
    out += d;
  }
  return out.replace(/(.)\1+/g, '$1').replace(/(?!^)0/g, '');
}

function distance(a, b) {
  let prev = [...Array(b.length + 1).keys()];
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

// Vorschläge: Textstellen, die so ähnlich aussehen oder klingen wie ein Listeneintrag.
function suggest(text, list) {
  const words = [...text.matchAll(/[\p{L}\p{N}-]+/gu)];
  const known = new Set(list.flatMap(e => [e.term, ...e.term.split(/\s+/)]).map(s => s.toLowerCase()));
  const found = new Map();
  for (const e of list) {
    const target = e.term.toLowerCase(), n = e.term.split(/\s+/).length, code = cologne(e.term);
    const aliases = (e.aliases || []).map(a => a.toLowerCase());
    for (let size = Math.max(1, n - 1); size <= n + 1; size++) {
      for (let i = 0; i + size <= words.length; i++) {
        const start = words[i].index, end = words[i + size - 1].index + words[i + size - 1][0].length;
        const heard = text.slice(start, end), low = heard.toLowerCase();
        if (low === target || known.has(low) || /[.!?\n,;:]/.test(heard)) continue;
        if (low === target + 's') continue; // Genitiv
        const a = low.replace(/[\s-]/g, ''), b = target.replace(/[\s-]/g, '');
        if (size !== n && (a.includes(b) || b.includes(a)) && a !== b) continue; // Nachbarwort nicht schlucken
        const alias = aliases.includes(low);
        const similar = a.length >= 4 && Math.abs(a.length - b.length) <= 2 &&
          (1 - distance(a, b) / Math.max(a.length, b.length) >= 0.75 || (code.length >= 3 && cologne(heard) === code && a[0] === b[0]));
        if ((alias || similar) && !found.has(low + '>' + target)) found.set(low + '>' + target, { heard, term: e.term, entry: e, alias });
      }
    }
  }
  return [...found.values()].sort((x, y) => y.alias - x.alias);
}
const replaceWord = (text, from, to) => text.replace(wordRe(from, ''), () => to);

// Findet alles Identifizierende. extra: von Hand markiert [{term, kind}], keep: ausgenommene Wörter.
function findEntities(text, list, extra = [], keep = new Set()) {
  const spans = [];
  const add = (start, str, kind, key, prio) => { if (!keep.has(str.toLowerCase())) spans.push({ start, end: start + str.length, str, kind, spelled: key && plain(key) === plain(str) ? key : str, key: (key || str).toLowerCase(), prio }); };
  const scan = (re, kind, prio, group = 0) => { for (const m of text.matchAll(re)) add(m.index + m[0].indexOf(m[group]), m[group], kind, null, prio); };
  for (const e of [...list, ...extra]) {
    const terms = [e.term, ...(e.aliases || [])];
    if (e.kind === 'Name') terms.push(...e.term.split(/\s+/).filter(p => p.length > 2));
    for (const t of terms) for (const m of text.matchAll(wordRe(t, 'i'))) add(m.index, m[1], e.kind, e.term, 0);
  }
  scan(/[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.\p{L}{2,}/gu, 'Adresse', 1);
  scan(/(?:https?:\/\/|www\.)\S+[^\s.,!?)]/g, 'Adresse', 1);
  scan(/(?<![\p{L}\p{N}.])(?:\+49|0)[\d /-]{6,}\d/gu, 'Adresse', 2);
  scan(/(?:\p{Lu}[\p{L}-]*(?:straße|strasse|str\.|weg|gasse|platz|allee|ring|damm|ufer)|\p{Lu}[\p{L}-]* (?:Straße|Strasse|Str\.|Weg|Gasse|Platz|Allee|Ring|Damm|Ufer))(?: \d+ ?[a-z]?)?(?![\p{L}\p{N}])/gu, 'Adresse', 1);
  scan(/(?<!\d)\d{5} \p{Lu}[\p{L}-]+/gu, 'Ort', 1);
  scan(new RegExp(`(?<!\\d)(?:\\d{4}-\\d{2}-\\d{2}|\\d{1,2}\\.\\s?\\d{1,2}\\.(?:\\s?\\d{2,4})?|\\d{1,2}(?:\\.)?\\s(?:${MONTHS})(?:\\s\\d{4})?|(?:${MONTHS})\\s\\d{4})(?![\\p{L}\\p{N}])`, 'gu'), 'Datum', 1);
  for (const p of STD_PLACES) if (text.includes(p)) for (const m of text.matchAll(wordRe(p, ''))) add(m.index, m[1], 'Ort', null, 2);
  scan(/(?<!\p{L})(?:Herrn?|Frau|Dr\.|Prof\.|Doktor) (?:Dr\. )?(\p{Lu}[\p{L}-]+)/gu, 'Name', 2, 1);
  for (const n of new Set([...FIRST_NAMES, ...STD_NAMES])) if (text.includes(n)) for (const m of text.matchAll(wordRe(n, ''))) add(m.index, m[1], 'Name', null, 3);
  const auto = spans.filter(s => s.prio < 2 || !(SAFE.has(s.str.toLowerCase()) || AMBIGUOUS.includes(s.str)));
  spans.length = 0; spans.push(...auto);
  spans.sort((a, b) => a.prio - b.prio || (b.end - b.start) - (a.end - a.start));
  const taken = [];
  for (const s of spans) if (!taken.some(t => s.start < t.end && t.start < s.end)) taken.push(s);
  return taken.sort((a, b) => a.start - b.start);
}

// Jeder Durchlauf vergibt neue Platzhalter; seed hält sie innerhalb der Vorschau stabil.
function anonymize(text, list, extra, keep, seed) {
  const map = {}, byKey = new Map(), used = new Set(), parts = [];
  let last = 0, i = 0;
  for (const s of findEntities(text, list, extra, keep)) {
    const id = s.kind + '|' + s.key + '|' + (s.kind === 'Name' ? s.str.toLowerCase() : '');
    let token = byKey.get(id);
    if (!token) {
      let n = (seed + i++ * 37) % 900 + 100;
      while (used.has(n)) n++;
      used.add(n);
      token = `[${KINDS[s.kind] || 'DATUM'}_${n}]`;
      byKey.set(id, token); map[token] = s.spelled; // beim Zurücksetzen gilt die Schreibweise der Liste
    }
    parts.push(text.slice(last, s.start), { token, str: s.str });
    last = s.end;
  }
  parts.push(text.slice(last));
  return { parts, map, text: parts.map(p => isText(p) ? p : p.token).join('') };
}
// Platzhalter zurückersetzen, auch wenn die KI die Klammern weggelassen hat.
const restore = (text, map) => Object.entries(map).reduce((t, [token, str]) =>
  t.replace(new RegExp(`\\\\?\\[?${token.slice(1, -1).replace('_', '\\\\?_')}\\\\?\\]?(?!\\d)`, 'g'), () => str), text);

// Liest das JSON eines Sprachmodells großzügig: Codezäune, Vor- und Nachtext, typografische Anführungszeichen, deutsche oder englische Schlüssel.
const TERM_KEYS = [[/^(namen?|personen?|persons?|people|names?)/, 'Name'], [/^(ort|places?|locations?)/, 'Ort'], [/^(adress|address)/, 'Adresse'], [/^(organi|firm|verein|arbeitgeber|schule)/, 'Organisation'], [/^(kontakt|telefon|phone|e-?mail|contact)/, 'Kontakt'], [/^(gesundheit|diagnos|health|medizin)/, 'Gesundheit'], [/^(finanz|konto|iban|finance)/, 'Finanzen'], [/^(begriff|terms?|sonstig)/, 'Begriff'], [/^(daten$|datum|dates?)/, 'Datum'], [/^(zahl|nummer|numbers?)/, 'Zahl']];
function parseTerms(raw) {
  const cut = raw.slice(Math.max(0, raw.search(/[[{]/)), Math.max(raw.lastIndexOf('}'), raw.lastIndexOf(']')) + 1);
  const tidy = s => s.replace(/,\s*([}\]])/g, '$1');
  let data;
  for (const s of [cut, tidy(cut), tidy(cut.replace(/[“”„«»]/g, '"'))]) { try { data = JSON.parse(s); break; } catch { /* nächster Versuch */ } }
  if (!data || typeof data !== 'object') return null;
  const out = [];
  const kindOf = key => TERM_KEYS.find(([re]) => re.test(String(key).toLowerCase()))?.[1];
  const walk = (v, kind) => {
    if (typeof v === 'string' || typeof v === 'number') {
      const term = String(v).trim(), digits = /^[\d\s.,:+/-]+$/.test(term) && kind !== 'Datum';
      if (term.length > 1) out.push({ term, kind: digits ? 'Zahl' : kind || 'Begriff' });
      return;
    }
    if (Array.isArray(v)) return v.forEach(x => walk(x, kind));
    if (!v || typeof v !== 'object') return;
    const one = v.term ?? v.text ?? v.wert ?? v.value ?? (typeof v.name === 'string' ? v.name : undefined);
    if (typeof one === 'string') return walk(one, kindOf(v.kind ?? v.art ?? v.type ?? v.typ ?? '') || kind || (v.name === one ? 'Name' : undefined));
    for (const [k, x] of Object.entries(v)) walk(x, kindOf(k) || kind);
  };
  walk(data);
  return out;
}
