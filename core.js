'use strict';
// Gemeinsamer Kern der Go-Apps. Quelle: ActivityPWAs/_core, je App eine Kopie (_core/sync.sh).
const FORMAT = 'gosuite', FORMAT_VERSION = 1;
const ALL_APPS = ['GoTrip', 'GoClimb', 'GoFit', 'GoTimer', 'GoPick', 'GoPlay', 'GoJournal'];

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const day = d => new Date(d).toLocaleDateString('sv');
const today = () => day(Date.now());
const fmtDate = s => s ? new Date(s + 'T12:00').toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: '2-digit' }) : '';
const isText = v => typeof v === 'string';
const isList = (v, ok) => Array.isArray(v) && v.every(x => x && typeof x === 'object' && isText(x.id) && (!ok || ok(x)));

function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null) continue;
    k.startsWith('on') || k === 'className' || (k in n && k !== 'list') ? n[k] = v : n.setAttribute(k, v);
  }
  n.append(...kids.flat(Infinity).filter(c => c !== null && c !== false && c !== undefined));
  return n;
}
const btn = (label, onclick, cls = '') => el('button', { type: 'button', className: 'btn ' + cls, onclick }, label);
const del = (label, onclick) => el('button', { type: 'button', className: 'x', 'aria-label': label, onclick: e => { e.stopPropagation(); onclick(); } }, '×');
const h1 = t => el('h1', {}, t), h2 = t => el('h2', {}, t);
const dim = (...t) => el('div', { className: 'dim' }, ...t);
const row = (...k) => el('div', { className: 'row' }, ...k);
// Karte mit Titel + Unterzeile; optional anklickbar und mit Zusatzelementen rechts.
const card = (title, sub, onclick, ...right) => el('div', { className: 'card' + (onclick ? ' tap' : ''), onclick },
  el('div', { className: 'grow' }, el('div', {}, title), sub ? dim(sub) : null), ...right);
const seg = (options, active, onpick) => el('div', { className: 'seg' }, options.map(o =>
  el('button', { type: 'button', className: o === active ? 'on' : '', onclick: () => onpick(o) }, o)));

const input = (name, props = {}) => el('input', { name, 'aria-label': props.placeholder || name, ...props });
const select = (name, options, value) => {
  const s = el('select', { name, 'aria-label': name }, options.map(o => el('option', { value: o }, o)));
  if (value !== undefined) s.value = value;
  return s;
};
const field = (label, control) => el('label', { className: 'field' }, el('span', { className: 'dim' }, label), control);
// Formular: onSubmit erhält die Werte als Objekt.
function form(fields, submitLabel, onSubmit) {
  const f = el('form', { className: 'form', onsubmit: e => {
    e.preventDefault();
    const v = Object.fromEntries([...new FormData(f)].map(([k, x]) => [k, x.trim()]));
    onSubmit(v);
  } }, fields, el('button', { className: 'btn primary' }, submitLabel));
  return f;
}
// Einzeiliges Hinzufügen
function adder(placeholder, onAdd) {
  const i = el('input', { placeholder, 'aria-label': placeholder, enterKeyHint: 'done' });
  return el('form', { className: 'row', onsubmit: e => {
    e.preventDefault();
    const v = i.value.trim();
    if (v) onAdd(v);
  } }, el('div', { className: 'grow' }, i), el('button', { className: 'btn primary', 'aria-label': 'Hinzufügen' }, '+'));
}
// Aufklappbarer Block, z. B. für Eingabeformulare
const fold = (label, ...kids) => el('details', {}, el('summary', { className: 'btn primary' }, label), el('div', { className: 'form' }, kids));

// Eigene Dialoge statt alert/confirm (in der Artefakt-Ansicht gesperrt)
function dialog(text, actions) {
  const d = el('dialog', { onclose: () => d.remove() }, el('p', {}, text), row(actions.map(([label, cls, fn]) => btn(label, () => { d.close(); fn?.(); }, 'grow ' + cls))));
  document.body.append(d); d.showModal();
}
const say = text => dialog(text, [['OK', 'primary']]);
const ask = (text, onYes) => dialog(text, [['Abbrechen', ''], ['OK', 'primary', onYes]]);

// Daten und Sicherungen liegen in IndexedDB (viel mehr Platz), alles Kleine weiter im localStorage.
// Ohne IndexedDB bleibt alles wie früher im localStorage.
async function bigStore(prefix, onError) {
  const names = ['data', 'test.data', 'snapshots', 'test.snapshots'].map(k => prefix + k);
  const wait = r => new Promise((ok, fail) => { r.onsuccess = () => ok(r.result); r.onerror = r.onabort = () => fail(r.error); });
  const cache = new Map(), displaced = [];
  try {
    const req = indexedDB.open(prefix + 'store', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('kv');
    const db = await Promise.race([wait(req), new Promise((_, fail) => setTimeout(fail, 10000))]);
    const write = (k, v) => new Promise((ok, fail) => {
      const t = db.transaction('kv', 'readwrite');
      t.objectStore('kv').put(v, k);
      t.oncomplete = ok; t.onerror = t.onabort = () => fail(t.error);
    });
    localStorage.setItem(prefix + 'idb', '1'); // ab jetzt nie mehr ohne IndexedDB weiterarbeiten
    for (const k of names) {
      let v = await wait(db.transaction('kv').objectStore('kv').get(k));
      const old = localStorage.getItem(k);
      // Umzug: erst sicher schreiben, dann den alten Platz freigeben.
      // Liegt noch etwas im localStorage, ist es neuer (frisch umgezogen oder zwischendurch eine ältere Version).
      if (old !== null) {
        if (v !== undefined && k.endsWith('data')) displaced.push([k.replace(/data$/, 'snapshots'), v]);
        try { v = JSON.parse(old); await write(k, v); localStorage.removeItem(k); } catch { /* beim nächsten Start erneut */ }
      }
      if (v !== undefined) cache.set(k, v);
    }
    // Wurde ein Stand ersetzt, bleibt er als Sicherung erhalten.
    for (const [k, data] of displaced) {
      const snaps = [{ at: Date.now(), forced: true, data }, ...(cache.get(k) || [])];
      cache.set(k, snaps); await write(k, snaps);
    }
    return {
      has: k => names.includes(k),
      get: k => cache.has(k) ? structuredClone(cache.get(k)) : null,
      put: (k, v) => { const copy = structuredClone(v); cache.set(k, copy); write(k, copy).then(() => localStorage.removeItem(k), onError); },
    };
  } catch { return null; }
}

const Go = {
  async start(cfg) {
    // Alle Apps liegen unter derselben github.io-Adresse, deshalb eigener Präfix.
    const K = cfg.name.toLowerCase() + '.';
    let big = null;
    const get = (k, fallback) => { if (big?.has(K + k)) return big.get(K + k) ?? fallback; try { return JSON.parse(localStorage.getItem(K + k)) ?? fallback; } catch { return fallback; } };
    const full = () => say('Speichern fehlgeschlagen: Gerätespeicher voll? Bitte exportieren.');
    const put = (k, v) => {
      if (big?.has(K + k)) return big.put(K + k, v);
      try { localStorage.setItem(K + k, JSON.stringify(v)); }
      catch { full(); }
    };
    let testMode = get('testmode', !!window.GO_ARTIFACT); // Artefakt startet mit Testdaten
    const key = k => (testMode ? 'test.' : '') + k;
    const tabs = [...cfg.tabs, ['mehr', '⚙️', 'Mehr']];
    let tab = tabs[0][0], lastScreen = '';

    // Fehlende Felder aus älteren Versionen ergänzen
    const load = () => { Go.db = { ...cfg.empty(), ...(get(key('data'), null) || (testMode ? cfg.testData() : cfg.empty())) }; };
    const save = () => { put(key('data'), Go.db); put(key('changedAt'), Date.now()); snapshot(); };

    // Höchstens eine Sicherung pro Tag (bei Änderungen), 7 tägliche + 4 wöchentliche.
    const week = d => { const x = new Date(d); x.setDate(x.getDate() - (x.getDay() + 6) % 7); return day(x); };
    function snapshot(force) {
      let snaps = get(key('snapshots'), []);
      const now = Date.now();
      if (!force) snaps = snaps.filter(s => s.forced || day(s.at) !== day(now));
      snaps.unshift({ at: now, forced: !!force, data: structuredClone(Go.db) });
      const weeks = new Set();
      snaps = snaps.filter((s, i) => {
        const w = week(s.at), firstOfWeek = !weeks.has(w) && weeks.size < 4;
        if (firstOfWeek) weeks.add(w);
        return i < 7 || firstOfWeek;
      });
      // Bei vollem Speicher lieber ältere Sicherungen verwerfen als das Speichern zu stören.
      if (big) return big.put(K + key('snapshots'), snaps);
      while (snaps.length) {
        try { localStorage.setItem(K + key('snapshots'), JSON.stringify(snaps)); return; } catch { snaps.pop(); }
      }
    }
    const backupDue = () => {
      const changed = get(key('changedAt'), 0), exported = get(key('exportedAt'), 0);
      return changed > exported && Date.now() - (exported || get(key('firstUse'), Date.now())) > 7 * 864e5;
    };

    async function exportData() {
      const payload = { format: FORMAT, formatVersion: FORMAT_VERSION, app: cfg.name, appVersion: cfg.version, exportedAt: new Date().toISOString(), test: testMode, data: Go.db };
      const name = `${cfg.name}_${today()}${testMode ? '_TEST' : ''}.json`;
      const file = new File([JSON.stringify(payload, null, 2)], name, { type: 'application/json' });
      if (window.GO_ARTIFACT) {
        const downloads = await window.claude?.use('downloads');
        if (!downloads) return say('Export ist in dieser Ansicht nicht verfügbar.');
        try { await downloads.save({ filename: name, data: await file.text() }); } catch { return; }
      } else
      // iPhone: Teilen-Menü ("In Dateien sichern" -> iCloud Drive). Sonst normaler Download.
      if (navigator.canShare?.({ files: [file] })) {
        try { await navigator.share({ files: [file] }); } catch { return; }
      } else {
        const a = el('a', { href: URL.createObjectURL(file), download: name });
        a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      }
      put(key('exportedAt'), Date.now()); render();
    }

    // Liest eine gosuite-Datei der angegebenen App; wirft bei Fehlern.
    async function readFile(file, app) {
      const p = JSON.parse(await file.text());
      if (p.format !== FORMAT || p.app !== app) throw new Error(`Keine ${app}-Datei.`);
      if (p.formatVersion > FORMAT_VERSION) throw new Error('Datei stammt aus einer neueren Version. Bitte App aktualisieren.');
      if (!p.data || typeof p.data !== 'object') throw new Error('Datei ist beschädigt.');
      return p;
    }
    const filePicker = (label, cls, onFile) => {
      const f = el('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: async () => {
        if (!f.files[0]) return;
        try { await onFile(f.files[0]); } catch (e) { say('Import fehlgeschlagen: ' + e.message); }
        f.value = '';
      } });
      return [btn(label, () => f.click(), cls), f];
    };
    async function importData(file) {
      const p = await readFile(file, cfg.name);
      const data = { ...cfg.empty(), ...p.data };
      if (!cfg.valid(data)) throw new Error('Datei ist beschädigt.');
      const what = p.test && !testMode ? 'TESTDATEN' : 'Import';
      ask(`Aktuelle Daten durch ${what} vom ${p.exportedAt?.slice(0, 10)} ersetzen?`, () => {
        snapshot(true);
        Go.db = data; put(key('data'), data); put(key('changedAt'), Date.now()); Go.open = null; render();
      });
    }

    // Versionen der Schwester-Apps, sobald sie unter derselben Adresse veröffentlicht sind.
    async function loadOthers(box) {
      const found = await Promise.all(ALL_APPS.filter(n => n !== cfg.name).map(async name => {
        try { const r = await fetch(`../${name}/version.json`); return r.ok ? `${name} ${(await r.json()).version}` : null; }
        catch { return null; }
      }));
      box.textContent = found.filter(Boolean).join(' · ') || 'Noch keine veröffentlicht.';
    }

    function mehr() {
      const exported = get(key('exportedAt'), 0);
      const others = dim('Wird geprüft …');
      if (!window.GO_ARTIFACT) loadOthers(others);
      return [
        h1('Mehr'),
        h2('Daten'),
        row(btn('Exportieren', exportData, 'primary grow'), filePicker('Importieren', 'grow', importData)),
        dim((exported ? 'Letzter Export: ' + new Date(exported).toLocaleDateString('de-DE') : 'Noch nie exportiert') + '. Am iPhone „In Dateien sichern“ → iCloud Drive wählen.'),
        h2('Sicherungen in der App'),
        get(key('snapshots'), []).map(s => card(new Date(s.at).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' }), null, null,
          btn('Laden', () => {
            ask('Aktuelle Daten durch diese Sicherung ersetzen?', () => {
              snapshot(true); Go.db = { ...cfg.empty(), ...structuredClone(s.data) }; put(key('data'), Go.db); put(key('changedAt'), Date.now()); Go.open = null; render();
            });
          }))),
        cfg.settings?.(),
        h2('Testen'),
        btn(testMode ? 'Testmodus beenden' : 'Testmodus starten (mit Testdaten)', () => {
          testMode = !testMode; put('testmode', testMode); Go.open = null; load(); cfg.onModeChange?.(); render();
        }),
        testMode ? btn('Testdaten zurücksetzen', () => { Go.db = cfg.testData(); Go.open = null; save(); cfg.onModeChange?.(); render(); }) : null,
        h2('Version ' + cfg.version),
        cfg.changelog.map(([v, date, text]) => dim(`${v} (${date}): ${text}`)),
        window.GO_ARTIFACT ? null : [h2('Andere Go-Apps'), others],
      ];
    }

    function render() {
      const view = document.getElementById('view');
      const screen = tab + Go.open, y = view.scrollTop;
      const nodes = (tab === 'mehr' ? mehr() : cfg.views[tab]()).flat(Infinity).filter(Boolean);
      if (backupDue()) nodes.unshift(el('button', { className: 'card warn', onclick: exportData }, '💾 Letzte Sicherung ist über 7 Tage her. Jetzt exportieren'));
      view.replaceChildren(...nodes);
      view.scrollTop = screen === lastScreen ? y : 0;
      lastScreen = screen;
      cfg.onRender?.(tab);
      document.getElementById('testbanner').hidden = !testMode;
      document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
    }

    Object.assign(Go, { db: null, open: null, save, render, get, put, key, readFile, filePicker, go: t => { tab = t; Go.open = null; render(); }, tab: () => tab });
    document.getElementById('tabs').replaceChildren(...tabs.map(([id, icon, label]) =>
      el('button', { 'data-tab': id, onclick: () => Go.go(id) }, el('b', {}, icon), label)));
    big = await bigStore(K, full);
    // Lieber abbrechen als leer starten und später echte Daten überschreiben.
    if (!big && localStorage.getItem(K + 'idb')) return say('Der Speicher ließ sich nicht öffnen. Bitte die App ganz schließen und neu starten.');
    load();
    if (!get(key('firstUse'), 0)) put(key('firstUse'), Date.now());
    render();
    navigator.storage?.persist?.();
    if (!window.GO_ARTIFACT && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  },
};
