// Building the output: only the words you keep ever enter the new file.
import { renderPage, extractAllText } from './pdftext.js';

const { PDFDocument, StandardFonts, rgb } = window.PDFLib;

const REPLACEMENTS = {
  '\u2018': "'", '\u2019': "'", '\u201c': '"', '\u201d': '"',
  '\u2013': '-', '\u2014': '-', '\u2026': '...', '\u20b9': 'Rs.',
  '\u2022': '*', '\u00a0': ' ', '\u200b': '',
};

function safeText(str) {
  let out = '';
  for (const ch of String(str)) {
    if (REPLACEMENTS[ch] !== undefined) { out += REPLACEMENTS[ch]; continue; }
    const code = ch.codePointAt(0);
    if (code >= 32 && code <= 255) out += ch;
  }
  return out;
}

function redactionsByRun(findings) {
  const map = new Map();
  for (const f of findings) {
    for (const w of f.words) {
      if (!w.item) continue;
      if (!map.has(w.item)) map.set(w.item, []);
      map.get(w.item).push([w.start, w.end]);
    }
  }
  return map;
}

// Searchable rebuild: every text run is written back at its original position, with
// the characters of a redacted value replaced by spaces. They never enter the file.
export async function buildRebuilt(doc, pages, findings, { bars }) {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const cuts = redactionsByRun(findings);
  pages.forEach((page, index) => {
    const out = pdf.addPage([page.width, page.height]);
    for (const run of page.items) {
      let str = run.str;
      const spans = cuts.get(run);
      if (spans && spans.length) {
        const chars = str.split('');
        for (const [a, b] of spans) {
          for (let i = a; i < b && i < chars.length; i++) chars[i] = ' ';
        }
        str = chars.join('');
      }
      const text = safeText(str);
      if (!text.trim()) continue;
      const size = Math.max(4, Math.min(run.size, 48));
      try {
        out.drawText(text, { x: run.x, y: page.height - (run.top + run.size), size, font, color: rgb(0.06, 0.09, 0.15) });
      } catch (err) {
        /* a glyph the standard font cannot draw is left out rather than guessed */
      }
    }
    if (bars) {
      for (const f of findings.filter((x) => x.page === index)) {
        for (const r of f.rects) {
          out.drawRectangle({ x: r.x, y: page.height - (r.y + r.h), width: r.w, height: r.h, color: rgb(0, 0, 0) });
        }
      }
    }
  });
  pdf.setTitle('Redacted with Sable');
  pdf.setProducer('Sable (on-device redaction)');
  pdf.setCreator('Sable');
  pdf.setSubject('Redacted copy - personal data removed on the device that made it');
  return pdf.save();
}

export async function buildFlattened(doc, pages, findings, { bars, scale = 2 }) {
  const pdf = await PDFDocument.create();
  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    const canvas = await renderPage(doc, i, scale);
    if (bars) {
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#000';
      for (const f of findings.filter((x) => x.page === i)) {
        for (const r of f.rects) ctx.fillRect(r.x * scale, r.y * scale, r.w * scale, r.h * scale);
      }
    }
    const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
    const bytes = Uint8Array.from(atob(dataUrl.split(',')[1]), (c) => c.charCodeAt(0));
    const img = await pdf.embedJpg(bytes);
    const out = pdf.addPage([page.width, page.height]);
    out.drawImage(img, { x: 0, y: 0, width: page.width, height: page.height });
  }
  pdf.setTitle('Redacted with Sable');
  pdf.setProducer('Sable (on-device redaction)');
  return pdf.save();
}

const normalise = (s) => String(s).replace(/\s+/g, ' ').trim().toLowerCase();

function countIn(haystack, needle) {
  if (!needle) return 0;
  let n = 0;
  let at = haystack.indexOf(needle);
  while (at >= 0) { n++; at = haystack.indexOf(needle, at + needle.length); }
  return n;
}

// The output is measured, not trusted: every removed value is looked for again.
export async function verifyOutput(bytes, findings, originalText) {
  const out = normalise(await extractAllText(bytes));
  const src = normalise(originalText || '');
  const removedPerValue = new Map();
  for (const f of findings) {
    const v = normalise(f.text);
    if (v.length < 3) continue;
    removedPerValue.set(v, (removedPerValue.get(v) || 0) + 1);
  }
  const leaks = [];
  for (const [value, removed] of removedPerValue) {
    const before = countIn(src, value);
    const after = countIn(out, value);
    if (after > Math.max(0, before - removed)) leaks.push(value);
  }
  return { chars: out.length, leaks, checked: findings.length };
}
