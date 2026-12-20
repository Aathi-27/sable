# Sable

**Redact a PDF without sending it anywhere.**

Sable finds personal data in a PDF using an AI model that runs inside your browser tab, then rebuilds the file so the removed values are gone from the file itself, not just hidden behind a black rectangle. There is no backend: the document never leaves the device.

Live demo: **https://aathi-27.github.io/sable/**

Built for **SLAY HACKS 2026**.

---

## The problem

People redact documents they are about to share: offer letters, bank statements, medical notes, rental agreements, student records. Most quick tools, and a surprising number of "free online redactors", draw a black box over the words. The characters are still in the file. Copy the page, paste it into a text editor, and the "hidden" name, phone number and account number come back.

The other half of the problem is where the cleaning happens. A redaction tool is asked to handle the most sensitive page a person owns, and the usual workflow uploads that page to somebody else's server to be cleaned.

## What Sable does

1. **Extract.** `pdf.js` walks each page and returns every text run with its exact position on the page.
2. **Detect.** The words are joined in reading order, a line at a time, and passed through a token-classification model (DistilBERT fine-tuned on personal-data corpora, quantised to 67 MB, running in WebAssembly via transformers.js). In parallel, deterministic lanes run: pattern matching (emails, phone numbers), checksum validation (card numbers via Luhn), regional ID formats (Aadhaar, PAN, IFSC, PIN) and date-of-birth shapes. Every span is mapped back to the words it covers, so each finding is a real rectangle on a real page.
3. **Review.** Nothing is removed automatically. Each finding shows its category, the detector that found it, and its confidence. Any finding can be switched off, from the list or by clicking its box on the page.
4. **Rebuild.** In searchable mode Sable writes a new PDF in which each text run is drawn back at its original position with the redacted characters replaced by spaces. The removed values never enter the output file, and the rest of the text stays selectable and searchable. Flatten mode rasterises each page instead, for maximum visual fidelity with no text layer at all.
5. **Verify.** Sable re-opens its own output, extracts the text and looks for every value it removed. The count of still-recoverable values is measured, not claimed.

## Judging criteria, and where they land

| Criterion | What is here |
| --- | --- |
| Innovation and originality | Local-first redaction: the model ships to the browser, so a sensitive document can be cleaned without trusting a server. The output is verified against itself. |
| Technical execution | PDF text extraction with per-run positioning, sub-word token classification mapped back to word boxes, span merging and precision filtering, PDF rebuild with true character removal, rasterisation lane, self-verification. Roughly 1,200 lines of hand-written JavaScript across six modules. |
| Real world impact | Anyone who has to share a document with a stranger: students, freelancers, HR, small clinics, tenants. |
| AI integration and responsible use | On-device inference, human review before removal, confidence shown per finding, no data collection, honest limits stated in the app. |
| User experience | Three-step flow, findings panel with categories and confidence, box overlays on the page, audit report as CSV, both redaction modes explained in place. |

## Architecture

```
index.html            three-stage UI (upload, review, result)
css/app.css           the whole design system
js/app.js             page controller: stages, findings list, overlays, downloads
js/pdftext.js         pdf.js wrapper: text runs, word boxes, rendering, text extraction
js/detect.js          pattern lanes + model lane, span merging, precision filters
js/redact.js          searchable rebuild, flatten lane, self-verification
js/sample.js          generates the demo offer letter in the browser (pdf-lib)
js/vendor/            pdf.js, pdf-lib, transformers.js (vendored, no build step)
```

No bundler, no framework, no build step. The page is static files.

### The detection pipeline

- **Model lane:** `onnx-community/distilbert_finetuned_ai4privacy_v2-ONNX`, quantised (`q8`), run through transformers.js and onnxruntime-web in WebAssembly. Detection runs one line at a time so the sub-word to character mapping stays exact.
- **Pattern lanes:** email, phone (with digit-count validation and number-boundary checks), card number (Luhn), Aadhaar, PAN, IFSC, IBAN, SSN, CVV, long account/ID numbers, PIN code, date of birth.
- **Merging:** a confident span beats a weak longer one, patterns outrank the model on the same span, adjacent spans of the same category on one line merge into a single value, and a first name expands to the surname next to it.
- **Precision floor:** weak model hits, bare name prefixes, numeric-only "names" and dates that are not labelled as a birth date are dropped. A redaction tool that cries wolf gets switched off, so the default list is short and mostly right.

## Run it locally

```bash
git clone https://github.com/Aathi-27/sable.git
cd sable
python3 -m http.server 8000
# open http://localhost:8000
```

The first scan downloads the 67 MB model once; the browser caches it and the app works offline afterwards.

## Limits, stated plainly

- The model is English-only. It was trained on personal-data text and can miss a name inside unusual formatting; the pattern lanes cover what it misses, which is why the review step exists.
- Searchable rebuild keeps text, not graphics: images, rules and logos are dropped. Use flatten mode when the page has to look identical.
- The output of searchable rebuild is re-typeset in a standard font. Positions are preserved, glyph shapes are not.
- Sable cannot fix a document that has already been shared. It works on the copy you are about to send.

## Licence

MIT.
