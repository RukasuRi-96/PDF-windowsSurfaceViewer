// Links: a click (Select or Pan tool), a finger tap (any tool) or Ctrl+click
// (any tool) follows a link: a place in the same PDF (where it points, and
// Backspace comes back), another PDF next to it (opens in a tab at its page),
// a web or e-mail address (asked first, then the browser; "Don't ask again").
// Web and e-mail addresses written in the text work too. Hovering shows a
// hand and where the link goes; with the Pen tool a click draws (no jump);
// dragging over link text still selects it; a link to a missing file says so.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const W = process.env.WORK;

(async () => {
  // The PDFs: "Linked doc" (3 pages) and "Target" (2 pages) side by side.
  const mupdf = await import(path.join(__dirname, '..', 'node_modules', 'mupdf', 'dist', 'mupdf.js'));
  const make = (pages, links) => {
    const d = new mupdf.PDFDocument();
    const font = d.addSimpleFont(new mupdf.Font('Helvetica'), 'Latin');
    for (const lines of pages) {
      const res = d.newDictionary(), fd = d.newDictionary();
      fd.put('F1', font);
      res.put('Font', fd);
      // lines: [text, x, y (from the top), size]
      const ops = lines.map(([t, x, y, sz]) => `BT /F1 ${sz || 14} Tf ${x} ${842 - y} Td (${t}) Tj ET`).join('\n');
      d.insertPage(-1, d.addPage([0, 0, 595, 842], 0, res, ops));
    }
    for (const [pg, rect, uri] of links || []) d.loadPage(pg).createLink(rect, typeof uri === 'string' ? uri : d.formatLinkURI(uri));
    return d.saveToBuffer('').asUint8Array();
  };
  const dir = W + '/lib/Links';
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(dir + '/Linked doc.pdf', make([
    [['Contents', 72, 60, 20], ['See section 3', 72, 100], ['Specification online', 72, 140], ['Read www.example.org/docs for more.', 72, 180], ['Questions: info@example.com', 72, 220], ['Target drawing, page 2', 72, 260], ['Missing appendix', 72, 300]],
    [['Page 2', 72, 60, 20]],
    [['Page 3', 72, 60, 20], ['Section 3 starts here', 72, 500, 18]],
    [['Page 4', 72, 60, 20]],
    [['Page 5', 72, 60, 20]],
  ], [
    [0, [70, 86, 170, 104], { type: 'XYZ', chapter: 0, page: 2, x: 72, y: 480, width: 0, height: 0, zoom: 0 }],
    [0, [70, 126, 210, 144], 'https://example.com/spec'],
    [0, [70, 246, 230, 264], 'file:Target.pdf#page=2'],
    [0, [70, 286, 190, 304], 'file:Missing appendix.pdf'],
  ]));
  fs.writeFileSync(dir + '/Target.pdf', make([[['Target sheet 1', 72, 60, 20]], [['Target sheet 2', 72, 60, 20]]]));

  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1290, height: 860 }, deviceScaleFactor: 1, hasTouch: true });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  const H = require('./helpers.js')(page, cdp);
  const errs = [];
  // (the missing file's look-up is a 404 on purpose: that one is expected)
  let missing404 = 0;
  page.on('response', (r) => { if (r.status() === 404 && /Missing%20appendix/.test(r.url())) missing404++; });
  page.on('console', m => {
    if (m.type() === 'error' && /Failed to load resource.*404/.test(m.text()) && missing404 > 0) { missing404--; return; }
    if (m.type() === 'error' || m.type() === 'warning') errs.push(`[${m.type()}] ${m.text()}`);
  });
  page.on('pageerror', e => errs.push(`[pageerror] ${e.message}`));
  const url = `http://localhost:5180/?nolinks=1&folder=${encodeURIComponent(W + '/lib')}`;
  await page.goto(url);
  await page.evaluate(() => { localStorage.removeItem('inkleaf:config'); });
  await page.goto(url);
  await page.waitForTimeout(800);
  await page.click('text=Linked doc');
  await page.waitForFunction(() => window.__inkleaf.viewer.doc?.states.get(0)?.base && window.__inkleaf.viewer.doc.links?.get(0)?.length >= 6, null, { timeout: 15000 });
  await page.keyboard.press('v');
  await page.waitForTimeout(600);

  const S = (pg, x, y) => page.evaluate(([pg, x, y]) => { const v = window.__inkleaf.viewer; v.rect = v.root.getBoundingClientRect(); const [sx, sy] = v._screenOf(pg, [x, y]); return [sx + v.rect.left, sy + v.rect.top]; }, [pg, x, y]);
  const at = () => page.evaluate(() => { const v = window.__inkleaf.viewer, s = v.viewState(); return { page: s.page + 1, top: Math.round(s.offset) }; });
  const links = await page.evaluate(() => window.__inkleaf.viewer.doc.links.get(0).map(l => l.kind + ':' + (l.uri || l.file || l.page) + (l.text ? ' (text)' : '')));
  console.log('links found on page 1:', JSON.stringify(links));

  // 1. Hover: a hand and where it goes; a click goes to section 3; Backspace back.
  const sec = await S(0, 100, 95);
  await page.mouse.move(sec[0], sec[1]);
  await page.waitForTimeout(100);
  const hover = await page.evaluate(() => ({ hand: window.__inkleaf.viewer.root.classList.contains('over-link'), tip: window.__inkleaf.viewer.root.title, cursor: getComputedStyle(window.__inkleaf.viewer.root).cursor }));
  await page.mouse.click(sec[0], sec[1]);
  await page.waitForTimeout(500);
  const dest = await S(2, 72, 480);
  const vb = await page.evaluate(() => window.__inkleaf.viewer.root.getBoundingClientRect().top);
  const a1 = await at();
  console.log('hover: hand', hover.hand, hover.cursor, '· tip', JSON.stringify(hover.tip), '· click → page', a1.page, '· "Section 3" near the top of the view', dest[1] - vb >= 0 && dest[1] - vb < 60, Math.round(dest[1] - vb) + 'px');
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(400);
  console.log('Backspace → back on page', (await at()).page);

  // 2. Dragging over link text selects it (no jump).
  const d0 = await S(0, 74, 95), d1 = await S(0, 160, 95);
  await page.mouse.move(d0[0], d0[1]); await page.mouse.down();
  await page.mouse.move(d1[0], d1[1], { steps: 6 }); await page.mouse.up();
  await page.waitForTimeout(400);
  console.log('drag over link text: selected', JSON.stringify(await page.evaluate(() => window.__inkleaf.viewer.sel?.text || '')), '· still on page', (await at()).page);
  await page.keyboard.press('Escape');

  // 3. Pen tool: a click draws, Ctrl+click follows; a finger tap follows.
  await page.keyboard.press('p');
  const n0 = await page.evaluate(() => (window.__inkleaf.viewer.doc.annots.get(0) || []).length);
  await page.mouse.click(sec[0], sec[1]);
  await page.waitForTimeout(400);
  const drew = (await page.evaluate(() => (window.__inkleaf.viewer.doc.annots.get(0) || []).length)) > n0, stay = (await at()).page;
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(200);
  await page.keyboard.down('Control'); await page.mouse.click(sec[0], sec[1]); await page.keyboard.up('Control');
  await page.waitForTimeout(400);
  const ctrl = (await at()).page;
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(400);
  await page.touchscreen.tap(sec[0], sec[1]);
  await page.waitForTimeout(500);
  const tap = (await at()).page;
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(400);
  console.log('Pen tool: a click draws', drew, 'and stays on page', stay, '· Ctrl+click → page', ctrl, '· a finger tap → page', tap);
  await page.keyboard.press('v');

  // 4. A web link: asked first; "Don't ask again".
  const web = await S(0, 120, 135);
  await page.mouse.click(web[0], web[1]);
  await page.waitForSelector('.dialog:has-text("Open this link?")', { timeout: 5000 });
  const shown = await page.textContent('.dialog .link-uri');
  await page.click('.dialog .btn:has-text("Cancel")');
  const cancelled = await page.evaluate(() => (window.__openedLinks || []).length === 0);
  await page.mouse.click(web[0], web[1]);
  await page.waitForSelector('.dialog:has-text("Open this link?")');
  await page.check('#link-trust');
  await page.click('.dialog .btn:has-text("Open")');
  await page.waitForTimeout(300);
  const www = await S(0, 140, 175), mail = await S(0, 180, 215);
  await page.mouse.click(www[0], www[1]);
  await page.waitForTimeout(300);
  await page.mouse.click(mail[0], mail[1]);
  await page.waitForTimeout(300);
  console.log('web link: asks first, showing', JSON.stringify(shown), '· Cancel opens nothing', cancelled, '· opened (then without asking):', JSON.stringify(await page.evaluate(() => window.__openedLinks)), '· no dialog left', await page.isHidden('.dialog'));

  // 5. Another PDF: opens in a tab, at its page; a missing one says so.
  const miss = await S(0, 100, 295);
  await page.mouse.click(miss[0], miss[1]);
  await page.waitForSelector('.toast:has-text("isn\'t next to this PDF")', { timeout: 5000 });
  const tgt = await S(0, 120, 255);
  await page.mouse.click(tgt[0], tgt[1]);
  await page.waitForFunction(() => window.__inkleaf.state.path?.endsWith('Target.pdf') && window.__inkleaf.viewer.doc?.states.get(1)?.base, null, { timeout: 15000 });
  await page.waitForTimeout(400);
  const tabs = await page.evaluate(() => window.__inkleaf.groups[0].tabs.map(P => P.state.path.split('/').pop()));
  console.log('link to Target.pdf, page 2: opened in a tab', JSON.stringify(tabs), '· on page', (await at()).page, '· missing file: told');
  await page.screenshot({ path: W + '/links.png' });

  // 6. Resolving names next to the PDF (Windows and other paths).
  console.log('file names from the PDF\'s folder:', JSON.stringify(await page.evaluate(() => [
    window.__inkleaf.linkPath('C:\\Jobs\\A\\plan.pdf', 'detail.pdf'),
    window.__inkleaf.linkPath('C:\\Jobs\\A\\plan.pdf', '../B/sheet 2.pdf'),
    window.__inkleaf.linkPath('C:\\Jobs\\A\\plan.pdf', '/D:/Other/x.pdf'),
    window.__inkleaf.linkPath('/home/me/plan.pdf', './sub/y.pdf'),
  ])));
  console.log(errs.length ? errs.join('\n') : 'no errors');
  await browser.close();
})().catch(e => { console.error('FAIL', e); process.exit(1); });
