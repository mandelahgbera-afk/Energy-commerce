// End-to-end: a local Supabase, the real app, and Chrome, driven like a person at the counter.
// After each step the books are checked directly, so a screen that shows one thing and records
// another fails here. Run from the project folder:  npm run e2e
// Needs Docker running and Chrome installed. Leaves nothing behind but screenshots in e2e/shots/.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { chromium } from 'playwright-core';
import { start, stop, keys, dbUrl, ports } from './stack.mjs';
import { buildCall, unwrap } from '../sim/lib.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const shots = path.join(here, 'shots');
fs.mkdirSync(shots, { recursive: true });
const appPort = 3100;
const app = `http://localhost:${appPort}`;
const results = [];
const problems = [];
const previews = [];
const N = (x) => Number(x);

let gw;
let next;
let browser;
let sql;
const nextLog = [];

async function cleanup() {
  try { await browser?.close(); } catch {}
  if (next && !next.killed) {
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(next.pid), '/t', '/f'], { stdio: 'ignore', windowsHide: true });
    else next.kill('SIGTERM');
  }
  try { await sql?.end({ timeout: 2 }); } catch {}
  try { gw?.close(); } catch {}
  await stop();
}

async function step(name, fn) {
  const t0 = Date.now();
  try {
    const detail = await fn();
    results.push({ name, ok: true, ms: Date.now() - t0, detail });
  } catch (e) {
    results.push({ name, ok: false, why: String(e.message).split('\n')[0] });
    for (const [i, pg] of openPages.entries()) await pg.screenshot({ path: path.join(shots, `fail-${results.length}-${i}.png`), fullPage: true }).catch(() => {});
  }
}
const openPages = [];
const expect = (cond, msg) => { if (!cond) throw new Error(msg); };
const eq = (a, b, msg) => { if (a !== b) throw new Error(`${msg} expected ${b}, got ${a}`); };
const until = async (fn, msg, ms = 20000) => { for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 300))) if (await fn()) return; throw new Error(msg); };

try {
  gw = await start();
  const k = keys();
  sql = postgres({ ...dbUrl, max: 2, onnotice: () => {} });
  const as = (userId) => (fn, args = {}) => sql.begin(async (t) => {
    await t.unsafe(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: userId, role: 'authenticated' })]);
    await t.unsafe('set local role authenticated');
    const c = buildCall(fn, args);
    return unwrap([...(await t.unsafe(c.text, c.params))]);
  });
  const val = async (t, p = []) => { const r = (await sql.unsafe(t, p))[0]; return r ? Object.values(r)[0] : null; };

  // Test logins, made fresh for this run and never written down.
  const people = {};
  for (const who of ['owner', 'counter', 'accountant', 'storekeeper', 'driver']) {
    const password = `e2e-${crypto.randomBytes(9).toString('base64url')}`;
    const email = `${who}@e2e.local`;
    const r = await fetch(`http://127.0.0.1:${ports.gateway}/auth/v1/admin/users`, {
      method: 'POST', headers: { apikey: k.service, authorization: `Bearer ${k.service}`, 'content-type': 'application/json' },
      body: JSON.stringify({ email, password, email_confirm: true }),
    });
    expect(r.ok, `could not create the ${who} login: ${r.status}`);
    people[who] = { email, password, id: (await r.json()).id };
  }
  await sql`insert into staff (id, name, role) values (${people.owner.id}, 'Owner', 'owner')`;
  const owner = as(people.owner.id);
  const counter = as(people.counter.id);
  await owner('save_staff', { p_user: people.counter.id, p_name: 'Ada', p_role: 'counter', p_discount_limit: 5 });
  await owner('save_staff', { p_user: people.accountant.id, p_name: 'Fatima', p_role: 'accountant' });
  await owner('save_staff', { p_user: people.storekeeper.id, p_name: 'Bola', p_role: 'storekeeper' });
  await owner('save_staff', { p_user: people.driver.id, p_name: 'Emeka', p_role: 'driver' });
  const shop = await owner('save_location', { p_name: 'Ikeja shop' });
  const sup = await owner('save_supplier', { p_name: 'Lagos Batteries' });
  let n = 0;
  const key = (p) => `${p}-${++n}`;
  const product = async ({ sku, name, price, trade, cost, qty, tracking = 'count', unit = 'each', part, size, serials, family = 'general', warranty = 0 }) => {
    const id = await owner('save_product', { p_sku: sku, p_name: name, p_price: price, p_trade: trade, p_tracking: tracking, p_unit: unit, p_low_stock_at: 3, p_family: family, p_warranty_months: warranty });
    await owner('set_last_cost', { p_product: id, p_cost: cost });
    if (part) await owner('save_part_details', { p_product: id, p_part_number: part, ...(size ? { p_bore: size[0], p_outside: size[1], p_width: size[2] } : {}) });
    await owner('receive_goods', { p_key: key('rcv'), p_supplier: sup, p_location: shop, p_lines: [{ product_id: id, qty, ...(serials ? { serials } : {}) }] });
    return id;
  };
  const bearing = await product({ sku: 'B-6205-2RS', name: '6205-2RS bearing', price: 480000, trade: 420000, cost: 300000, qty: 48, part: '6205 2RS', size: [25, 52, 15], family: 'bearings' });
  const panel = await product({ sku: 'P-550', name: '550 W solar panel', price: 18500000, trade: 17000000, cost: 14000000, qty: 6, family: 'solar panels', warranty: 120 });
  // For the public sizer: its note and the matched set count the same 200 Ah batteries.
  await product({ sku: 'TB-200', name: '200Ah tubular battery', price: 42000000, trade: 39200000, cost: 31500000, qty: 4, family: 'batteries', warranty: 12 });
  const tradePhone = '08031234567';
  const musa = await counter('save_customer', { p_phone: tradePhone, p_name: 'Musa Installer', p_reminders_ok: true });
  await owner('set_customer_terms', { p_customer: musa, p_kind: 'installer', p_credit_limit: 50000000 });
  // A transfer waiting for the owner to confirm.
  const waitingOrder = await counter('create_order', { p_key: key('ord'), p_location: shop, p_lines: [{ product_id: panel, qty: 1 }] });
  const waitingPay = await counter('take_payment', { p_key: key('pay'), p_order: waitingOrder, p_method: 'transfer', p_amount: 18500000, p_reference: 'GTB-2211' });
  await counter('open_till', { p_float: 0 });
  // A phone order for a battery, paid by a card tap still waiting for the bank: ready to pack.
  // Two units on the shelf, one made months earlier, so packing must offer the older one first.
  const battery = await product({ sku: 'CB-24F', name: 'Car battery, size 24F', price: 7800000, trade: 7100000, cost: 5600000, qty: 1, tracking: 'serial', serials: ['CB-NEW-1'], family: 'batteries', warranty: 12 });
  await owner('receive_goods', { p_key: key('rcv'), p_supplier: sup, p_location: shop, p_lines: [{ product_id: battery, qty: 1, serials: ['CB-OLD-1'], made_on: '2026-05-01' }] });
  const phoneOrder = await counter('create_order', { p_key: key('ord'), p_location: shop, p_lines: [{ product_id: battery, qty: 1 }], p_phone: '08039990001', p_channel: 'phone' });
  await counter('take_payment', { p_key: key('pay'), p_order: phoneOrder, p_method: 'pos', p_amount: 7800000 });
  // For the books: rent paid from the bank, a deposit transfer to match, and a "transfer" with no money behind it.
  const accountant = as(people.accountant.id);
  await accountant('record_expense', { p_key: key('exp'), p_account: 'rent', p_amount: 15000000, p_paid_from: 'bank', p_what: 'Shop rent' });
  const depositOrder = await counter('create_order', { p_key: key('ord'), p_location: shop, p_lines: [{ product_id: panel, qty: 1 }] });
  const depositPay = await counter('take_payment', { p_key: key('pay'), p_order: depositOrder, p_method: 'transfer', p_amount: 5000000, p_reference: 'ZEN-77' });
  const fakeOrder = await counter('create_order', { p_key: key('ord'), p_location: shop, p_lines: [{ product_id: panel, qty: 1 }] });
  const fakePay = await counter('take_payment', { p_key: key('pay'), p_order: fakeOrder, p_method: 'transfer', p_amount: 1234500, p_reference: 'FAKE-9' });
  await sql`update payments set created_at = now() - interval '5 hours' where id = ${fakePay}`;

  // The app, pointed at this stack. Settings passed here win over .env.local, which is left alone.
  next = spawn(process.execPath, [path.join(root, 'node_modules', 'next', 'dist', 'bin', 'next'), 'dev', '-p', String(appPort)], {
    cwd: root, windowsHide: true,
    env: { ...process.env, POWER_E2E_DIST: '.next-e2e', NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${ports.gateway}`, NEXT_PUBLIC_SUPABASE_ANON_KEY: k.anon, NEXT_TELEMETRY_DISABLED: '1' },
  });
  next.stdout.on('data', (d) => nextLog.push(String(d)));
  next.stderr.on('data', (d) => nextLog.push(String(d)));
  for (let i = 0; ; i++) {
    try { if ((await fetch(`${app}/login`)).ok) break; } catch {}
    if (i > 120) throw new Error(`the app did not start:\n${nextLog.slice(-8).join('')}`);
    await new Promise((r) => setTimeout(r, 1000));
  }

  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const open = async (who, viewport) => {
    const context = await browser.newContext({ viewport });
    const page = await context.newPage();
    openPages.unshift(page);
    page.on('pageerror', (e) => problems.push(`${who}: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) problems.push(`${who} console: ${m.text().slice(0, 200)}`); });
    page.on('response', async (r) => {
      if (!r.url().includes('/rpc/preview_sale')) return;
      try { previews.push({ who, sent: r.request().postData(), got: (await r.text()).slice(0, 300) }); } catch {}
    });
    // A missing file is named, not just counted.
    page.on('response', (r) => { if (r.status() >= 400) problems.push(`${who}: ${r.status()} ${r.request().method()} ${r.url().replace(/^https?:\/\/[^/]+/, '')}`); });
    return { context, page };
  };
  // A visitor from the street: no login at all.
  const guest = (viewport = { width: 1280, height: 900 }) => open('visitor', viewport);
  const session = async (who, viewport = { width: 1280, height: 900 }) => {
    const { context, page } = await open(who, viewport);
    await page.goto(`${app}/login`);
    await page.fill('input[type=email]', people[who].email);
    await page.fill('input[type=password]', people[who].password);
    await page.click('button[type=submit]');
    await page.waitForURL(`${app}/`, { timeout: 30000 });
    return { context, page };
  };
  const noSideScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  // Pictures of each step of the key actions, for the product video. The viewport only, page at the top.
  fs.mkdirSync(path.join(shots, 'states'), { recursive: true });
  const shot = async (pg, name) => { await pg.waitForTimeout(450); await pg.screenshot({ path: path.join(shots, 'states', `${name}.png`) }); };

  const desk = await session('counter');
  const p = desk.page;

  await step('a trade customer is recognised and priced at trade, from any phone format', async () => {
    await p.goto(`${app}/counter`);
    await p.locator('#scan').waitFor();
    await shot(p, 'counter-1-empty');
    await p.fill('#scan', '6205 2rs');
    // Like a barcode scanner: the code and Enter at once, before any results are back.
    await p.press('#scan', 'Enter');
    await p.getByText('6205-2RS bearing').first().waitFor({ timeout: 20000 });
    await p.fill('#ph', tradePhone);
    await p.getByText('Trade prices applied.').waitFor({ timeout: 20000 });
    await p.getByText('₦4,200.00 each, trade price').waitFor();
    await shot(p, 'counter-2-trade');
    return 'Musa Installer, ₦4,200.00 a bearing';
  });

  await step('a cash sale records exactly what the screen showed', async () => {
    await p.getByRole('button', { name: 'Cash', exact: true }).click();
    await p.getByRole('button', { name: 'Exact', exact: true }).click();
    await p.getByRole('button', { name: 'Complete sale' }).click();
    await p.getByText('Sale complete').waitFor({ timeout: 20000 });
    await p.screenshot({ path: path.join(shots, 'counter-done-desktop.png') });
    const o = (await sql`select o.total_kobo, o.goods_status, o.customer_id, o.money_status from orders o join order_lines l on l.order_id = o.id
      where l.product_id = ${bearing} order by o.created_at desc limit 1`)[0];
    eq(N(o.total_kobo), 420000, 'order total:');
    eq(o.customer_id, musa, 'customer on the order:');
    eq(o.money_status, 'paid', 'money:');
    eq(o.goods_status, 'delivered', 'goods:');
    eq(N(await val(`select qty from stock_balances where product_id = $1`, [bearing])), 47, 'bearings left:');
    expect(await p.getByText('₦4,200.00').first().isVisible(), 'the receipt should show ₦4,200.00');
    const books = await val('select i_books_check()');
    expect(books.ok, `books: ${books.problems?.join('; ')}`);
    return 'order ₦4,200.00 paid and delivered, 47 left, books agree';
  });

  await step('phone first, then two scans: still trade price, and the books agree', async () => {
    await p.getByRole('button', { name: 'New sale' }).click();
    await p.fill('#ph', tradePhone);
    await p.fill('#scan', '6205 2rs');
    await p.press('#scan', 'Enter');
    await p.getByText('6205-2RS bearing').first().waitFor({ timeout: 20000 });
    await p.fill('#scan', '62052RS');
    await p.press('#scan', 'Enter');
    await p.getByText('₦8,400.00').first().waitFor({ timeout: 20000 });
    await p.getByText('Trade prices applied.').waitFor();
    await p.getByRole('button', { name: 'Cash', exact: true }).click();
    await p.getByRole('button', { name: 'Exact', exact: true }).click();
    await p.getByRole('button', { name: 'Complete sale' }).click();
    await p.getByText('Sale complete').waitFor({ timeout: 20000 });
    const o = (await sql`select o.total_kobo, o.customer_id from orders o join order_lines l on l.order_id = o.id
      where l.product_id = ${bearing} order by o.created_at desc limit 1`)[0];
    eq(N(o.total_kobo), 840000, 'second order:');
    eq(o.customer_id, musa, 'customer:');
    eq(N(await val(`select qty from stock_balances where product_id = $1`, [bearing])), 45, 'bearings left:');
    return '2 bearings at ₦4,200.00, 45 left';
  });

  await step('the till count is recorded in kobo, from typed notes', async () => {
    await p.getByRole('button', { name: 'Close the till' }).click();
    await p.fill('input[aria-label="Number of ₦1000 notes"]', '12');
    await p.fill('input[aria-label="Number of ₦100 notes"]', '6');
    await p.getByText('₦12,600.00').first().waitFor();
    await p.getByRole('button', { name: 'This is my count' }).click();
    await p.getByText('The count is saved.').waitFor({ timeout: 20000 });
    const t = (await sql`select counted_kobo, difference_kobo from till_sessions where staff_id = ${people.counter.id} order by opened_at desc limit 1`)[0];
    eq(N(t.counted_kobo), 1260000, 'counted:');
    eq(N(t.difference_kobo), 0, 'difference:');
    expect(!(await p.getByText('expected', { exact: false }).count()), 'the expected figure must never show');
    return 'counted ₦12,600.00, no difference, nothing expected shown';
  });

  await step('the counter fits a phone with no sideways scroll', async () => {
    const phone = await session('counter', { width: 375, height: 812 });
    await phone.page.goto(`${app}/counter`);
    await phone.page.getByText('Scan or type a part').waitFor();
    await phone.page.screenshot({ path: path.join(shots, 'counter-phone.png'), fullPage: true });
    expect(await noSideScroll(phone.page), 'the counter scrolls sideways at 375px');
    await phone.context.close();
    return '375 px';
  });

  const store = await session('storekeeper');
  const s = store.page;

  await step('a delivery is received into the books, with no cost or shelf figure shown', async () => {
    const before = N(await val('select qty from stock_balances where product_id = $1', [bearing]));
    await s.goto(`${app}/stock`);
    await s.fill('#part', '6205 2rs');
    await s.press('#part', 'Enter');
    await s.getByRole('textbox', { name: 'Quantity received of 6205-2RS bearing' }).fill('10');
    await s.getByRole('button', { name: 'Finish, with 10 items' }).click();
    await s.getByText('Recorded.').waitFor({ timeout: 20000 });
    eq(N(await val('select qty from stock_balances where product_id = $1', [bearing])), before + 10, 'bearings on the shelf:');
    const books = await val('select i_books_check()');
    expect(books.ok, `books: ${books.problems?.join('; ')}`);
    return `${before} to ${before + 10} bearings, books agree`;
  });

  await step('packing offers the oldest battery first, then hands over a card-paid order', async () => {
    await s.getByRole('button', { name: 'Pack', exact: true }).click();
    await s.getByRole('button', { name: /Phone order/ }).click();
    await s.fill('#ps', 'CB-NEW-1');
    await s.press('#ps', 'Enter');
    await s.getByText('Take CB-OLD-1 first').waitFor({ timeout: 10000 });
    await s.fill('#ps', 'cb-old-1');
    await s.press('#ps', 'Enter');
    await s.getByText('Ready to hand over').waitFor({ timeout: 10000 });
    await s.getByRole('button', { name: 'Hand over' }).click();
    await s.getByText('packed and handed over').waitFor({ timeout: 20000 });
    eq((await sql`select goods_status from orders where id = ${phoneOrder}`)[0].goods_status, 'delivered', 'order:');
    eq((await sql`select status from serial_units where serial = 'CB-OLD-1'`)[0].status, 'sold', 'the older unit left:');
    eq((await sql`select status from serial_units where serial = 'CB-NEW-1'`)[0].status, 'in_stock', 'the newer unit stayed:');
    return 'CB-OLD-1 out, CB-NEW-1 still on the shelf';
  });

  await step('a shelf count is typed blind and waits for the owner', async () => {
    await s.getByRole('button', { name: 'Count', exact: true }).click();
    await s.getByText('Never counted').first().waitFor({ timeout: 20000 });
    for (const input of await s.getByRole('textbox', { name: /^Count of / }).all()) await input.fill('1');
    await s.getByRole('button', { name: 'Finish the count' }).click();
    await s.getByText('Sent to the owner.').waitFor({ timeout: 20000 });
    eq(N(await val(`select count(*) from stock_counts where status = 'submitted'`)), 1, 'counts waiting:');
    expect(!(await s.getByText(/expected/i).count()) || (await s.getByText('Nobody is shown what the books expect').count()) === 1, 'no expected figure on screen');
    await s.screenshot({ path: path.join(shots, 'stock-desktop.png'), fullPage: true });
    return 'submitted, stock unchanged until approved';
  });

  await step('the stock room fits a phone with no sideways scroll', async () => {
    const phone = await session('storekeeper', { width: 375, height: 812 });
    await phone.page.goto(`${app}/stock`);
    await phone.page.getByText('Receive a delivery').waitFor({ timeout: 20000 });
    await phone.page.screenshot({ path: path.join(shots, 'stock-phone.png'), fullPage: true });
    expect(await noSideScroll(phone.page), 'the stock room scrolls sideways at 375px');
    await phone.context.close();
    return '375 px';
  });

  const boss = await session('owner');
  const o = boss.page;

  await step("the owner's day shows the transfer waiting and the cash that came in", async () => {
    await o.goto(`${app}/owner`);
    await o.getByText(/thing(s)? need(s)? you/).waitFor({ timeout: 30000 });
    await o.getByText('₦185,000.00 from a walk-in customer').waitFor();
    const today = (await sql`select coalesce(sum(amount_kobo), 0)::bigint s from payments where method = 'cash' and status = 'confirmed'`)[0].s;
    eq(N(today), 1260000, 'cash in the books:');
    await o.getByText('₦12,600.00').first().waitFor();
    await o.screenshot({ path: path.join(shots, 'owner-desktop.png'), fullPage: true });
    return 'transfer waiting, ₦12,600.00 cash today';
  });

  await step('the owner confirms the transfer, and only then is it money', async () => {
    eq((await sql`select status from payments where id = ${waitingPay}`)[0].status, 'pending', 'before:');
    await o.evaluate(() => window.scrollTo(0, 0));
    await shot(o, 'owner-1-waiting');
    await o.locator('article', { hasText: '₦185,000.00' }).getByRole('button', { name: 'It is in the bank' }).click();
    await o.getByText(/Confirmed\./).waitFor({ timeout: 20000 });
    await shot(o, 'owner-2-confirmed');
    eq((await sql`select status from payments where id = ${waitingPay}`)[0].status, 'confirmed', 'after:');
    const books = await val('select i_books_check()');
    expect(books.ok, `books: ${books.problems?.join('; ')}`);
    return 'pending to confirmed, books agree';
  });

  await step("the owner's day fits a phone with no sideways scroll", async () => {
    const phone = await session('owner', { width: 375, height: 812 });
    await phone.page.goto(`${app}/owner`);
    await phone.page.getByText('Money in today').waitFor({ timeout: 30000 });
    await phone.page.screenshot({ path: path.join(shots, 'owner-phone.png'), fullPage: true });
    expect(await noSideScroll(phone.page), 'the owner screen scrolls sideways at 375px');
    await phone.context.close();
    return '375 px';
  });

  const acc = await session('accountant');
  const a = acc.page;
  const balanceLine = async () => {
    const t = await a.getByText(/Own -?₦[\d,.]+ = owe/).innerText();
    const m = t.match(/Own (-?₦[\d,.]+) = owe (-?₦[\d,.]+) \+ owner (-?₦[\d,.]+)/);
    const n = (x) => Math.round(Number(x.replace(/[₦,]/g, '')) * 100);
    return { text: t, ok: t.startsWith('The books balance.') && m && n(m[1]) === n(m[2]) + n(m[3]) };
  };

  await step('the books balance on screen: own equals owe plus owner', async () => {
    await a.goto(`${app}/books`);
    await a.getByText(/The books balance./).waitFor({ timeout: 30000 });
    const b = await balanceLine();
    expect(b.ok, b.text);
    await a.getByText(/(Profit|Loss) after all costs/).waitFor();
    await a.waitForTimeout(1000); // let the chart finish growing before the picture
    await a.screenshot({ path: path.join(shots, 'books-month.png'), fullPage: true });
    return b.text.replace('The books balance. ', '');
  });

  await step('a mistake is reversed with a reason, never edited, and the books still balance', async () => {
    await a.getByRole('button', { name: 'Entries', exact: true }).click();
    expect(!(await a.getByText(/debit/i).count()), 'no accounting words until asked');
    await a.getByRole('switch', { name: 'Accountant view' }).click();
    await a.getByText('Debit').first().waitFor();
    await a.fill('#f', 'rent');
    await a.getByRole('button', { name: 'Reverse' }).first().waitFor({ timeout: 10000 });
    expect(!(await a.getByRole('button', { name: /delete|edit/i }).count()), 'there is no delete or edit');
    await a.getByRole('button', { name: 'Reverse' }).first().click();
    await a.getByText('Why are you reversing this?').waitFor();
    await a.getByRole('button', { name: 'Wrong amount' }).click();
    await a.getByText('Reversal of: Shop rent').waitFor({ timeout: 20000 });
    eq(N(await val(`select count(*) from ledger_txns where reversal_of is not null and reason = 'Wrong amount'`)), 1, 'reversals:');
    await a.getByText(/The books balance./).waitFor();
    expect((await balanceLine()).ok, 'books balance after the reversal');
    return 'reversed with "Wrong amount", books balance';
  });

  await step('a transfer is matched to its statement line, and a fake alert is caught', async () => {
    await a.getByRole('button', { name: 'Bank', exact: true }).click();
    await a.getByText('This may be a fake alert').waitFor({ timeout: 20000 });
    await a.getByRole('textbox', { name: 'Amount on the statement' }).fill('50,000');
    await a.getByRole('textbox', { name: 'Reference on the statement' }).fill('ZEN-77');
    await a.getByRole('button', { name: 'Add line' }).click();
    expect(!(await a.locator('article', { hasText: 'This may be a fake alert' }).getByRole('button', { name: /^Match to/ }).count()), 'a fake alert must never get a plain match');
    await a.locator('article', { hasText: 'ZEN-77' }).getByRole('button', { name: /Match to ₦50,000.00/ }).click();
    await a.getByText(/Matched. ₦50,000.00/).waitFor({ timeout: 20000 });
    const p = (await sql`select status, bank_line_id from payments where id = ${depositPay}`)[0];
    eq(p.status, 'confirmed', 'deposit:');
    expect(p.bank_line_id, 'matched to a statement line');
    await a.locator('article', { hasText: 'This may be a fake alert' }).getByRole('button', { name: 'Not in the bank' }).click();
    await a.getByText('Marked as not received.').first().waitFor({ timeout: 20000 });
    eq((await sql`select status from payments where id = ${fakePay}`)[0].status, 'rejected', 'fake alert:');
    const books = await val('select i_books_check()');
    expect(books.ok, `books: ${books.problems?.join('; ')}`);
    return 'deposit matched, fake alert refused, books agree';
  });

  await step('a month cannot be closed before it is over, and the checks say why', async () => {
    await o.goto(`${app}/books`);
    await o.getByRole('button', { name: 'Close', exact: true }).click();
    await o.getByText('The bank matches the statement').waitFor({ timeout: 20000 });
    expect(await o.getByRole('button', { name: 'This month is not over yet' }).isDisabled(), 'close must be refused');
    await o.screenshot({ path: path.join(shots, 'books-close.png'), fullPage: true });
    return 'refused, checks listed';
  });

  await step('the books fit a phone with no sideways scroll', async () => {
    const phone = await session('accountant', { width: 375, height: 812 });
    await phone.page.goto(`${app}/books`);
    await phone.page.getByText(/The books balance./).waitFor({ timeout: 30000 });
    await phone.page.screenshot({ path: path.join(shots, 'books-phone.png'), fullPage: true });
    expect(await noSideScroll(phone.page), 'the books scroll sideways at 375px');
    await phone.context.close();
    return '375 px';
  });

  await step('the owner pastes a price list from Excel: a problem line stops it, then the fixed list saves', async () => {
    const head = ['SKU', 'Name', 'Kind', 'Selling price', 'Wholesale', 'Part no', 'Bore mm', 'Outside mm', 'Width mm', 'Serial numbers', 'Barcode'].join('\t');
    const good = ['B-6206-2RS', '6206-2RS bearing', 'Bearings', '5,200', '4,700', '6206 2RS', '30', '62', '16', 'no', '6151000000048'].join('\t');
    const old = ['P-550', '550 W solar panel', 'Solar panels', '₦190,000', '', '', '', '', '', '', ''].join('\t');
    const bad = ['P-600', '600 W solar panel', 'Solar panels', 'ask', '', '', '', '', '', '', ''].join('\t');
    await o.goto(`${app}/import`);
    await o.fill('#sheet', [head, good, old, bad].join('\n'));
    await shot(o, 'import-1-pasted');
    await o.getByRole('button', { name: 'Check the list' }).click();
    await o.getByText('The price is not a usable amount.').waitFor({ timeout: 20000 });
    await shot(o, 'import-2-problem');
    expect(await o.getByRole('button', { name: /^Save/ }).isDisabled(), 'saving is blocked while a line has a problem');
    await o.fill('#sheet', [head, good, old, bad.replace('\task\t', '\t210,000\t')].join('\n'));
    await o.getByRole('button', { name: 'Check the list' }).click();
    await o.getByText('+ 1 barcode').waitFor({ timeout: 20000 });
    await o.getByRole('button', { name: 'Save 3 products' }).click();
    await o.getByText('Saved: 2 new, 1 changed. They are on the shop now.').waitFor({ timeout: 30000 });
    await shot(o, 'import-3-saved');
    const [b] = await sql`select p.price_kobo, t.trade_price_kobo, s.bore_mm from products p join product_trade_prices t on t.product_id = p.id join product_sizes s on s.product_id = p.id where p.sku = 'B-6206-2RS'`;
    eq(N(b.price_kobo), 520000, 'the new bearing price');
    eq(N(b.trade_price_kobo), 470000, 'its trade price');
    eq(N(b.bore_mm), 30, 'its bore');
    const [old5] = await sql`select p.price_kobo, t.trade_price_kobo from products p join product_trade_prices t on t.product_id = p.id where p.sku = 'P-550'`;
    eq(N(old5.price_kobo), 19000000, 'the existing panel has its new price');
    eq(N(old5.trade_price_kobo), 17000000, 'and keeps its trade price from a blank cell');
    const [bc] = await sql`select p.sku from product_barcodes c join products p on p.id = c.product_id where c.code = '6151000000048'`;
    eq(bc?.sku, 'B-6206-2RS', 'the barcode from the list is linked to its product');
    return '2 new, 1 changed, blank cells kept, a barcode linked';
  });

  await step("the owner sets the shop's rules and details, and the public shop shows how to reach it", async () => {
    await o.goto(`${app}/settings`);
    await o.locator('#hold-hours').waitFor({ timeout: 30000 });
    await o.fill('#shop-name', 'Ikeja Power');
    await o.fill('#shop-phone', '0803 555 0101');
    await o.fill('#shop-hours', 'Monday to Saturday, 8am to 6pm');
    await o.fill('#hold-hours', '48');
    await o.fill('#paid-out', '75,000');
    await shot(o, 'settings-1-changes');
    await o.getByRole('button', { name: 'Save changes' }).click();
    await o.getByText('Saved. New orders and holds use these from now.').waitFor({ timeout: 20000 });
    const [st] = await sql`select hold_unpaid_hours, till_paid_out_limit_kobo, shop_name, shop_phone from shop_settings`;
    eq(st.hold_unpaid_hours, 48, 'hold hours');
    eq(N(st.till_paid_out_limit_kobo), 7500000, 'the paid-out limit in kobo');
    eq(st.shop_phone, '2348035550101', 'the shop phone');
    const v = await guest();
    await v.page.goto(`${app}/shop`);
    await v.page.getByText('Call 08035550101').waitFor({ timeout: 30000 });
    await v.page.getByRole('link', { name: 'Ikeja Power' }).waitFor();
    await v.context.close();
    await p.goto(`${app}/settings`);
    await p.getByText('Settings are for the owner.').waitFor({ timeout: 20000 });
    return '48 hours, ₦75,000 limit, phone on the public shop, counter refused';
  });

  await step('a visitor finds a part by its size and asks for a quote, with no account and no trade price shown', async () => {
    const v = await guest();
    const answers = [];
    v.page.on('response', async (r) => { if (r.url().includes('/rpc/catalogue')) answers.push(await r.text().catch(() => '')); });
    await v.page.goto(`${app}/shop`);
    await v.page.getByText('550 W solar panel').waitFor({ timeout: 30000 });
    await shot(v.page, 'shop-1-hero');
    await v.page.fill('#q', '25 x 52 x 15');
    const card = v.page.locator('article', { hasText: '6205-2RS bearing' });
    await card.waitFor();
    await v.page.getByText(/^1 item for/).waitFor();
    await shot(v.page, 'shop-2-found');
    await card.getByRole('button', { name: 'Add to quote' }).click();
    await card.getByRole('button', { name: 'One more: 6205-2RS bearing' }).click();
    await shot(v.page, 'shop-3-listed');
    const panel = v.page.getByRole('complementary', { name: 'Your quote list' });
    await v.page.screenshot({ path: path.join(shots, 'shop-desktop.png') });
    await panel.getByLabel('Your name').fill('Musa');
    await panel.getByLabel('Phone number').fill('+234 803 123 4567');
    await panel.getByLabel('Anything we should know').fill('For the Lekki job');
    await panel.getByRole('button', { name: 'Send request' }).click();
    const done = await panel.getByText(/Request RQ-\S+ received/).textContent({ timeout: 20000 });
    await shot(v.page, 'shop-4-sent');
    const no = done.match(/RQ-\S+/)[0];
    for (const a of answers) expect(!/trade|cost|reserved|"qty"/.test(a), 'the public catalogue sent a trade price, cost or count');
    expect(!(await v.page.content()).includes('4,200'), 'the trade price is on the public page');
    const [r] = await sql`select phone, status, lines, note from quote_requests where request_no = ${no}`;
    eq(r.phone, '2348031234567', 'the request phone');
    eq(r.status, 'new', 'the request status');
    eq(r.lines.length, 1, 'request lines');
    eq(N(r.lines[0].qty), 2, 'requested quantity');
    eq(r.lines[0].product_id, bearing, 'requested product');
    await v.context.close();
    return no;
  });

  await step('the counter turns the request into a quote, at trade price for a trade customer', async () => {
    await p.goto(`${app}/`);
    await p.getByText('Where to?').waitFor({ timeout: 20000 });
    await p.waitForTimeout(800);
    await p.screenshot({ path: path.join(shots, 'home-desktop.png') });
    await p.goto(`${app}/requests`);
    const card = p.locator('article', { hasText: 'For the Lekki job' });
    await card.waitFor({ timeout: 30000 });
    await shot(p, 'requests-1-waiting');
    await card.getByRole('button', { name: 'Make the quote' }).click();
    await p.getByText(/Quote \S+ made for ₦8,400\.00/).waitFor({ timeout: 20000 });
    await shot(p, 'requests-2-quoted');
    const [r] = await sql`select r.status, q.total_kobo, q.customer_id from quote_requests r join quotes q on q.id = r.quote_id where r.note = 'For the Lekki job'`;
    eq(r.status, 'quoted', 'the request status');
    eq(N(r.total_kobo), 840000, 'the quote total (2 at trade)');
    eq(r.customer_id, musa, 'the quote customer');
    return 'trade price';
  });

  await step('the shop fits a phone with no sideways scroll, and the quote list opens from the bottom', async () => {
    const v = await guest({ width: 375, height: 812 });
    await v.page.goto(`${app}/shop`);
    const card = v.page.locator('article', { hasText: 'Car battery, size 24F' });
    await card.waitFor({ timeout: 30000 });
    await card.getByRole('button', { name: 'Add to quote' }).click();
    await v.page.getByRole('button', { name: /Quote list, 1 item/ }).click();
    await v.page.getByRole('complementary', { name: 'Your quote list' }).getByLabel('Your name').waitFor();
    await v.page.waitForTimeout(400);
    await v.page.screenshot({ path: path.join(shots, 'shop-phone.png') });
    expect(await noSideScroll(v.page), 'the shop scrolls sideways at 375px');
    await v.context.close();
    return '375 px';
  });

  await step('a visitor lands on the home page, and a kind of goods opens the shop on it', async () => {
    const d = await guest();
    await d.page.goto(`${app}/`);
    await d.page.getByText('On the shelf today').waitFor({ timeout: 30000 });
    await d.page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 300) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 90)); } window.scrollTo(0, 0); });
    await d.page.waitForTimeout(1200);
    await d.page.screenshot({ path: path.join(shots, 'landing-desktop.png'), fullPage: true });
    await d.context.close();
    const v = await guest({ width: 375, height: 812 });
    await v.page.goto(`${app}/`);
    await v.page.getByText('Steady power,').waitFor({ timeout: 30000 });
    expect(await noSideScroll(v.page), 'the home page scrolls sideways at 375px');
    await v.page.screenshot({ path: path.join(shots, 'landing-phone.png'), fullPage: true });
    await v.page.getByRole('link', { name: /Batteries/ }).click();
    // The landing shows products too, so wait for the shop itself before reading its search.
    await v.page.waitForURL(/\/shop\?q=battery/, { timeout: 30000 });
    await v.page.waitForFunction(() => document.querySelector('#q')?.value === 'battery', null, { timeout: 30000 });
    await v.page.locator('article', { hasText: 'Car battery, size 24F' }).waitFor({ timeout: 30000 });
    await v.context.close();
    return 'home to batteries, 375 px';
  });

  await step('the owner adds a rider in the app, and the rider joins with the WhatsApp link', async () => {
    await o.goto(`${app}/riders`);
    await o.getByRole('button', { name: 'Add a rider' }).click();
    const sheet = o.getByRole('dialog');
    await sheet.getByLabel('Full name').fill('Tunde Bello');
    await sheet.getByLabel('Phone').fill('0803 555 0101');
    await sheet.getByLabel('Email, to sign in with').fill('tunde@e2e.local');
    await sheet.getByLabel('Plate number (optional)').fill('kja 123 xy');
    await sheet.getByRole('button', { name: 'Add and get their link' }).click();
    const wa = decodeURIComponent(await sheet.getByRole('link', { name: /Send on WhatsApp to/ }).getAttribute('href'));
    const code = wa.match(/\/join\?c=([0-9a-f-]{36})/)?.[1];
    expect(wa.startsWith('https://wa.me/2348035550101?text=') && code, `the WhatsApp message: ${wa}`);
    await sheet.getByRole('button', { name: 'Done' }).click();
    await o.locator('article', { hasText: 'Tunde Bello' }).getByText('Hasn’t joined yet').waitFor({ timeout: 20000 });
    const [t] = await sql`select s.role, s.phone, s.vehicle, s.plate from staff s where s.name = 'Tunde Bello'`;
    eq(`${t.role} ${t.phone} ${t.vehicle} ${t.plate}`, 'driver 2348035550101 motorbike KJA 123 XY', 'the new rider:');
    // The rider opens the link on their phone and chooses a password.
    const fresh = `e2e-${crypto.randomBytes(9).toString('base64url')}`;
    const v = await guest({ width: 375, height: 812 });
    await v.page.goto(`${app}/join?c=${code}`);
    await v.page.getByRole('heading', { name: 'Welcome, Tunde' }).waitFor({ timeout: 30000 });
    expect(await noSideScroll(v.page), 'the join page scrolls sideways at 375px');
    await v.page.getByLabel('New password, at least 8 characters').fill(fresh);
    await v.page.getByRole('button', { name: 'Set my password and start' }).click();
    await v.page.waitForURL(`${app}/rider`, { timeout: 30000 });
    await v.page.getByRole('button', { name: 'Start my day' }).waitFor({ timeout: 30000 });
    await v.context.close();
    // The link works once; the password works from the sign-in page.
    const w = await guest();
    await w.page.goto(`${app}/join?c=${code}`);
    await w.page.getByRole('heading', { name: 'This link has run out' }).waitFor({ timeout: 30000 });
    await w.page.goto(`${app}/login`);
    await w.page.fill('input[type=email]', 'tunde@e2e.local');
    await w.page.fill('input[type=password]', fresh);
    await w.page.click('button[type=submit]');
    await w.page.waitForURL(`${app}/`, { timeout: 30000 });
    await w.page.getByRole('link', { name: /My drops/ }).first().waitFor({ timeout: 30000 });
    await w.context.close();
    await o.reload();
    await o.locator('article', { hasText: 'Tunde Bello' }).getByText('Off duty').waitFor({ timeout: 20000 });
    return 'added in the app, joined from the link, link refused the second time, password signs in';
  });

  await step('a phone order is booked, picked for a rider, goes out, and only the customer’s code sells it; the customer rates it', async () => {
    const order = await counter('create_order', { p_key: key('ord'), p_location: shop, p_lines: [{ product_id: battery, qty: 1 }], p_phone: '08039990005', p_channel: 'phone' });
    await counter('take_payment', { p_key: key('pay'), p_order: order, p_method: 'pos', p_amount: 7800000 });
    const [{ invoice_no: inv, receipt_token: token }] = await sql`select invoice_no, receipt_token from orders where id = ${order}`;
    // The rider starts the day on their phone.
    const r = await session('driver', { width: 375, height: 812 });
    await r.page.goto(`${app}/rider`);
    await r.page.getByRole('button', { name: 'Start my day' }).click();
    await r.page.getByText(/^On duty since/).waitFor({ timeout: 20000 });
    // The counter books it from the orders board and gets a WhatsApp message with the tracking link.
    await p.goto(`${app}/orders`);
    await p.locator('article', { hasText: inv }).getByRole('button', { name: 'Book a delivery' }).click();
    await p.getByPlaceholder('12 Allen Avenue, Ikeja').fill('22 Allen Avenue, Ikeja');
    await p.getByRole('button', { name: 'Morning' }).click();
    await p.getByRole('button', { name: 'Book the delivery' }).click();
    await p.getByText('Delivery booked').waitFor({ timeout: 20000 });
    const wa = decodeURIComponent(await p.getByRole('link', { name: 'Send on WhatsApp' }).getAttribute('href'));
    expect(wa.startsWith('https://wa.me/2348039990005?text=') && wa.includes(`/track?r=${token}`), `the WhatsApp message: ${wa}`);
    await p.getByRole('button', { name: 'Done' }).click();
    await shot(p, 'orders-1-booked');
    const pick = p.getByLabel(`Rider for ${inv}`);
    expect((await pick.locator('option', { hasText: 'Emeka' }).innerText()).includes('on duty, free'), 'the pick shows Emeka is on duty and free');
    await pick.selectOption(people.driver.id);
    await until(async () => (await sql`select assigned_rider from shipments where order_id = ${order}`)[0].assigned_rider === people.driver.id, 'Emeka was not assigned');
    await r.page.getByRole('button', { name: 'Look again' }).click();
    await r.page.locator('article', { hasText: inv }).getByText('Ready: ask the stock room').waitFor({ timeout: 20000 });
    // The stock room packs it and gives it to the rider: held for the customer, not sold.
    await s.goto(`${app}/stock`);
    await s.getByRole('button', { name: 'Pack', exact: true }).click();
    await s.getByRole('button', { name: new RegExp(inv) }).click();
    await s.fill('#ps', 'CB-NEW-1');
    await s.press('#ps', 'Enter');
    eq(await s.getByRole('radio', { name: 'Emeka · assigned' }).getAttribute('aria-checked'), 'true', 'Emeka preselected in the stock room:');
    await s.getByRole('button', { name: 'Give to Emeka' }).click();
    await s.getByText(`${inv} is with Emeka`).waitFor({ timeout: 20000 });
    eq((await sql`select status from shipments where order_id = ${order}`)[0].status, 'out', 'the shipment:');
    eq((await sql`select status from serial_units where serial = 'CB-NEW-1'`)[0].status, 'in_stock', 'the unit is held, not sold:');
    eq(N(await val('select count(*) from deliveries where order_id = $1', [order])), 0, 'nothing booked as sold yet:');
    // The customer opens the link on a phone and reads the code.
    const c = await guest({ width: 375, height: 812 });
    await c.page.goto(`${app}/track?r=${token}`);
    await c.page.getByText('Your delivery code').waitFor({ timeout: 30000 });
    const code = (await c.page.locator('.code-digits').innerText()).replace(/\D/g, '');
    eq(code.length, 4, 'the code on the page:');
    expect(await noSideScroll(c.page), 'the tracking page scrolls sideways at 375px');
    await c.page.screenshot({ path: path.join(shots, 'track-phone.png'), fullPage: true });
    // The rider tries a wrong code, then the right one: only then is it a sale.
    await r.page.goto(`${app}/rider`);
    const card = r.page.locator('article', { hasText: inv });
    await card.getByRole('button', { name: 'Delivered' }).waitFor({ timeout: 20000 });
    expect(await r.page.getByRole('button', { name: 'End my day' }).isDisabled(), 'the rider can end the day while carrying goods');
    await card.getByRole('button', { name: 'Delivered' }).click();
    await r.page.fill(`#c-${order}`, code === '1111' ? '2222' : '1111');
    await r.page.press(`#c-${order}`, 'Enter');
    await r.page.getByText('4 tries left').waitFor({ timeout: 20000 });
    expect(await noSideScroll(r.page), 'the rider screen scrolls sideways at 375px');
    await r.page.fill(`#c-${order}`, code);
    await r.page.press(`#c-${order}`, 'Enter');
    await r.page.getByText(`${inv}: Delivered to`).waitFor({ timeout: 20000 });
    await r.page.screenshot({ path: path.join(shots, 'rider-phone.png'), fullPage: true });
    await r.context.close();
    eq((await sql`select goods_status from orders where id = ${order}`)[0].goods_status, 'delivered', 'the order:');
    eq((await sql`select status from serial_units where serial = 'CB-NEW-1'`)[0].status, 'sold', 'the unit:');
    await c.page.reload();
    await c.page.getByRole('heading', { name: 'Delivered' }).first().waitFor({ timeout: 30000 });
    await c.page.getByRole('radio', { name: '2 stars' }).click();
    await c.page.getByRole('button', { name: 'Came late' }).click();
    await c.page.getByRole('button', { name: 'Send', exact: true }).click();
    await c.page.getByText('sorry it went this way').waitFor({ timeout: 20000 });
    await c.page.getByRole('button', { name: 'Report a problem with the delivery' }).click();
    await c.page.getByRole('radio', { name: 'Asked for money' }).click();
    await c.page.getByLabel('Tell us more').fill('He asked for 1,000 naira for fuel.');
    await c.page.getByRole('button', { name: 'Send to the shop' }).click();
    await c.page.getByText('The shop will look at it and call you.').waitFor({ timeout: 20000 });
    expect(await noSideScroll(c.page), 'the tracking page scrolls sideways at 375px after delivery');
    await c.page.screenshot({ path: path.join(shots, 'track-rated-phone.png'), fullPage: true });
    await c.context.close();
    const said = await sql`select rating, tags, kind, rider_id, needs_action from delivery_feedback where order_id = ${order} order by id`;
    eq(said.map((x) => `${x.rating ?? x.kind}:${x.tags.join('+')}:${x.rider_id === people.driver.id}:${x.needs_action}`).join(' '), '2:late:true:true asked_money::true:true', 'what the customer said:');
    // Both wait on the Riders screen until someone writes what was done.
    await o.goto(`${app}/riders`);
    for (let i = 0; i < 2; i++) {
      const box = o.getByLabel('What was done').first();
      await box.fill('Called the customer and spoke to Emeka.');
      await o.getByRole('button', { name: 'Close it' }).first().click();
      await until(async () => N(await val('select count(*) from delivery_feedback where order_id = $1 and resolved_at is not null', [order])) === i + 1, `complaint ${i + 1} was not closed`);
    }
    await o.getByText('Nothing to look at. Every complaint has an answer.').waitFor({ timeout: 20000 });
    await shot(o, 'riders-1-closed');
    const books = await val('select i_books_check()');
    expect(books.ok, `books: ${books.problems?.join('; ')}`);
    return 'rider on duty, picked on the board, preselected in the stock room, sold at the door, rated and reported, both closed, books agree';
  });

  await step('a reset link from the email sets a new password, and the new password signs in', async () => {
    const email = 'reset@e2e.local';
    const admin = async (p, body) => fetch(`http://127.0.0.1:${ports.gateway}/auth/v1/admin/${p}`, {
      method: 'POST', headers: { apikey: k.service, authorization: `Bearer ${k.service}`, 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
    expect((await admin('users', { email, password: `e2e-${crypto.randomBytes(9).toString('base64url')}`, email_confirm: true })).ok, 'the reset login was made');
    const link = await (await admin('generate_link', { type: 'recovery', email })).json();
    const hash = link.hashed_token ?? link.properties?.hashed_token;
    expect(hash, 'Supabase gave a recovery token');
    const fresh = `e2e-${crypto.randomBytes(9).toString('base64url')}`;
    const v = await guest();
    await v.page.goto(`${app}/auth/confirm?token_hash=${hash}&type=recovery`);
    await v.page.getByLabel('New password').fill(fresh);
    await v.page.getByLabel('Type it again').fill(fresh);
    await v.page.getByRole('button', { name: 'Save my password' }).click();
    await v.page.getByText(/You're in/).waitFor({ timeout: 20000 });
    await v.context.close();
    const w = await guest();
    await w.page.goto(`${app}/login`);
    await w.page.fill('input[type=email]', email);
    await w.page.fill('input[type=password]', fresh);
    await w.page.click('button[type=submit]');
    await w.page.getByText('Ask the owner to give this login a role.').waitFor({ timeout: 30000 });
    await w.context.close();
    const v2 = await guest();
    await v2.page.goto(`${app}/auth/confirm?token_hash=${hash}&type=recovery`);
    await v2.page.getByText('This link has expired').waitFor({ timeout: 20000 });
    await v2.context.close();
    return 'new password works, the link works once';
  });

  await step('an unknown barcode is taught once, then every scan of it finds the part; the solar sizer sizes a home', async () => {
    const code = '6923450012345';
    await s.goto(`${app}/stock`);
    await s.fill('#part', code);
    await s.press('#part', 'Enter');
    await s.getByText(`New code ${code}`).waitFor({ timeout: 20000 });
    await shot(s, 'stock-teach-1-new-code');
    await s.getByRole('textbox', { name: 'Find the part for this code' }).fill('6205');
    await s.getByRole('button', { name: /6205-2RS bearing.*This one/ }).click();
    await s.getByRole('textbox', { name: 'Quantity received of 6205-2RS bearing' }).waitFor({ timeout: 20000 });
    eq(await val('select product_id from product_barcodes where code = $1', [code]), bearing, 'the code is on the bearing:');
    await s.fill('#part', code);
    await s.press('#part', 'Enter');
    await s.waitForFunction(() => !document.querySelector('#part')?.value, null, { timeout: 20000 });
    expect(!(await s.getByText(`New code ${code}`).count()), 'a taught code must not ask again');
    await s.waitForFunction(() => document.querySelector('input[aria-label="Quantity received of 6205-2RS bearing"]')?.value === '2', null, { timeout: 20000 });
    await s.getByRole('button', { name: 'Tools', exact: true }).click();
    await s.getByRole('button', { name: 'Sizing', exact: true }).click();
    await s.selectOption('#sz-add', { label: 'Fridge, 150 W' });
    await s.selectOption('#sz-add', { label: 'Ceiling fan, 75 W' });
    await s.getByText('kWh lithium').waitFor({ timeout: 10000 });
    await shot(s, 'tools-sizer');
    const inverter = await s.locator('.sz-card').first().innerText();
    expect(/1 kVA, 12 V/.test(inverter), `fridge and two fans should need 1 kVA at 12 V, got ${inverter}`);
    return `${code} taught to the bearing, second scan added it, sizer: ${inverter.replace(/\s+/g, ' ')}`;
  });

  await step('a counter records a battery reading, and the receipt link shows the health record', async () => {
    await p.goto(`${app}/readings`);
    await p.locator('#ph').waitFor({ timeout: 30000 });
    await p.fill('#ph', '08039990001');
    await p.getByRole('button', { name: 'Find' }).click();
    await p.getByText('Car battery, size 24F').waitFor({ timeout: 20000 });
    await shot(p, 'readings-1-found');
    await p.getByRole('button', { name: 'Record a check' }).click();
    await p.fill('#rh', '6.5');
    await p.getByRole('button', { name: 'Feels strong' }).click();
    await p.fill('#rn', 'checked after a full charge');
    await p.getByRole('button', { name: 'Save the reading' }).click();
    await p.getByText('Reading saved.').waitFor({ timeout: 20000 });
    const [r] = await sql`select backup_hours, source from energy_readings where equipment_id = (select id from equipment_units where serial_id = (select id from serial_units where serial = 'CB-OLD-1'))`;
    eq(N(r.backup_hours), 6.5, 'the reading hours:');
    eq(r.source, 'staff', 'recorded by staff:');
    await p.getByText('6.5 hours of backup').waitFor({ timeout: 20000 });
    await shot(p, 'readings-2-saved');
    await p.goto(`${app}/my`);
    await p.getByText('This page is for customers.').waitFor({ timeout: 20000 });
    const token = await val(`select receipt_token from orders where id = $1`, [phoneOrder]);
    const v = await guest();
    await v.page.goto(`${app}/my?r=${token}`);
    await v.page.getByText('Car battery, size 24F').waitFor({ timeout: 30000 });
    await v.page.getByText('Your health record').waitFor();
    await v.page.getByText('6.5 hours of backup').waitFor();
    await v.page.getByText('Young battery').waitFor();
    expect(!(await v.page.content()).includes('cost'), 'no cost on the customer page');
    await v.page.screenshot({ path: path.join(shots, 'my-desktop.png'), fullPage: true });
    await v.context.close();
    const phone = await guest({ width: 375, height: 812 });
    await phone.page.goto(`${app}/my?r=${token}`);
    await phone.page.getByText('Your health record').waitFor({ timeout: 30000 });
    await phone.page.screenshot({ path: path.join(shots, 'my-phone.png'), fullPage: true });
    expect(await noSideScroll(phone.page), 'the health record scrolls sideways at 375px');
    await phone.context.close();
    const books = await val('select i_books_check()');
    expect(books.ok, `books: ${books.problems?.join('; ')}`);
    return '6.5 hours recorded, health record and chart shown, books agree';
  });

  await step('the owner prints shelf labels: the price and the shop code as a barcode, and only the sheets print', async () => {
    await o.goto(`${app}/labels`);
    await o.locator('#lb-q').waitFor({ timeout: 30000 });
    await o.fill('#lb-q', '6206');
    await o.getByLabel('Labels for 6206-2RS bearing').fill('3');
    await o.locator('.label').nth(2).waitFor({ timeout: 10000 });
    eq(await o.locator('.label').count(), 3, 'labels on the sheet:');
    eq(await o.locator('svg[aria-label="Barcode B-6206-2RS"]').count(), 3, 'each label carries the shop code as bars:');
    expect((await o.locator('.label').first().innerText()).includes('₦5,200'), 'the label shows the shelf price');
    await shot(o, 'labels-1-picked');
    await o.emulateMedia({ media: 'print' });
    expect(!(await o.locator('nav.staff-nav').isVisible()), 'the menu does not print');
    expect(await o.locator('.label-sheet').isVisible(), 'the sheet prints');
    await shot(o, 'labels-2-print');
    await o.emulateMedia({ media: 'screen' });
    return '3 labels for B-6206-2RS at ₦5,200, only the sheet prints';
  });

  await step('a visitor sizes a solar system, and a matching set lands in their quote list with the sizes as the note', async () => {
    const v = await guest({ width: 375, height: 812 });
    await v.page.goto(`${app}/shop/sizer`);
    await v.page.locator('#sz-add').waitFor({ timeout: 30000 });
    await v.page.selectOption('#sz-add', { label: 'Fridge, 150 W' });
    await v.page.selectOption('#sz-add', { label: 'Ceiling fan, 75 W' });
    await v.page.locator('.sz-card').first().waitFor();
    expect(!(await v.page.getByRole('button', { name: 'Find in stock' }).count()), 'no staff stock search on the public page');
    expect(await noSideScroll(v.page), 'the sizer scrolls sideways at 375px');
    await v.page.screenshot({ path: path.join(shots, 'sizer-public.png'), fullPage: true });
    await v.page.getByRole('button', { name: 'Ask the shop for a quote on this' }).click();
    await v.page.waitForURL(/\/shop\?list/, { timeout: 30000 });
    await v.page.getByText('600 W solar panel').first().waitFor({ timeout: 30000 });
    const note = await v.page.locator('#rq-note').inputValue();
    expect(note.includes('Inverter: 1 kVA, 12 V.'), `the sizes go in the note, got ${note.slice(0, 80)}`);
    expect(note.includes('Panels: 2 × 600 W.'), `the note counts the shop's own 600 W panel, got ${note}`);
    const [panelQty] = await v.page.evaluate(() => JSON.parse(localStorage.getItem('power-store-quote-list') ?? '[]').filter((p) => /600 W/.test(p.name)).map((p) => p.qty));
    eq(panelQty, '2', 'the list has the same 2 panels as the note:');
    const [, count, ah] = note.match(/or (\d+) × (\d+) Ah tubular/) ?? [];
    const tubular = await v.page.evaluate(() => JSON.parse(localStorage.getItem('power-store-quote-list') ?? '[]').filter((p) => /tubular/i.test(p.name)).map((p) => `${p.qty} × ${p.name}`));
    eq(tubular.join(), `${count} × ${ah}Ah tubular battery`, 'the note counts the batteries the list holds:');
    await v.page.screenshot({ path: path.join(shots, 'sizer-to-list.png'), fullPage: true });
    await v.context.close();
    return 'fridge and two fans: panels from the list, sizes in the note';
  });

  await step('a counter cannot open the owner screen', async () => {
    await p.goto(`${app}/owner`);
    await p.getByText('This page is for the owner and the accountant.').waitFor({ timeout: 20000 });
    return 'refused';
  });
} catch (e) {
  results.push({ name: 'setting up', ok: false, why: String(e.message).split('\n')[0] });
} finally {
  await cleanup();
}

if (results.some((r) => !r.ok)) for (const x of previews) console.log('preview', x.who, x.sent, '=>', x.got);
for (const r of results) console.log(`${r.ok ? 'pass' : 'FAIL'}  ${r.name}${r.ok ? `  (${r.detail}, ${r.ms} ms)` : `\n      ${r.why}`}`);
const failed = results.filter((r) => !r.ok).length;
if (problems.length) console.log(`\nBrowser errors (${problems.length}):\n${[...new Set(problems)].slice(0, 10).map((x) => `  ${x}`).join('\n')}`);
console.log(`\n${results.length - failed} of ${results.length} passed. Screenshots in e2e/shots/.`);
spawnSync(process.execPath, [path.join(os.homedir(), '.claude', 'tools', 'dev-clean.mjs'), '--yes'], { stdio: 'ignore', windowsHide: true });
process.exit(failed ? 1 : 0);
