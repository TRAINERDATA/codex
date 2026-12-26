// 그림 설명서(guide.html)의 사진을 다시 찍는다. 화면 모양이 바뀌면 돌린다.
// 준비: 한 단계 위 폴더에서 python3 -m http.server 8771   실행: node test/guide.js   (사진은 guide/에 생긴다)
// 여기의 기록은 사진을 위한 예시일 뿐이다.
const path = require('path');
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8771/index.html';
const OUT = process.env.OUT || path.join(__dirname, '..', 'guide');
require('fs').mkdirSync(OUT, { recursive: true });
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 640 }, deviceScaleFactor: 2, serviceWorkers: 'block' });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(String(e)));
  await p.goto(URL);
  await p.evaluate(() => {
    const at = (n) => addDays(today(), n), y = today().slice(0, 4);
    const S0 = { schemaVersion: 1, envelopes: {}, days: {}, memos: {}, books: {}, goals: {}, prefs: {} };
    const M = [['몸', '계단만 이용'], ['공부', '퇴근 후 책 20분'], ['돈', '무지출 하루'], ['몸', '헬스 후 유산소 15분']];
    const P = [70, 50, 70, 90, 70, 30, 70, 50, 90, 70, 50, 70, 90, 30];
    const V = ['done', 'done', 'half', 'done', 'fail', 'done', 'done', 'half', 'done', 'done', 'done', 'fail', 'done', 'done'];
    S0.books.b1 = { id: 'b1', title: '사피엔스', pages: 320, startedOn: at(-15), updatedAt: 1 };
    S0.goals['read-' + y] = { id: 'read-' + y, books: 12, updatedAt: 1 };
    S0.prefs.weight = { id: 'weight', goal: 75, from: 80, updatedAt: 1 };
    let pg = 0;
    for (let i = 14; i >= 1; i--) {
      const d = at(-i), k = 14 - i;
      S0.envelopes['env-' + d] = { id: 'env-' + d, sealedOn: at(-i - 1), opensOn: d, challenge: { id: 'x', cat: M[k % 4][0], text: M[k % 4][1] }, prob: P[k], message: '', verdict: V[k], openedOn: d, peekedOn: d, updatedAt: 1 };
      pg += 9 + (k % 3) * 6;
      S0.days[d] = { id: d, weight: Math.round((79.6 - k * 0.12 + (k % 2 ? 0.3 : -0.2)) * 10) / 10, reads: { b1: pg }, checks: { dinner: ['diet', 'half', 'full'][k % 3], move: k % 4 === 0 ? ['swim'] : ['swim', 'gym'], spend: ['zero', 'need', 'zero', 'impulse'][k % 4], study: ['none', '20', '60'][k % 3] }, updatedAt: 1 };
    }
    S0.envelopes['env-' + today()] = { id: 'env-' + today(), sealedOn: at(-1), opensOn: today(), challenge: { id: 'b01', cat: '몸', text: '계단만 이용' }, prob: 70, message: '', verdict: null, openedOn: null, peekedOn: null, updatedAt: 1 };
    importBackup(JSON.stringify(S0));
    localStorage.setItem('baton.backupOn', today());
    render();
  });
  await p.addStyleTag({ content: '.tabs, #toast { display: none !important; }' });
  await p.evaluate(() => document.fonts.ready);
  const wait = (ms) => p.waitForTimeout(ms);
  const tap = async (sel) => { await wait(450); await p.click(sel); await wait(250); };
  const file = (name) => path.join(OUT, name + '.png');
  const el = async (name, sel) => { await wait(400); await p.locator(sel).first().screenshot({ path: file(name) }); };
  // top 요소의 위에서 bottom 요소의 아래까지를 화면 너비로 자른다
  const span = async (name, top, bottom) => {
    await wait(700);
    const box = await p.evaluate(([top, bottom]) => { const a = document.querySelector(top).getBoundingClientRect(), z = document.querySelector(bottom).getBoundingClientRect(); return { y: a.top + window.scrollY, h: z.bottom - a.top }; }, [top, bottom]);
    await p.screenshot({ path: file(name), fullPage: true, clip: { x: 0, y: Math.max(0, box.y - 14), width: 390, height: box.h + 28 } });
  };

  await wait(500); await p.screenshot({ path: file('envelope') });
  await tap('.hero-go'); await wait(1400);
  await p.evaluate(() => window.scrollTo(0, 0));
  await el('weight', '.weigh');
  await tap('[data-act="wSave"]'); await wait(800);
  await el('result', '.card');
  await p.addStyleTag({ content: '.card { box-shadow: none !important; filter: none !important; }' }); // 위 카드의 그림자가 아래 사진에 묻지 않게
  await span('checks', '.wrow', '.checks');
  await tap('[data-act="judge"][data-v="done"]'); await wait(900);
  await p.evaluate(() => { const s = [...document.querySelectorAll('.sec')].find((x) => x.textContent.includes('내일 미션')); s.id = 'g-next'; });
  await span('seal', '#g-next', '[data-act="seal"]');
  await p.evaluate(() => { ui.tab = 'me'; render(); }); // 탭 줄은 사진에서 가려 두었으므로 바로 옮긴다
  await p.evaluate(() => window.scrollTo(0, 0)); await wait(700); await p.screenshot({ path: file('stats') });
  await p.evaluate(() => { ui.open = 'backup'; render(); }); await wait(300);
  await p.evaluate(() => { document.querySelector('[data-k="backup"]').closest('.fold').id = 'g-backup'; });
  await el('backup', '#g-backup');
  console.log('ERRS', JSON.stringify(errs));
  await b.close();
})();
