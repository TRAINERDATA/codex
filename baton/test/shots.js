// 예시 기록을 넣고 모든 화면을 찍는다(390px, 320px, 데스크톱). 사진은 test/shots/에 생긴다.
// 준비: 한 단계 위 폴더에서 python3 -m http.server 8771   실행: node test/shots.js
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8771/index.html';
const OUT = process.env.OUT || __dirname + '/shots';
require('fs').mkdirSync(OUT, { recursive: true });
(async () => {
  const b = await chromium.launch();
  const errs = [];
  async function page(w, h, seed, off) {
    const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
    const p = await ctx.newPage();
    p.on('pageerror', e => errs.push(String(e)));
    p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
    await p.addInitScript(([seed, off]) => {
      if (localStorage.getItem('seeded')) return;
      localStorage.setItem('seeded', '1');
      if (seed) localStorage.setItem('baton.v1', seed);
      if (off) localStorage.setItem('baton.debugOffset', String(off));
    }, [seed, off || 0]);
    await p.goto(URL); await p.waitForTimeout(350);
    return p;
  }
  const fmt = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  let base = 0; // 예시 기록의 '오늘'을 이만큼(일) 뒤로 민다. 월요일 화면을 찍을 때 쓴다.
  const day = (n) => { const d = new Date(Date.now() - 4 * 36e5); d.setDate(d.getDate() + n + base); return fmt(d); };
  // 20일치 기록(체중은 46일치). 목표 체중과 일주일 횟수도 정해 둔다.
  const build = () => {
  const S = { schemaVersion: 1, envelopes: {}, days: {}, memos: {}, custom: {}, books: {}, goals: {}, prefs: {}, unread: {} };
  S.prefs.weight = { id: 'weight', goal: 75, from: 82, updatedAt: 1 };
  S.prefs['cap-dinner'] = { id: 'cap-dinner', n: 2, updatedAt: 1 };
  for (let i = 45; i >= 20; i--) S.days[day(-i)] = { id: day(-i), weight: i % 6 === 2 ? null : Math.round((80 + (i - 19) * 0.08 + ((i % 3) - 1) * 0.3) * 10) / 10, wSkip: false, reads: {}, checks: {}, updatedAt: 1 };
  const M = ['계단만 이용', '회사 저녁 안 먹고 집에서 식단', '퇴근 후 책 20분', '무지출 하루', '헬스 후 유산소 15분', '아침 기사 모르는 용어 1개 찾기', '배달, 편의점 0번'];
  const V = ['done', 'done', 'half', 'done', 'fail', 'done', 'done', 'half', 'done', 'fail', 'done', 'done', 'done', 'half', 'fail', 'done', 'done', 'done'];
  const P = [70, 50, 70, 90, 70, 50, 30, 70, 90, 70, 50, 70, 90, 30, 90, 70, 50, 70];
  let w = 80.0, pg = 0;
  S.books.b1 = { id: 'b1', title: '사피엔스', pages: 320, startedOn: day(-19), finishedOn: null, deleted: false, updatedAt: 1 };
  S.books.b2 = { id: 'b2', title: '코스모스', pages: 584, startPage: 120, startedOn: day(-40), paused: true, finishedOn: null, deleted: false, updatedAt: 1 };
  S.books.b0 = { id: 'b0', title: '아침의 피아노', pages: 300, startedOn: day(-60), finishedOn: day(-22), deleted: false, updatedAt: 1 };
  S.goals['read-' + day(0).slice(0, 4)] = { id: 'read-' + day(0).slice(0, 4), books: 12, updatedAt: 1 };
  for (let i = 19; i >= 1; i--) {
    const d = day(-i), k = 19 - i;
    if (k !== 6 && k < 18) S.envelopes['env-' + d] = { id: 'env-' + d, sealedOn: day(-i - 1), opensOn: d, challenge: { id: 'x', cat: ['몸', '공부', '돈'][k % 3], text: M[k % M.length] }, prob: P[k], message: '', verdict: V[k], openedOn: d, peekedOn: d, updatedAt: 1 };
    w = Math.round((w - 0.1 - (k % 3 === 0 ? 0.2 : 0) + (k % 5 === 0 ? 0.3 : 0)) * 10) / 10;
    const reads = k % 4 === 3 ? {} : { b1: (pg += 8 + (k % 3) * 9) };
    S.days[d] = { id: d, weight: k % 7 === 5 ? null : w, wSkip: false, reads, checks: { dinner: ['diet', 'half', 'full'][k % 3], move: k % 4 === 0 ? ['swim'] : ['swim', 'gym'], spend: ['zero', 'need', 'zero', 'impulse'][k % 4], study: ['none', '20', '60'][k % 3] }, updatedAt: 1 };
  }
  // 오늘 열 봉투
  S.envelopes['env-' + day(0)] = { id: 'env-' + day(0), sealedOn: day(-1), opensOn: day(0), challenge: { id: 'b03', cat: '몸', text: '회사 저녁 안 먹고 집에서 식단' }, prob: 70, message: '', verdict: null, openedOn: null, peekedOn: null, updatedAt: 1 };
  S.memos.m1 = { id: 'm1', createdOn: day(-4), text: '주간 회고를 일요일 저녁에 하기', status: 'alive', reviews: [], nextReview: day(-1), updatedAt: 1 };
  S.memos.m2 = { id: 'm2', createdOn: day(-2), text: '점심 산책 15분', status: 'alive', reviews: [], nextReview: day(1), updatedAt: 1 };
  return JSON.stringify(S); };
  const seed = build();
  const toMonday = (8 - new Date(Date.now() - 4 * 36e5).getDay()) % 7 || 7; base = toMonday; const seedMonday = build(); base = 0;
  const shot = (p, name, full) => p.screenshot({ path: OUT + '/' + name + '.png', fullPage: !!full });
  const tap = async (p, sel) => { await p.waitForTimeout(400); await p.click(sel); await p.waitForTimeout(250); };

  for (const [w0, tag] of [[390, ''], [320, '-320']]) {
    const p = await page(w0, 844, seed);
    await shot(p, '1-envelope' + tag);
    await p.click('.hero-go'); await p.waitForTimeout(450); await shot(p, '1b-opening' + tag); await p.waitForTimeout(900);
    await shot(p, '2-morning' + tag, true);
    await tap(p, '[data-act="wSave"]'); await shot(p, '2b-after-weight' + tag, true);
    await tap(p, '[data-act="rEdit"]'); await shot(p, '2c-reading' + tag, true);
    await p.evaluate(() => { const r = document.getElementById('pruler'); r.scrollLeft += 8 * 23; }); await p.waitForTimeout(200);
    await tap(p, '[data-act="rSave"]');
    await tap(p, '[data-act="judge"][data-v="done"]'); await p.waitForTimeout(500); await shot(p, '3-night' + tag, true); // 점수가 굴러서 멈춘 뒤에 찍는다
    await tap(p, '[data-act="seal"]'); await p.waitForTimeout(700); await shot(p, '4-sealed' + tag, true);
    await tap(p, '[data-tab="book"]'); await shot(p, '5-book' + tag, true);
    await tap(p, '[data-tab="read"]'); await shot(p, '6-read' + tag, true);
    await tap(p, '[data-tab="memo"]'); await shot(p, '7-memo' + tag, true);
    await tap(p, '[data-tab="me"]'); await shot(p, '8-me' + tag, true);
    await tap(p, '[data-k="backup"]'); await shot(p, '8b-backup' + tag, true);
    await tap(p, '[data-k="cap-dinner"]'); await shot(p, '8c-weekly-count' + tag, true);
    await tap(p, '[data-act="gEdit"]'); await shot(p, '8d-goal-weight' + tag, true); await tap(p, '[data-act="gCancel"]');
    await tap(p, '.set[data-act="guide"]'); await shot(p, '8e-guide' + tag, true);
    await p.context().close();
  }
  // 월요일: 오늘 탭 맨 아래에 지난주 한 줄
  for (const [w0, tag] of [[390, ''], [320, '-320']]) { const mon = await page(w0, 844, seedMonday, toMonday); await mon.click('.hero-go'); await mon.waitForTimeout(1400); await mon.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); await mon.waitForTimeout(200); await shot(mon, '1m-monday' + tag); await mon.context().close(); }
  const first = await page(390, 844, null); await shot(first, '0-first', true);
  await tap(first, '[data-tab="read"]'); await shot(first, '0-first-read', true); await first.context().close();
  const desk = await page(1280, 800, seed); await desk.click('.hero-go'); await desk.waitForTimeout(1400); await shot(desk, '9-desktop', true); await desk.context().close();
  console.log('ERRS', JSON.stringify(errs));
  await b.close();
})();
