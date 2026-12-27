// The page in a real browser: both screens filled in as a person would, with the mouse and with the keyboard only, and captures.
// Needs Chrome or Chromium: CHROME=/path/to/chrome npm run test:browser [-- http://address/{lang}]. Everything it opens, it closes.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { fill, load } from '../measure/run.js';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const given = process.argv[2], PORT = 31660, shots = process.env.SHOTS ?? here('../capturas');
const address = (l, q = '') => (given ? `${given.replace('{lang}', l)}${q && `?${q}`}` : `http://127.0.0.1:${PORT}/?lang=${l}${q && `&${q}`}`);
const server = given ? null : spawn('php', ['-S', `127.0.0.1:${PORT}`, '-t', here('../web/public')], { stdio: 'ignore' });
const profile = mkdtempSync(`${tmpdir()}/llenar-bien-`), wait = (ms) => new Promise((f) => setTimeout(f, ms));
mkdirSync(shots, { recursive: true });
await wait(given ? 0 : 700);
const browser = await puppeteer.launch({ headless: true, executablePath: process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', userDataDir: profile, args: ['--no-first-run', '--disable-extensions'] });
const problems = new Set();
let page;

async function open(l, { q = '', width = 1280, dark = false, still = true } = {}) {
  await page?.close();
  page = await browser.newPage();
  page.on('console', (m) => m.type() === 'error' && problems.add(m.text()));
  page.on('pageerror', (e) => problems.add(e.message));
  page.on('request', (r) => { if (!r.url().startsWith(new URL(address(l)).origin) && !r.url().startsWith('data:')) problems.add(`outside: ${r.url()}`); if (r.method() !== 'GET') problems.add(`sent: ${r.url()}`); });
  await page.setViewport({ width, height: width < 500 ? 844 : 900, deviceScaleFactor: width < 500 ? 1.5 : 1.25, isMobile: width < 500, hasTouch: width < 500 });
  await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }, { name: 'prefers-reduced-motion', value: still ? 'reduce' : 'no-preference' }]);
  const r = await page.goto(address(l, q), { waitUntil: 'networkidle0' });
  assert.equal(r.status(), 200);
}
async function shot(name) {
  await noLeaks(name);
  await wait(60);
  const wide = await page.evaluate(() => {
    const w = document.documentElement.clientWidth;
    const out = [...document.querySelectorAll('.lb *')].filter((e) => { const b = e.getBoundingClientRect(); return b.width > 1 && (b.right > w + 1 || b.left < -1) && !e.closest('[data-gone], .lb-oculto'); });
    return out.slice(0, 3).map((e) => `${e.tagName}.${e.className}: ${e.textContent.slice(0, 40)}`);
  });
  if (wide.length) problems.add(`${name}: out of the screen: ${wide.join(' | ')}`);
  // The first and the last ones whole; in between, only the part that changes.
  const part = /^[2-7]-/.test(name) ? await page.$('section:has(> [data-stage])') : null;
  // On a phone the sheet is fixed at the bottom: the visible screen is taken, as a person sees it.
  if (part && page.viewport().width < 500 && await page.$('.lb-hoja')) return void await page.screenshot({ path: `${shots}/${name}.png` });
  await (part ?? page).screenshot({ path: `${shots}/${name}.png`, ...(part ? {} : { fullPage: true }) });
}
const click = (s) => page.$eval(s, (e) => e.click()), text = (s) => page.$eval(s, (e) => e.textContent), count = (s) => page.$$eval(s, (e) => e.length);
const measure = async (k) => Number(await text(`[data-measure="${k}"]`));

async function usual(role, c, close = true) {
  await click(`[data-role="${role}"]`); await click('[data-start="usual"]');
  for (const id of await page.$$eval('.lb-form-usual [name]', (l) => l.map((e) => e.name.slice(3)))) {
    if (await page.$(`select[name="lb-${id}"]`)) { if (await page.$(`select[name="lb-${id}"] option[value="${c.truth[id]}"]`)) await page.select(`[name="lb-${id}"]`, c.truth[id]); } else await page.type(`[name="lb-${id}"]`, c.truth[id]);
  }
  if (close) await click('[data-close]');
}

/** Values that only a programming mistake puts in front of a person. */
const noLeaks = async (where) => assert.doesNotMatch(await page.$eval('.lb', (e) => e.innerText), /undefined|false|null|NaN|\[object|\{\w+\}/, where);
/** The new screen from start to end, whatever the steps are. */
async function assisted(role, c) {
  await click(`[data-role="${role}"]`); await click('[data-start="new"]');
  for (let i = 0; i < 40 && !await page.$('form[data-complete]'); i++) {
    if (await page.$(`[data-value="${c.truth.birth}"]`)) { await click(`[data-value="${c.truth.birth}"]`); continue; }
    const next = await page.evaluate(() => {
      for (const step of document.querySelectorAll('[data-step]')) {
        if (document.querySelector(`[data-todo="${step.dataset.step}"]`).hasAttribute('data-gone')) continue;
        const input = [...step.querySelectorAll('input, textarea')].find((e) => !e.value);
        if (input) return input.id;
        const group = [...step.querySelectorAll('[data-choice]')].find((e) => ![...step.querySelectorAll(`[data-choice="${e.dataset.choice}"]`)].some((x) => x.getAttribute('aria-pressed') === 'true' || x.getAttribute('aria-checked') === 'true'));
        const b = group ?? step.querySelector('button.boton'); if (b) { b.click(); return null; }
      }
    });
    if (next) { await page.type(`#${next}`, c.truth[next.slice(3)]); await page.keyboard.press('Enter'); }
  }
  assert.ok(await page.$('form[data-complete]'), `${role}: the new screen did not reach the end`);
  await noLeaks(`${role}, before closing`); await click('[data-close]');
}

try {
  // Each screen as the first try, when there is nothing to compare with yet, and then the other one.
  for (const l of ['ja', 'en', 'es']) for (const role of ['tech', 'doctor']) {
    const c = load(role, 0, l);
    await open(l); await noLeaks(`${l} ${role}, start`); await usual(role, c); await noLeaks(`${l} ${role}, usual first`);
    await open(l); await assisted(role, c); await noLeaks(`${l} ${role}, new first`);
  }

  // The same work as the script, and the same count: characters, choices, blanks and what does not match.
  for (const l of ['es', 'ja']) for (const role of ['tech', 'doctor']) {
    await open(l);
    const c = load(role, 0, l), robot = fill(role, 'usual', c);
    await usual(role, c);
    assert.equal(await measure('usual-keys'), robot.work.characters, `${l} ${role}`);
    assert.equal(await measure('usual-taps'), robot.work.choices + 1);
    assert.equal(await measure('usual-blank'), 1);
    assert.equal(await measure('usual-wrong'), 0);
  }

  // The new screen, keyboard only and without ever choosing where to go: after each step the focus is already on the next one.
  await open('es', { still: false });
  await page.focus('[data-start="new"]'); await page.keyboard.press('Enter');
  const at = () => page.evaluate(() => document.activeElement.closest('[data-step]')?.dataset.step ?? (document.activeElement.matches('[data-close]') ? 'close' : document.activeElement.tagName));
  assert.match(await text('.lb-cuenta'), /10 datos: 0 listos, 8 por confirmar, 2 por llenar/);
  await page.keyboard.press('Tab'); if (await page.evaluate(() => document.activeElement.tagName === 'BUTTON' && !document.activeElement.closest('[data-step]'))) await page.keyboard.press('Tab');
  if (await page.evaluate(() => document.activeElement.tagName === 'SUMMARY')) await page.keyboard.press('Tab');
  assert.equal(await at(), 'study');
  assert.equal(await page.$eval('[data-step="contrast"]', (e) => e.dataset.state), 'cerrado', 'nothing about the patient before knowing who it is');
  await page.keyboard.press('Tab'); await page.keyboard.press('Enter'); // Correct: the requesting doctor is an old one
  await page.focus('#lb-doctor'); await page.keyboard.down('Meta'); await page.keyboard.press('a'); await page.keyboard.up('Meta'); await page.$eval('#lb-doctor', (e) => e.select()); await page.keyboard.type('Megumi Kariya'); await page.keyboard.press('Enter');
  assert.equal(await at(), 'machine'); await page.keyboard.press('Enter');
  assert.equal(await at(), 'identity');
  await page.keyboard.press('Enter'); // the first date is not the one on the wristband
  assert.match(await text('[data-step="identity"] .lb-duda'), /otra persona/);
  await click('[data-step="identity"] [data-value="1961-04-14"]');
  assert.equal(await at(), 'reaction');
  await page.keyboard.press('Tab'); await page.keyboard.press('Tab'); await page.keyboard.press('Enter');
  assert.equal(await at(), 'contrast'); assert.match(await text('.lb-siguiente'), /Solo falta: contraste/);
  await page.keyboard.type('920'); await wait(700);
  assert.match(await text('[data-doubt="contrast"]'), /920 mL/, 'said at once, before leaving the field');
  await page.keyboard.press('Backspace'); await page.keyboard.press('Enter');
  assert.equal(await at(), 'close'); assert.match(await text('.lb-siguiente'), /No falta nada/);
  await page.keyboard.press('Enter');
  assert.equal(await measure('new-wrong'), 0); assert.equal(await measure('new-blank'), 0); assert.equal(await count('.lb-gana li'), 4);

  // Confirming without reading leaves the old value, and the end says so.
  await open('es');
  await click('[data-role="doctor"]'); await click('[data-start="new"]');
  await click('[data-close]'); assert.match(await text('.lb-siguiente'), /Todavía falta/);
  for (const b of ['today', 'record']) await click(`[data-step="${b}"] .boton`);
  await click('[data-value="worse"]'); await click('[data-choice="lungs"][data-value="normal"]'); await click('[data-choice="abdomen"][data-value="unexplored"]'); await click('[data-value="3m"]');
  assert.match(await text('[data-doubt="next"]'), /Sigue peor/); await click('[data-doubt="next"] button');
  await click('[data-value="1956-11-28"]'); assert.match(await text('.lb-siguiente'), /Solo falta: plan/);
  await page.type('#lb-plan', 'Seguir igual'); await page.keyboard.press('Enter'); await click('[data-close]');
  assert.match(await text('.lb-fallos'), /Alergias: quedó «Ninguna» y la hoja dice «Penicilina»/); assert.equal(await count('.lb-gana li'), 2);

  // As it is seen in a telephone, without stretching the page: the sheet at hand, the step in view.
  await open('ja', { width: 390 });
  await click('[data-start="new"]'); await wait(200); await page.screenshot({ path: `${shots}/vista-telefono-1.png` });
  await click('[data-step="study"] .boton'); await click('[data-step="machine"] .boton'); await wait(300); await page.screenshot({ path: `${shots}/vista-telefono-2.png` });
  const seen = await page.evaluate(() => { const s = document.activeElement.closest('[data-step]').getBoundingClientRect(), sheet = document.querySelector('.lb-hoja').getBoundingClientRect(), board = document.querySelector('.lb-tablero').getBoundingClientRect(); return [s.top >= board.bottom - 1, s.bottom <= sheet.top + 1]; });
  assert.deepEqual(seen, [true, true], 'the step is covered');
  // Nor does the notice of the site (inside the medical record) cover the count of what is missing, in any width or language.
  for (const l of ['ja', 'en', 'es']) for (const width of [390, 1280]) {
    await open(l, { width }); await click('[data-start="new"]'); await click('[data-step="study"] .boton'); await click('[data-step="machine"] .boton'); await wait(200);
    const gap = await page.evaluate(() => { const f = document.getElementById('franja-demo'), b = document.querySelector('.lb-tablero').getBoundingClientRect(), s = document.activeElement.closest('[data-step]').getBoundingClientRect(); return [b.top - (f?.getBoundingClientRect().bottom ?? 0), s.top - b.bottom]; });
    assert.ok(gap[0] >= -1 && gap[1] >= -1, `${l} ${width}: covered ${gap}`);
    await click('[data-step="identity"] [data-value]:not([data-value="1961-04-14"])'); await wait(200);
    const hint = await page.evaluate((width) => { const e = document.querySelector('[data-step="identity"] [role="alert"]'); return e && Math.min(e.getBoundingClientRect().top - document.querySelector('.lb-tablero').getBoundingClientRect().bottom, width < 500 ? document.querySelector('.lb-hoja').getBoundingClientRect().top - e.getBoundingClientRect().bottom : 0); }, width);
    assert.ok(hint !== null && hint >= -1, `${l} ${width}: the explanation is covered ${hint}`);
  }

  // With the Tab key, on a telephone, the sheet never covers the control that has the focus.
  for (const screen of ['usual', 'new']) {
    await open('en', { width: 390 }); await click(`[data-start="${screen}"]`); await wait(150);
    let stops = 0;
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press('Tab'); await wait(40);
      const r = await page.evaluate(() => { const e = document.activeElement; if (!e.closest('.lb-form') || e.closest('.lb-hoja')) return null; return [e.getBoundingClientRect().bottom, document.querySelector('.lb-hoja').getBoundingClientRect().top, e.name || e.textContent]; });
      if (r) { stops++; assert.ok(r[0] <= r[1] + 1, `${screen}: the sheet covers ${r[2]}`); }
    }
    assert.ok(stops > 5, `${screen}: ${stops} stops`);
  }

  // Without an order: it starts at zero, and says so.
  await open('ja');
  await click('[data-no-order]'); await click('[data-start="new"]');
  assert.match(await text('.lb-cuenta'), /完了0、確認待ち0、未入力10/); await shot('sin-orden-ja');
  assert.deepEqual(await page.evaluate(() => [localStorage.length, sessionStorage.length, document.cookie.includes('lb')]), [0, 0, false]);

  // «Everybody wins»: changing a number or taking a rule away replaces that part only, and the focus stays.
  await open('es', { q: 'vista=ganan' });
  await page.evaluate(() => { window.sameLoad = true; });
  await click('[data-keep="own_errors"]'); await page.waitForSelector('.fuera [data-keep="own_errors"]');
  assert.equal(await page.evaluate(() => window.sameLoad && document.activeElement.dataset.keep), 'own_errors');
  assert.match(await text('[data-prueba="regla"] [data-prueba="reports"]'), /16 puntos/);
  await page.$eval('[name="llenados"]', (e) => { e.value = 400; e.dispatchEvent(new Event('change', { bubbles: true })); });
  await page.waitForFunction(() => /400 registros/.test(document.querySelector('[data-prueba="hurry"]').textContent));
  assert.match(await text('[data-prueba="regla"] [data-prueba="hurry"]'), /8 puntos/); assert.match(page.url(), /quitar=own_errors/);

  // Captures
  for (const [l, width, dark] of [['ja', 1280, false], ['ja', 390, false], ['ja', 1280, true], ['es', 1280, false], ['es', 390, true], ['en', 1280, false], ['en', 390, false]]) {
    const n = (w) => `${w}-${l}-${width > 500 ? 'escritorio' : 'telefono'}${dark ? '-oscuro' : ''}`;
    await open(l, { width, dark }); await shot(n('1-inicio'));
    await usual('tech', load('tech', 0, l), false); await shot(n('2-siempre')); await click('[data-close]');
    await click('[data-again]'); await shot(n('3-nueva'));
    await click('[data-step="study"] .boton'); await click('[data-step="machine"] .boton'); await click('[data-step="identity"] [data-value]:not([data-value="1978-09-03"])'); await shot(n('4-pausa'));
    await click('[data-value="1978-09-03"]'); await click('[data-choice="reaction"][data-value="unknown"]'); await page.type('#lb-contrast', '780'); await wait(700); await shot(n('5-aviso'));
    await page.keyboard.press('Backspace'); await page.keyboard.press('Enter'); await click('[data-close]'); await shot(n('6-resultado'));
    await click('.lb-linea .lb-claro'); await click('[data-role="doctor"]'); await click('[data-start="new"]'); await shot(n('7-medico'));
    await open(l, { width, dark, q: 'vista=ganan' }); await shot(n('8-ganan'));
    await open(l, { width, dark, q: 'vista=ganan&quitar=team' }); await shot(n('9-sin-equipo'));
  }
  assert.deepEqual([...problems], []);
  console.log('browser: ok');
} finally {
  await browser.close(); server?.kill(); rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
}
