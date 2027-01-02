'use strict';
// Leichter Markdown-Editor: Der Text bleibt reines Markdown, die Zeichen bleiben dezent sichtbar.
// Jede Zeile ist ein eigener Block (für den hängenden Einzug). Nach außen verhält sich das Feld wie eine <textarea>.
const MD_INLINE = /(\*\*(?=\S)[^\n]*?\S\*\*)|((?<![\p{L}\p{N}*])\*(?=[^\s*])[^*\n]*?[^\s*]\*(?![\p{L}\p{N}*])|(?<![\p{L}\p{N}_])_(?=[^\s_])[^_\n]*?[^\s_]_(?![\p{L}\p{N}_]))/gu;

// Die App kann Stellen hervorheben (nur Anzeige): liefert [Anfang, Ende]-Paare.
let mdHighlight = () => [];
// Zeichnet text als Zeilenblöcke in box; [from, to) wird zusätzlich als <mark> hervorgehoben (Live-Diktat).
function mdRender(box, text, from = 0, to = 0) {
  let at = 0;
  const names = mdHighlight(text);
  box.replaceChildren(...text.split('\n').map(line => {
    const row = document.createElement('div');
    const head = line.match(/^(#{1,3}) /), item = line.match(/^([ \t]*)([-*+] |\d{1,3}\. )/), quote = line.match(/^> /);
    row.className = 'md-line' + (head ? ' md-h md-h' + head[1].length : item ? ' md-li' : quote ? ' md-quote' : '');
    if (item) row.style.setProperty('--indent', item[1].length + 'ch');
    // Abschnitte der Zeile: [Anfang, Ende, Klasse]
    const runs = [];
    const prefix = (head || item || quote)?.[0].length || 0;
    if (prefix) runs.push([0, prefix, item ? 'md-bullet' : 'md-mark']);
    for (const m of line.slice(prefix).matchAll(MD_INLINE)) {
      const s = prefix + m.index, e = s + m[0].length, n = m[1] ? 2 : 1;
      runs.push([s, s + n, 'md-mark'], [s + n, e - n, m[1] ? 'md-b' : 'md-i'], [e - n, e, 'md-mark']);
    }
    for (const [s, e] of names) if (e > at && s < at + line.length) runs.push([Math.max(0, s - at), Math.min(line.length, e - at), 'md-name']);
    const cuts = new Set([0, line.length, ...runs.flatMap(r => [r[0], r[1]]), from - at, to - at]);
    const points = [...cuts].filter(c => c >= 0 && c <= line.length).sort((a, b) => a - b);
    for (let i = 0; i + 1 < points.length; i++) {
      const s = points[i], piece = line.slice(s, points[i + 1]);
      const cls = [...new Set(runs.filter(r => s >= r[0] && s < r[1]).map(r => r[2]))].join(' ');
      let node = document.createTextNode(piece);
      if (cls) { const span = document.createElement('span'); span.className = cls; span.append(node); node = span; }
      if (s + at >= from && s + at < to) { const mark = document.createElement('mark'); mark.append(node); node = mark; }
      row.append(node);
    }
    if (!line) row.append(document.createElement('br'));
    at += line.length + 1;
    return row;
  }));
}

// Text aus dem Feld zurücklesen (nur nötig, wenn der Browser selbst etwas geändert hat, z. B. beim Zusammensetzen).
function mdRead(box) {
  const lines = [''];
  const walk = node => {
    for (const n of node.childNodes) {
      if (n.nodeType === 3) { const [first, ...rest] = n.data.split('\n'); lines[lines.length - 1] += first; lines.push(...rest); }
      else if (n.nodeName === 'BR') { if (n.nextSibling) lines.push(''); }
      else {
        const block = n.nodeName === 'DIV' || n.nodeName === 'P';
        if (block && n.previousSibling) lines.push('');
        walk(n);
      }
    }
  };
  walk(box);
  return lines.join('\n');
}

function mdEditor({ value = '', placeholder = '', label = '', onEnter } = {}) {
  const box = document.createElement('div');
  box.contentEditable = 'true';
  box.setAttribute('role', 'textbox');
  box.setAttribute('aria-multiline', 'true');
  box.setAttribute('aria-label', label);
  box.setAttribute('autocapitalize', 'sentences');
  box.dataset.placeholder = placeholder;

  let text = '', start = 0, end = 0, composing = false;
  const clamp = n => Math.max(0, Math.min(text.length, n));
  const rows = () => [...box.children];
  const inside = n => n && box.contains(n);

  // DOM-Stelle → Position im Text
  const offsetOf = (node, off) => {
    const lines = rows();
    if (node === box) return clamp(lines.slice(0, off).reduce((sum, r) => sum + r.textContent.length + 1, 0));
    let at = 0;
    for (const line of lines) {
      if (line === node || line.contains(node)) {
        const range = document.createRange();
        range.setStart(line, 0); range.setEnd(node, off);
        return clamp(at + range.toString().length);
      }
      at += line.textContent.length + 1;
    }
    return text.length;
  };
  // Position im Text → DOM-Stelle
  const locate = pos => {
    for (const line of rows()) {
      const len = line.textContent.length;
      if (pos <= len) {
        const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
        for (let n; (n = walker.nextNode());) { if (pos <= n.length) return [n, pos]; pos -= n.length; }
        return [line, 0];
      }
      pos -= len + 1;
    }
    return [box, box.childNodes.length];
  };
  const readSelection = () => {
    const s = getSelection();
    if (composing || !s.rangeCount || !inside(s.anchorNode) || !inside(s.focusNode)) return;
    const a = offsetOf(s.anchorNode, s.anchorOffset), b = offsetOf(s.focusNode, s.focusOffset);
    start = Math.min(a, b); end = Math.max(a, b);
  };
  // Die Markierung im Feld nachziehen, aber nur, wenn es den Fokus hat: sonst würde es ihn an sich ziehen.
  const show = () => {
    if (document.activeElement !== box) return;
    const [a, i] = locate(start), [b, j] = locate(end);
    getSelection().setBaseAndExtent(a, i, b, j);
  };
  const render = () => {
    const y = box.scrollTop;
    mdRender(box, text);
    box.classList.toggle('empty', !text);
    box.scrollTop = y;
    show();
  };
  const select = (a, b) => { start = clamp(a); end = Math.max(start, clamp(b)); show(); };

  Object.defineProperties(box, {
    value: { get: () => text, set: v => { text = String(v).replace(/\r/g, ''); start = end = text.length; render(); } },
    selectionStart: { get: () => { readSelection(); return start; }, set: v => { readSelection(); select(v, Math.max(v, end)); } },
    selectionEnd: { get: () => { readSelection(); return end; }, set: v => { readSelection(); select(Math.min(start, v), v); } },
  });
  box.setSelectionRange = (a, b) => select(a, b);
  // Textposition unter einem Punkt auf dem Bildschirm
  box.offsetAt = (x, y) => {
    const r = document.caretRangeFromPoint?.(x, y);
    return r && inside(r.startContainer) ? offsetOf(r.startContainer, r.startOffset) : null;
  };
  box.setRangeText = (piece, a, b, mode) => {
    readSelection();
    a ??= start; b ??= end;
    text = text.slice(0, a) + piece + text.slice(b);
    if (mode === 'end') start = end = a + piece.length;
    else { const move = p => p <= a ? p : p >= b ? p + piece.length - (b - a) : a + piece.length; start = move(start); end = move(end); }
    render();
  };

  const changed = () => box.dispatchEvent(new Event('input'));
  const type = (piece, a, b) => { box.setRangeText(piece, a, b, 'end'); keepCaretVisible(); box.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' })); };
  const keepCaretVisible = () => {
    const s = getSelection();
    if (!s.rangeCount || !inside(s.anchorNode)) return;
    const line = rows().find(r => r.contains(s.anchorNode));
    line?.scrollIntoView({ block: 'nearest' });
  };

  // Eingaben der Tastatur werden auf den Text angewendet und neu gezeichnet, statt das DOM dem Browser zu überlassen.
  box.addEventListener('beforeinput', e => {
    if (e.isComposing || e.inputType === 'insertCompositionText') return;
    readSelection();
    let a = start, b = end;
    const target = e.getTargetRanges?.()[0];
    if (target && inside(target.startContainer) && inside(target.endContainer)) {
      a = offsetOf(target.startContainer, target.startOffset); b = offsetOf(target.endContainer, target.endOffset);
    }
    const kind = e.inputType;
    if (kind.startsWith('delete')) {
      e.preventDefault();
      if (a === b) kind.includes('Forward') ? b++ : a--;
      if (a < 0 || b > text.length) return;
      type('', a, b);
    } else if (kind === 'insertParagraph' || kind === 'insertLineBreak') {
      e.preventDefault();
      select(a, b);
      if (onEnter?.(box)) return keepCaretVisible();
      type('\n', a, b);
    } else if (kind.startsWith('insert')) {
      e.preventDefault();
      const piece = e.data ?? e.dataTransfer?.getData('text/plain');
      if (piece != null) type(piece.replace(/\r/g, ''), a, b);
    } else e.preventDefault(); // z. B. Fettdruck aus dem iOS-Menü: nur reiner Text
  });
  const absorb = () => {
    const now = mdRead(box);
    const s = getSelection();
    let at = null;
    if (s.rangeCount && inside(s.anchorNode)) {
      const range = document.createRange();
      range.setStart(box, 0); range.setEnd(s.anchorNode, s.anchorOffset);
      const holder = document.createElement('div');
      holder.append(range.cloneContents());
      at = mdRead(holder).length;
    }
    text = now; start = end = at ?? now.length; render();
  };
  box.addEventListener('compositionstart', () => { composing = true; });
  box.addEventListener('compositionend', () => { composing = false; absorb(); changed(); });
  // Alles, was der Browser trotzdem selbst geändert hat (echte Ereignisse), zurücklesen.
  box.addEventListener('input', e => { if (e.isTrusted && !composing) absorb(); });
  box.addEventListener('copy', e => { readSelection(); e.preventDefault(); e.clipboardData.setData('text/plain', text.slice(start, end)); });
  box.addEventListener('cut', e => { readSelection(); e.preventDefault(); e.clipboardData.setData('text/plain', text.slice(start, end)); type('', start, end); });
  document.addEventListener('selectionchange', readSelection);
  box.value = value;
  start = end = text.length;
  return box;
}
