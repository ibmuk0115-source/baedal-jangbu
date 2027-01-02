// 배달 장부 (가칭) — 배달 사장님용 무료 손익 장부
// 데이터는 이 기기 브라우저(localStorage)에만 저장됩니다.
{
'use strict';

// ---------------- 기본 데이터 ----------------
const KEY = 'baedal-jangbu-v1';
const CH_ORDER = ['bm', 'cp', 'yg', 'hall'];
// fee: 중개 수수료 %, pay: 결제 수수료 %, dlv: 배달비 건당 원, vat: 수수료에 부가세 10% 별도
// 기본값은 2026년 12월 정산서 기준. 매장마다 다르므로 사장님이 설정에서 고칩니다.
const CH = {
  bm:   {name: '배민',     fee: 7.0, pay: 2.0, dlv: 3100, vat: true,  on: true,  hasFee: true,  hasTip: true,  hasAd: true,  hasDlv: true},
  cp:   {name: '쿠팡이츠', fee: 7.8, pay: 3.0, dlv: 3400, vat: true,  on: true,  hasFee: true,  hasTip: false, hasAd: true,  hasDlv: true},
  yg:   {name: '요기요',   fee: 7.9, pay: 2.0, dlv: 3000, vat: false, on: true,  hasFee: true,  hasTip: true,  hasAd: true,  hasDlv: true},
  hall: {name: '홀·포장',  fee: 0,   pay: 1.5, dlv: 0,    vat: false, on: false, hasFee: false, hasTip: false, hasAd: false, hasDlv: false, fin: true}
};
const PROOF = {tax: '세금계산서·카드', exempt: '계산서 (면세 식재료)', none: '증빙 없음'};
const CATS = [
  {k: 'food',  n: '재료비',   items: [['식자재', 'exempt'], ['포장재', 'tax'], ['음료·주류', 'tax'], ['소스·양념', 'tax']]},
  {k: 'labor', n: '인건비',   items: [['직원 급여', 'none'], ['아르바이트', 'none'], ['4대보험', 'none']]},
  {k: 'rent',  n: '임대료',   items: [['월세', 'tax'], ['관리비', 'tax']]},
  {k: 'util',  n: '공과금',   items: [['전기', 'tax'], ['가스', 'tax'], ['수도', 'none'], ['인터넷·통신', 'tax']]},
  {k: 'etc',   n: '기타 경비', items: [['소모품', 'tax'], ['수리비', 'tax'], ['보험료', 'none'], ['POS·카드단말기', 'tax'], ['세무 기장료', 'tax'], ['기타', 'tax']]},
  {k: 'tax',   n: '세금 납부', items: [['부가세', 'none'], ['종합소득세', 'none'], ['지방소득세', 'none']]}
];
const CATN = Object.fromEntries(CATS.map(c => [c.k, c.n]));

// 세율표 (2026년 귀속 기준, 참고용). 바뀌면 이 표만 고칩니다.
const TAX = {
  brackets: [[14e6, .06, 0], [50e6, .15, 1.26e6], [88e6, .24, 5.76e6], [150e6, .35, 15.44e6], [300e6, .38, 19.94e6], [500e6, .40, 25.94e6], [1e9, .42, 35.94e6], [Infinity, .45, 65.94e6]],
  basic: 1.5e6,          // 인적공제 1인당
  stdCredit: 70000,      // 표준세액공제
  card: .013, cardCap: 1e7,
  simpleRate: .15,       // 간이과세 음식점 부가가치율
  simpleExempt: 4.8e7    // 간이과세 납부면제 기준 (연 공급대가)
};

const defSettings = () => ({
  setup: false, cogsMode: 'rate', cogs: 40, exShare: 50, txShare: 20,
  taxType: 'general', deps: 0, umbrella: 0,
  ch: Object.fromEntries(CH_ORDER.map(k => [k, {fee: CH[k].fee, pay: CH[k].pay, dlv: CH[k].dlv, vat: CH[k].vat, on: CH[k].on}]))
});

// ---------------- 유틸 ----------------
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const won = n => (n < 0 ? '-' : '') + Math.abs(Math.round(n)).toLocaleString('ko-KR') + '원';
const pct = (a, b) => b ? (a / b * 100).toFixed(1) + '%' : '-';
const parse = s => { const t = String(s ?? '').replace(/[^0-9.]/g, ''); return t === '' ? null : (Math.abs(parseFloat(t)) || 0); };
const fmtIn = n => n == null || n === '' ? '' : Number(n).toLocaleString('ko-KR');
const pad = n => String(n).padStart(2, '0');
const dstr = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const today = () => dstr(new Date());
const thisMonth = () => today().slice(0, 7);
const shiftDay = (ds, k) => { const [y, m, d] = ds.split('-').map(Number); return dstr(new Date(y, m - 1, d + k)); };
const shiftMonth = (ym, k) => { const [y, m] = ym.split('-').map(Number); const t = new Date(y, m - 1 + k, 1); return t.getFullYear() + '-' + pad(t.getMonth() + 1); };
const dlabel = ds => { const [y, m, d] = ds.split('-').map(Number); return m + '월 ' + d + '일 (' + '일월화수목금토'[new Date(y, m - 1, d).getDay()] + ')'; };
const mlabel = ym => { const [y, m] = ym.split('-').map(Number); return y + '년 ' + m + '월'; };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const toast = t => { const el = $('toast'); el.textContent = t; el.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('show'), 2200); };

// ---------------- 저장 ----------------
let D = {v: 1, settings: defSettings(), days: {}, exp: [], fixed: [], sample: false, ui: {}};
let storageOk = true;
function load() {
  try {
    const o = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (o && typeof o === 'object') D = normalize(o);
  } catch { storageOk = false; }
}
function normalize(o) {
  const s = Object.assign(defSettings(), o.settings || {});
  const dc = defSettings().ch;
  s.ch = Object.fromEntries(CH_ORDER.map(k => [k, Object.assign({}, dc[k], (o.settings && o.settings.ch && o.settings.ch[k]) || {})]));
  return {v: 1, settings: s, days: o.days && typeof o.days === 'object' ? o.days : {},
    exp: Array.isArray(o.exp) ? o.exp : [], fixed: Array.isArray(o.fixed) ? o.fixed : [], sample: !!o.sample,
    ui: o.ui && typeof o.ui === 'object' ? o.ui : {}};
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(D)); storageOk = true; }
  catch { storageOk = false; toast('이 브라우저에 저장할 수 없어요. 백업을 꼭 해 두세요.'); }
}
const S = () => D.settings;

// ---------------- 계산 ----------------
function chCalc(k, r) {
  r = r || {};
  const s = S().ch[k], c = CH[k];
  const n = x => +r[x] || 0, o = x => r[x] != null && r[x] !== '';
  const sales = n('sales'), tip = c.hasTip ? n('tip') : 0, orders = n('orders');
  const ad = c.hasAd ? n('ad') : 0, dc = n('dc'), rev = sales + tip;
  const auto = {fee: c.hasFee ? Math.round(sales * s.fee / 100) : 0, pay: Math.round(rev * s.pay / 100), dlv: c.hasDlv ? Math.round(orders * s.dlv) : 0};
  const fee = c.hasFee && o('fee') ? n('fee') : auto.fee;
  const pay = o('pay') ? n('pay') : auto.pay;
  const dlv = c.hasDlv && o('dlv') ? n('dlv') : auto.dlv;
  const base = fee + pay + dlv + ad;
  const fvat = s.vat ? Math.round(base * 0.1) : 0;
  const cogs = S().cogsMode === 'rate' ? Math.round(sales * S().cogs / 100) : 0;
  const cost = fee + pay + dlv + ad + dc + fvat;
  // 매입세액: 수수료 부가세 별도면 그 금액, 아니면 수수료 안에 포함된 부가세(1/11). 카드 수수료(홀)는 면세.
  const vin = c.fin ? 0 : (s.vat ? fvat : Math.round(base / 11));
  return {rev, sales, tip, orders, ad, dc, fee, pay, dlv, fvat, auto, cogs, cost, net: rev - cost - cogs, vin, tsales: rev - dc, has: rev > 0 || orders > 0};
}
function dayCalc(rec) {
  const out = {p: {}, rev: 0, net: 0, cost: 0, cogs: 0, orders: 0, has: false};
  for (const k of CH_ORDER) {
    if (!S().ch[k].on && !(rec && rec[k])) continue;
    const c = chCalc(k, rec && rec[k]); out.p[k] = c;
    out.rev += c.rev; out.net += c.net; out.cost += c.cost; out.cogs += c.cogs; out.orders += c.orders; out.has = out.has || c.has;
  }
  return out;
}
function fixedFor(m) {
  return D.fixed.filter(f => f.from <= m && (!f.to || f.to >= m)).map(f => ({...f, date: m + '-01', isFixed: true}));
}
function monthExp(m) {
  return D.exp.filter(e => e.date && e.date.startsWith(m)).concat(fixedFor(m));
}
// pro: 진행 중인 이번 달이면 고정 지출을 오늘까지 지난 날짜만큼만 뺀다 (홈 화면용)
const monthFrac = m => { if (m !== thisMonth()) return 1; const [y, mm, dd] = today().split('-').map(Number); return dd / new Date(y, mm, 0).getDate(); };
function monthAgg(m, pro) {
  const pf = pro ? monthFrac(m) : 1;
  const a = {m, pf, rev: 0, fee: 0, dlv: 0, ad: 0, dc: 0, fvat: 0, cogs: 0, orders: 0, tsales: 0, vin: 0, days: 0, ch: {}, cat: {}, exVin: 0, exBase: 0, nExp: 0};
  CH_ORDER.forEach(k => a.ch[k] = {rev: 0, net: 0, orders: 0});
  CATS.forEach(c => a.cat[c.k] = 0);
  const rate = S().cogsMode === 'rate';
  for (const ds in D.days) {
    if (!ds.startsWith(m)) continue;
    const d = dayCalc(D.days[ds]); if (!d.has) continue;
    a.days++;
    for (const k in d.p) {
      const c = d.p[k];
      a.rev += c.rev; a.fee += c.fee + c.pay; a.dlv += c.dlv; a.ad += c.ad; a.dc += c.dc; a.fvat += c.fvat;
      a.cogs += c.cogs; a.orders += c.orders; a.tsales += c.tsales; a.vin += c.vin;
      a.ch[k].rev += c.rev; a.ch[k].net += c.net; a.ch[k].orders += c.orders;
    }
  }
  for (const e of monthExp(m)) {
    const amt = e.isFixed && pf < 1 ? Math.round(e.amt * pf) : e.amt;
    if (rate && e.cat === 'food') { a.foodSkipped = (a.foodSkipped || 0) + amt; continue; }
    a.cat[e.cat] = (a.cat[e.cat] || 0) + amt; if (!e.isFixed) a.nExp++;
    if (e.cat === 'tax' || e.cat === 'labor') continue;
    if (e.proof === 'tax') a.exVin += Math.round(amt / 11);
    if (e.proof === 'exempt') a.exBase += amt;
  }
  if (rate) {
    a.food = a.cogs;
    a.exVin += Math.round(a.cogs * S().txShare / 100 / 11);
    a.exBase += Math.round(a.cogs * S().exShare / 100);
  } else a.food = a.cat.food;
  a.plat = a.fee + a.dlv + a.ad + a.dc + a.fvat;
  a.opex = a.cat.labor + a.cat.rent + a.cat.util + a.cat.etc;
  a.net = a.rev - a.plat - a.food - a.opex;
  a.has = a.days > 0 || a.nExp > 0;
  return a;
}
// 올해라면 이번 달까지만 (미래 달의 고정 지출이 잡히지 않게)
function monthsOf(y, from, to) {
  const cy = +today().slice(0, 4), cm = +today().slice(5, 7), out = [];
  for (let i = from; i <= to; i++) { if (y > cy || (y === cy && i > cm)) break; out.push(y + '-' + pad(i)); }
  return out;
}
function sumAgg(ms) {
  const t = {rev: 0, tsales: 0, vin: 0, exVin: 0, exBase: 0, net: 0, has: false, months: 0};
  for (const m of ms) { const a = monthAgg(m); t.rev += a.rev; t.tsales += a.tsales; t.vin += a.vin; t.exVin += a.exVin; t.exBase += a.exBase; t.net += a.net; if (a.has) { t.has = true; t.months++; } }
  return t;
}
function vatGeneral(y, h) {
  const t = sumAgg(monthsOf(y, h === 1 ? 1 : 7, h === 1 ? 6 : 12));
  const out = Math.round(t.tsales / 11), supply = t.tsales - out, yearly = supply * 2;
  const rate = yearly <= 2e8 ? 9 / 109 : 8 / 108;
  const lim = yearly <= 2e8 ? .75 : yearly <= 4e8 ? .70 : .60;
  const deemed = Math.round(Math.min(t.exBase, supply * lim) * rate);
  const input = t.vin + t.exVin;
  let due = out - input - deemed, card = 0;
  const cap = TAX.cardCap - (h === 2 ? vatGeneral(y, 1).card : 0);
  if (due > 0) { card = Math.min(Math.round(t.tsales * TAX.card), Math.max(0, cap), due); due -= card; }
  return {out, input, deemed, card, due, ts: t.tsales, rate, has: t.has};
}
function vatSimple(y) {
  const t = sumAgg(monthsOf(y, 1, 12));
  const exempt = t.tsales < TAX.simpleExempt;
  const gross = Math.round(t.tsales * TAX.simpleRate * .1);
  const buy = Math.round((t.vin + t.exVin) * 11 * .005);
  const card = Math.min(Math.round(t.tsales * TAX.card), TAX.cardCap);
  const due = exempt ? 0 : Math.max(0, gross - buy - card);
  return {ts: t.tsales, gross, buy, card, due, exempt, has: t.has};
}
function bracket(base) { for (const b of TAX.brackets) if (base <= b[0]) return b; return TAX.brackets[TAX.brackets.length - 1]; }
function yearTax(y) {
  const cy = +today().slice(0, 4);
  const ms = monthsOf(y, 1, 12);
  let first = ms.findIndex(m => monthAgg(m).has);
  const used = first < 0 ? [] : ms.slice(first);
  const t = sumAgg(used);
  let vat, vatDue;
  if (S().taxType === 'simple') { vat = {simple: vatSimple(y)}; vatDue = vat.simple.due; }
  else { vat = {h1: vatGeneral(y, 1), h2: vatGeneral(y, 2)}; vatDue = Math.max(0, vat.h1.due) + Math.max(0, vat.h2.due); }
  const n = used.length;
  // 이번 달은 지난 날짜만큼만 센다 (예: 12월 15일이면 0.5개월). 2개월 이상 쌓여야 1년치로 늘림.
  let nEff = n;
  if (y === cy && n && used[n - 1] === thisMonth()) { const [yy, mm, dd] = today().split('-').map(Number); nEff = n - 1 + dd / new Date(yy, mm, 0).getDate(); }
  const factor = y === cy && nEff >= 2 && nEff < 12 ? 12 / nEff : 1;
  const short = y === cy && n > 0 && nEff < 2;
  const income = t.net - vatDue;
  const proj = Math.round(income * factor);
  const ded = TAX.basic * (1 + (+S().deps || 0)) + (+S().umbrella || 0);
  const base = Math.max(0, proj - ded);
  const [, r, prog] = bracket(base);
  const calc = Math.max(0, Math.round(base * r - prog));
  const std = Math.min(TAX.stdCredit, calc);
  const itax = calc - std, local = Math.round(itax * .1);
  const vatProj = Math.round(vatDue * factor);
  return {y, n, nEff, short, factor, net: t.net, vat, vatDue, vatProj, income, proj, ded, base, r, prog, calc, std, itax, local,
    total: itax + local, monthly: Math.round((itax + local + vatProj) / 12), has: t.has};
}
// 올해 기록이 2개월이 안 되면 작년 기록으로 세금 적립액을 잡는다
function taxBasis() {
  const cy = +today().slice(0, 4), t = yearTax(cy);
  if (t.has && !t.short) return {t, prev: false};
  const p = yearTax(cy - 1);
  return p.has ? {t: p, prev: true} : {t, prev: false};
}
function pickTaxYear() { const cy = +today().slice(0, 4); V.year = +today().slice(5, 7) <= 5 && taxBasis().prev ? cy - 1 : cy; }
function deadlines() {
  const t = today(), y = +t.slice(0, 4), out = [];
  for (const yy of [y, y + 1]) {
    if (S().taxType === 'simple') {
      out.push([yy + '-01-25', '부가세 신고·납부', (yy - 1) + '년 1년치']);
    } else {
      out.push([yy + '-01-25', '부가세 확정신고', (yy - 1) + '년 7~12월']);
      out.push([yy + '-04-25', '부가세 예정고지 납부', '고지서 금액 납부']);
      out.push([yy + '-07-25', '부가세 확정신고', yy + '년 1~6월']);
      out.push([yy + '-10-25', '부가세 예정고지 납부', '고지서 금액 납부']);
    }
    out.push([yy + '-05-31', '종합소득세 신고·납부', (yy - 1) + '년 소득']);
  }
  return out.filter(d => d[0] >= t).sort((a, b) => a[0] < b[0] ? -1 : 1).slice(0, 4);
}
const dday = ds => { const [y, m, d] = ds.split('-').map(Number); const n = Math.round((new Date(y, m - 1, d) - new Date(new Date().toDateString())) / 864e5); return n === 0 ? '오늘' : 'D-' + n; };

// ---------------- 화면 상태 ----------------
const V = {view: 'home', date: today(), ch: null, expMonth: thisMonth(), expCat: 'labor', repMonth: thisMonth(), year: +today().slice(0, 4), step: 0};
const VIEWS = ['home', 'sales', 'bulk', 'expense', 'report', 'tax', 'setup'];

// 매출 가져오기 링크: #add=<base64 JSON {days:{'YYYY-MM-DD':{bm:{...},cp:{...}}}}>
let pendingAdd = null;
function readAddLink(h) {
  try {
    const b = h.slice(4).replace(/-/g, '+').replace(/_/g, '/');
    const o = JSON.parse(decodeURIComponent(escape(atob(b))));
    if (!o || typeof o.days !== 'object') throw 0;
    const days = {};
    for (const [d, rec] of Object.entries(o.days)) {
      if (!/^\d{4}-\d\d-\d\d$/.test(d) || !rec || typeof rec !== 'object') continue;
      for (const [k, r] of Object.entries(rec)) {
        if (!CH[k] || !r || typeof r !== 'object') continue;
        const clean = {};
        for (const f of ['sales', 'tip', 'orders', 'ad', 'dc', 'fee', 'pay', 'dlv']) if (Number.isFinite(+r[f]) && r[f] !== '' && r[f] != null) clean[f] = Math.round(+r[f]);
        (days[d] = days[d] || {})[k] = clean;
      }
    }
    return {days, note: typeof o.note === 'string' ? o.note.slice(0, 200) : ''};
  } catch { return null; }
}
function vAdd() {
  const p = pendingAdd;
  if (!p) return `<div class="card"><h2>가져올 매출이 없어요</h2><p>링크가 잘렸거나 잘못됐어요. 링크를 다시 받아 주세요.</p><a class="btn" href="#home">홈으로</a></div>`;
  const ds = Object.keys(p.days).sort(), tot = {};
  let over = 0;
  ds.forEach(d => Object.entries(p.days[d]).forEach(([k, r]) => {
    const t = tot[k] = tot[k] || {n: 0, sales: 0, orders: 0}; t.n++; t.sales += r.sales || 0; t.orders += r.orders || 0;
    if (D.days[d] && D.days[d][k]) over++;
  }));
  return `<div class="card"><h2>매출 가져오기</h2>
    <p>${ds.length ? `${md(ds[0])} ~ ${md(ds[ds.length - 1])}, ${ds.length}일치예요.` : '가져올 날짜가 없어요.'}</p>
    <table class="pl"><tbody>${Object.entries(tot).map(([k, t]) => `<tr><td>${CH[k].name}</td><td class="num">${t.n}일</td><td class="num">${won(t.sales)}</td><td class="num">${t.orders.toLocaleString()}건</td></tr>`).join('')}</tbody></table>
    ${p.note ? `<p class="note">${esc(p.note)}</p>` : ''}
    ${over ? `<p class="note">이미 넣어 둔 ${over}곳(날짜·앱)은 새 숫자로 바뀌어요. 다른 앱 숫자와 메모는 그대로예요.</p>` : ''}
    ${D.sample ? `<p class="note">지금 있는 예시 데이터는 지우고 넣어요.</p>` : ''}
    <div class="wiznav"><a class="btn ghost" href="#home">취소</a><button data-act="add-apply"${ds.length ? '' : ' disabled'}>넣기</button></div></div>`;
}
function applyAdd() {
  const p = pendingAdd; if (!p) return;
  if (D.sample) { D.days = {}; D.exp = []; D.fixed = []; D.sample = false; }
  let n = 0;
  for (const [d, rec] of Object.entries(p.days)) {
    const day = D.days[d] = D.days[d] || {};
    for (const [k, r] of Object.entries(rec)) { day[k] = r; n++; }
    day.savedAt = Date.now();
  }
  pendingAdd = null; save(); pickTaxYear(); toast(`매출 ${Object.keys(p.days).length}일치를 넣었어요.`);
  location.hash = 'report';
}
const md = d => +d.slice(5, 7) + '/' + +d.slice(8, 10);

function route() {
  const h = location.hash.slice(1);
  if (h.startsWith('add=')) { pendingAdd = readAddLink(h); history.replaceState(null, '', location.pathname + location.search + '#add'); V.view = 'add'; render(); window.scrollTo(0, 0); return; }
  if (h === 'add') { V.view = 'add'; render(); return; }
  V.view = VIEWS.includes(h) ? h : 'home';
  if (!S().setup && V.view !== 'setup' && V.view !== 'home') { /* 설정 전에도 둘러볼 수 있게 둠 */ }
  render();
  window.scrollTo(0, 0);
}
function render() {
  document.querySelectorAll('#nav a').forEach(a => a.classList.toggle('on', a.dataset.v === (V.view === 'bulk' ? 'sales' : V.view)));
  document.querySelector('.gear').classList.toggle('on', V.view === 'setup');
  const fn = {home: vHome, sales: vSales, expense: vExpense, report: vReport, tax: vTax, setup: vSetup, add: vAdd, bulk: vBulk}[V.view];
  $('view').innerHTML = (D.sample && V.view !== 'setup' ? `<div class="banner"><span>지금 보이는 숫자는 <b>예시 데이터</b>예요.</span><button class="sm ghost" data-act="clear-sample">예시 지우고 시작하기</button></div>` : '')
    + (!storageOk ? `<div class="warn">이 브라우저는 데이터를 저장하지 못하고 있어요. 설정의 백업으로 기록을 따로 보관해 주세요.</div>` : '')
    + fn();
  after[V.view] && after[V.view]();
}
const after = {};
let installEvt = null;
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; if (V.view === 'home') render(); });
const APP_URL = () => location.origin + location.pathname;
const SHARE_TEXT = '배민·쿠팡이츠·요기요 수수료 다 빼고 진짜 남는 돈이랑 세금 예상까지 보여주는 무료 장부 앱이에요.';

// ---------------- 홈 ----------------
function vHome() {
  const m = thisMonth(), a = monthAgg(m, true), tb = taxBasis(), tx = tb.t, dl = deadlines()[0];
  const empty = !D.sample && !Object.keys(D.days).length && !D.exp.length && !D.fixed.length;
  if (!S().setup && empty) return `<div class="hero">
   <p class="kick">배민 · 쿠팡이츠 · 요기요 사장님용 무료 장부</p>
   <h1>수수료 다 빼고<br>진짜 얼마 남았는지</h1>
   <ul class="vals">
    <li><b>하루 1분 입력</b><span>앱별 주문금액과 주문 수만 넣으면 수수료·배달비·부가세는 자동 계산</span></li>
    <li><b>세무사 사무실 같은 월 보고서</b><span>월세·인건비·공과금까지 뺀 진짜 순이익</span></li>
    <li><b>세금 미리 알기</b><span>부가세·종합소득세 예상과 매달 떼어 둘 금액</span></li>
   </ul>
   <div class="acts"><a class="btn pri" href="#setup">2분 만에 시작하기</a><button data-act="sample">예시로 먼저 둘러보기</button></div>
   <p class="note">가입 없이 써요. 기록은 이 휴대폰 안에만 저장돼요.</p></div>`;
  const welcome = !S().setup ? `<div class="welcome"><h2>기본 설정이 아직이에요</h2><p>원가율, 쓰는 배달앱, 고정 지출, 과세 유형을 넣으면 숫자가 정확해져요. 2분이면 끝나요.</p>
   <div class="acts"><a class="btn pri" href="#setup">기본 설정 하기</a></div></div><section></section>` : '';
  const tdHas = dayCalc(D.days[today()]).has, dayK = tdHas ? today() : shiftDay(today(), -1), td = dayCalc(D.days[dayK]);
  const parts = [['재료비', a.food, '--c1'], ['배달앱 비용', a.plat, '--c2'], ['인건비', a.cat.labor, '--c3'], ['임대료', a.cat.rent, '--c4'], ['공과금', a.cat.util, '--c5'], ['기타 경비', a.cat.etc, '--c6'], ['순이익', Math.max(0, a.net), '--c7']];
  const tot = parts.reduce((s, p) => s + p[1], 0) || 1;
  const last7 = Array.from({length: 7}, (_, i) => shiftDay(today(), i - 6)).map(ds => ({ds, d: dayCalc(D.days[ds])}));
  const mx = Math.max(1, ...last7.map(x => Math.abs(x.d.net)));
  const neg = last7.some(x => x.d.net < 0);
  const yd = shiftDay(today(), -1), ydHas = dayCalc(D.days[yd]).has;
  const nudges = [];
  if (S().setup && !D.sample && !ydHas) nudges.push(`<div class="nudge"><span><b>어제(${esc(dlabel(yd))}) 매출</b>을 아직 안 넣었어요.</span><button class="sm pri" data-act="go-sales" data-k="${yd}">지금 넣기</button></div>`);
  const nDays = Object.keys(D.days).length, lb = D.ui.lastBackup || 0;
  if (!D.sample && nDays >= 7 && Date.now() - lb > 14 * 864e5) nudges.push(`<div class="nudge"><span>기록 ${nDays}일치가 이 휴대폰에만 있어요. <b>2주에 한 번 백업</b>해 두세요.</span><button class="sm" data-act="export">백업하기</button></div>`);
  if (S().setup && !D.ui.hideInstall && !isStandalone()) {
    if (installEvt) nudges.push(`<div class="nudge"><span><b>홈 화면에 추가</b>하면 앱처럼 바로 열려요.</span><span class="acts" style="margin:0"><button class="sm pri" data-act="install">추가하기</button><button class="sm ghost" data-act="hide-install" aria-label="그만 보기">닫기</button></span></div>`);
    else if (/iphone|ipad|ipod/i.test(navigator.userAgent)) nudges.push(`<div class="nudge"><span>아래 <b>공유 버튼 → 홈 화면에 추가</b>를 누르면 앱처럼 바로 열려요.</span><button class="sm ghost" data-act="hide-install">닫기</button></div>`);
  }
  return welcome + nudges.join('') + `
  <div class="slab">
   <p class="lb">${mlabel(m)} 순이익${a.pf < 1 ? ' <span class="small">(오늘까지)</span>' : ''}</p><p class="small">${a.pf < 1 ? '월세·인건비는 오늘까지 지난 날짜만큼만 뺐어요' : '월세·인건비·공과금까지 뺀 금액'}</p>
   <p class="big num ${a.net < 0 ? 'neg' : ''}">${won(a.net)}</p>
   <p class="sub num">매출 ${won(a.rev)} · 순이익률 ${pct(a.net, a.rev)} · ${a.days}일 기록</p>
  </div>
  <div class="stats">
   <a href="#sales" data-act="go-sales" data-k="${dayK}"><small>${tdHas ? '오늘' : '어제'} 남은 돈</small><strong class="num ${td.net < 0 ? 'neg' : ''}">${td.has ? won(td.net) : '입력 전'}</strong><em>${td.has ? '매출 ' + won(td.rev) + ' · 고정비 빼기 전' : '매출을 넣어 주세요'}</em></a>
   <a href="#tax"><small>매달 세금 떼어 둘 돈</small><strong class="num">${tx.has ? won(tx.monthly) : '-'}</strong><em>${tb.prev ? tx.y + '년 기록 기준' : '부가세 + 종합소득세 예상'}</em></a>
   <a href="#tax"><small>다음 세금 신고</small><strong>${dl ? esc(dday(dl[0])) : '-'}</strong><em>${dl ? esc(dl[0].slice(5).replace('-', '/') + ' ' + dl[1]) : ''}</em></a>
  </div>
  <div class="row2"><a class="btn pri" href="#sales">매출 입력</a><a class="btn" href="#expense">지출 입력</a></div>
  <section>
   <h2>이번 달 돈이 나간 곳</h2>
   ${a.rev ? `<div class="stack" role="img" aria-label="매출 구성">${parts.map(([l, v, c]) => `<i title="${l} ${won(v)}" style="width:${v / tot * 100}%;background:var(${c})"></i>`).join('')}</div>
   <div class="legend">${parts.map(([l, v, c]) => `<div><s style="--c:var(${c})"></s><span>${l}</span><b class="num">${won(v)}</b><span class="num">${pct(v, a.rev)}</span></div>`).join('')}</div>
   ${a.net < 0 ? `<p class="note">이번 달은 아직 적자예요. 순이익은 0으로 표시했어요.</p>` : ''}${a.pf < 1 ? `<p class="note">고정비는 오늘까지 지난 날짜만큼만 넣었어요. 한 달 전체는 보고서에서 볼 수 있어요.</p>` : ''}` : `<div class="empty">이번 달 매출을 입력하면 여기에 나와요.</div>`}
  </section>
  <section>
   <h2>최근 7일 순이익</h2>
   <p class="note" style="margin:-4px 0 10px">배달앱 비용과 재료비를 뺀 금액이에요. 월세·인건비는 월 보고서에서 빼요.</p>
   <div class="bars">${last7.map(({ds, d}) => {
     const w = Math.abs(d.net) / mx * (neg ? 50 : 100), base = neg ? 50 : 0, left = d.net < 0 ? base - w : base;
     return `<div class="bar"><span>${esc(dlabel(ds).replace(/^\d+월 /, ''))}</span><span class="t"><i class="${d.net < 0 ? 'm' : ''}" style="left:${left}%;width:${w}%"></i></span><b class="num ${d.net < 0 ? 'neg' : ''}">${d.has ? won(d.net) : '-'}</b></div>`;
   }).join('')}</div>
  </section>
  <section class="share">
   <h2>주변 사장님께 알려주세요</h2>
   <p class="mute small">무료 앱이에요. 같이 쓰는 사장님이 많아질수록 더 좋아져요.</p>
   <div class="acts"><button data-act="share">링크 보내기</button></div>
  </section>`;
}

// ---------------- 매출 입력 ----------------
const FIELDS = [
  ['sales', '주문금액', 'rev'], ['tip', '배달팁 매출', 'rev', 'hasTip'], ['orders', '주문 수', 'cnt'],
  ['fee', '중개 수수료', 'cost', 'hasFee', 1], ['pay', '결제 수수료', 'cost', null, 1], ['dlv', '배달비', 'cost', 'hasDlv', 1],
  ['ad', '광고비', 'cost', 'hasAd'], ['dc', '가게 부담 할인·쿠폰', 'cost']
];
function chList() { return CH_ORDER.filter(k => S().ch[k].on || (D.days[V.date] && D.days[V.date][k])); }
function vSales() {
  const list = chList();
  if (!list.length) return `<h1>매출 입력</h1><div class="empty" style="margin-top:14px">쓰는 배달앱이 설정되어 있지 않아요. <a href="#setup" data-act="goto-step" data-k="1">설정에서 배달앱 켜기</a></div>`;
  if (!V.ch || !list.includes(V.ch)) V.ch = list[0];
  const rec = D.days[V.date] || {};
  const k = V.ch, c = CH[k], r = rec[k] || {};
  const fields = FIELDS.filter(f => (!f[3] || c[f[3]]) && f[0] !== 'sales' && f[0] !== 'orders');
  let lastG = '';
  return `
  <h1>매출 입력</h1>
  <p class="mute" style="margin:6px 0 14px">앱별 주문금액과 주문 수만 넣어도 돼요. 수수료·배달비는 설정한 요율로 자동 계산하고, 입력하면 바로 저장돼요.</p>
  <div class="datebar"><button class="ghost" data-act="day" data-k="-1" aria-label="전날">‹</button><input type="date" id="s-date" value="${esc(V.date)}" aria-label="날짜"><button class="ghost" data-act="day" data-k="1" aria-label="다음날">›</button></div>
  <div class="card quick" style="margin-top:12px">
   <div class="qrow qh"><span>앱</span><span>주문금액 (원)</span><span>주문 수</span></div>
   ${list.map(x => { const rx = rec[x] || {}; return `<div class="qrow"><b>${CH[x].name}</b>
    <input class="r num" data-q="${x}" data-f="sales" inputmode="numeric" autocomplete="off" aria-label="${CH[x].name} 주문금액" value="${esc(fmtIn(rx.sales))}">
    <input class="r num" data-q="${x}" data-f="orders" inputmode="numeric" autocomplete="off" aria-label="${CH[x].name} 주문 수" value="${esc(fmtIn(rx.orders))}"></div>`; }).join('')}
  </div>
  <section class="card" id="s-day"></section>
  <details class="more" id="s-detail"${V.detail ? ' open' : ''}><summary>수수료·광고비·할인까지 정확하게 넣기</summary>
  <p class="mute small" style="margin:8px 0 0">정산서 숫자가 있으면 넣어 주세요. 비워 둔 칸은 자동 계산해요.</p>
  <div class="tabs" role="tablist">${list.map(x => { const cc = chCalc(x, rec[x]); return `<button role="tab" aria-selected="${x === k}" class="${x === k ? 'on' : ''}" data-act="ch" data-k="${x}">${CH[x].name}${cc.has ? ' <small class="num">' + won(cc.rev) + '</small>' : ''}</button>`; }).join('')}</div>
  <div class="card" id="s-card">
   ${fields.map(([f, l, g, , auto]) => {
     const gn = g === 'cost' ? '나간 돈' : '들어온 돈'; const head = gn !== lastG ? `<p class="grp">${gn}</p>` : ''; lastG = gn;
     const lab = k === 'hall' && f === 'pay' ? '카드 수수료' : l;
     return head + `<div class="f"><label for="in-${f}">${lab}${f === 'orders' ? ' <small>건</small>' : auto ? ' <small>비우면 자동</small>' : ''}</label><input class="r num" id="in-${f}" data-f="${f}" inputmode="numeric" autocomplete="off" value="${esc(fmtIn(r[f]))}"></div>`;
   }).join('')}
   <div class="res" id="s-res"></div>
  </div>
  </details>
  <div class="fg"><label for="s-memo">메모</label><input type="text" id="s-memo" value="${esc(rec.memo || '')}" placeholder="예: 비 와서 주문 많음"></div>
  <p class="status" id="s-status"></p>
  <div class="acts"><a class="btn" href="#bulk">여러 날 한 번에 넣기</a><button class="ghost" data-act="del-day" id="del-day" ${D.days[V.date] ? '' : 'hidden'}>이 날짜 기록 지우기</button></div>`;
}
function salesResult() {
  const rec = D.days[V.date] || {};
  const k = V.ch, c = chCalc(k, rec[k]);
  for (const f of ['fee', 'pay', 'dlv']) { const el = $('in-' + f); if (el) { el.placeholder = '자동 ' + fmtIn(c.auto[f]); el.classList.toggle('ov', el.value !== ''); } }
  const rows = [['매출', c.rev], ['수수료', -(c.fee + c.pay)], ['배달비', -c.dlv], ['광고비', -c.ad], ['할인·쿠폰', -c.dc], ['수수료 부가세', -c.fvat]]
    .concat(S().cogsMode === 'rate' ? [['재료비 (원가율 ' + S().cogs + '%)', -c.cogs]] : []).filter(x => x[1] || x[0] === '매출');
  $('s-res').innerHTML = rows.map(([l, v]) => `<div><span>${l}</span><span class="num">${won(v)}</span></div>`).join('')
    + `<div class="n"><span>${CH[k].name} 남은 돈</span><span class="num ${c.net < 0 ? 'neg' : ''}">${won(c.net)}</span></div>`
    + (c.has && !c.orders && CH[k].hasDlv ? `<p class="note">주문 수를 넣어야 배달비가 자동 계산돼요.</p>` : '');
  const d = dayCalc(rec);
  $('s-day').innerHTML = `<h3>${esc(dlabel(V.date))} 전체</h3>
   <div class="calc" style="margin-top:8px"><div><span>매출</span><b class="num">${won(d.rev)}</b></div><div><span>주문</span><b class="num">${d.orders.toLocaleString('ko-KR')}건</b></div>
   <div class="eq"><span>오늘 남은 돈</span><span class="num ${d.net < 0 ? 'neg' : ''}">${won(d.net)}</span></div>
   <div class="m"><span>${S().cogsMode === 'rate' ? '배달앱 비용과 재료비를 뺀 금액. 월세·인건비는 월 보고서에서 빼요.' : '배달앱 비용을 뺀 금액. 재료비·월세·인건비는 월 보고서에서 빼요.'}</span></div></div>`;
  const btn = $('del-day'); if (btn) btn.hidden = !D.days[V.date];
}
after.sales = () => {
  if ($('s-res')) salesResult();
  const dt = $('s-detail'); if (dt) dt.addEventListener('toggle', () => { V.detail = dt.open; });
};

// ---------------- 여러 날 한 번에 ----------------
const BULK_F = [['sales', '주문금액'], ['orders', '주문 수'], ['ad', '광고비', 'hasAd'], ['dc', '가게 부담 할인·쿠폰']];
function bulkDays() {
  const a = V.bFrom, b = V.bTo; if (!a || !b || a > b) return [];
  const out = []; for (let d = a; d <= b && out.length < 93; d = shiftDay(d, 1)) out.push(d); return out;
}
function vBulk() {
  if (!V.bFrom) { V.bTo = shiftDay(today(), -1); V.bFrom = shiftDay(V.bTo, -6); }
  const list = CH_ORDER.filter(k => S().ch[k].on), n = bulkDays().length;
  return `<h1>여러 날 한 번에 넣기</h1>
  <p class="mute" style="margin:6px 0 14px">배달앱 정산서나 통계 화면의 <b>기간 합계</b>를 넣으면 날짜 수로 똑같이 나눠서 하루씩 넣어 드려요. 매일 입력하기 바쁠 때 일주일·한 달치를 한 번에 넣으세요.</p>
  <form id="bulk-form">
   <div class="card"><div class="two">
    <div class="fg" style="margin-top:0"><label for="b-from">시작 날짜</label><input type="date" id="b-from" value="${esc(V.bFrom)}"></div>
    <div class="fg" style="margin-top:0"><label for="b-to">마지막 날짜</label><input type="date" id="b-to" value="${esc(V.bTo)}"></div>
   </div><p class="note" id="b-n">${n ? n + '일로 나눠서 넣어요.' : '날짜를 확인해 주세요.'}</p></div>
   ${list.map(k => `<div class="card"><h3>${CH[k].name}</h3>${BULK_F.filter(f => !f[2] || CH[k][f[2]]).map(([f, l]) =>
     `<div class="f"><label for="b-${k}-${f}">${l}${f === 'orders' ? ' <small>건</small>' : ''}</label><input class="r num" id="b-${k}-${f}" data-b="${k}" data-f="${f}" inputmode="numeric" autocomplete="off"></div>`).join('')}</div>`).join('')}
   <p class="note">비워 둔 앱은 그대로 둬요. 넣은 앱은 그 기간의 기존 숫자를 새 숫자로 바꿔요. 수수료·배달비는 자동 계산돼요.</p>
   <div class="wiznav"><a class="btn ghost" href="#sales">취소</a><button class="pri" type="submit">나눠서 넣기</button></div>
  </form>`;
}
function applyBulk() {
  const days = bulkDays(); if (!days.length) { toast('날짜를 확인해 주세요.'); return; }
  const n = days.length, put = {};
  document.querySelectorAll('#bulk-form [data-b]').forEach(el => { const v = parse(el.value); if (v) (put[el.dataset.b] = put[el.dataset.b] || {})[el.dataset.f] = Math.round(v); });
  const chs = Object.keys(put).filter(k => put[k].sales || put[k].orders);
  if (!chs.length) { toast('주문금액이나 주문 수를 한 곳 이상 넣어 주세요.'); return; }
  if (D.sample) { D.days = {}; D.exp = []; D.fixed = []; D.sample = false; }
  days.forEach((d, i) => {
    const day = D.days[d] = D.days[d] || {};
    for (const k of chs) {
      const r = {};
      for (const [f, v] of Object.entries(put[k])) { const base = Math.floor(v / n), rem = v - base * n; r[f] = base + (i < rem ? 1 : 0); }
      day[k] = r;
    }
    day.savedAt = new Date().toISOString();
  });
  save(); toast(`${chs.map(k => CH[k].name).join('·')} ${n}일치를 넣었어요.`);
  V.repMonth = days[n - 1].slice(0, 7); location.hash = 'report';
}
let saveT;
function salesInput(el) {
  const rec = D.days[V.date] || (D.days[V.date] = {});
  if (el.id === 's-memo') { const t = el.value.trim(); if (t) rec.memo = t; else delete rec.memo; }
  else {
    const f = el.dataset.f, ch = el.dataset.q || V.ch; const v = parse(el.value);
    const r = rec[ch] || (rec[ch] = {});
    if (v == null) delete r[f]; else r[f] = v;
    if (!Object.keys(r).length) delete rec[ch];
    const tab = document.querySelector(`.tabs [data-k="${ch}"]`);
    if (tab) { const cc = chCalc(ch, rec[ch]); tab.innerHTML = CH[ch].name + (cc.has ? ' <small class="num">' + won(cc.rev) + '</small>' : ''); }
  }
  if (!Object.keys(rec).filter(x => x !== 'savedAt').length) delete D.days[V.date];
  else rec.savedAt = new Date().toISOString();
  salesResult();
  clearTimeout(saveT); saveT = setTimeout(() => { save(); const s = $('s-status'); if (s) s.textContent = '저장했어요 · ' + new Date().toLocaleTimeString('ko-KR', {hour: '2-digit', minute: '2-digit'}); }, 400);
}

// ---------------- 지출 입력 ----------------
function vExpense() {
  const m = V.expMonth, list = monthExp(m).slice().sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : 0);
  const rate = S().cogsMode === 'rate';
  const cats = CATS.filter(c => !(rate && c.k === 'food'));
  if (!cats.find(c => c.k === V.expCat)) V.expCat = cats[0].k;
  const cat = CATS.find(c => c.k === V.expCat);
  const totals = cats.map(c => [c.n, list.filter(e => e.cat === c.k).reduce((s, e) => s + e.amt, 0)]);
  const byDay = {};
  for (const e of list) (byDay[e.date] = byDay[e.date] || []).push(e);
  const defDate = m === thisMonth() ? today() : m + '-01';
  return `
  <h1>지출 입력</h1>
  <p class="mute" style="margin:6px 0 14px">배달앱 수수료는 매출 입력에서 자동으로 빠지니, 여기에는 그 밖에 나간 돈을 넣어 주세요.${rate ? ' 재료비는 원가율 ' + S().cogs + '%로 자동 계산 중이에요.' : ''}</p>
  <form class="card" id="exp-form">
   <h3>새 지출</h3>
   <div class="fg"><label>분류</label><div class="chips" role="group" aria-label="분류">${cats.map(c => `<button type="button" class="${c.k === V.expCat ? 'on' : ''}" data-act="cat" data-k="${c.k}" aria-pressed="${c.k === V.expCat}">${c.n}</button>`).join('')}</div></div>
   <div class="fg"><label for="e-name">항목</label><div class="chips">${cat.items.map(([n]) => `<button type="button" data-act="item" data-k="${esc(n)}">${esc(n)}</button>`).join('')}</div><input type="text" id="e-name" placeholder="직접 입력해도 돼요" autocomplete="off"></div>
   <div class="two">
    <div class="fg"><label for="e-amt">금액 (원)</label><input class="r num" id="e-amt" inputmode="numeric" autocomplete="off" required></div>
    <div class="fg"><label for="e-date">날짜</label><input type="date" id="e-date" value="${esc(defDate)}"></div>
   </div>
   <div class="fg"><label for="e-proof">증빙</label><select id="e-proof">${Object.entries(PROOF).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select><span class="small mute">세금 예상에 쓰여요. 세금계산서나 카드로 냈으면 부가세를 돌려받을 수 있어요.</span></div>
   <div class="fg"><label for="e-memo">메모</label><input type="text" id="e-memo" autocomplete="off"></div>
   <label class="chk"><input type="checkbox" id="e-fixed"> 매달 같은 금액이에요 (고정 지출로 등록)</label>
   <div class="acts"><button class="pri" type="submit">지출 추가</button></div>
  </form>
  <section>
   <div class="mbar"><button class="ghost" data-act="emonth" data-k="-1" aria-label="이전 달">‹</button><strong>${mlabel(m)}</strong><button class="ghost" data-act="emonth" data-k="1" aria-label="다음 달">›</button></div>
   <div class="tot">${totals.map(([n, v]) => `<div><span class="mute">${n}</span><b class="num">${won(v)}</b></div>`).join('')}</div>
   ${list.length ? Object.keys(byDay).map(ds => `<p class="day">${byDay[ds][0].isFixed ? '매달 고정 지출' : esc(dlabel(ds))}</p><div class="list">${byDay[ds].map(e => `
     <div class="item"><div>${esc(e.name || CATN[e.cat])}<small>${esc(CATN[e.cat])} · ${esc(PROOF[e.proof] || '')}${e.memo ? ' · ' + esc(e.memo) : ''}</small></div><b class="num">${won(e.amt)}</b>
     ${e.isFixed ? `<button data-act="fixed-stop" data-id="${esc(e.id)}" aria-label="${esc(e.name)} 고정 지출 그만두기">그만</button>` : `<button data-act="exp-del" data-id="${esc(e.id)}" aria-label="${esc(e.name)} 지우기">지우기</button>`}</div>`).join('')}</div>`).join('')
     : `<div class="empty" style="margin-top:14px">${mlabel(m)} 지출이 아직 없어요.</div>`}
   ${rate && list.some(e => e.cat === 'food') ? `<p class="note">원가율로 계산 중이라 재료비로 넣은 지출은 손익에서 빼지 않아요 (이중 계산 방지).</p>` : ''}
  </section>`;
}
after.expense = () => {
  const cat = CATS.find(c => c.k === V.expCat);
  $('e-proof').value = cat.items[0][1];
};

// ---------------- 보고서 ----------------
function vReport() {
  const m = V.repMonth, a = monthAgg(m), p = monthAgg(shiftMonth(m, -1)), cur = m === thisMonth(), cmp = p.has && !cur;
  const row = (l, v, pv, cls = '', sign = -1) => {
    const diff = v - pv; const good = sign > 0 ? diff > 0 : diff < 0;
    return `<tr class="${cls}"><td>${l}</td><td class="num ${cls === 'total' ? 'hi' : ''}">${won(sign < 0 && v ? -v : v)}</td><td class="num pc">${pct(v, a.rev)}</td>${cmp ? `<td class="num d ${diff ? (good ? 'pos' : 'neg') : 'mute'}">${diff ? (diff > 0 ? '+' : '') + won(diff) : '-'}</td>` : ''}</tr>`;
  };
  const ap = cur ? monthAgg(m, true) : null;
  const chs = CH_ORDER.filter(k => a.ch[k].rev || p.ch[k].rev);
  const body = !a.has ? `<div class="empty">${mlabel(m)} 기록이 없어요.</div>` : `
  ${cur ? `<div class="slab"><p class="lb">${mlabel(m)} 순이익 <span class="small">(오늘까지)</span></p><p class="big num ${ap.net < 0 ? 'neg' : ''}">${won(ap.net)}</p>
   <p class="sub num">매출 ${won(a.rev)} · 순이익률 ${pct(ap.net, a.rev)}</p></div>
  <p class="note">아직 진행 중인 달이에요. 위 숫자는 고정비를 오늘까지 날짜만큼만 뺀 금액이고, 아래 손익표에는 고정비가 한 달치 모두 들어가 있어요. 지난달과 비교는 달이 끝나면 보여 드려요.</p>`
  : `<div class="slab"><p class="lb">${mlabel(m)} 순이익</p><p class="big num ${a.net < 0 ? 'neg' : ''}">${won(a.net)}</p>
   <p class="sub num">매출 ${won(a.rev)} · 순이익률 ${pct(a.net, a.rev)}${cmp ? ' · 지난달보다 ' + (a.net - p.net >= 0 ? '+' : '') + won(a.net - p.net) : ''}</p></div>`}
  <section>
  <h2>손익표</h2>
  <table class="pl">
   <thead><tr><th>항목</th><th>금액</th><th class="pc">매출 대비</th>${cmp ? '<th>지난달 대비</th>' : ''}</tr></thead>
   <tbody>
    <tr class="sec"><td colspan="${cmp ? 4 : 3}">매출</td></tr>
    ${chs.map(k => row(CH[k].name, a.ch[k].rev, p.ch[k].rev, 'sub', 1)).join('')}
    ${row('매출 합계', a.rev, p.rev, '', 1)}
    <tr class="sec"><td colspan="${cmp ? 4 : 3}">배달앱 비용</td></tr>
    ${row('중개·결제 수수료', a.fee, p.fee, 'sub')}${row('배달비', a.dlv, p.dlv, 'sub')}${row('광고비', a.ad, p.ad, 'sub')}${row('할인·쿠폰', a.dc, p.dc, 'sub')}${a.fvat || p.fvat ? row('수수료 부가세', a.fvat, p.fvat, 'sub') : ''}
    ${row('배달앱 비용 합계', a.plat, p.plat)}
    <tr class="sec"><td colspan="${cmp ? 4 : 3}">운영 비용</td></tr>
    ${row(S().cogsMode === 'rate' ? '재료비 (원가율 ' + S().cogs + '%)' : '재료비', a.food, p.food, 'sub')}
    ${row('인건비', a.cat.labor, p.cat.labor, 'sub')}${row('임대료', a.cat.rent, p.cat.rent, 'sub')}${row('공과금', a.cat.util, p.cat.util, 'sub')}${row('기타 경비', a.cat.etc, p.cat.etc, 'sub')}
    ${row('운영 비용 합계', a.food + a.opex, p.food + p.opex)}
    ${row('순이익', a.net, p.net, 'total', 1)}
   </tbody>
  </table>
  ${a.cat.tax ? `<p class="note">이번 달 낸 세금 ${won(a.cat.tax)}은 비용이 아니라서 순이익 계산에서 뺐어요.</p>` : ''}
  <p class="note">주문 ${a.orders.toLocaleString('ko-KR')}건 · 주문 1건당 순이익 ${a.orders ? won(a.net / a.orders) : '-'} · 기록한 날 ${a.days}일</p>
  <div class="acts"><button data-act="copy-report">세무사에게 보낼 글로 복사</button></div>
  </section>`;
  return `<h1>월간 보고서</h1><p class="mute" style="margin:6px 0 14px">세무사 사무실 손익표처럼 매출에서 모든 비용을 뺀 순서대로 보여줘요.</p>
  <div class="mbar"><button class="ghost" data-act="rmonth" data-k="-1" aria-label="이전 달">‹</button><strong>${mlabel(m)}</strong><button class="ghost" data-act="rmonth" data-k="1" aria-label="다음 달">›</button></div>` + body;
}
function reportText() {
  const m = V.repMonth, a = monthAgg(m);
  const L = [`[${mlabel(m)} 손익 요약]`, `매출 합계: ${won(a.rev)}`];
  CH_ORDER.filter(k => a.ch[k].rev).forEach(k => L.push(`  - ${CH[k].name}: ${won(a.ch[k].rev)}`));
  L.push(`배달앱 비용: ${won(a.plat)} (수수료 ${won(a.fee)}, 배달비 ${won(a.dlv)}, 광고비 ${won(a.ad)}, 할인 ${won(a.dc)}, 수수료 부가세 ${won(a.fvat)})`);
  L.push(`재료비: ${won(a.food)}${S().cogsMode === 'rate' ? ' (원가율 ' + S().cogs + '% 추정)' : ''}`);
  L.push(`인건비: ${won(a.cat.labor)}`, `임대료: ${won(a.cat.rent)}`, `공과금: ${won(a.cat.util)}`, `기타 경비: ${won(a.cat.etc)}`);
  L.push(`순이익: ${won(a.net)} (순이익률 ${pct(a.net, a.rev)})`);
  if (a.cat.tax) L.push(`납부한 세금: ${won(a.cat.tax)} (순이익 계산에서 제외)`);
  return L.join('\n');
}

// ---------------- 세금 ----------------
function vTax() {
  const y = V.year, t = yearTax(y), cy = +today().slice(0, 4);
  const simple = S().taxType === 'simple';
  const dls = deadlines();
  const vatCard = h => { const v = t.vat['h' + h]; return `<div class="card"><h3>${y}년 ${h === 1 ? '1~6월' : '7~12월'} 부가세 <span class="small mute">· ${h === 1 ? y + '년 7월 25일' : (y + 1) + '년 1월 25일'} 신고</span></h3>
   ${v.has ? `<div class="calc" style="margin-top:8px">
    <div><span>매출세액 <small class="mute">(매출의 10/110)</small></span><span class="num">${won(v.out)}</span></div>
    <div><span>매입세액 <small class="mute">(수수료·과세 지출)</small></span><span class="num">${won(-v.input)}</span></div>
    <div><span>의제매입세액 <small class="mute">(면세 식재료 ${v.rate > .08 ? '9/109' : '8/108'})</small></span><span class="num">${won(-v.deemed)}</span></div>
    <div><span>카드매출 세액공제 <small class="mute">(1.3%)</small></span><span class="num">${won(-v.card)}</span></div>
    <div class="eq"><span>${v.due < 0 ? '돌려받을 예상액' : '낼 예상액'}</span><span class="num">${won(Math.abs(v.due))}</span></div></div>` : `<p class="note">이 기간 기록이 없어요.</p>`}</div>`; };
  const s = t.vat.simple;
  const vatBlock = simple ? `<div class="card"><h3>${y}년 부가세 (간이과세) <span class="small mute">· ${y + 1}년 1월 25일 신고</span></h3>
   ${s.has ? (s.exempt ? `<p style="margin-top:8px">1년 매출이 4,800만 원 미만이면 <b>납부가 면제</b>돼요. 지금까지 매출 ${won(s.ts)}.</p>` : `<div class="calc" style="margin-top:8px">
    <div><span>매출 × 부가가치율 15% × 10%</span><span class="num">${won(s.gross)}</span></div>
    <div><span>매입 세금계산서 공제 <small class="mute">(0.5%)</small></span><span class="num">${won(-s.buy)}</span></div>
    <div><span>카드매출 세액공제 <small class="mute">(1.3%)</small></span><span class="num">${won(-s.card)}</span></div>
    <div class="eq"><span>낼 예상액</span><span class="num">${won(s.due)}</span></div></div>`) : `<p class="note">이 해 기록이 없어요.</p>`}</div>` : vatCard(1) + vatCard(2);
  return `<h1>세금 예상</h1>
  <p class="mute" style="margin:6px 0 14px">입력한 매출과 지출로 계산한 <b>참고용 예상치</b>예요. 실제 금액은 장부 방식과 공제 항목에 따라 달라지니, 신고는 홈택스나 세무사와 함께 하세요.</p>
  <div class="mbar"><button class="ghost" data-act="year" data-k="-1" aria-label="이전 해">‹</button><strong>${y}년</strong><button class="ghost" data-act="year" data-k="1" aria-label="다음 해">›</button></div>
  ${y === cy - 1 && +today().slice(5, 7) <= 5 ? `<p class="note" style="margin:0 0 10px">지금은 <b>${y}년 세금을 신고하는 기간</b>이라 ${y}년을 먼저 보여 드려요. 올해 예상은 › 를 누르세요.</p>` : ''}
  ${!t.has ? `<div class="empty">${y}년 기록이 없어요. 매출과 지출을 입력하면 세금이 계산돼요.</div>` : `
  <div class="slab"><p class="lb">매달 떼어 두면 좋은 금액</p><p class="big num">${won(t.monthly)}</p>
   <p class="sub num">1년 예상: 종합소득세 ${won(t.total)} + 부가세 ${won(t.vatProj)}${t.factor > 1 ? ' · ' + t.nEff.toFixed(1) + '개월 기록을 1년으로 늘려 계산' : ''}</p></div>
  ${t.short ? `<p class="note">기록이 2개월 넘게 쌓이면 1년치로 늘려서 계산해요. 지금은 기록한 기간의 숫자만으로 계산했어요.</p>` : ''}
  <section><h2>부가가치세</h2>${vatBlock}</section>
  <section><h2>종합소득세 <span class="small mute">· ${y + 1}년 5월 신고</span></h2>
   <div class="card"><div class="calc">
    <div><span>${y}년 순이익 ${y === cy ? '(지금까지)' : ''}</span><span class="num">${won(t.net)}</span></div>
    <div><span>부가세 납부 예상 <small class="mute">(소득이 아니라서 뺌)</small></span><span class="num">${won(-t.vatDue)}</span></div>
    ${t.factor > 1 ? `<div><span>1년 예상 소득 <small class="mute">(기록 ${t.nEff.toFixed(1)}개월 → 12개월)</small></span><span class="num">${won(t.proj)}</span></div>` : ''}
    <div><span>소득공제 <small class="mute">(본인·가족 ${1 + (+S().deps || 0)}명${+S().umbrella ? ', 노란우산' : ''})</small></span><span class="num">${won(-t.ded)}</span></div>
    <div><span>과세표준</span><span class="num">${won(t.base)}</span></div>
    <div><span>세율 ${Math.round(t.r * 100)}% − 누진공제 ${won(t.prog)}</span><span class="num">${won(t.calc)}</span></div>
    <div><span>표준세액공제</span><span class="num">${won(-t.std)}</span></div>
    <div><span>지방소득세 <small class="mute">(10%)</small></span><span class="num">${won(t.local)}</span></div>
    <div class="eq"><span>낼 예상액</span><span class="num">${won(t.total)}</span></div>
   </div></div>
  </section>`}
  <section><h2>다가오는 신고 일정</h2>
   <div class="sched">${dls.map((d, i) => `<div class="${i === 0 ? 'next' : ''}"><b class="num">${esc(d[0].replace(/-/g, '.'))}</b><span>${esc(d[1])}<br><span class="small mute">${esc(d[2])}</span></span><span class="dd">${esc(dday(d[0]))}</span></div>`).join('')}</div>
   <p class="note">마감일이 주말이나 공휴일이면 다음 평일까지예요.</p>
  </section>
  <div class="warn">2026년 세율표 기준이에요. 의제매입 우대 공제율(9/109)과 카드매출 세액공제(1.3%, 연 1,000만 원)는 2027년에 바뀔 수 있어요. 과세 유형과 가족 수는 <a href="#setup" data-act="goto-step" data-k="3">설정</a>에서 바꿀 수 있어요.</div>`;
}

// ---------------- 설정 ----------------
const STEPS = ['원가', '배달앱', '고정 지출', '세금', '데이터'];
function vSetup() {
  const wiz = !S().setup;
  const st = wiz ? Math.min(V.step, 3) : V.step;
  const s = S();
  const sec = [
  // 0 원가
  `<h2>재료비는 어떻게 계산할까요?</h2>
   <div class="radio">
    <label><input type="radio" name="cogsMode" value="rate" ${s.cogsMode === 'rate' ? 'checked' : ''}><span><b>원가율로 자동 계산</b><small>주문금액의 일정 비율을 재료비로 봐요. 매일 영수증을 넣지 않아도 돼요.</small></span></label>
    <label><input type="radio" name="cogsMode" value="actual" ${s.cogsMode === 'actual' ? 'checked' : ''}><span><b>실제 구입 금액 입력</b><small>식자재·포장재를 살 때마다 지출에 넣어요. 더 정확하고 세금 계산도 정확해져요.</small></span></label>
   </div>
   ${s.cogsMode === 'rate' ? `<div class="f" style="margin-top:12px"><label for="st-cogs">원가율 (%)<small>식자재와 포장재를 합친 비율</small></label><input class="r num" id="st-cogs" data-s="cogs" inputmode="decimal" value="${s.cogs}"></div>
   <p class="note">잘 모르겠으면 40%로 두세요. 배달 음식점은 보통 35~45%예요.</p>
   <details class="more"><summary>세금 계산용 세부 비율 (몰라도 돼요)</summary>
   <div class="f"><label for="st-ex">그중 면세 식재료 비율 (%)<small>고기·채소·쌀처럼 부가세 없는 재료</small></label><input class="r num" id="st-ex" data-s="exShare" inputmode="decimal" value="${s.exShare}"></div>
   <div class="f"><label for="st-tx">그중 과세 재료 비율 (%)<small>포장재·소스·음료처럼 부가세 붙는 재료</small></label><input class="r num" id="st-tx" data-s="txShare" inputmode="decimal" value="${s.txShare}"></div>
   <p class="note">두 비율은 세금 예상에만 쓰여요. 모르면 그대로 두세요.</p></details>` : ''}`,
  // 1 배달앱
  `<h2>쓰는 배달앱과 수수료</h2>
   <p class="mute small" style="margin-bottom:10px">기본값은 2026년 12월 정산서 기준이에요. 내 정산서와 다르면 고쳐 주세요. 광고비와 할인은 매출 입력 때 따로 넣어요.</p>
   ${CH_ORDER.map(k => { const c = s.ch[k], d = CH[k]; return `<div class="card">
    <label class="chk"><input type="checkbox" data-ch="${k}" data-c="on" ${c.on ? 'checked' : ''}> <b>${d.name}</b></label>
    ${c.on ? `${d.hasFee ? `<div class="f"><label for="ch-${k}-fee">중개 수수료 (%)</label><input class="r num" id="ch-${k}-fee" data-ch="${k}" data-c="fee" inputmode="decimal" value="${c.fee}"></div>` : ''}
    <div class="f"><label for="ch-${k}-pay">${d.fin ? '카드 수수료' : '결제 수수료'} (%)</label><input class="r num" id="ch-${k}-pay" data-ch="${k}" data-c="pay" inputmode="decimal" value="${c.pay}"></div>
    ${d.hasDlv ? `<div class="f"><label for="ch-${k}-dlv">배달비 건당 (원)<small>가게가 내는 금액</small></label><input class="r num" id="ch-${k}-dlv" data-ch="${k}" data-c="dlv" inputmode="numeric" value="${fmtIn(c.dlv)}"></div>
    <label class="chk"><input type="checkbox" data-ch="${k}" data-c="vat" ${c.vat ? 'checked' : ''}> 수수료에 부가세 10%가 따로 붙어요</label>` : ''}` : ''}
   </div>`; }).join('')}
   <div class="acts"><button class="ghost" data-act="reset-fees">수수료 기본값으로 되돌리기</button></div>`,
  // 2 고정 지출
  `<h2>매달 나가는 고정 지출</h2>
   <p class="mute small" style="margin-bottom:10px">월세, 직원 급여처럼 매달 같은 돈은 한 번만 넣으면 매달 자동으로 들어가요. 금액이 바뀌면 그만두고 새로 넣으세요.</p>
   <div class="list">${D.fixed.filter(f => !f.to || f.to >= thisMonth()).map(f => `<div class="item"><div>${esc(f.name)}<small>${esc(CATN[f.cat])} · ${esc(mlabel(f.from))}부터</small></div><b class="num">${won(f.amt)}</b><button data-act="fixed-stop" data-id="${esc(f.id)}">그만</button></div>`).join('') || '<div class="empty">아직 없어요.</div>'}</div>
   <form class="fixed-add" id="fx-form">
    <div class="two"><div class="fg"><label for="fx-cat">분류</label><select id="fx-cat">${CATS.filter(c => c.k !== 'tax' && !(s.cogsMode === 'rate' && c.k === 'food')).map(c => `<option value="${c.k}" ${c.k === 'rent' ? 'selected' : ''}>${c.n}</option>`).join('')}</select></div>
    <div class="fg"><label for="fx-name">항목</label><input type="text" id="fx-name" list="fx-items" placeholder="예: 월세" required><datalist id="fx-items">${CATS.flatMap(c => c.items).map(([n]) => `<option value="${esc(n)}">`).join('')}</datalist></div></div>
    <div class="two"><div class="fg"><label for="fx-amt">매달 금액 (원)</label><input class="r num" id="fx-amt" inputmode="numeric" required></div>
    <div class="fg"><label for="fx-proof">증빙</label><select id="fx-proof">${Object.entries(PROOF).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div></div>
    <div class="fg"><label for="fx-from">시작 달</label><input type="month" id="fx-from" value="${thisMonth()}"></div>
    <div class="acts" style="margin-top:0"><button class="pri" type="submit">고정 지출 추가</button></div>
   </form>`,
  // 3 세금
  `<h2>세금 정보</h2>
   <div class="radio">
    <label><input type="radio" name="taxType" value="general" ${s.taxType === 'general' ? 'checked' : ''}><span><b>일반과세자</b><small>1년에 두 번(1월·7월) 부가세 신고. 사업자등록증에 '일반과세자'라고 적혀 있어요.</small></span></label>
    <label><input type="radio" name="taxType" value="simple" ${s.taxType === 'simple' ? 'checked' : ''}><span><b>간이과세자</b><small>1년에 한 번(1월) 신고. 매출이 적은 작은 매장.</small></span></label>
   </div>
   <div class="f" style="margin-top:12px"><label for="st-deps">부양가족 수 (본인 제외)<small>배우자, 자녀, 부모님 등 (명)</small></label><input class="r num" id="st-deps" data-s="deps" inputmode="numeric" value="${s.deps}"></div>
   <div class="f"><label for="st-umb">노란우산공제 1년 납입액 (원)<small>없으면 0</small></label><input class="r num" id="st-umb" data-s="umbrella" inputmode="numeric" value="${fmtIn(s.umbrella)}"></div>
   <p class="note">세금 예상은 장부 기준으로 계산해요. 다른 소득이나 공제가 있으면 실제 세금과 차이가 나요.</p>`,
  // 4 데이터
  `<h2>데이터 백업</h2>
   <p class="mute small" style="margin-bottom:10px">기록은 이 휴대폰 안에만 저장돼요. 휴대폰을 바꾸거나 앱을 지우기 전에 꼭 백업해 두세요.</p>
   <div class="acts" style="margin-top:0"><button class="pri" data-act="export">백업 파일 저장</button><button data-act="copy-backup">백업 내용 복사</button></div>
   <div class="fg"><label for="imp-file">백업 파일 불러오기</label><input type="file" id="imp-file" accept="application/json,.json"></div>
   <div class="fg"><label for="imp-text">또는 복사한 백업 내용 붙여넣기</label><textarea id="imp-text" placeholder='{"v":1, ...}'></textarea><div class="acts" style="margin-top:0"><button data-act="import-text">붙여넣은 내용 불러오기</button></div></div>
   <section><h2>처음부터 다시</h2><div class="acts" style="margin-top:0">${D.sample ? '' : '<button class="ghost" data-act="sample">예시 데이터 넣어보기</button>'}<button class="ghost" data-act="wipe" id="wipe">모든 기록 지우기</button></div></section>`
  ];
  if (wiz) return `<h1>기본 설정</h1><div class="steps">${[0, 1, 2, 3].map(i => `<i class="${i <= st ? 'on' : ''}"></i>`).join('')}</div>
   <p class="mute small">${st + 1} / 4 · ${STEPS[st]}</p><div style="margin-top:10px">${sec[st]}</div>
   <div class="wiznav">${st > 0 ? '<button class="ghost" data-act="step" data-k="-1">이전</button>' : '<a class="btn ghost" href="#home">나중에</a>'}<button class="pri" data-act="${st < 3 ? 'step' : 'finish'}" data-k="1">${st < 3 ? '다음' : '설정 끝내기'}</button></div>`;
  return `<h1>설정</h1><div class="tabs" role="tablist">${STEPS.map((n, i) => `<button role="tab" class="${i === st ? 'on' : ''}" aria-selected="${i === st}" data-act="tab" data-k="${i}">${n}</button>`).join('')}</div>${sec[st]}`;
}
function setNum(key, el, int) {
  const v = parse(el.value); S()[key] = v == null ? defSettings()[key] : (int ? Math.round(v) : v); save();
}

// ---------------- 예시 데이터 ----------------
function makeSample() {
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const days = {}, t = today();
  for (let i = 0; i < 75; i++) {
    const ds = shiftDay(t, -i), [yy, mm, dd] = ds.split('-').map(Number), w = new Date(yy, mm - 1, dd).getDay(), boost = (w === 5 || w === 6 || w === 0) ? 1.35 : 1;
    if (i > 0 && rnd() < .06) continue; // 쉬는 날 (오늘은 항상 기록)
    const mk = (base, aov) => { const orders = Math.round(base * boost * (.75 + rnd() * .5)); const sales = Math.round(orders * aov * (.95 + rnd() * .1) / 100) * 100; return {sales, orders}; };
    const bm = mk(52, 25500), cp = mk(26, 25800), yg = mk(4, 24000);
    bm.tip = Math.round(bm.orders * 1000 / 100) * 100; bm.ad = Math.round(65000 * (.8 + rnd() * .4) / 10) * 10; bm.dc = Math.round(bm.sales * .11 / 10) * 10;
    cp.ad = Math.round(cp.sales * .06 / 10) * 10; cp.dc = Math.round(cp.sales * .07 / 10) * 10;
    yg.tip = yg.orders * 1500; yg.dc = Math.round(yg.sales * .05 / 10) * 10;
    days[ds] = {bm, cp, yg};
  }
  const from = shiftMonth(thisMonth(), -2);
  const fixed = [
    {id: uid(), cat: 'rent', name: '월세', amt: 2500000, proof: 'tax', from},
    {id: uid(), cat: 'rent', name: '관리비', amt: 180000, proof: 'tax', from},
    {id: uid(), cat: 'labor', name: '아르바이트 (주방)', amt: 2100000, proof: 'none', from},
    {id: uid(), cat: 'etc', name: '세무 기장료', amt: 110000, proof: 'tax', from},
    {id: uid(), cat: 'util', name: '인터넷·통신', amt: 66000, proof: 'tax', from}
  ];
  const exp = [];
  for (let k = -2; k <= 0; k++) {
    const m = shiftMonth(thisMonth(), k), last = m === thisMonth() ? +t.slice(8, 10) : 28;
    const add = (d, cat, name, amt, proof) => { if (d <= last) exp.push({id: uid(), date: m + '-' + pad(d), cat, name, amt, proof}); };
    add(5, 'util', '전기', 420000 + Math.round(rnd() * 80000 / 10) * 10, 'tax');
    add(5, 'util', '가스', 280000 + Math.round(rnd() * 60000 / 10) * 10, 'tax');
    add(8, 'util', '수도', 62000, 'none');
    add(12, 'etc', '소모품', 85000, 'tax');
    add(20, 'etc', '수리비', k === -1 ? 150000 : 0, 'tax');
  }
  D = normalize({settings: Object.assign(S(), {setup: true}), days, exp: exp.filter(e => e.amt), fixed, sample: true, ui: D.ui});
  save();
}

// ---------------- 이벤트 ----------------
const view = $('view');
view.addEventListener('click', e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const act = b.dataset.act, k = b.dataset.k;
  switch (act) {
    case 'add-apply': applyAdd(); break;
    case 'go-sales': V.date = k; location.hash = 'sales'; break;
    case 'install': if (installEvt) { installEvt.prompt(); installEvt.userChoice.finally(() => { installEvt = null; render(); }); } break;
    case 'hide-install': D.ui.hideInstall = true; save(); render(); break;
    case 'share':
      if (navigator.share) navigator.share({title: '배달 장부', text: SHARE_TEXT, url: APP_URL()}).catch(() => {});
      else copy(SHARE_TEXT + '\n' + APP_URL(), '링크를 복사했어요. 카톡이나 사장님 모임방에 붙여 넣으세요.');
      break;
    case 'sample': makeSample(); pickTaxYear(); toast('예시 데이터를 넣었어요.'); location.hash = 'home'; render(); break;
    case 'clear-sample': D = {v: 1, settings: Object.assign(S(), {setup: false}), days: {}, exp: [], fixed: [], sample: false, ui: D.ui}; save(); V.step = 0; location.hash = 'setup'; render(); break;
    case 'day': V.date = shiftDay(V.date, +k); render(); break;
    case 'ch': V.ch = k; render(); break;
    case 'del-day':
      if (b.dataset.armed) { delete D.days[V.date]; save(); render(); toast('지웠어요.'); }
      else { b.dataset.armed = 1; b.textContent = '한 번 더 누르면 지워져요'; setTimeout(() => { if (b.isConnected) { delete b.dataset.armed; b.textContent = '이 날짜 기록 지우기'; } }, 4000); }
      break;
    case 'cat': V.expCat = k; { const keep = {amt: $('e-amt').value, date: $('e-date').value, memo: $('e-memo').value}; render(); $('e-amt').value = keep.amt; $('e-date').value = keep.date; $('e-memo').value = keep.memo; } break;
    case 'item': { $('e-name').value = k; const it = CATS.find(c => c.k === V.expCat).items.find(x => x[0] === k); if (it) $('e-proof').value = it[1]; document.querySelectorAll('#exp-form [data-act=item]').forEach(x => x.classList.toggle('on', x === b)); $('e-amt').focus(); } break;
    case 'exp-del': D.exp = D.exp.filter(x => x.id !== b.dataset.id); save(); render(); toast('지웠어요.'); break;
    case 'fixed-stop': {
      const f = D.fixed.find(x => x.id === b.dataset.id); if (!f) break;
      const prev = shiftMonth(thisMonth(), -1);
      if (f.from > prev) D.fixed = D.fixed.filter(x => x !== f); else f.to = prev;
      save(); render(); toast(f.name + ' 고정 지출을 이번 달부터 뺐어요.'); break;
    }
    case 'emonth': V.expMonth = shiftMonth(V.expMonth, +k); render(); break;
    case 'rmonth': V.repMonth = shiftMonth(V.repMonth, +k); render(); break;
    case 'year': V.year += +k; render(); break;
    case 'copy-report': copy(reportText(), '보고서를 복사했어요. 카톡이나 문자에 붙여 넣으세요.'); break;
    case 'step': V.step = Math.max(0, Math.min(3, V.step + +k)); render(); window.scrollTo(0, 0); break;
    case 'finish': S().setup = true; save(); V.step = 0; toast('설정을 마쳤어요. 오늘 매출부터 넣어 보세요.'); location.hash = 'home'; break;
    case 'tab': V.step = +k; render(); break;
    case 'goto-step': V.step = +k; break;
    case 'reset-fees': CH_ORDER.forEach(x => Object.assign(S().ch[x], {fee: CH[x].fee, pay: CH[x].pay, dlv: CH[x].dlv, vat: CH[x].vat})); save(); render(); toast('수수료를 기본값으로 되돌렸어요.'); break;
    case 'export': exportFile(); break;
    case 'copy-backup': D.ui.lastBackup = Date.now(); save(); copy(JSON.stringify(D), '백업 내용을 복사했어요. 메모장이나 카톡 나에게 보내기에 붙여 넣어 두세요.'); break;
    case 'import-text': importData($('imp-text').value); break;
    case 'wipe':
      if (b.dataset.armed) { try { localStorage.removeItem(KEY); } catch {} D = {v: 1, settings: defSettings(), days: {}, exp: [], fixed: [], sample: false, ui: {}}; save(); V.step = 0; location.hash = 'home'; render(); toast('모든 기록을 지웠어요.'); }
      else { b.dataset.armed = 1; b.textContent = '정말 지울까요? 한 번 더 누르세요'; setTimeout(() => { if (b.isConnected) { delete b.dataset.armed; b.textContent = '모든 기록 지우기'; } }, 5000); }
      break;
  }
});
view.addEventListener('input', e => {
  const el = e.target;
  if (V.view === 'sales' && (el.dataset.f || el.id === 's-memo')) salesInput(el);
});
view.addEventListener('change', e => {
  const el = e.target;
  if (el.id === 's-date') { if (el.value) { V.date = el.value; render(); } return; }
  if (el.dataset.f && V.view === 'sales') { const v = parse(el.value); el.value = fmtIn(v); return; }
  if (el.name === 'cogsMode' || el.name === 'taxType') { S()[el.name] = el.value; save(); render(); return; }
  if (el.dataset.s) { setNum(el.dataset.s, el, el.dataset.s === 'deps' || el.dataset.s === 'umbrella'); if (el.dataset.s === 'umbrella') el.value = fmtIn(S().umbrella); return; }
  if (el.dataset.ch) {
    const c = S().ch[el.dataset.ch], key = el.dataset.c;
    if (key === 'on' || key === 'vat') { c[key] = el.checked; save(); if (key === 'on') render(); return; }
    const v = parse(el.value); c[key] = v == null ? CH[el.dataset.ch][key] : v; if (key === 'dlv') el.value = fmtIn(c[key]); save(); return;
  }
  if (el.id === 'e-amt' || el.id === 'fx-amt' || el.dataset.b) { el.value = fmtIn(parse(el.value)); return; }
  if (el.id === 'b-from' || el.id === 'b-to') { V[el.id === 'b-from' ? 'bFrom' : 'bTo'] = el.value; const n = bulkDays().length; $('b-n').textContent = n ? n + '일로 나눠서 넣어요.' : '날짜를 확인해 주세요.'; return; }
  if (el.id === 'imp-file' && el.files[0]) { const r = new FileReader(); r.onload = () => importData(String(r.result)); r.readAsText(el.files[0]); }
});
view.addEventListener('submit', e => {
  e.preventDefault();
  if (e.target.id === 'exp-form') {
    const amt = parse($('e-amt').value); if (!amt) { toast('금액을 넣어 주세요.'); $('e-amt').focus(); return; }
    const name = $('e-name').value.trim() || CATN[V.expCat];
    const item = {id: uid(), cat: V.expCat, name, amt, proof: $('e-proof').value, memo: $('e-memo').value.trim() || undefined};
    if ($('e-fixed').checked) { D.fixed.push({...item, from: ($('e-date').value || today()).slice(0, 7)}); toast(name + '을(를) 매달 고정 지출로 등록했어요.'); }
    else { item.date = $('e-date').value || today(); D.exp.push(item); V.expMonth = item.date.slice(0, 7); toast(name + ' ' + won(amt) + ' 추가했어요.'); }
    save(); render();
  }
  if (e.target.id === 'bulk-form') { applyBulk(); return; }
  if (e.target.id === 'fx-form') {
    const amt = parse($('fx-amt').value), name = $('fx-name').value.trim();
    if (!amt || !name) { toast('항목과 금액을 넣어 주세요.'); return; }
    D.fixed.push({id: uid(), cat: $('fx-cat').value, name, amt, proof: $('fx-proof').value, from: $('fx-from').value || thisMonth()});
    save(); render(); toast(name + ' 고정 지출을 추가했어요.');
  }
});
function copy(text, msg) {
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(() => toast(msg), () => fallbackCopy(text, msg));
  else fallbackCopy(text, msg);
}
function fallbackCopy(text, msg) {
  const ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select();
  let ok = false; try { ok = document.execCommand('copy'); } catch {} ta.remove();
  toast(ok ? msg : '복사하지 못했어요. 백업 파일 저장을 써 주세요.');
}
function exportFile() {
  try {
    const blob = new Blob([JSON.stringify(D, null, 1)], {type: 'application/json'});
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = '배달장부-백업-' + today() + '.json';
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    D.ui.lastBackup = Date.now(); save(); toast('백업 파일을 저장했어요.'); if (V.view === 'home') render();
  } catch { toast('파일로 저장하지 못했어요. 백업 내용 복사를 써 주세요.'); }
}
function importData(text) {
  let o; try { o = JSON.parse(text); } catch { toast('백업 내용을 읽지 못했어요.'); return; }
  if (!o || typeof o !== 'object' || !o.days) { toast('배달 장부 백업이 아니에요.'); return; }
  D = normalize(o); D.settings.setup = true; save(); pickTaxYear(); toast('백업을 불러왔어요.'); location.hash = 'home'; render();
}

// ---------------- 시작 ----------------
load();
// 1~5월은 작년 세금 신고 기간: 올해 기록이 적으면 세금 화면을 작년으로 연다
pickTaxYear();
addEventListener('hashchange', route);
route();
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
}
