// A small built-in report engine with sample shop data, so Ledger can be tried without the real one. Same answers for the same request.
const DAY = 86400000; const iso = (t) => new Date(t).toISOString().slice(0, 10);
const N = {
  branch: ['Al Barsha', 'Deira', 'Marina'], location: ['Shop floor', 'Back store', 'Warehouse'], customer: ['Walk-in', 'Noor Cafe', 'Palm Hotel', 'Al Reem School'], salesman: ['Aisha', 'Omar', 'Lina', 'Yusuf'],
};
const ITEMS = [['Basmati Rice 5kg', 'Grocery', 'Rice', 'Long grain', 'Golden Sack', 'Gulf Foods', 32, 24], ['Sunflower Oil 1.5L', 'Grocery', 'Oil', 'Cooking oil', 'Sunny', 'Gulf Foods', 14.5, 10.8], ['Full Cream Milk 1L', 'Fresh', 'Dairy', 'Milk', 'Farmday', 'Daily Fresh', 6.75, 5.1], ['Cheddar Slices 200g', 'Fresh', 'Dairy', 'Cheese', 'Farmday', 'Daily Fresh', 11.25, 7.9], ['Bananas 1kg', 'Fresh', 'Fruit', 'Tropical', 'Loose', 'Green Valley', 5.95, 3.9], ['Tomatoes 1kg', 'Fresh', 'Vegetables', 'Salad', 'Loose', 'Green Valley', 4.5, 2.7], ['Laundry Liquid 3L', 'Household', 'Cleaning', 'Laundry', 'Brite', 'Home Supplies', 39, 28], ['Dish Soap 750ml', 'Household', 'Cleaning', 'Kitchen', 'Brite', 'Home Supplies', 9.5, 6.2], ['Orange Juice 1L', 'Drinks', 'Juice', 'Chilled', 'Squeeze', 'Daily Fresh', 12, 8.1], ['Sparkling Water 6pk', 'Drinks', 'Water', 'Sparkling', 'Clear', 'Gulf Foods', 15, 10]]
  .map(([item, department, category, subcategory, brand, supplier, price, cost], i) => ({ code: `SK${100 + i}`, item, department, category, subcategory, brand, supplier, price, cost, stock: 40 + (i * 37) % 160, age: 3 + (i * 23) % 130 }));
const rnd = (s) => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); h ^= h >>> 13; h = Math.imul(h, 1540483477); return ((h ^ (h >>> 15)) >>> 0) / 4294967296; };
const pick = (a, s) => a[Math.floor(rnd(s) * a.length)];
const r2 = (n) => Math.round(n * 100) / 100;

function lines(from, to, flow) {
  const out = [];
  for (let t = Date.parse(from); t <= Date.parse(to); t += DAY) {
    const day = iso(t); const n = flow === 'purchase' ? 3 : 14;
    for (let i = 0; i < n; i++) {
      const s = `${flow}${day}${i}`; const it = pick(ITEMS, `${s}i`); const qty = flow === 'purchase' ? 20 + Math.floor(rnd(`${s}q`) * 60) : 1 + Math.floor(rnd(`${s}q`) * 6);
      out.push({ ...it, day, month: day.slice(0, 7), branch: pick(N.branch, `${s}b`), location: pick(N.location, `${s}l`), customer: pick(N.customer, `${s}c`), salesman: pick(N.salesman, `${s}s`), voucher: `${flow === 'purchase' ? 'PO' : 'SI'}-${day.replace(/-/g, '')}-${String(i + 1).padStart(2, '0')}`, qty, amount: r2(qty * (flow === 'purchase' ? it.cost : it.price)), costs: r2(qty * it.cost) });
    }
  }
  return out;
}
const match = (b) => { const q = (b.q || '').toLowerCase(); return (x) => !q || [x.item, x.code, x.department, x.category, x.brand, x.supplier, x.branch, x.customer, x.voucher].some((v) => String(v || '').toLowerCase().includes(q)); };
const num = (key, label, kind = true) => ({ key, label, num: kind });
const total = (rows, keys) => Object.fromEntries(keys.map((k) => [k, r2(rows.reduce((s, r) => s + (r[k] || 0), 0))]));
const cap = (s) => s[0].toUpperCase() + s.slice(1);
function groupBy(rows, g, make) { const m = new Map(); for (const r of rows) { const k = r[g] ?? 'Other'; (m.get(k) || m.set(k, []).get(k)).push(r); } return [...m].map(([k, v]) => ({ name: k, ...make(v) })); }

export function sampleRun(b) {
  const page = (title, columns, rows, keys) => { const at = b.page * b.limit; return { title, columns, rows: rows.slice(at, at + b.limit), total: rows.length, totals: keys ? total(rows, keys) : null, note: 'Sample data, not from a real shop' }; };
  const byTime = (g) => (x, y) => (g === 'day' || g === 'month' ? (x.name < y.name ? -1 : 1) : y.amount - x.amount);
  if (b.kind === 'sales' || b.kind === 'purchase') {
    const rows = groupBy(lines(b.from, b.to, b.kind).filter(match(b)), b.group, (v) => ({ qty: v.reduce((s, x) => s + x.qty, 0), amount: r2(v.reduce((s, x) => s + x.amount, 0)), count: v.length })).sort(byTime(b.group));
    return page(`${b.kind === 'sales' ? 'Sales' : 'Purchases'} by ${b.group}`, [{ key: 'name', label: cap(b.group) }, num('count', 'Lines'), num('qty', 'Quantity'), num('amount', 'Amount (AED)')], rows, ['count', 'qty', 'amount']);
  }
  if (b.kind === 'perf') {
    const rows = groupBy(lines(b.from, b.to, 'sales').filter(match(b)), b.group, (v) => { const amount = r2(v.reduce((s, x) => s + x.amount, 0)); const cost = r2(v.reduce((s, x) => s + x.costs, 0)); return { amount, cost, profit: r2(amount - cost), margin: amount ? ((amount - cost) / amount) * 100 : 0 }; }).sort((x, y) => y.profit - x.profit);
    const res = page(`Performance by ${b.group}`, [{ key: 'name', label: cap(b.group) }, num('amount', 'Sales (AED)'), num('cost', 'Cost (AED)'), num('profit', 'Profit (AED)'), num('margin', 'Margin', 'pct')], rows, ['amount', 'cost', 'profit']);
    if (res.totals.amount) res.totals.margin = (res.totals.profit / res.totals.amount) * 100;
    return res;
  }
  if (b.kind === 'lines') {
    const flow = b.flow || 'sales'; const rows = lines(b.from, b.to, flow).filter(match(b));
    return page(`${cap(flow)} lines`, [{ key: 'day', label: 'Date' }, { key: 'voucher', label: 'Voucher' }, { key: 'branch', label: 'Branch' }, { key: 'item', label: 'Item' }, num('qty', 'Quantity'), num('amount', 'Amount (AED)')], rows.map(({ day, voucher, branch, item, qty, amount }) => ({ day, voucher, branch, item, qty, amount })), ['qty', 'amount']);
  }
  const stock = ITEMS.filter(match(b)).flatMap((it) => N.location.map((location, i) => ({ ...it, location, qty: Math.round(it.stock * [0.3, 0.2, 0.5][i]) })).map((x) => ({ ...x, value: r2(x.qty * x.cost) })));
  if (b.kind === 'stock') return page(`Stock by ${b.group}`, [{ key: 'name', label: cap(b.group) }, num('qty', 'Quantity'), num('value', 'Value (AED)')], groupBy(stock, b.group, (v) => total(v, ['qty', 'value'])).sort((x, y) => y.value - x.value), ['qty', 'value']);
  if (b.kind === 'move') {
    const ins = lines(b.from, b.to, 'purchase').filter(match(b)).map((x) => ({ ...x, in: x.qty, out: 0 })); const outs = lines(b.from, b.to, 'sales').filter(match(b)).map((x) => ({ ...x, in: 0, out: x.qty }));
    return page(`Stock movement by ${b.group}`, [{ key: 'name', label: cap(b.group) }, num('in', 'In'), num('out', 'Out'), num('net', 'Net')], groupBy([...ins, ...outs], b.group, (v) => { const t = total(v, ['in', 'out']); return { ...t, net: t.in - t.out }; }).sort((x, y) => y.out - x.out), ['in', 'out', 'net']);
  }
  const band = (d) => (d <= 30 ? '0 to 30 days' : d <= 60 ? '31 to 60 days' : d <= 90 ? '61 to 90 days' : 'Over 90 days');
  const aged = ITEMS.filter(match(b)).map((x) => ({ ...x, band: band(x.age), qty: x.stock, value: r2(x.stock * x.cost) }));
  if (b.kind === 'age') return page('Stock age', [{ key: 'name', label: 'Age' }, num('items', 'Items'), num('qty', 'Quantity'), num('value', 'Value (AED)')], groupBy(aged.sort((x, y) => x.age - y.age), 'band', (v) => ({ items: v.length, ...total(v, ['qty', 'value']) })), ['items', 'qty', 'value']);
  return page('Stock age by item', [{ key: 'item', label: 'Item' }, { key: 'band', label: 'Age band' }, num('age', 'Days'), num('qty', 'Quantity'), num('value', 'Value (AED)')], aged.sort((x, y) => y.age - x.age).map(({ item, band: bd, age, qty, value }) => ({ item, band: bd, age, qty, value })), ['qty', 'value']);
}
export const sampleMeta = () => ({ from: iso(Date.now() - 365 * DAY), to: iso(Date.now()), branches: N.branch, sample: true });
