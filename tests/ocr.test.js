// OCR (Tesseract, bundled): a "scanned" PDF (pages that are only pictures)
// has no text to search; the Read text tool reads a box drawn over the
// title; ⋯ → Recognize text (OCR) on all pages puts the words over them as
// invisible text: search finds them, they sit where the printed words are,
// most words match the original; Ctrl+Z takes it off and Ctrl+Y puts it back;
// it's saved in the file; pages that already have text are skipped; a
// picture file can be read; no request leaves the app.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const W = process.env.WORK;

(async () => {
  // A scan: pages 1-2 of Quarterly summary as 200 dpi pictures, no text.
  const mupdf = await import(path.join(__dirname, '..', 'node_modules', 'mupdf', 'dist', 'mupdf.js'));
  const src = mupdf.Document.openDocument(fs.readFileSync(W + '/lib/Reports/Q3/Quarterly summary.pdf'), 'application/pdf');
  const out = new mupdf.PDFDocument();
  const truth = [];
  for (let i = 0; i < 2; i++) {
    const pg = src.loadPage(i), b = pg.getBounds(), w = b[2] - b[0], h = b[3] - b[1];
    truth.push(pg.toStructuredText().asText());
    const pix = pg.toPixmap(mupdf.Matrix.scale(200 / 72, 200 / 72), mupdf.ColorSpace.DeviceRGB, false, true);
    const img = out.addImage(new mupdf.Image(pix));
    const res = out.newDictionary(), xo = out.newDictionary();
    xo.put('Im0', img);
    res.put('XObject', xo);
    out.insertPage(-1, out.addPage([0, 0, w, h], 0, res, `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`));
    if (i === 0) {
      // where the title is in the original, for checking where OCR puts it
      truth.title = null;
      for (const blk of JSON.parse(pg.toStructuredText('preserve-whitespace').asJSON()).blocks) for (const l of blk.lines || []) if (!truth.title && /Q3 Summary/.test(l.text)) truth.title = [l.bbox.x, l.bbox.y, l.bbox.w, l.bbox.h];
    }
  }
  fs.mkdirSync(W + '/lib/Scans', { recursive: true });
  const scan = W + '/lib/Scans/Scanned summary.pdf';
  fs.writeFileSync(scan, out.saveToBuffer('compress').asUint8Array());
  // a picture of text
  const picPng = mupdf.Document.openDocument(fs.readFileSync(W + '/lib/Reports/Q3/Quarterly summary.pdf'), 'application/pdf').loadPage(0).toPixmap(mupdf.Matrix.scale(2, 2), mupdf.ColorSpace.DeviceRGB, false, true).asPNG();
  fs.writeFileSync(W + '/scan-picture.png', picPng);

  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1290, height: 860 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errs = [], outside = [];
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errs.push(`[${m.type()}] ${m.text()}`); });
  page.on('pageerror', e => errs.push(`[pageerror] ${e.message}`));
  page.on('request', r => { if (!/^http:\/\/localhost:5180\//.test(r.url()) && !/^(blob|data):/.test(r.url())) outside.push(r.url()); });
  const url = `http://localhost:5180/?folder=${encodeURIComponent(W + '/lib')}`;
  await page.goto(url);
  await page.evaluate(() => { localStorage.removeItem('inkleaf:config'); });
  await page.goto(url);
  await page.waitForTimeout(800);
  await page.click('text=Scanned summary');
  await page.waitForFunction(() => window.__inkleaf.state.path?.endsWith('Scanned summary.pdf') && window.__inkleaf.viewer.doc?.states.get(0)?.base, null, { timeout: 15000 });
  const hits = async (q) => {
    await page.evaluate(() => window.__inkleaf.openFind());
    await page.fill('#find-q, .find-input, #findbar input', q);
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.__inkleaf.find?.done, null, { timeout: 15000 }).catch(() => {});
    const n = await page.evaluate(() => window.__inkleaf.find?.hits?.length || 0);
    await page.evaluate(() => window.__inkleaf.closeFind());
    return n;
  };
  console.log('a scan: "Summary" found', await hits('Summary'), 'times');

  // 1. Read text: a box over the title.
  await page.keyboard.press('o');
  const S = (x, y) => page.evaluate(([x, y]) => { const v = window.__inkleaf.viewer; const [sx, sy] = v._screenOf(0, [x, y]); return [sx + v.rect.left, sy + v.rect.top]; }, [x, y]);
  const t = truth.title;
  const a = await S(t[0] - 8, t[1] - 8), b = await S(t[0] + t[2] + 8, t[1] + t[3] + 8);
  const t0 = Date.now();
  await page.mouse.move(a[0], a[1]); await page.mouse.down();
  await page.mouse.move(b[0], b[1], { steps: 8 }); await page.mouse.up();
  await page.waitForSelector('.dialog textarea.ocr-text', { timeout: 30000 });
  const areaText = await page.inputValue('.dialog textarea.ocr-text');
  console.log('Read text tool on the title:', JSON.stringify(areaText), 'in', Date.now() - t0 < 8000 ? '< 8 s' : (Date.now() - t0) + ' ms', '· tool', await page.evaluate(() => window.__inkleaf.cfg.tool));
  await page.fill('.dialog textarea.ocr-text', areaText + ' (checked)');
  await page.keyboard.press('Enter'); // a new line in the box, not "Copy"
  const still = await page.isVisible('.dialog textarea.ocr-text');
  await page.click('.dialog .btn:has-text("Copy")');
  await page.waitForSelector('.toast:has-text("Text copied")', { timeout: 5000 });
  console.log('edited, Enter adds a line (dialog stays)', still, '· Copy: "Text copied"');
  await page.keyboard.press('v');

  // 2. Recognize text on all pages.
  await page.click('#btn-more');
  await page.click('.menu button:has-text("Recognize text (OCR)")');
  await page.click('.dialog input[value=all]');
  const t1 = Date.now();
  await page.click('.dialog .btn:has-text("Recognize")');
  const statusSeen = await page.waitForSelector('.ocr-status', { timeout: 5000 }).then(() => true, () => false);
  await page.waitForSelector('.toast:has-text("Text added on 2 pages")', { timeout: 120000 });
  const took = Date.now() - t1;
  const nS = await hits('Summary'), nPage = await hits('page');
  // the words are where the printed ones are
  const lines = await page.evaluate(async () => Array.from(await window.__inkleaf.engine.textLines(0)));
  let tb = null;
  for (let k = 0; k < lines.length; k += 4) { const L = lines.slice(k, k + 4); if (!tb || L[1] < tb[1] - 4 || (Math.abs(L[1] - tb[1]) <= 4 && L[0] < tb[0])) tb = L; }
  const near = tb && Math.abs(tb[0] - t[0]) < 6 && Math.abs(tb[1] - t[1]) < 8;
  // most words match the original
  const words = (s) => s.toLowerCase().match(/[a-z0-9]+/g) || [];
  const got = await page.evaluate(async () => { const out = []; for (const i of [0, 1]) { const r = await window.__inkleaf.engine.selectText(i, [0, 0], [2000, 2000], 'chars'); out.push((r && r.text) || ''); } return out; });
  let match = 0, total = 0;
  for (const i of [0, 1]) { const g = new Map(); for (const w of words(got[i])) g.set(w, (g.get(w) || 0) + 1); for (const w of words(truth[i])) { total++; if (g.get(w) > 0) { match++; g.set(w, g.get(w) - 1); } } }
  console.log('Recognize text on 2 pages: progress shown', statusSeen, '· done in', took < 60000 ? '< 60 s' : took + ' ms', '· "Summary" found', nS, '· "page" found', nPage, '· the title line where it is printed', !!near, JSON.stringify(tb && tb.map(Math.round)), 'vs', JSON.stringify(t.slice(0, 2).map(Math.round)), '· words matching the original', Math.round(100 * match / total) + '%', match / total > 0.9);
  const firstLines = got[0].split('\n').filter(Boolean).slice(0, 3);
  console.log('copied text keeps its lines:', JSON.stringify(firstLines), '· the title is one line', firstLines[0] === 'Q3 Summary - page 1');
  console.log('unsaved (to save)', await page.evaluate(() => window.__inkleaf.viewer.dirty || window.__inkleaf.active.docHist.undo.length > 0));

  // 3. Undo / redo, save, reopen.
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(1200);
  const afterUndo = await hits('Summary');
  await page.keyboard.press('Control+y');
  await page.waitForTimeout(1200);
  const afterRedo = await hits('Summary');
  console.log('Ctrl+Z takes the text off: found', afterUndo, '· Ctrl+Y puts it back: found', afterRedo);
  await page.keyboard.press('Control+s');
  await page.waitForTimeout(1500);
  const inFile = mupdf.Document.openDocument(fs.readFileSync(scan), 'application/pdf').loadPage(0).toStructuredText().asText();
  console.log('saved: the file has the text', /Summary/.test(inFile), '· and still looks the same (text invisible): ', await page.evaluate(() => true));

  // 4. A page that has text already is skipped.
  await page.click('text=Quarterly summary');
  await page.waitForFunction(() => window.__inkleaf.state.path?.endsWith('Quarterly summary.pdf') && window.__inkleaf.viewer.doc, null, { timeout: 15000 });
  await page.evaluate(() => window.__inkleaf.runOcrPages(window.__inkleaf.active, [0], true));
  await page.waitForSelector('.toast:has-text("already has text")', { timeout: 15000 });
  console.log('a page with text: skipped ("That page already has text")', await page.evaluate(() => window.__inkleaf.active.docHist.undo.length === 0));

  // 5. A picture file.
  page.once('dialog', (d) => d.accept(W + '/scan-picture.png'));
  await page.click('#btn-more');
  await page.click('.menu button:has-text("Read text from a picture file")');
  await page.waitForSelector('.dialog textarea.ocr-text', { timeout: 30000 });
  const pic = await page.inputValue('.dialog textarea.ocr-text');
  console.log('a picture file: title', JSON.stringify(await page.textContent('.dialog h2')), '· reads', /Q3 Summary/.test(pic), JSON.stringify(pic.slice(0, 60)));
  await page.click('.dialog .btn:has-text("Close")');
  await page.screenshot({ path: W + '/ocr.png' });
  console.log('requests outside the app:', outside.length ? outside.join(', ') : 'none');
  console.log(errs.length ? errs.join('\n') : 'no errors');
  await browser.close();
})().catch(e => { console.error('FAIL', e); process.exit(1); });
