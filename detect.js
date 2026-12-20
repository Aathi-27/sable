// Detection: one on-device model plus deterministic lanes, all mapped back to words.
import { joinWords } from './pdftext.js';

export const MODEL_ID = 'onnx-community/distilbert_finetuned_ai4privacy_v2-ONNX';

export const CATEGORIES = {
  PERSON:    { label: 'Personal',        color: '#60a5fa', on: true  },
  CONTACT:   { label: 'Contact',         color: '#f0a35e', on: true  },
  ADDRESS:   { label: 'Address',         color: '#a78bfa', on: true  },
  FINANCIAL: { label: 'Financial IDs',   color: '#f87171', on: true  },
  CREDENTIAL:{ label: 'Credentials',     color: '#34d399', on: true  },
  OTHER:     { label: 'Other identifiers', color: '#94a3b8', on: false },
};

// Model label -> category and a human name.
const LABELS = {
  FIRSTNAME: ['PERSON', 'First name'], MIDDLENAME: ['PERSON', 'Middle name'], LASTNAME: ['PERSON', 'Last name'],
  PREFIX: ['PERSON', 'Name prefix'], ACCOUNTNAME: ['PERSON', 'Account name'],
  DOB: ['PERSON', 'Date of birth'], AGE: ['PERSON', 'Age'], GENDER: ['PERSON', 'Gender'], SEX: ['PERSON', 'Sex'],
  HEIGHT: ['PERSON', 'Height'], EYECOLOR: ['PERSON', 'Eye colour'],
  EMAIL: ['CONTACT', 'Email'], PHONENUMBER: ['CONTACT', 'Phone number'], PHONEIMEI: ['CONTACT', 'Device IMEI'],
  STREET: ['ADDRESS', 'Street'], BUILDINGNUMBER: ['ADDRESS', 'Building number'], SECONDARYADDRESS: ['ADDRESS', 'Address line'],
  CITY: ['ADDRESS', 'City'], STATE: ['ADDRESS', 'State'], COUNTY: ['ADDRESS', 'County'], ZIPCODE: ['ADDRESS', 'Postal code'],
  NEARBYGPSCOORDINATE: ['ADDRESS', 'GPS coordinate'],
  ACCOUNTNUMBER: ['FINANCIAL', 'Bank account'], CREDITCARDNUMBER: ['FINANCIAL', 'Card number'],
  CREDITCARDCVV: ['FINANCIAL', 'Card CVV'], CREDITCARDISSUER: ['FINANCIAL', 'Card issuer'],
  IBAN: ['FINANCIAL', 'IBAN'], BIC: ['FINANCIAL', 'BIC / SWIFT'], SSN: ['FINANCIAL', 'Social security number'],
  PIN: ['FINANCIAL', 'PIN'], MASKEDNUMBER: ['FINANCIAL', 'Masked number'], BITCOINADDRESS: ['FINANCIAL', 'Crypto address'],
  ETHEREUMADDRESS: ['FINANCIAL', 'Crypto address'], LITECOINADDRESS: ['FINANCIAL', 'Crypto address'],
  PASSWORD: ['CREDENTIAL', 'Password'], USERNAME: ['CREDENTIAL', 'Username'],
  COMPANYNAME: ['OTHER', 'Company name'], JOBTITLE: ['OTHER', 'Job title'],
  VEHICLEVIN: ['OTHER', 'Vehicle VIN'], VEHICLEVRM: ['OTHER', 'Vehicle plate'],
  IP: ['OTHER', 'IP address'], IPV4: ['OTHER', 'IP address'], IPV6: ['OTHER', 'IP address'],
  URL: ['OTHER', 'URL'], USERAGENT: ['OTHER', 'User agent'], MAC: ['OTHER', 'MAC address'],
};

// Labels that are noise on a document even when the model is sure.
const DROP_LABELS = new Set(['Date', 'Time', 'Amount', 'Currency', 'Currency code', 'Currency symbol',
  'Job area', 'Job type', 'Direction', 'Ordinal direction', 'Currency name']);

function labelInfo(raw) {
  const key = String(raw || '').replace(/^[BI]-/, '').toUpperCase();
  return LABELS[key] ? { cat: LABELS[key][0], name: LABELS[key][1] } : null;
}

// ---------------------------------------------------------------- patterns
function luhn(value) {
  const digits = value.replace(/\D/g, '');
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0, alt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = Number(digits[i]);
    if (alt) { d *= 2; if (d > 9) d -= 9; }
    sum += d; alt = !alt;
  }
  return sum % 10 === 0;
}

function phoneOk(value) {
  const digits = value.replace(/\D/g, '');
  return digits.length >= 10 && digits.length <= 13;
}

const PATTERNS = [
  { name: 'Email', cat: 'CONTACT', detector: 'pattern', score: 0.99,
    re: /[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}/g },
  { name: 'Card number', cat: 'FINANCIAL', detector: 'checksum', score: 0.96, validate: luhn,
    re: /\b(?:\d[ \-]?){13,18}\d\b/g },
  { name: 'Aadhaar number', cat: 'FINANCIAL', detector: 'format', score: 0.88,
    re: /\b[2-9]\d{3}\s?\d{4}\s?\d{4}\b/g },
  { name: 'PAN', cat: 'FINANCIAL', detector: 'format', score: 0.96,
    re: /\b[A-Z]{5}\d{4}[A-Z]\b/g },
  { name: 'IFSC code', cat: 'FINANCIAL', detector: 'format', score: 0.96,
    re: /\b[A-Z]{4}0[A-Z0-9]{6}\b/g },
  { name: 'IBAN', cat: 'FINANCIAL', detector: 'format', score: 0.9,
    re: /\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b/g },
  { name: 'SSN', cat: 'FINANCIAL', detector: 'format', score: 0.92,
    re: /\b\d{3}-\d{2}-\d{4}\b/g },
  { name: 'Card CVV', cat: 'FINANCIAL', detector: 'pattern', score: 0.9, group: 1,
    re: /\bCVV\s?(\d{3,4})\b/gi },
  { name: 'Account or ID number', cat: 'FINANCIAL', detector: 'format', score: 0.9, boundary: true,
    re: /\b\d{11,17}\b/g },
  { name: 'Phone number', cat: 'CONTACT', detector: 'pattern', score: 0.82, validate: phoneOk, boundary: true,
    re: /(?:\+\d{1,3}[\s.\-]?)?(?:\(?\d{2,5}\)?[\s.\-]?)?\d{3,4}[\s.\-]?\d{4}\b/g },
  { name: 'PIN code', cat: 'ADDRESS', detector: 'format', score: 0.8, boundary: true,
    re: /\b[1-9]\d{5}\b/g },
  { name: 'Date of birth', cat: 'PERSON', detector: 'pattern', score: 0.62,
    re: /\b(?:0?[1-9]|[12]\d|3[01])[\/.\-](?:0?[1-9]|1[0-2])[\/.\-](?:19|20)\d{2}\b/g },
];

function patternSpans(text) {
  const out = [];
  for (const p of PATTERNS) {
    p.re.lastIndex = 0;
    let m;
    while ((m = p.re.exec(text))) {
      let value = m[0];
      let start = m.index;
      if (p.group && m[p.group] != null) {
        const at = m[0].indexOf(m[p.group]);
        start = m.index + (at >= 0 ? at : 0);
        value = m[p.group];
      }
      if (p.boundary) {
        const before = text[start - 1] || '';
        const after = text[start + value.length] || '';
        if (/\d/.test(before) || /\d/.test(after)) continue;
      }
      if (p.validate && !p.validate(value)) continue;
      if (!value.trim()) continue;
      out.push({ start, end: start + value.length, cat: p.cat, name: p.name, score: p.score, detector: p.detector });
    }
  }
  return out;
}

// ---------------------------------------------------------------- model
let pipePromise = null;

export function loadModel(onProgress) {
  if (!pipePromise) {
    pipePromise = (async () => {
      const { pipeline, env } = await import('./transformers.min.js');
      env.allowLocalModels = false;
      env.useBrowserCache = true;
      return pipeline('token-classification', MODEL_ID, {
        dtype: 'q8',
        device: 'wasm',
        progress_callback: onProgress,
      });
    })();
  }
  return pipePromise;
}

// Turn raw sub-word predictions into character spans in the chunk text.
function modelSpans(tokens, text) {
  const spans = [];
  let cursor = 0;
  const lower = text.toLowerCase();
  for (const t of tokens) {
    const raw = String(t.word == null ? '' : t.word);
    const info = labelInfo(t.entity == null ? t.entity_group : t.entity);
    const pieceRaw = raw.replace(/^\u2581/u, ' ');
    if (!info) {
      const clean = pieceRaw.replace(/^##/, '').trim();
      if (clean) {
        const at = lower.indexOf(clean.toLowerCase(), cursor);
        if (at >= 0) cursor = at + clean.length;
      }
      continue;
    }
    const continuation = pieceRaw.startsWith('##');
    const piece = pieceRaw.replace(/^##/, '').replace(/\s+$/, '');
    if (!piece) continue;
    const last = spans[spans.length - 1];
    if (continuation && last && last.cat === info.cat && last.name === info.name) {
      const at = lower.indexOf(piece.toLowerCase(), Math.max(last.start, cursor - piece.length));
      last.end = at >= 0 ? at + piece.length : last.end + piece.length;
      last.score = Math.min(last.score, t.score);
      cursor = last.end;
      continue;
    }
    const from = Math.max(cursor - 1, 0);
    let at = lower.indexOf(piece.toLowerCase(), from);
    if (at < 0) at = lower.indexOf(piece.toLowerCase());
    if (at < 0) at = cursor;
    const start = at;
    const end = at + piece.length;
    spans.push({ start, end, cat: info.cat, name: info.name, score: t.score, detector: 'model' });
    cursor = end;
  }
  return spans;
}

// ---------------------------------------------------------------- mapping
function mapToWords(spans, wordSpans, chunkText) {
  const out = [];
  for (const s of spans) {
    const hit = [];
    for (const ws of wordSpans) {
      if (ws.start < s.end && ws.end > s.start) hit.push(ws.word);
    }
    if (!hit.length) continue;
    const text = hit.map((w) => w.text).join(' ').replace(/^[^\w(+]+|[^\w)\]]+$/g, '');
    if (!/[A-Za-z0-9]/.test(text)) continue;
    out.push({ ...s, text, words: hit, rects: rectsFor(hit), context: chunkText });
  }
  return out;
}

function rectsFor(words) {
  const lines = [];
  const sorted = [...words].sort((a, b) => (Math.abs(a.y - b.y) > 3 ? a.y - b.y : a.x - b.x));
  for (const w of sorted) {
    const line = lines.find((l) => Math.abs(l.y - w.y) < Math.max(3, w.h * 0.35));
    if (line) {
      line.x0 = Math.min(line.x0, w.x);
      line.x1 = Math.max(line.x1, w.x + w.w);
      line.y0 = Math.min(line.y0, w.y);
      line.y1 = Math.max(line.y1, w.y + w.h);
    } else {
      lines.push({ y: w.y, x0: w.x, x1: w.x + w.w, y0: w.y, y1: w.y + w.h });
    }
  }
  return lines.map((l) => ({ x: l.x0 - 1.5, y: l.y0 - 1.5, w: l.x1 - l.x0 + 3, h: l.y1 - l.y0 + 3 }));
}

function overlaps(a, b) {
  return a.start < b.end && b.start < a.end;
}

function mergeSpans(spans) {
  // A confident span wins; between equals, the longer one does. A weak hit never
  // knocks out a strong one just because it is longer.
  const usable = spans.filter((s) => s.detector !== 'model' || s.score >= 0.45);
  const weight = (s) => s.score + (s.detector === 'model' ? 0 : 0.1);
  const sorted = [...usable].sort((a, b) => weight(b) - weight(a) || (b.end - b.start) - (a.end - a.start));
  const kept = [];
  for (const s of sorted) {
    if (kept.some((k) => overlaps(k, s))) continue;
    kept.push(s);
  }
  return kept;
}

// Two spans that land on the same words are one finding, not two.
function dedupe(list) {
  const seen = new Map();
  for (const f of list) {
    const key = f.words.map((w) => w.start + ':' + w.y + ':' + f.page).join('|');
    const prior = seen.get(key);
    if (!prior) { seen.set(key, f); continue; }
    if (f.score > prior.score) seen.set(key, f);
  }
  return [...seen.values()];
}

// A first name found on its own usually belongs to the surname beside it.
function expandPersons(list, page) {
  const index = new Map(page.words.map((w, i) => [w, i]));
  const taken = new Set();
  for (const f of list) if (keep(f)) for (const w of f.words) taken.add(w);
  for (const f of list) {
    if (f.cat !== 'PERSON' || f.name === 'Date of birth') continue;
    if (!/^[A-Za-z][A-Za-z.'-]*$/.test(f.text)) continue;
    let last = index.get(f.words[f.words.length - 1]);
    for (let step = 0; step < 2; step++) {
      const next = page.words[last + 1];
      if (!next || taken.has(next)) break;
      if (Math.abs(next.y - f.words[f.words.length - 1].y) > 3) break;
      if (!/^[A-Z][A-Za-z.'-]*$/.test(next.text.replace(/[^\w.'-]+$/, ''))) break;
      f.words = f.words.concat(next);
      f.text = f.words.map((w) => w.text).join(' ').replace(/^[^\w(+]+|[^\w)\]]+$/g, '');
      if (f.name === 'Name prefix' || f.name === 'First name' || f.name === 'Last name') f.name = 'Person name';
      f.rects = rectsFor(f.words);
      taken.add(next);
      last = index.get(next);
    }
  }
  return list;
}

// Two findings of the same kind that sit next to each other on one line are one value.
function mergeAdjacent(list, page) {
  const index = new Map(page.words.map((w, i) => [w, i]));
  const sorted = [...list].sort((a, b) => index.get(a.words[0]) - index.get(b.words[0]));
  const out = [];
  for (const f of sorted) {
    const last = out[out.length - 1];
    if (last && last.cat === f.cat) {
      const a = index.get(last.words[last.words.length - 1]);
      const b = index.get(f.words[0]);
      const sameLine = Math.abs(last.words[last.words.length - 1].y - f.words[0].y) < 3;
      if (b - a >= 1 && b - a <= 3 && sameLine) {
        const between = page.words.slice(a + 1, b);
        last.words = last.words.concat(between, f.words);
        last.text = last.words.map((w) => w.text).join(' ').replace(/^[^\w(+]+|[^\w)\]]+$/g, '');
        last.rects = rectsFor(last.words);
        last.score = Math.max(last.score, f.score);
        if (last.name !== f.name) {
          last.name = last.cat === 'PERSON' ? 'Person name' : last.cat === 'ADDRESS' ? 'Address' : last.name;
        }
        if (last.detector !== f.detector) last.detector = 'model + pattern';
        continue;
      }
    }
    out.push({ ...f, words: [...f.words] });
  }
  return out;
}

// A precision floor: a document redaction tool that cries wolf gets turned off.
function keep(f) {
  if (!f.text) return false;
  if (DROP_LABELS.has(f.name)) return false;
  if (f.name === 'Name prefix' && /^(dr|mr|mrs|ms|prof|shri|smt)\.?$/i.test(f.text)) return false;
  if (f.cat === 'PERSON' && f.name !== 'Date of birth' && /\d/.test(f.text)) return false;
  if (f.name === 'Date of birth') {
    const labelled = /birth|born|\bdob\b/i.test(f.context || '');
    const shaped = /\b\d{1,4}[\/.\-]\d{1,2}[\/.\-]\d{2,4}\b/.test(f.text)
      || /\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2},?\s+(?:19|20)\d{2}\b/i.test(f.text)
      || /\b\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+(?:19|20)\d{2}\b/i.test(f.text);
    if (!labelled && !shaped) return false;
  }
  if (f.cat === 'ADDRESS' && f.detector === 'model' && f.score < 0.85) return false;
  if (f.detector !== 'model') return true;
  if (f.score < 0.55) return false;
  const digits = (f.text.match(/\d/g) || []).length;
  const letters = (f.text.match(/[A-Za-z]/g) || []).length;
  if (f.name === 'Phone number' && (digits < 8 || letters > 3)) return false;
  if (letters === 0 && digits < 6) return false;
  if (f.cat === 'OTHER' && f.score < 0.72) return false;
  return true;
}

// Detection runs a line at a time: a line is a natural unit for personal data, and it
// keeps the token-to-word mapping short enough to stay exact.
const MAX_BLOCK_WORDS = 40;

function lineBlocks(words) {
  const blocks = [];
  let cur = [];
  let lastY = null;
  for (const w of words) {
    if (lastY !== null && Math.abs(w.y - lastY) > 3) {
      if (cur.length) blocks.push(cur);
      cur = [];
    }
    cur.push(w);
    lastY = w.y;
    if (cur.length >= MAX_BLOCK_WORDS) { blocks.push(cur); cur = []; lastY = null; }
  }
  if (cur.length) blocks.push(cur);
  return blocks;
}

export async function scanPages(pages, { onProgress } = {}) {
  const findings = [];
  const pipe = await loadModel((p) => onProgress && onProgress({ phase: 'model', ...p }));
  let pageIndex = 0;
  for (const page of pages) {
    pageIndex++;
    let pageFindings = [];
    for (const slice of lineBlocks(page.words)) {
      const { text, spans } = joinWords(slice);
      if (!text.trim()) continue;
      const detected = patternSpans(text);
      let tokens = [];
      try {
        tokens = await pipe(text, { ignore_labels: ['O'] });
      } catch (err) {
        console.warn('model pass failed on a chunk', err);
      }
      const model = modelSpans(tokens, text);
      const merged = mergeSpans([...detected, ...model]);
      pageFindings = pageFindings.concat(mapToWords(merged, spans, text));
    }
    pageFindings = expandPersons(mergeAdjacent(dedupe(pageFindings), page), page).filter(keep);
    for (const f of pageFindings) {
      findings.push({
        page: pageIndex - 1,
        cat: f.cat,
        name: f.name,
        text: f.text,
        score: f.score,
        detector: f.detector,
        rects: f.rects,
        words: f.words,
      });
    }
    if (onProgress) onProgress({ phase: 'scan', page: pageIndex, pages: pages.length });
  }
  findings.forEach((f, i) => (f.id = 'f' + i));
  return findings;
}

export function maskValue(value) {
  const v = String(value).trim();
  if (v.length <= 2) return '\u2022\u2022';
  const keep = Math.min(2, Math.floor(v.length / 4));
  return v.slice(0, keep) + '\u2022'.repeat(Math.max(3, v.length - keep * 2)) + v.slice(v.length - keep);
}
