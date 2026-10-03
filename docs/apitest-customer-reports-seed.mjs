// Seeds 20 realistic customers (covering the business-flow scenarios below)
// via the REAL REST API — never raw SQL — so every business rule (code
// generation, schedule generation, allocation, status transitions) the app
// itself enforces is respected. Also runs a batch of negative/edge-case
// assertions (duplicate mobile, negative amount, payment on a cancelled/
// closed chit, auth, etc). Node 18+ (global fetch).
//
//   node docs/apitest-customer-reports-seed.mjs
//
const B = process.env.API_BASE || 'http://localhost/elumalaiyan-finance/backend/public';
const RUN = Date.now().toString(36);
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  PASS ' + m); } else { fail++; console.log('  FAIL ' + m); } };

async function call(method, path, { token, body } = {}) {
  const h = { 'Content-Type': 'application/json' };
  if (token) h.Authorization = 'Bearer ' + token;
  const r = await fetch(B + path, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined });
  let j = null; try { j = await r.json(); } catch {}
  return { status: r.status, j };
}

const money = (n) => Number(n).toFixed(2);

const run = async () => {
  console.log('== login ==');
  const login = await call('POST', '/api/auth/login', { body: { username: 'admin', password: 'Admin@123' } });
  const AT = login.j?.data?.token;
  ok(login.status === 200 && !!AT, 'admin login');
  if (!AT) { console.log('ABORT: cannot authenticate'); process.exit(1); }

  /* ================================================================
   * PART 1 — negative / edge-case assertions (run first, cheap, and
   * don't depend on any seeded data existing yet).
   * ================================================================ */
  console.log('\n== edge cases: validation & authorization ==');
  ok((await call('GET', '/api/customers')).status === 401, 'no token -> 401 on protected endpoint');
  ok((await call('POST', '/api/customers', { token: AT, body: { name: '' } })).status === 422, 'empty customer name -> 422');
  ok((await call('POST', '/api/loans', { token: AT, body: { customer_id: 999999, principal_amount: 1000, installment_amount: 100, tenure: 10, frequency: 'weekly', start_date: '2026-01-01', schedule_type: 'WEEKLY' } })).status === 422, 'invalid customer_id on loan create -> 422');

  const edgeMobile = '90000' + RUN.slice(-5);
  const c1 = await call('POST', '/api/customers', { token: AT, body: { name: 'Edge Case Customer A ' + RUN, mobile: edgeMobile } });
  ok(c1.status === 201, 'first customer with mobile ' + edgeMobile + ' created');
  const c2 = await call('POST', '/api/customers', { token: AT, body: { name: 'Edge Case Customer B ' + RUN, mobile: edgeMobile } });
  ok(c2.status === 422 && c2.j?.errors?.mobile, 'duplicate mobile number -> 422 (fix verified)');

  console.log('\n== edge cases: collection amounts ==');
  const edgeCust = await call('POST', '/api/customers', { token: AT, body: { name: 'Edge Amount Customer ' + RUN, mobile: '90001' + RUN.slice(-5) } });
  const edgeLoan = await call('POST', '/api/loans', { token: AT, body: { customer_id: edgeCust.j.data.id, account_type: 'chit', principal_amount: 10000, installment_amount: 1000, tenure: 10, frequency: 'weekly', start_date: '2026-01-05', schedule_type: 'WEEKLY' } });
  const edgeInst = edgeLoan.j.data.installments[0].id;
  ok((await call('POST', '/api/collections', { token: AT, body: { installment_id: edgeInst, collection_date: '2026-09-03', amount: -500, payment_mode_id: 1 } })).status === 422, 'negative amount -> 422');
  ok((await call('POST', '/api/collections', { token: AT, body: { installment_id: edgeInst, collection_date: '2026-09-03', amount: 0, fine_amount: 0, payment_mode_id: 1 } })).status === 422, 'zero amount + zero fine -> 422');
  const decimalPay = await call('POST', '/api/collections', { token: AT, body: { installment_id: edgeInst, collection_date: '2026-09-03', amount: 333.33, payment_mode_id: 1, idempotency_key: 'dec-' + RUN } });
  ok(decimalPay.status === 201 && decimalPay.j?.data?.installment?.paid_amount === '333.33', 'decimal amount (333.33) stored precisely, no rounding drift');

  console.log('\n== edge cases: payment against cancelled / closed chit ==');
  const cxCust = await call('POST', '/api/customers', { token: AT, body: { name: 'Edge Cancel Customer ' + RUN, mobile: '90002' + RUN.slice(-5) } });
  const cxLoan = await call('POST', '/api/loans', { token: AT, body: { customer_id: cxCust.j.data.id, account_type: 'chit', principal_amount: 10000, installment_amount: 1000, tenure: 10, frequency: 'weekly', start_date: '2026-01-05', schedule_type: 'WEEKLY' } });
  await call('POST', `/api/loans/${cxLoan.j.data.id}/cancel`, { token: AT, body: { reason: 'edge-case test' } });
  const payOnCancelled = await call('POST', '/api/collections', { token: AT, body: { installment_id: cxLoan.j.data.installments[0].id, collection_date: '2026-09-03', amount: 500, payment_mode_id: 1 } });
  ok(payOnCancelled.status === 409, 'collection against a cancelled chit -> 409');

  const clCust = await call('POST', '/api/customers', { token: AT, body: { name: 'Edge Close Customer ' + RUN, mobile: '90003' + RUN.slice(-5) } });
  const clLoan = await call('POST', '/api/loans', { token: AT, body: { customer_id: clCust.j.data.id, account_type: 'chit', principal_amount: 10000, installment_amount: 1000, tenure: 10, frequency: 'weekly', start_date: '2026-01-05', schedule_type: 'WEEKLY' } });
  await call('POST', `/api/loans/${clLoan.j.data.id}/close`, { token: AT, body: { close_date: '2026-09-01', close_amount: 2000, remarks: 'edge-case test' } });
  const payOnClosed = await call('POST', '/api/collections', { token: AT, body: { installment_id: clLoan.j.data.installments[0].id, collection_date: '2026-09-03', amount: 500, payment_mode_id: 1 } });
  ok(payOnClosed.status === 409, 'collection against a closed chit -> 409');

  console.log('\n== edge cases: duplicate chit code ==');
  const dupCodeCust = await call('POST', '/api/customers', { token: AT, body: { name: 'Edge Code Customer ' + RUN, mobile: '90004' + RUN.slice(-5) } });
  const manualCode = 'EFTEST-' + RUN;
  const first = await call('POST', '/api/loans', { token: AT, body: { customer_id: dupCodeCust.j.data.id, code: manualCode, account_type: 'chit', principal_amount: 10000, installment_amount: 1000, tenure: 10, frequency: 'weekly', start_date: '2026-01-05', schedule_type: 'WEEKLY' } });
  ok(first.status === 201, 'manual chit code accepted: ' + manualCode);
  const second = await call('POST', '/api/loans', { token: AT, body: { customer_id: dupCodeCust.j.data.id, code: manualCode, account_type: 'chit', principal_amount: 10000, installment_amount: 1000, tenure: 10, frequency: 'weekly', start_date: '2026-01-05', schedule_type: 'WEEKLY' } });
  ok(second.status === 409, 'duplicate chit code -> 409');

  /* ================================================================
   * PART 2 — 20 realistic customers, one per required business scenario.
   * ================================================================ */
  console.log('\n== seeding 20 customers across business-flow scenarios ==');
  const created = [];
  const mk = async (name, mobile, loc) => {
    const r = await call('POST', '/api/customers', { token: AT, body: { name: `${name} ${RUN}`, mobile, location: loc, nominee_name: 'Nominee ' + name.split(' ')[0] } });
    ok(r.status === 201, `customer created: ${name}`);
    return r.j.data;
  };
  const mkLoan = async (custId, opts) => {
    const r = await call('POST', '/api/loans', { token: AT, body: { customer_id: custId, account_type: 'chit', schedule_type: opts.frequency === 'daily' ? 'DAILY' : opts.frequency === 'monthly' ? 'MONTHLY_DAILY' : 'WEEKLY', ...opts } });
    ok(r.status === 201, `  chit created: ${r.j?.data?.code}`);
    return r.j.data;
  };
  const pay = async (instId, date, amount, fine, mode, keySuffix) => {
    const r = await call('POST', '/api/collections', { token: AT, body: { installment_id: instId, collection_date: date, amount, fine_amount: fine || 0, payment_mode_id: mode || 1, idempotency_key: `seed-${RUN}-${keySuffix}` } });
    ok(r.status === 201, `  collection posted: ${money(amount)} on ${date}`);
    return r.j?.data;
  };

  let m = 90100;
  const nextMobile = () => String(m++) + RUN.slice(-4);

  // 1. One active chit, untouched (fresh, no payments)
  const cust01 = await mk('Divya Shankar', nextMobile(), 'Anna Nagar');
  await mkLoan(cust01.id, { principal_amount: 20000, installment_amount: 2000, tenure: 10, frequency: 'weekly', start_date: '2026-09-07' });

  // 2. Multiple active chits
  const cust02 = await mk('Karthik Subramaniam', nextMobile(), 'T Nagar');
  await mkLoan(cust02.id, { principal_amount: 30000, installment_amount: 1000, tenure: 30, frequency: 'daily', start_date: '2026-09-01' });
  const l02b = await mkLoan(cust02.id, { principal_amount: 50000, installment_amount: 5000, tenure: 10, frequency: 'monthly', start_date: '2026-08-15' });
  await pay(l02b.installments[0].id, '2026-08-15', 5000, 0, 1, '02b-1');

  // 3. Fully paid chit (auto status -> completed)
  const cust03 = await mk('Lakshmi Narayanan', nextMobile(), 'Gandhipuram');
  const l03 = await mkLoan(cust03.id, { principal_amount: 9000, installment_amount: 3000, tenure: 3, frequency: 'monthly', start_date: '2026-06-01' });
  for (const [i, inst] of l03.installments.entries()) {
    await pay(inst.id, `2026-0${6 + i}-01`, 3000, 0, 1, `03-${i}`);
  }
  const l03chk = await call('GET', `/api/loans/${l03.id}`, { token: AT });
  ok(l03chk.j?.data?.status === 'completed', '  chit auto-flips to COMPLETED once every due is fully paid');

  // 4. Partially paid chit
  const cust04 = await mk('Suresh Kumar', nextMobile(), 'Velachery');
  const l04 = await mkLoan(cust04.id, { principal_amount: 20000, installment_amount: 2000, tenure: 10, frequency: 'weekly', start_date: '2026-08-03' });
  await pay(l04.installments[0].id, '2026-08-03', 1200, 0, 1, '04-1');

  // 5. Pending installments (future-dated chit, nothing due yet)
  const cust05 = await mk('Priya Dharshini', nextMobile(), 'Adyar');
  await mkLoan(cust05.id, { principal_amount: 20000, installment_amount: 2000, tenure: 10, frequency: 'weekly', start_date: '2026-10-20' });

  // 6. Overdue installments (started in the past, left unpaid)
  const cust06 = await mk('Mohan Das', nextMobile(), 'Perambur');
  const l06 = await mkLoan(cust06.id, { principal_amount: 20000, installment_amount: 2000, tenure: 10, frequency: 'weekly', start_date: '2026-08-03' });
  const l06chk = await call('GET', `/api/loans/${l06.id}`, { token: AT }); // triggers refreshOverdue
  ok((l06chk.j?.data?.installments || []).some((i) => i.status === 'OVERDUE'), '  past-due, unpaid installments flip to OVERDUE');

  // 7. Advance payment (overpay installment #1, spills forward to #2)
  const cust07 = await mk('Kavitha Elango', nextMobile(), 'Mylapore');
  const l07 = await mkLoan(cust07.id, { principal_amount: 20000, installment_amount: 2000, tenure: 10, frequency: 'weekly', start_date: '2026-09-07' });
  const adv = await pay(l07.installments[0].id, '2026-09-07', 5000, 0, 1, '07-adv');
  ok((adv?.allocations || []).length >= 2, '  advance payment allocated across multiple installments');

  // 8. Multiple payments on the same installment (two partials -> COMPLETED)
  const cust08 = await mk('Ramesh Babu', nextMobile(), 'Tambaram');
  const l08 = await mkLoan(cust08.id, { principal_amount: 20000, installment_amount: 2000, tenure: 10, frequency: 'weekly', start_date: '2026-09-07' });
  await pay(l08.installments[0].id, '2026-09-07', 800, 0, 1, '08-a');
  const l08p2 = await pay(l08.installments[0].id, '2026-09-10', 1200, 0, 2, '08-b');
  ok(l08p2?.installment?.status === 'COMPLETED', '  two partial payments combine to fully pay the due');

  // 9. Different payment dates across months
  const cust09 = await mk('Vijaya Lakshmi', nextMobile(), 'Saidapet');
  const l09 = await mkLoan(cust09.id, { principal_amount: 40000, installment_amount: 2000, tenure: 20, frequency: 'weekly', start_date: '2026-07-06' });
  await pay(l09.installments[0].id, '2026-07-06', 2000, 0, 1, '09-jul');
  await pay(l09.installments[1].id, '2026-08-10', 2000, 0, 1, '09-aug');
  await pay(l09.installments[2].id, '2026-09-14', 2000, 0, 2, '09-sep');

  // 10. Cancelled chit
  const cust10 = await mk('Senthil Kumar', nextMobile(), 'Chromepet');
  const l10 = await mkLoan(cust10.id, { principal_amount: 20000, installment_amount: 2000, tenure: 10, frequency: 'weekly', start_date: '2026-08-03' });
  await pay(l10.installments[0].id, '2026-08-03', 2000, 0, 1, '10-1');
  const cancel10 = await call('POST', `/api/loans/${l10.id}/cancel`, { token: AT, body: { reason: 'Customer requested closure' } });
  ok(cancel10.status === 200, '  chit cancelled');

  // 11. Closed chit (early termination with settlement)
  const cust11 = await mk('Deepa Varshini', nextMobile(), 'Nungambakkam');
  const l11 = await mkLoan(cust11.id, { principal_amount: 20000, installment_amount: 2000, tenure: 10, frequency: 'weekly', start_date: '2026-08-03' });
  await pay(l11.installments[0].id, '2026-08-03', 2000, 0, 1, '11-1');
  const close11 = await call('POST', `/api/loans/${l11.id}/close`, { token: AT, body: { close_date: '2026-09-20', close_amount: 15000, remarks: 'Early settlement' } });
  ok(close11.status === 200 && close11.j?.data?.loan?.status === 'closed', '  chit closed with settlement collection');

  // 12. Reopened / reactivated chit
  const cust12 = await mk('Arun Prakash', nextMobile(), 'Vadapalani');
  const l12 = await mkLoan(cust12.id, { principal_amount: 20000, installment_amount: 2000, tenure: 10, frequency: 'weekly', start_date: '2026-08-03' });
  await call('POST', `/api/loans/${l12.id}/close`, { token: AT, body: { close_date: '2026-09-15', close_amount: 5000, remarks: 'test close' } });
  const reopen12 = await call('POST', `/api/loans/${l12.id}/reopen`, { token: AT });
  ok(reopen12.status === 200 && reopen12.j?.data?.status === 'active', '  chit reopened back to active');
  const l12chk = await call('GET', `/api/loans/${l12.id}`, { token: AT });
  const stillHasSettlement = (l12chk.j?.data?.collections || []).some((c) => c.collection_type === 'close_settlement');
  ok(stillHasSettlement, '  reopen preserves the close-settlement collection (history untouched)');
  const payAfterReopen = await pay(l12.installments[1].id, '2026-09-25', 2000, 0, 1, '12-after');
  ok(payAfterReopen?.collection?.status === 'posted', '  new collections accepted again after reopen');

  // 13. Multiple chits with different statuses on one customer
  const cust13 = await mk('Geetha Devi', nextMobile(), 'Ashok Nagar');
  const l13a = await mkLoan(cust13.id, { principal_amount: 20000, installment_amount: 2000, tenure: 10, frequency: 'weekly', start_date: '2026-09-07' });
  await pay(l13a.installments[0].id, '2026-09-07', 2000, 0, 1, '13a-1');
  const l13b = await mkLoan(cust13.id, { principal_amount: 15000, installment_amount: 1500, tenure: 10, frequency: 'weekly', start_date: '2026-08-03' });
  await call('POST', `/api/loans/${l13b.id}/cancel`, { token: AT, body: { reason: 'duplicate chit opened by mistake' } });

  // 14. No payment at all
  const cust14 = await mk('Bhuvaneswari S', nextMobile(), 'Kodambakkam');
  await mkLoan(cust14.id, { principal_amount: 15000, installment_amount: 1500, tenure: 10, frequency: 'weekly', start_date: '2026-09-28' });

  // 15. Partial installment payment (smaller partial than #4)
  const cust15 = await mk('Saravanan M', nextMobile(), 'Porur');
  const l15 = await mkLoan(cust15.id, { principal_amount: 30000, installment_amount: 3000, tenure: 10, frequency: 'weekly', start_date: '2026-09-07' });
  await pay(l15.installments[0].id, '2026-09-07', 900, 0, 1, '15-1'); // 30% partial

  // 16. Fine applied on a payment
  const cust16 = await mk('Nandhini R', nextMobile(), 'Royapettah');
  const l16 = await mkLoan(cust16.id, { principal_amount: 20000, installment_amount: 2000, tenure: 10, frequency: 'weekly', start_date: '2026-08-03' });
  const finePay = await pay(l16.installments[0].id, '2026-09-01', 2000, 100, 1, '16-fine');
  ok(finePay?.collection?.fine_amount === '100.00' && finePay?.collection?.total_amount === '2100.00', '  fine amount tracked separately and added to total');

  // 17. "Discount / adjustment" - NOT a feature this application supports
  //     (no discount/adjustment column, endpoint or UI anywhere in the
  //     codebase). Customer still created for completeness; flagged, not faked.
  const cust17 = await mk('Ganesh Moorthy', nextMobile(), 'Kolathur');
  await mkLoan(cust17.id, { principal_amount: 20000, installment_amount: 2000, tenure: 10, frequency: 'weekly', start_date: '2026-09-07' });
  console.log('  NOTE: discount/adjustment is not a supported feature in this codebase (no column/endpoint) - skipped, not faked.');

  // 18. Deleted / inactive customer record (must have no ACTIVE chit to delete)
  const cust18 = await mk('Selvi Murugan', nextMobile(), 'Besant Nagar');
  const l18 = await mkLoan(cust18.id, { principal_amount: 10000, installment_amount: 1000, tenure: 10, frequency: 'weekly', start_date: '2026-08-03' });
  await call('POST', `/api/loans/${l18.id}/cancel`, { token: AT, body: { reason: 'test setup for deleted customer' } });
  const del18 = await call('DELETE', `/api/customers/${cust18.id}`, { token: AT });
  ok(del18.status === 200, '  customer soft-deleted (no active chits)');
  const show18 = await call('GET', `/api/customers/${cust18.id}`, { token: AT });
  ok(show18.status === 404 || show18.j?.data?.customer?.status === 'inactive', '  deleted customer no longer resolves as active');
  const list18 = await call('GET', '/api/customers', { token: AT, body: undefined });
  const stillListed = (list18.j?.data || []).some((c) => c.id === cust18.id);
  ok(!stillListed, '  deleted customer excluded from the default customer list');

  // 19. Historical completed chit (older, fully paid long ago)
  const cust19 = await mk('Rajeshwari P', nextMobile(), 'Alwarpet');
  const l19 = await mkLoan(cust19.id, { principal_amount: 12000, installment_amount: 4000, tenure: 3, frequency: 'monthly', start_date: '2026-01-10' });
  for (const [i, inst] of l19.installments.entries()) {
    await pay(inst.id, `2026-0${1 + i}-10`, 4000, 0, 1, `19-${i}`);
  }

  // 20. Many transactions across many months (6 collections, 3 payment modes)
  const cust20 = await mk('Murugesan T', nextMobile(), 'Guindy');
  const l20 = await mkLoan(cust20.id, { principal_amount: 60000, installment_amount: 2000, tenure: 30, frequency: 'weekly', start_date: '2026-04-06' });
  const dates20 = ['2026-04-06', '2026-05-11', '2026-06-08', '2026-07-13', '2026-08-10', '2026-09-14'];
  for (const [i, d] of dates20.entries()) {
    await pay(l20.installments[i].id, d, 2000, i === 2 ? 50 : 0, (i % 3) + 1, `20-${i}`);
  }

  /* ================================================================
   * PART 3 — cross-check report totals against a direct DB-equivalent
   * computation available through the API itself (dashboard totals vs
   * the Financial Ledger / Customer Collection report), and confirm the
   * row count clears 10 (so on-screen pagination has something to page).
   * ================================================================ */
  console.log('\n== report consistency checks ==');
  const custReport = await call('GET', '/api/reports/customer-collection', { token: AT });
  const custRows = custReport.j?.data?.rows || [];
  ok(custRows.length > 10, `customer-collection report has ${custRows.length} rows (> 10, pagination will trigger)`);

  const dash = await call('GET', '/api/dashboard', { token: AT });
  const dashTotalCollection = Number(dash.j?.data?.cards?.total_collection || 0);
  const reportTotalCollection = custRows.reduce((s, r) => s + Number(r['Total Collection'] || 0), 0);
  // Dashboard sums ALL posted collections (every customer, incl. pre-existing
  // ones); the customer-collection report sums the same but grouped per
  // customer - so the grouped sum must never exceed the dashboard total, and
  // should equal it once every posted collection belongs to a listed customer.
  ok(reportTotalCollection <= dashTotalCollection + 0.01, `customer-collection report total (${reportTotalCollection.toFixed(2)}) does not exceed dashboard total_collection (${dashTotalCollection.toFixed(2)})`);

  const chitCollReport = await call('GET', '/api/reports/chit-collection', { token: AT });
  const chitCollRows = chitCollReport.j?.data?.rows || [];
  const chitCollSum = chitCollRows.reduce((s, r) => s + Number(r['Total Collected'] || 0), 0);
  ok(Math.abs(chitCollSum - Number(chitCollReport.j?.data?.totals?.['Total Collected'] || 0)) < 0.01, 'chit-collection report per-due rows sum to the printed TOTAL row (no double counting)');

  console.log('\n== summary ==');
  console.log(`customers created this run: 20 scenario customers + 4 edge-case customers`);
  console.log(`PASS=${pass} FAIL=${fail}`);
  process.exit(fail > 0 ? 1 : 0);
};

run().catch((e) => { console.error('FATAL', e); process.exit(1); });
