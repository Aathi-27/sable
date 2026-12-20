// A made-up offer letter, generated in the browser, so the demo needs no download.
const { PDFDocument, StandardFonts, rgb } = window.PDFLib;

const INK = rgb(0.09, 0.12, 0.18);
const MUTED = rgb(0.36, 0.4, 0.47);
const RULE = rgb(0.78, 0.81, 0.86);

export async function makeSample() {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const W = 595.28, H = 841.89, M = 56;

  const text = (p, s, x, yy, opts = {}) =>
    p.drawText(s, { x, y: yy, size: opts.size || 10.5, font: opts.f || font, color: opts.color || INK });

  const page1 = pdf.addPage([W, H]);
  let y = H - 64;

  text(page1, "ST. JOSEPH'S COLLEGE OF ENGINEERING", M, y, { size: 12.5, f: bold });
  text(page1, 'TRAINING AND PLACEMENT CELL', M, y - 15, { size: 9, color: MUTED });
  page1.drawLine({ start: { x: M, y: y - 26 }, end: { x: W - M, y: y - 26 }, thickness: 1, color: RULE });
  y -= 56;

  text(page1, 'INTERNSHIP OFFER - SUMMER 2027', M, y, { size: 15, f: bold });
  y -= 18;
  text(page1, 'Ref: SJCE/TPC/INT/2026/0417', M, y, { size: 9, color: MUTED });
  text(page1, 'Date: 18 December 2026', W - M - 132, y, { size: 9, color: MUTED });
  y -= 30;

  text(page1, 'Dear Ananya Raghunathan,', M, y, { size: 11 });
  y -= 22;
  const para = [
    'Following the campus interview held on 12 December 2026, we are pleased to confirm',
    'your selection as a Software Engineering Intern with Northline Systems Pvt. Ltd. for',
    'the summer term. The placement is subject to the terms recorded in this letter and',
    'in Annexure A, which is part of this offer.',
  ];
  for (const line of para) { text(page1, line, M, y, { size: 10.5 }); y -= 15; }

  y -= 14;
  text(page1, 'CANDIDATE DETAILS', M, y, { size: 9.5, f: bold, color: MUTED });
  y -= 6;
  page1.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.7, color: RULE });
  y -= 18;

  const rows = [
    ['Full name', 'Ananya Raghunathan'],
    ['Date of birth', '14/03/2003'],
    ['Aadhaar number', '2345 6789 0123'],
    ['PAN', 'ABCDE1234F'],
    ['Mobile', '+91 98765 43210'],
    ['Email', 'ananya.raghunathan@example.com'],
    ['Permanent address', '42, Nehru Nagar, 3rd Cross Street, Chennai 600042'],
    ['Emergency contact', 'Karthik Raghunathan, +91 90000 12345'],
    ['Programme', 'B.Tech Information Technology, 2023-2027'],
  ];
  for (const [k, v] of rows) {
    text(page1, k, M, y, { size: 9.5, color: MUTED });
    text(page1, v, M + 132, y, { size: 10 });
    y -= 17;
  }

  y -= 12;
  text(page1, 'TERMS', M, y, { size: 9.5, f: bold, color: MUTED });
  y -= 6;
  page1.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.7, color: RULE });
  y -= 18;
  const terms = [
    'The internship runs for ten weeks from 18 May 2027 at the Guindy office.',
    'A monthly stipend of Rs. 35,000 is payable on the last working day of each month.',
    'You are expected to keep client material confidential during and after the term.',
    'This offer is conditional on a satisfactory background verification.',
  ];
  terms.forEach((t, i) => { text(page1, (i + 1) + '. ' + t, M, y, { size: 10 }); y -= 15; });

  y -= 26;
  text(page1, 'Please return one signed copy to the placement cell by 05 January 2027.', M, y, { size: 10 });
  y -= 46;
  text(page1, 'Dr. S. Meenakshi', M, y, { size: 10.5, f: bold });
  text(page1, 'Head, Training and Placement', M, y - 14, { size: 9.5, color: MUTED });
  text(page1, 'SJCE/TPC/INT/2026/0417', W - M - 140, 52, { size: 8, color: MUTED });

  const page2 = pdf.addPage([W, H]);
  let z = H - 64;
  text(page2, 'ANNEXURE A - PAYROLL AND TRAVEL DETAILS', M, z, { size: 12.5, f: bold });
  z -= 16;
  page2.drawLine({ start: { x: M, y: z }, end: { x: W - M, y: z }, thickness: 1, color: RULE });
  z -= 26;

  const rows2 = [
    ['Beneficiary name', 'Ananya Raghunathan'],
    ['Bank', 'HDFC Bank, Anna Nagar branch'],
    ['Account number', '50100234567890'],
    ['IFSC', 'HDFC0001234'],
    ['UAN (PF)', '101234567890'],
    ['Travel card on file', '4111 1111 1111 1111'],
    ['Card expiry / CVV', '08/29, CVV 123'],
  ];
  for (const [k, v] of rows2) {
    text(page2, k, M, z, { size: 9.5, color: MUTED });
    text(page2, v, M + 150, z, { size: 10 });
    z -= 18;
  }

  z -= 14;
  text(page2, 'STIPEND SCHEDULE', M, z, { size: 9.5, f: bold, color: MUTED });
  z -= 6;
  page2.drawLine({ start: { x: M, y: z }, end: { x: W - M, y: z }, thickness: 0.7, color: RULE });
  z -= 20;
  const sched = [
    ['Month', 'Working days', 'Gross (INR)'],
    ['May 2027', '10', '16,000'],
    ['June 2027', '22', '35,000'],
    ['July 2027', '21', '35,000'],
  ];
  for (const row of sched) {
    text(page2, row[0], M + 4, z, { size: 10 });
    text(page2, row[1], M + 190, z, { size: 10 });
    text(page2, row[2], M + 320, z, { size: 10 });
    z -= 16;
  }

  z -= 20;
  const note = [
    'Stipend is credited to the account above. Please confirm the account details',
    'before the first payroll run. Queries go to the placement cell, not to the bank.',
  ];
  for (const line of note) { text(page2, line, M, z, { size: 10, color: MUTED }); z -= 15; }

  return pdf.save();
}
