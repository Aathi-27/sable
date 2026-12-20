// Sable - the page controller.
import { openPdf, renderPage, pageText } from './pdftext.js';
import { CATEGORIES, scanPages, maskValue } from './detect.js';
import { buildRebuilt, buildFlattened, verifyOutput } from './redact.js';
import { makeSample } from './sample.js';

const $ = (id) => document.getElementById(id);
const el = {
  stages: ['stage-upload', 'stage-review', 'stage-result', 'stage-how'],
  dropzone: $('dropzone'),
  fileInput: $('fileInput'),
  pickFile: $('pickFile'),
  loadSample: $('loadSample'),
  docName: $('docName'),
  docMeta: $('docMeta'),
  scanBtn: $('scanBtn'),
  scanStatus: $('scanStatus'),
  scanBar: $('scanBar'),
  scanLabel: $('scanLabel'),
  catFilters: $('catFilters'),
  pages: $('pages'),
  findings: $('findings'),
  findingsHint: $('findingsHint'),
  findingCount: $('findingCount'),
  redactBtn: $('redactBtn'),
  resetBtn: $('resetBtn'),
  barsToggle: $('barsToggle'),
  modelPill: $('modelPill'),
  howLink: $('howLink'),
  howBack: $('howBack'),
  resultTitle: $('resultTitle'),
  resultSub: $('resultSub'),
  verifyBox: $('verifyBox'),
  reportTable: $('reportTable'),
  resultCanvas: $('resultCanvas'),
  downloadPdf: $('downloadPdf'),
  downloadReport: $('downloadReport'),
  backToReview: $('backToReview'),
};

const state = {
  filename: 'document.pdf',
  bytes: null,
  doc: null,
  pages: [],
  scale: 1.2,
  findings: [],
  accepted: new Set(),
  catOn: {},
  scanned: false,
  busy: false,
  result: null,
  previousStage: 'stage-upload',
};

for (const key of Object.keys(CATEGORIES)) state.catOn[key] = CATEGORIES[key].on;

// ---------------------------------------------------------------- stages
function showStage(id) {
  for (const s of el.stages) $(s).classList.toggle('hidden', s !== id);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// ---------------------------------------------------------------- upload
function wireUpload() {
  el.pickFile.addEventListener('click', () => el.fileInput.click());
  el.dropzone.addEventListener('click', () => el.fileInput.click());
  el.fileInput.addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (file) readFile(file);
  });
  for (const evt of ['dragenter', 'dragover']) {
    el.dropzone.addEventListener(evt, (e) => { e.preventDefault(); el.dropzone.classList.add('hot'); });
  }
  for (const evt of ['dragleave', 'drop']) {
    el.dropzone.addEventListener(evt, (e) => { e.preventDefault(); el.dropzone.classList.remove('hot'); });
  }
  el.dropzone.addEventListener('drop', (e) => {
    const file = e.dataTransfer.files && e.dataTransfer.files[0];
    if (file) readFile(file);
  });
  el.loadSample.addEventListener('click', async () => {
    el.loadSample.disabled = true;
    try {
      const bytes = await makeSample();
      await loadBytes(bytes, 'sample-offer-letter.pdf');
    } finally {
      el.loadSample.disabled = false;
    }
  });
}

async function readFile(file) {
  const buf = new Uint8Array(await file.arrayBuffer());
  await loadBytes(buf, file.name);
}

async function loadBytes(bytes, name) {
  state.filename = name || 'document.pdf';
  state.bytes = bytes;
  state.findings = [];
  state.accepted = new Set();
  state.scanned = false;
  state.result = null;
  state.doc = null;
  state.pages = [];
  el.docName.textContent = state.filename;
  el.docMeta.textContent = 'Reading pages...';
  el.findings.innerHTML = '';
  el.findingsHint.textContent = 'Run the scan to see what Sable finds.';
  el.findingCount.textContent = '0';
  el.redactBtn.disabled = true;
  el.redactBtn.textContent = 'Redact 0 values';
  el.scanBtn.disabled = true;
  el.pages.innerHTML = '';
  showStage('stage-review');

  const { doc, pages } = await openPdf(bytes);
  state.doc = doc;
  state.pages = pages;
  state.scale = Math.min(1.45, 760 / pages[0].width);
  el.docMeta.textContent = `${pages.length} page${pages.length > 1 ? 's' : ''} - ${Math.round(bytes.length / 1024)} KB - ${countWords(pages)} words`;
  el.scanBtn.disabled = false;
  el.scanBtn.textContent = 'Find personal data';
  renderPages();
}

function countWords(pages) {
  return pages.reduce((n, p) => n + p.words.length, 0);
}

function renderPages() {
  el.pages.innerHTML = '';
  state.pages.forEach((page, i) => {
    const wrap = document.createElement('div');
    wrap.className = 'page-wrap';
    wrap.dataset.page = String(i);
    const tag = document.createElement('div');
    tag.className = 'page-tag';
    tag.textContent = `Page ${i + 1} of ${state.pages.length}`;
    wrap.appendChild(tag);
    el.pages.appendChild(wrap);
    renderPage(state.doc, i, state.scale).then((canvas) => {
      wrap.insertBefore(canvas, wrap.firstChild);
      drawBoxes(i);
    });
  });
}

function drawBoxes(pageIndex) {
  const wrap = el.pages.querySelector(`.page-wrap[data-page="${pageIndex}"]`);
  if (!wrap) return;
  wrap.querySelectorAll('.box').forEach((b) => b.remove());
  for (const f of state.findings) {
    if (f.page !== pageIndex) continue;
    for (const r of f.rects) {
      const box = document.createElement('div');
      box.className = 'box' + (state.accepted.has(f.id) ? '' : ' off');
      box.dataset.id = f.id;
      box.style.left = r.x * state.scale + 'px';
      box.style.top = r.y * state.scale + 'px';
      box.style.width = r.w * state.scale + 'px';
      box.style.height = r.h * state.scale + 'px';
      box.title = `${f.name} (${f.detector}, ${Math.round(f.score * 100)}%)`;
      box.addEventListener('click', () => toggleFinding(f.id));
      wrap.appendChild(box);
    }
  }
}

// ---------------------------------------------------------------- scan
function wireScan() {
  el.scanBtn.addEventListener('click', async () => {
    if (state.busy || !state.pages.length) return;
    state.busy = true;
    el.scanBtn.disabled = true;
    el.scanBtn.textContent = 'Scanning...';
    el.scanStatus.classList.remove('hidden');
    setProgress(0, 'Loading the detection model');
    try {
      const findings = await scanPages(state.pages, {
        onProgress: (p) => {
          if (p.phase === 'model') {
            if (p.status === 'progress' && typeof p.progress === 'number') {
              const total = p.total ? ` of ${(p.total / 1e6).toFixed(0)} MB` : '';
              setProgress(p.progress, `Downloading the detection model - ${Math.round(p.progress)}%${total}`);
            } else if (p.status === 'done') {
              setProgress(100, 'Model ready, reading the document');
            } else {
              setProgress(4, 'Preparing the detection model');
            }
            el.modelPill.textContent = 'Model: loading';
          } else if (p.phase === 'scan') {
            setProgress(100, `Reading page ${p.page} of ${p.pages}`);
            el.modelPill.textContent = 'Model: running locally';
            el.modelPill.classList.add('ready');
          }
        },
      });
      state.findings = findings;
      window.__sableFindings = findings.map((f) => ({ page: f.page + 1, cat: f.cat, name: f.name, text: f.text, score: Math.round(f.score * 100) / 100, detector: f.detector }));
      state.scanned = true;
      state.accepted = new Set(findings.filter((f) => state.catOn[f.cat]).map((f) => f.id));
      el.scanStatus.classList.add('hidden');
      el.scanBtn.textContent = 'Scan again';
      el.scanBtn.disabled = false;
      renderFindings();
      state.pages.forEach((_, i) => drawBoxes(i));
    } catch (err) {
      console.error(err);
      el.scanLabel.textContent = 'The scan failed: ' + (err && err.message ? err.message : 'unknown error');
      el.scanBar.style.width = '100%';
      el.scanBtn.disabled = false;
      el.scanBtn.textContent = 'Try the scan again';
    } finally {
      state.busy = false;
      updateRedactButton();
    }
  });
}

function setProgress(pct, label) {
  el.scanBar.style.width = Math.max(0, Math.min(100, pct)) + '%';
  el.scanLabel.textContent = label;
}

// ---------------------------------------------------------------- findings UI
function buildCategoryChips() {
  el.catFilters.innerHTML = '';
  for (const [key, meta] of Object.entries(CATEGORIES)) {
    const chip = document.createElement('button');
    chip.className = 'chip' + (state.catOn[key] ? '' : ' off');
    chip.dataset.cat = key;
    chip.innerHTML = `<span class="dot" style="background:${meta.color}"></span><b>${meta.label}</b><span class="n" data-n="${key}"></span>`;
    chip.addEventListener('click', () => {
      state.catOn[key] = !state.catOn[key];
      chip.classList.toggle('off', !state.catOn[key]);
      if (state.scanned) {
        for (const f of state.findings) {
          if (f.cat !== key) continue;
          if (state.catOn[key]) state.accepted.add(f.id); else state.accepted.delete(f.id);
        }
        renderFindings();
        state.pages.forEach((_, i) => drawBoxes(i));
      }
    });
    el.catFilters.appendChild(chip);
  }
}

function renderFindings() {
  el.findings.innerHTML = '';
  el.findingCount.textContent = String(state.findings.length);
  for (const [key] of Object.entries(CATEGORIES)) {
    const n = state.findings.filter((f) => f.cat === key).length;
    const node = el.catFilters.querySelector(`[data-n="${key}"]`);
    if (node) node.textContent = n ? String(n) : '';
  }
  if (!state.findings.length) {
    el.findingsHint.textContent = state.scanned
      ? 'No personal data found. Read the document once yourself before you share it.'
      : 'Run the scan to see what Sable finds.';
  } else {
    el.findingsHint.textContent = 'Click a finding to keep it in the document, or a box on the page.';
  }
  const order = ['PERSON', 'CONTACT', 'ADDRESS', 'FINANCIAL', 'CREDENTIAL', 'OTHER'];
  const sorted = [...state.findings].sort((a, b) => order.indexOf(a.cat) - order.indexOf(b.cat) || a.page - b.page);
  for (const f of sorted) {
    const li = document.createElement('li');
    li.className = 'finding' + (state.accepted.has(f.id) ? '' : ' off');
    li.dataset.id = f.id;
    const meta = CATEGORIES[f.cat];
    li.innerHTML = `
      <div class="fval">${escapeHtml(maskValue(f.text))}</div>
      <div class="switch"></div>
      <div class="fmeta">
        <span class="fcat"><span class="dot" style="background:${meta.color}"></span>${f.name}</span>
        <span>p${f.page + 1}</span>
        <span>${f.detector}</span>
        <span>${Math.round(f.score * 100)}%</span>
      </div>`;
    li.addEventListener('click', () => toggleFinding(f.id));
    el.findings.appendChild(li);
  }
  updateRedactButton();
}

function toggleFinding(id) {
  if (state.accepted.has(id)) state.accepted.delete(id); else state.accepted.add(id);
  const li = el.findings.querySelector(`.finding[data-id="${id}"]`);
  if (li) li.classList.toggle('off', !state.accepted.has(id));
  el.pages.querySelectorAll(`.box[data-id="${id}"]`).forEach((b) => {
    b.classList.toggle('off', !state.accepted.has(id));
    if (state.accepted.has(id)) { b.classList.add('flash'); setTimeout(() => b.classList.remove('flash'), 900); }
  });
  updateRedactButton();
}

function updateRedactButton() {
  const n = state.accepted.size;
  el.redactBtn.textContent = `Redact ${n} value${n === 1 ? '' : 's'}`;
  el.redactBtn.disabled = !state.scanned || n === 0 || state.busy;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ---------------------------------------------------------------- redact
function wireRedact() {
  el.redactBtn.addEventListener('click', async () => {
    if (state.busy) return;
    const accepted = state.findings.filter((f) => state.accepted.has(f.id));
    if (!accepted.length) return;
    state.busy = true;
    el.redactBtn.disabled = true;
    el.redactBtn.textContent = 'Building the file...';
    try {
      const mode = document.querySelector('input[name="mode"]:checked').value;
      const bars = el.barsToggle.checked;
      const bytes = mode === 'flatten'
        ? await buildFlattened(state.doc, state.pages, accepted, { bars })
        : await buildRebuilt(state.doc, state.pages, accepted, { bars });
      const verification = await verifyOutput(bytes, accepted, state.pages.map(pageText).join('\n'));
      state.result = { bytes, accepted, verification, mode };
      await showResult();
    } catch (err) {
      console.error(err);
      el.redactBtn.textContent = 'That failed, try again';
      el.redactBtn.disabled = false;
    } finally {
      state.busy = false;
    }
  });
  el.resetBtn.addEventListener('click', () => {
    state.bytes = null; state.doc = null; state.pages = []; state.findings = [];
    state.accepted = new Set(); state.scanned = false; state.result = null;
    el.pages.innerHTML = '';
    showStage('stage-upload');
  });
}

async function showResult() {
  const { bytes, accepted, verification, mode } = state.result;
  el.resultTitle.textContent = `${accepted.length} value${accepted.length === 1 ? '' : 's'} removed`;
  el.resultSub.textContent = `${mode === 'flatten' ? 'Flattened pages' : 'Searchable rebuild'} - ${state.pages.length} page${state.pages.length === 1 ? '' : 's'} - ${(bytes.length / 1024).toFixed(0)} KB - file never left this tab`;
  const good = verification.leaks.length === 0;
  el.verifyBox.innerHTML = `
    <div class="vcard"><b>${accepted.length}</b><span>values removed</span></div>
    <div class="vcard ${good ? 'good' : 'bad'}"><b>${verification.leaks.length}</b><span>still recoverable from the output</span></div>
    <div class="vcard"><b>${verification.chars}</b><span>characters left in the text layer</span></div>`;

  const tbody = el.reportTable.querySelector('tbody');
  tbody.innerHTML = '';
  for (const f of accepted) {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td>${CATEGORIES[f.cat].label}</td><td>${f.name}</td><td>${escapeHtml(maskValue(f.text))}</td><td>${f.page + 1}</td><td>${f.detector}</td>`;
    tbody.appendChild(tr);
  }

  showStage('stage-result');
  const { doc } = await openPdf(bytes);
  const canvas = await renderPage(doc, 0, Math.min(1.1, 700 / state.pages[0].width));
  el.resultCanvas.width = canvas.width;
  el.resultCanvas.height = canvas.height;
  el.resultCanvas.getContext('2d').drawImage(canvas, 0, 0);
}

function wireDownloads() {
  el.downloadPdf.addEventListener('click', () => {
    if (!state.result) return;
    const blob = new Blob([state.result.bytes], { type: 'application/pdf' });
    downloadBlob(blob, state.filename.replace(/\.pdf$/i, '') + '-redacted.pdf');
  });
  el.downloadReport.addEventListener('click', () => {
    if (!state.result) return;
    const rows = [['category', 'type', 'masked_value', 'page', 'detector', 'confidence']];
    for (const f of state.result.accepted) {
      rows.push([CATEGORIES[f.cat].label, f.name, maskValue(f.text), f.page + 1, f.detector, (Math.round(f.score * 100) / 100).toFixed(2)]);
    }
    rows.push([]);
    rows.push(['verification', 'values checked', state.result.verification.checked]);
    rows.push(['verification', 'values still recoverable', state.result.verification.leaks.length]);
    rows.push(['verification', 'characters in output text layer', state.result.verification.chars]);
    const csv = rows.map((r) => r.map((c) => `"${String(c == null ? '' : c).replace(/"/g, '""')}"`).join(',')).join('\n');
    downloadBlob(new Blob([csv], { type: 'text/csv' }), state.filename.replace(/\.pdf$/i, '') + '-redaction-report.csv');
  });
  el.backToReview.addEventListener('click', () => showStage('stage-review'));
}

function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

// ---------------------------------------------------------------- misc
function wireHow() {
  el.howLink.addEventListener('click', (e) => {
    e.preventDefault();
    const visible = el.stages.find((s) => !$(s).classList.contains('hidden'));
    state.previousStage = visible === 'stage-how' ? 'stage-upload' : visible;
    showStage('stage-how');
  });
  el.howBack.addEventListener('click', () => showStage(state.previousStage || 'stage-upload'));
}

buildCategoryChips();
wireUpload();
wireScan();
wireRedact();
wireDownloads();
wireHow();
