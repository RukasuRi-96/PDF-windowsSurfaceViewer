// Previous view: Backspace, the mouse's back button, Alt+Left and the
// toolbar's arrow go back to where you were before a jump (a thumbnail, Go
// to, Home/End, a search result) or a big scroll/zoom; Forward (the mouse's
// forward button, Alt+Right, Shift+Backspace) goes the other way. Small moves
// don't count. Backspace no longer deletes a selected markup or the selected
// pages; it still deletes text while typing. Each tab keeps its own views.
const { chromium } = require('playwright');
const W = process.env.WORK;

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1290, height: 860 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  const H = require('./helpers.js')(page, cdp);
  const errs = [];
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errs.push(`[${m.type()}] ${m.text()}`); });
  page.on('pageerror', e => errs.push(`[pageerror] ${e.message}`));
  const url = `http://localhost:5180/?folder=${encodeURIComponent(W + '/lib')}`;
  await page.goto(url);
  await page.evaluate(() => { localStorage.removeItem('inkleaf:config'); });
  await page.goto(url);
  await page.waitForTimeout(800);
  await page.click('text=Annual Report 2026');
  await page.waitForFunction(() => window.__inkleaf.viewer.doc?.states.get(0)?.base, null, { timeout: 15000 });
  await page.waitForTimeout(900);

  const at = () => page.evaluate(() => { const v = window.__inkleaf.viewer, s = v.viewState(); return { page: s.page + 1, off: Math.round(s.offset), scale: Math.round(s.scale * 100) / 100 }; });
  const rest = () => page.waitForTimeout(800);
  const mouseNav = async (button) => {
    const r = await page.evaluate(() => { const b = window.__inkleaf.viewer.root.getBoundingClientRect(); return { x: b.left + 300, y: b.top + 300 }; });
    for (const type of ['mousePressed', 'mouseReleased']) await cdp.send('Input.dispatchMouseEvent', { type, x: r.x, y: r.y, button, buttons: type === 'mousePressed' ? (button === 'back' ? 8 : 16) : 0, clickCount: 1 });
    await page.waitForTimeout(300);
  };
  const start = await at();

  // 1. A thumbnail: back with Backspace, forward with Shift+Backspace.
  await page.click('#btn-pages');
  await page.waitForSelector('.pp-item[data-i="1"]');
  await page.evaluate(() => window.__inkleaf.pagesPanel.cb.onGo(19));
  await rest();
  const p20 = await at();
  const btn0 = await page.evaluate(() => !document.querySelector('#btn-back').disabled);
  await page.waitForSelector('.pp-item[data-i="21"] .pp-thumb');
  await page.click('.pp-item[data-i="21"] .pp-thumb'); // the panel has the keyboard now (it used to delete pages on Backspace)
  await rest();
  const p2 = await at();
  const pagesBefore = await page.evaluate(() => window.__inkleaf.viewer.pageCount);
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(300);
  const b1 = await at();
  console.log('thumbnails: page 20, then page 22:', p20.page, p2.page, '· Back button on', btn0, '· Backspace (in the Pages panel) → page', b1.page, '· no page deleted', (await page.evaluate(() => window.__inkleaf.viewer.pageCount)) === pagesBefore);
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(300);
  const b2 = await at();
  console.log('Backspace again → the start', b2.page === start.page && Math.abs(b2.off - start.off) < 8, JSON.stringify(start), JSON.stringify(b2));
  await page.keyboard.press('Shift+Backspace');
  await page.waitForTimeout(300);
  console.log('Shift+Backspace → page', (await at()).page, '· nothing before the start:', await page.evaluate(() => { window.__inkleaf.stepView(-1); window.__inkleaf.stepView(-1); return true; }) && (await at()).page);
  await page.click('#btn-pages');

  // 2. The mouse's back / forward buttons.
  await page.evaluate(() => { window.__inkleaf.markJump(); window.__inkleaf.viewer.goToPage(29); });
  await rest();
  await mouseNav('back');
  const mb = await at();
  await mouseNav('forward');
  const mf = await at();
  console.log('mouse back button → page', mb.page, '· forward button → page', mf.page);

  // 3. Small moves don't count; a big scroll does.
  const before = await at();
  await page.mouse.move(700, 400);
  await page.mouse.wheel(0, 120);
  await rest();
  await page.keyboard.press('Alt+ArrowLeft');
  await page.waitForTimeout(300);
  const small = await at();
  await page.keyboard.press('Alt+ArrowRight');
  await page.waitForTimeout(300);
  console.log('a small scroll then Alt+Left skips it: from page', before.page, 'back to page', small.page);
  for (let k = 0; k < 12; k++) { await page.mouse.wheel(0, 800); await page.waitForTimeout(30); }
  await rest();
  const far = await at();
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(300);
  console.log('a long scroll to page', far.page, '· Backspace → page', (await at()).page);

  // 4. Go to, Home/End, zoom, a search result.
  await page.keyboard.press('Control+g');
  await page.waitForSelector('#pagepill input, .pill-input, input', { timeout: 3000 }).catch(() => {});
  await page.keyboard.type('35');
  await page.keyboard.press('Enter');
  await rest();
  const g = await at();
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(300);
  const gb = await at();
  await page.keyboard.press('End');
  await rest();
  const e = await at();
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(300);
  console.log('Go to 35 → page', g.page, '· back → page', gb.page, '· End → page', e.page, '· back → page', (await at()).page);
  const z0 = await at();
  for (let k = 0; k < 4; k++) await page.click('#btn-zoomin');
  await rest();
  const z1 = await at();
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(300);
  const z2 = await at();
  console.log('zoom', z0.scale, '→', z1.scale, '· back → zoom', z2.scale, z2.scale === z0.scale);
  await page.keyboard.press('Control+f');
  await page.keyboard.type('lorem');
  await page.keyboard.press('Backspace'); // typing: deletes a letter
  const typed = await page.evaluate(() => document.activeElement.value);
  await page.keyboard.type('m');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__inkleaf.find?.hits?.length > 3, null, { timeout: 10000 });
  for (let k = 0; k < 3; k++) { await page.keyboard.press('Enter'); await page.waitForTimeout(150); }
  await rest();
  const fhit = await at();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(300);
  console.log('typing in the search box: Backspace deletes a letter', JSON.stringify(typed), '· search results → page', fhit.page, '· back → page', (await at()).page);

  // 5. A selected markup: Backspace goes back and keeps it; Delete deletes it.
  await page.keyboard.press('Home');
  await rest();
  await page.keyboard.press('p');
  const vr = await page.evaluate(() => { const r = window.__inkleaf.viewer.root.getBoundingClientRect(); return { x: r.left, y: r.top }; });
  await H.pen([[vr.x + 200, vr.y + 220], [vr.x + 280, vr.y + 250], [vr.x + 340, vr.y + 230]]);
  await page.waitForTimeout(300);
  await page.keyboard.press('v');
  await page.mouse.click(vr.x + 280, vr.y + 247);
  await page.waitForTimeout(200);
  const sel = await page.evaluate(() => !!window.__inkleaf.viewer.selectedShape);
  const n0 = await page.evaluate(() => (window.__inkleaf.viewer.doc.annots.get(0) || []).length);
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(300);
  const n1 = await page.evaluate(() => (window.__inkleaf.viewer.doc.annots.get(0) || []).length);
  await page.keyboard.press('Alt+ArrowRight');
  await page.waitForTimeout(200);
  await page.evaluate(() => window.__inkleaf.viewer.goToPage(0));
  await page.mouse.click(vr.x + 280, vr.y + 247);
  await page.waitForTimeout(200);
  await page.keyboard.press('Delete');
  await page.waitForTimeout(300);
  const n2 = await page.evaluate(() => (window.__inkleaf.viewer.doc.annots.get(0) || []).length);
  console.log('a selected stroke:', sel, '· Backspace keeps it', n1 === n0, '· Delete deletes it', n2 === n0 - 1);

  // 6. Each tab has its own views; the toolbar arrow.
  await page.click('text=Pump manual');
  await page.waitForFunction(() => window.__inkleaf.state.path.endsWith('Pump manual.pdf') && window.__inkleaf.viewer.doc?.states.get(0)?.base, null, { timeout: 15000 });
  await rest();
  const noBack = await page.evaluate(() => document.querySelector('#btn-back').disabled);
  await page.evaluate(() => { window.__inkleaf.markJump(); window.__inkleaf.viewer.goToPage(7); });
  await rest();
  await page.click('#btn-back');
  await page.waitForTimeout(300);
  const tb = await at();
  console.log('new tab: nothing to go back to', noBack, '· its own: page 8 → toolbar Back → page', tb.page);
  await page.screenshot({ path: W + '/backnav.png' });
  console.log(errs.length ? errs.join('\n') : 'no errors');
  await browser.close();
})().catch(e => { console.error('FAIL', e); process.exit(1); });
