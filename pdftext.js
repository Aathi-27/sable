// Reading a PDF: text runs with their exact positions, and words inside them.
import * as pdfjsLib from './pdf.min.js';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('./pdf.worker.min.js', import.meta.url).href;

export async function openPdf(bytes) {
  // pdf.js may transfer the buffer it is given, so hand it a copy.
  const task = pdfjsLib.getDocument({ data: bytes.slice(0), isEvalSupported: false, useSystemFonts: true });
  const doc = await task.promise;
  const pages = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const viewport = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    const items = [];
    const words = [];
    for (const item of content.items) {
      if (!item.str) continue;
      const tx = pdfjsLib.Util.transform(viewport.transform, item.transform);
      const size = Math.hypot(tx[2], tx[3]) || 10;
      const run = {
        str: item.str,
        x: tx[4],
        top: tx[5] - size,
        size,
        width: Math.max(item.width || 0, 1),
      };
      const runWords = [];
      const re = /\S+/g;
      let m;
      const len = Math.max(item.str.length, 1);
      while ((m = re.exec(item.str))) {
        const a = m.index / len;
        const b = (m.index + m[0].length) / len;
        const word = {
          text: m[0],
          start: m.index,
          end: m.index + m[0].length,
          item: run,
          x: run.x + run.width * a,
          y: run.top,
          w: Math.max(run.width * (b - a), 1),
          h: size * 1.12,
          size,
        };
        runWords.push(word);
        words.push(word);
      }
      if (!runWords.length) continue;
      run.words = runWords;
      items.push(run);
    }
    // Reading order for detection: top to bottom, then left to right.
    words.sort((p, q) => (Math.abs(p.y - q.y) > 3 ? p.y - q.y : p.x - q.x));
    pages.push({ width: viewport.width, height: viewport.height, items, words });
  }
  return { doc, pages, numPages: doc.numPages };
}

export function renderPage(doc, index, scale) {
  return doc.getPage(index + 1).then((page) => {
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    return page.render({ canvasContext: ctx, viewport }).promise.then(() => canvas);
  });
}

// Join a slice of words into text, remembering where every word starts.
export function joinWords(words) {
  let text = '';
  const spans = [];
  for (const w of words) {
    const start = text.length;
    text += w.text;
    spans.push({ start, end: text.length, word: w });
    text += ' ';
  }
  return { text, spans };
}

export function pageText(page) {
  return page.words.map((w) => w.text).join(' ');
}

// All the text of a finished PDF, used to prove what the output still contains.
export async function extractAllText(bytes) {
  const doc = await pdfjsLib.getDocument({ data: bytes.slice(0), isEvalSupported: false }).promise;
  let out = '';
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const content = await page.getTextContent();
    out += content.items.map((i) => i.str).join(' ') + '\n';
  }
  return out;
}
