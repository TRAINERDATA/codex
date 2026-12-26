// 바통 자동 점검. 열흘을 사람처럼 눌러 보고(아침: 열기, 체중 / 밤: 결과, 독서, 체크, 봉인), 저장·병합·백업·오프라인을 확인한다.
// 준비: 한 단계 위 폴더(index.html이 있는 곳)에서 로컬 서버를 연다.  python3 -m http.server 8771
// 실행: node sim.js [URL]   기본 http://localhost:8771/index.html   끝에 ERRS []가 나오면 통과.
const { chromium } = require('playwright');
const URL = process.argv[2] || 'http://localhost:8771/index.html';
// 되돌리기 어려운 버튼은 화면이 바뀐 직후 350ms 동안 눌리지 않는다(index.html의 GUARDED). 그래서 누르기 전에 기다린다.
const GUARDED = new Set(['judge', 'seal', 'reset', 'startFresh', 'mDrop', 'cDel', 'wSave', 'rDone', 'bFinish', 'bShelve', 'bResume', 'bUndo', 'bDel', 'gClear']);
(async () => {
  const b = await chromium.launch();
  const errs = [];
  const expect = (cond, msg) => { if (!cond) errs.push('FAIL ' + msg); };
  const watch = (p, tag) => { p.on('pageerror', e => errs.push('PAGEERR ' + tag + ' ' + e.message)); p.on('console', m => m.type() === 'error' && errs.push('CONSOLE ' + tag + ' ' + m.text())); return p; };
  const mk = async (opts) => { const c = await b.newContext(Object.assign({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' }, opts)); return watch(await c.newPage(), ''); };
  const on = (p) => ({
    p,
    act: async (a, extra = '') => { if (GUARDED.has(a)) await p.waitForTimeout(380); await p.click(`[data-act="${a}"]${extra}`); },
    has: (sel) => p.$(sel),
    text: (sel) => p.textContent(sel),
    tab: (t) => p.click(`[data-act="tab"][data-tab="${t}"]`),
    ev: (fn, arg) => p.evaluate(fn, arg),
  });
  // 날짜 테스트 값을 정해서 원하는 날로 간다(md는 '12-31' 꼴, addYear만큼 뒤 해).
  const goDate = async (p, md, addYear) => { await p.evaluate(([md, addYear]) => { const y = +today().slice(0, 4) + addYear; localStorage.setItem('baton.debugOffset', String(debugOffset() + diffDays(today(), y + '-' + md))); }, [md, addYear]); await p.reload(); };
  const setRuler = (p, id, px) => p.evaluate(([id, px]) => { const r = document.getElementById(id); r.scrollLeft = px; r.dispatchEvent(new Event('scroll')); }, [id, px]);

  /* ---------- 1. 열흘 ---------- */
  const p = await mk(); await p.goto(URL);
  // 열흘은 다음 화요일에 시작한다. 그러면 월요일은 이레째 한 번뿐이고 마지막 날은 목요일이라, 시작 요일에 따라 알림 칸이 달라지지 않는다.
  await p.evaluate(() => { localStorage.setItem('baton.debugOffset', String((9 - parse(today()).getDay()) % 7)); }); await p.reload(); await p.evaluate(() => document.fonts.ready);
  const { act, has, text, tab, ev } = on(p);
  const nextDay = async () => { await tab('me'); if (!(await has('[data-act="dbg"]'))) await act('fold', '[data-k="test"]'); await act('dbg', '[data-n="1"]'); await tab('today'); };
  const kg = (v) => setRuler(p, 'ruler', Math.round((v - 30) * 10 * 8));
  // 이 점검을 1월 첫 주에 걸쳐 돌리면 새해 독서 목표가 알림 칸을 먼저 차지한다. 사람처럼 하나 고르고 지나간다.
  const answerGoal = async () => { if (await has('.nudge [data-act="goal"]')) await act('goal', '[data-n="12"]'); };
  const page = (n) => setRuler(p, 'pruler', n * 8);
  const verdicts = ['done', 'fail', 'half', 'done', 'done', 'fail', 'done', 'done', 'done'];
  expect(await has('.intro'), 'intro on first open');
  expect(await has('#weight') && !(await has('#ruler')), 'first weight is typed once');
  expect((await p.$$('#tabs .tab')).length === 5, 'five tabs');
  let typed = 0;
  for (let d = 0; d < 10; d++) {
    if (d > 0) {
      await nextDay();
      if (d === 5) continue; // 하루 건너뜀
      expect(await has('.env.is-live'), 'no envelope day ' + d);
      expect(!(await has('.card')) && !(await has('#ruler')) && !(await has('.checks')), 'envelope should be alone day ' + d);
      if (d === 6) expect(/\d+월 \d+일 봉인/.test(await text('.hero-cap')), 'late label day 6');
      if (d === 1) expect((await text('.hero-cap')) === '어젯밤 봉인', 'label day 1');
      await act('open'); await p.waitForSelector('.card');
      expect(!(await has('.checks')) && !(await has('[data-act="rEdit"]')), 'morning shows only card and weight day ' + d);
    }
    // 체중
    if (d === 0) { await act('wSave'); expect(await has('#weight'), 'empty first weight rejected'); await p.fill('#weight', '80'); await act('wSave'); typed++; }
    else if (d === 1) { expect(await has('#ruler'), 'ruler from day 2'); await kg(79.8); expect((await text('#wVal')) === '79.8', 'ruler readout'); await act('wSave'); expect(await ev(() => S.days[today()].weight === 79.8), 'ruler weight'); }
    else if (d === 3) await act('wSkip');
    else if (d === 4) { // 숫자를 눌러 직접 입력
      await act('wType'); await p.fill('#weight', '9x'); await act('wSave'); typed++;
      expect((await text('#toast')).includes('사이 숫자'), 'typed weight validation'); expect(await has('#weight'), 'still typing after bad weight');
      await p.fill('#weight', '78,9'); await p.press('#weight', 'Enter');
      expect(await ev(() => S.days[today()].weight === 78.9), 'typed weight saved by Enter');
    } else {
      const before = await ev(() => wStart(today()));
      await act('wStep', '[data-d="-1"]'); await act('wStep', '[data-d="-1"]'); await act('wStep', '[data-d="-1"]'); if (d % 2) await act('wStep', '[data-d="1"]');
      await act('wSave');
      const w = await ev(() => S.days[today()].weight);
      expect(Math.abs(w - (before - (d % 2 ? 0.2 : 0.3))) < 0.001, `step weight day ${d}: ${before} -> ${w}`);
    }
    expect(!(await has('#ruler')) && await has('.wrow[data-act="wEdit"]') && await has('.checks'), 'weight collapses, checks appear day ' + d);
    // 결과
    if (d > 0) {
      expect(await has('[data-act="judge"]'), 'no result buttons day ' + d);
      expect(!(await has('[data-act="seal"]')), 'composer before result day ' + d);
      const v = verdicts[d - 1], shown = await text(`[data-act="judge"][data-v="${v}"] span`), s0 = await ev(() => totalScore());
      if (d === 3) { // 같은 자리를 두 번 두드려도 새로 나타난 봉인 버튼이 눌리지 않는다
        await p.waitForTimeout(380);
        const fell = await ev((v) => { document.querySelector(`[data-act="judge"][data-v="${v}"]`).click(); const s = document.querySelector('[data-act="seal"]'); if (s) s.click(); return !s || !!S.envelopes['env-' + addDays(today(), 1)]; }, v);
        expect(!fell, 'double tap fell through to seal');
      } else await act('judge', `[data-v="${v}"]`);
      const got = await ev((s0) => totalScore() - s0, s0);
      expect(shown.replace('\u2212', '-').replace('+', '') === String(got), `button said ${shown}, awarded ${got}`);
      if (d === 2) { await act('unjudge'); expect(await has('[data-act="judge"]'), 'undo returns buttons'); expect(!(await has('[data-act="seal"]')), 'composer hidden after undo'); await act('judge', `[data-v="${v}"]`); }
    }
    // 독서
    if (d === 0) {
      expect((await text('.wrow[data-tab="read"]')).includes('읽을 책 정하기'), 'no book row'); await p.click('.wrow[data-tab="read"]');
      await act('bSave'); expect(!(await ev(() => activeBook())), 'empty title rejected');
      await p.fill('#bTitle', '첫 <b>책</b>'); await p.fill('#bPages', 'abc'); await act('bSave'); expect((await text('#toast')).includes('쪽수는'), 'bad pages rejected');
      await p.fill('#bPages', '120'); await p.press('#bPages', 'Enter'); typed++;
      expect(await ev(() => { const k = activeBook(); return !!k && k.pages === 120 && k.startedOn === today(); }), 'book added');
      await tab('today'); expect(await has('[data-act="rEdit"]'), 'reading row');
    } else if (d === 1) {
      await act('rEdit'); expect(await has('#pruler'), 'page ruler'); expect(await ev(() => document.getElementById('pruler').getAttribute('aria-valuemax') === '120'), 'ruler ends at last page');
      await page(30); expect((await text('#pVal')) === '30', 'page readout'); await act('rStep', '[data-d="1"]'); await act('rStep', '[data-d="1"]');
      await act('rSave'); expect(await ev(() => Object.values(S.days[today()].reads).join() === '32' && readLog().by[today()] === 32), 'pages saved');
      expect((await text('[data-act="rEdit"]')).includes('+32'), 'row shows pages read today');
      await act('rEdit'); await page(90); await act('rCancel'); expect(await ev(() => Object.values(S.days[today()].reads).join() === '32'), 'cancel keeps page');
    } else if (d === 2) {
      await act('rEdit'); await page(50); await act('rSave'); expect(await ev(() => readLog().by[today()] === 18), 'pages are the difference');
      await act('rEdit'); await page(60); await act('rSave'); expect(await ev(() => readLog().by[today()] === 28), 'same-day correction');
    } else if (d === 4) { await act('rEdit'); await page(90); await act('rSave'); expect((await text('#toast')) === '오늘 30쪽', 'reading toast'); }
    else if (d === 6) { // 마지막 쪽까지 가면 다 읽은 책이 된다
      await act('rEdit'); await page(9999); expect((await text('#pVal')) === '120', 'ruler stops at last page'); await act('rSave');
      expect(await ev(() => !activeBook() && Object.values(S.books)[0].finishedOn === today()), 'book finished at last page');
      expect((await text('.wrow[data-tab="read"]')).includes('읽을 책 정하기'), 'row asks for next book');
    } else if (d === 7) { // 쪽수를 모르는 책
      await p.click('.wrow[data-tab="read"]'); await p.fill('#bTitle', '둘째 책'); await act('bSave'); typed++;
      await act('bEdit'); expect((await p.inputValue('#bTitle')) === '둘째 책', 'edit prefilled'); await act('bEditCancel');
      await tab('today'); await act('rEdit'); expect(await ev(() => document.getElementById('pruler').getAttribute('aria-valuemax') === '2000'), 'open-ended ruler'); await page(15); await act('rSave');
    } else if (d === 8) {
      await tab('read'); await act('bFinish'); expect(await ev(() => Object.values(S.books).filter(k => k.finishedOn).length === 2), 'finish by button');
      expect((await p.$$('.memos .memo')).length === 2, 'finished list'); await tab('today');
    }
    // 체크
    await act('check', '[data-k="dinner"][data-o="' + ['diet', 'half', 'full'][d % 3] + '"]');
    await act('check', '[data-k="move"][data-o="swim"]'); if (d % 2) await act('check', '[data-k="move"][data-o="gym"]');
    await act('check', '[data-k="spend"][data-o="' + ['zero', 'need', 'impulse'][(d + 1) % 3] + '"]');
    if (d !== 7) await act('check', '[data-k="study"][data-o="' + ['none', '20', '60'][d % 3] + '"]');
    if (d === 1) { await act('check', '[data-k="dinner"][data-o="half"]'); expect(await ev(() => S.days[today()].checks.dinner === null), 'chip untoggle'); await act('check', '[data-k="dinner"][data-o="half"]'); }
    // 내일 봉투. 아무것도 고르지 않아도 미션과 확률이 골라져 있다.
    expect(await has('[data-act="seal"]:not(:disabled)') && await has('.pick.is-on') && await has('.odd.is-on'), 'defaults preselected day ' + d);
    let want = null;
    if (d === 0) want = await ev(() => { const c = dealCards(today(), 0); return { text: c[dayNum(today()) % c.length].text, prob: 50 }; });
    else if (d === 7) want = await ev(() => { const c = dealCards(today(), 0); return { text: c[dayNum(today()) % c.length].text, prob: lastProb() }; });
    else if (d === 2) {
      await act('own'); expect(await has('[data-act="seal"]:disabled'), 'empty own mission cannot be sealed');
      await p.fill('#own', '직접 쓴 <b>미션</b>'); typed++; await p.press('#own', 'Enter'); expect(!(await ev(() => sealedOn(today()))), 'Enter in the mission field must not seal');
      await act('ownCat', '[data-c="돈"]'); await act('prob', '[data-p="90"]');
    } else { if (d === 3) await act('reroll'); await act('pick', `[data-i="${d % 3}"]`); await act('prob', `[data-p="${[10, 30, 50, 70, 90][d % 5]}"]`); }
    if (d === 1) { await act('note'); await p.fill('#msg', '저녁 식당 앞에서 3초만'); typed++; await p.press('#msg', 'Enter'); expect(!(await ev(() => sealedOn(today()))), 'Enter in the note field must not seal'); }
    await act('seal');
    expect(await has('.hero.is-sealed') && await has('.env.is-night'), 'not sealed day ' + d);
    if (want) expect(await ev((w) => { const e = sealedOn(today()); return e.challenge.text === w.text && e.prob === w.prob; }, want), 'default seal day ' + d);
    if (d === 1) { // 다시 고르기
      expect(await ev(() => sealedOn(today()).message === '저녁 식당 앞에서 3초만'), 'note saved');
      await act('reseal'); expect((await text('.pick.is-on .pick-t')) === await ev(() => sealedOn(today()).challenge.text) && (await text('.odd.is-on')) === '30', 'reseal restores the choice');
      await act('resealCancel'); expect(await has('.hero.is-sealed'), 'reseal cancel');
      await act('reseal'); await act('pick', '[data-i="2"]'); await act('prob', '[data-p="50"]'); await act('seal');
      expect(await ev(() => { const e = S.envelopes['env-' + addDays(today(), 1)]; return e.prob === 50 && Object.keys(S.envelopes).length === 2; }), 'reseal overwrote');
      // 내 미션: 오늘 나온 미션은 바뀌지 않는다
      await tab('me'); await act('fold', '[data-k="cards"]');
      const before = await ev(() => JSON.stringify(dealCards(today(), 0)));
      await p.fill('#cText', '내 미션'); await act('cCat', '[data-c="공부"]'); await act('cAdd');
      expect(before === await ev(() => JSON.stringify(dealCards(today(), 0))), 'custom mission re-dealt today');
      expect(await ev(() => Object.values(S.custom)[0].cat === '공부'), 'custom mission cat');
      await p.fill('#cText', '지울 미션'); await act('cAdd'); const cid = await ev(() => Object.values(S.custom).find(c => c.text === '지울 미션').id);
      await act('cDel', `[data-id="${cid}"]`); expect(await ev((id) => !S.custom[id].deleted, cid), 'first mission delete tap only asks');
      await act('cDel', `[data-id="${cid}"]`); expect(await ev((id) => S.custom[id].deleted, cid) && (await text('#toast')) === '삭제했어요', 'second tap deletes the mission');
      await tab('memo'); await p.fill('#memoNew', '메모 하나 <script>x</script>'); await act('mAdd'); await p.fill('#memoNew', '메모 둘'); await p.press('#memoNew', 'Enter');
      expect(await ev(() => aliveMemos().length === 2), 'two memos');
      await act('mix'); expect(await has('.mix'), 'mix shown'); await act('mixSave'); expect(await ev(() => aliveMemos().length === 3), 'mix saved');
      await tab('today');
    }
    if (d === 4) { // 메모가 3일 뒤 오늘 화면에 뜬다
      // 알림은 하루에 하나다. 봉투가 다섯 개째라 백업 알림이 먼저 나오고, 백업을 하고 나면 그 자리에 메모가 나온다.
      await answerGoal();
      expect(await has('.nudge [data-act="copyBackup"]') && (await p.$$('.nudge')).length === 1, 'one nudge at a time, backup first: ' + await ev(() => envelopes().length));
      await ev(() => { localStorage.setItem('baton.backupOn', today()); render(); });
      expect(await has('.nudge [data-act="mKeep"]') && (await p.$$('.nudge')).length === 1, 'memo nudge on day 4'); await act('mKeep'); expect(await ev(() => Object.values(S.memos).some(m => m.reviews.length === 1 && m.nextReview === addDays(today(), 7))), 'keep -> 7 days');
      await act('mDrop'); expect(await ev(() => aliveMemos().length === 2), 'drop');
      await ev(() => { localStorage.removeItem('baton.backupOn'); render(); }); // 뒤의 백업 점검을 위해 되돌려 둔다
      await act('wEdit'); expect(await has('#ruler'), 'edit weight reopens ruler'); await act('wSkip'); expect(await ev(() => S.days[today()].weight === 78.9), 'cancel edit keeps weight');
    }
  }
  expect(typed === 6, 'typing only in optional places, the first weight and book titles: ' + typed);
  for (const t of ['book', 'read', 'memo', 'me']) await tab(t);
  const st = await ev(() => ({ score: totalScore(), streak: streak(today()), stats: stats(), calib: calibLine(), weights: weights().map(w => w.weight), read: Object.values(readLog().by), backup: backupText(),
    xss: document.body.innerHTML.includes('<script>x') || document.body.innerHTML.includes('<b>미션') || document.body.innerHTML.includes('<b>책') }));
  console.log(JSON.stringify({ ...st, backup: st.backup.length }));
  expect(!st.xss, 'xss');
  expect(st.read.join() === '32,28,30,30,15', 'pages per day: ' + st.read.join());
  // 백업 알림과 백업 날짜
  await tab('today'); await answerGoal(); expect(await has('.nudge [data-act="copyBackup"]') && (await p.$$('.nudge')).length === 1, 'backup nudge after 5 envelopes');
  await tab('me'); await act('fold', '[data-k="backup"]'); expect((await text('[data-k="backup"] small')) === '안 함', 'backup never');
  const dl = p.waitForEvent('download').catch(() => null); await act('download'); await dl;
  expect(await ev(() => backupAge(today()) === 0), 'backup date recorded'); await tab('today'); expect(!(await has('.nudge [data-act="copyBackup"]')), 'nudge gone after backup');
  // 긴 제목, 좁은 화면
  await ev(() => { put('books', { id: 'long', title: '아주 긴 제목의 책 '.repeat(6).trim().slice(0, 60), pages: 1234, startedOn: today(), finishedOn: null, deleted: false }); render(); });
  await act('rEdit');
  for (const w of [320, 360, 390, 430]) { await p.setViewportSize({ width: w, height: 800 }); for (const t of ['today', 'book', 'read', 'memo', 'me']) { await tab(t); const sw = await ev(() => document.documentElement.scrollWidth); expect(sw <= w, `overflow ${t}@${w}: ${sw}`); } }
  await p.setViewportSize({ width: 390, height: 844 });
  // 누르는 곳은 44px 이상
  const small = () => ev(() => [...document.querySelectorAll('button, [role=slider], input:not([type=file]), textarea')].filter(el => { const r = el.getBoundingClientRect(); return r.width && (r.height < 44 || r.width < 40); }).map(el => (el.dataset.act || el.id) + ':' + Math.round(el.getBoundingClientRect().width) + 'x' + Math.round(el.getBoundingClientRect().height)));
  await tab('today'); await nextDay(); await act('open'); await p.waitForSelector('.card');
  let tiny = await small(); await act('wSkip'); await act('rEdit'); tiny = tiny.concat(await small());
  for (const t of ['book', 'read', 'memo', 'me']) { await tab(t); tiny = tiny.concat(await small()); }
  for (const k of ['cards', 'backup', 'test']) { await act('fold', `[data-k="${k}"]`); tiny = tiny.concat(await small()); }
  expect(!tiny.length, 'small targets: ' + [...new Set(tiny)].join(' '));
  // 초기화는 보관본을 남긴다
  await act('reset'); expect(await ev(() => Object.keys(S.envelopes).length > 0), 'first reset tap only asks'); await act('reset');
  expect(await ev(() => !Object.keys(S.envelopes).length && localStorage.getItem('baton.rescue').includes('"env-')), 'reset keeps a rescue copy');
  await tab('me'); await act('fold', '[data-k="backup"]'); expect(await has('[data-act="copyRaw"]'), 'rescue copy offered');
  await p.fill('#importBox', await ev(() => rescueText())); await act('import'); expect(await ev(() => Object.keys(S.envelopes).length >= 9), 'rescue restores');

  /* ---------- 2. 새해 독서 ---------- */
  const q = on(await mk()); await q.p.goto(URL); await goDate(q.p, '12-31', 0);
  const Y1 = await q.ev(() => String(+today().slice(0, 4) + 1));
  await q.tab('read');
  expect(await q.has(`[data-act="goal"][data-y="${Y1}"]`) && !(await q.has(`[data-act="goal"]:not([data-y="${Y1}"])`)), 'December asks only for next year');
  await q.act('goal', `[data-y="${Y1}"][data-n="12"]`); expect(await q.ev((y) => S.goals['read-' + y].books === 12, Y1) && await q.has('.opt.is-on[data-n="12"]'), 'goal saved');
  await q.p.fill('#bTitle', '해를 넘기는 책'); await q.p.fill('#bPages', '100'); await q.act('bSave');
  await q.tab('today'); await q.p.fill('#weight', '75'); await q.act('wSave'); await q.act('rEdit'); await setRuler(q.p, 'pruler', 40 * 8); await q.act('rSave');
  await goDate(q.p, '01-01', 1);
  expect(await q.ev((y) => today() === y + '-01-01', Y1), 'moved to Jan 1');
  expect(!(await q.has('.nudge [data-act="goal"]')), 'no goal nudge when the goal is set');
  await q.tab('read'); expect((await q.text('.sec-head h2')) === Y1 + '년 독서' && (await q.text('.total')).replace(/\s/g, '') === '0/12권' && (await q.p.$$('.shelf i')).length === 12, 'new year starts at 0 of 12');
  expect(await q.ev((y) => { const r = readYear(y, readLog()); return r.pages === 0 && r.days === 0; }, Y1), 'last year pages are not counted');
  await q.tab('today'); await q.act('rEdit'); await setRuler(q.p, 'pruler', 100 * 8); await q.act('rSave');
  expect(await q.ev((y) => { const r = readYear(y, readLog()); return r.pages === 60 && r.days === 1 && r.books.length === 1; }, Y1), 'new year counts from Jan 1');
  await q.tab('read'); expect((await q.p.$$('.shelf i.on')).length === 1, 'shelf fills');
  await q.act('goalEdit'); await q.act('goal', `[data-y="${Y1}"][data-n="24"]`); expect((await q.p.$$('.shelf i')).length === 24, 'goal can be changed');
  const q2 = on(await mk()); await q2.p.goto(URL); await goDate(q2.p, '01-02', 1);
  expect(await q2.has(`.nudge [data-act="goal"][data-y="${Y1}"]`), 'first week of January asks for a goal'); await q2.act('goal', '[data-n="6"]');
  expect(!(await q2.has('.nudge [data-act="goal"]')) && await q2.ev((y) => S.goals['read-' + y].books === 6, Y1), 'nudge answers and leaves');
  const q3 = on(await mk()); await q3.p.goto(URL); await goDate(q3.p, '01-08', 1);
  expect(!(await q3.has('.nudge [data-act="goal"]')), 'no nudge after the first week'); await q3.tab('read'); expect(await q3.has(`[data-act="goal"][data-y="${Y1}"]`), 'read tab still asks');

  /* ---------- 2-1. 책 여러 권: 덮어 두기, 다시 읽기, 되돌리기, 삭제 ---------- */
  const m = on(await mk()); await m.p.goto(URL);
  const pg = (n) => setRuler(m.p, 'pruler', n * 8);
  const bid = (t) => m.ev((t) => Object.values(S.books).find(k => k.title === t).id, t);
  await m.tab('read'); await m.p.fill('#bTitle', '가'); await m.p.fill('#bPages', '300'); await m.p.fill('#bFrom', '400'); await m.act('bSave');
  expect(!(await m.ev(() => activeBook())), 'start page past the last page rejected');
  await m.p.fill('#bFrom', '100'); await m.act('bSave'); expect((await m.text('#toast')) === '시작했어요', 'new book toast');
  const A = await bid('가');
  await m.tab('today'); expect((await m.text('[data-act="rEdit"]')).includes('100쪽'), 'starts from the page already read');
  await m.act('rEdit'); expect((await m.text('.weigh.is-read .weigh-val')).replace(/\s/g, '') === '100/300쪽', 'ruler label'); await pg(130); await m.act('rSave');
  expect((await m.text('#toast')) === '오늘 30쪽' && await m.ev(() => readLog().by[today()] === 30), 'pages before the app are not counted as today');
  await m.tab('read'); await m.act('bShelve'); expect(!(await m.ev(() => activeBook())) && (await m.text('.memos')).includes('130 / 300쪽') && await m.has('#bTitle'), 'shelved book stays in sight');
  await m.p.fill('#bTitle', '나'); await m.act('bSave'); const B = await bid('나');
  await m.tab('today'); await m.act('rEdit'); await pg(20); await m.act('rSave');
  expect(await m.ev(() => Object.keys(S.days[today()].reads).length === 2 && readLog().by[today()] === 50), 'two books on one day are both counted');
  await m.tab('read'); await m.act('bEdit'); await m.act('bResume', `[data-id="${A}"]`); // 고치기를 열어 둔 채 다른 책으로 옮긴다
  expect(!(await m.has('#bTitle')) && await m.ev(([a, b]) => S.books[a].title === '가' && S.books[b].title === '나', [A, B]), 'edit form closes when the active book changes');
  expect(await m.ev(([a, b]) => activeBook().id === a && S.books[b].paused && pageNow(S.books[a], today()).at === 130, [A, B]), 'resume keeps the page and shelves the other');
  await m.tab('today'); expect((await m.text('[data-act="rEdit"]')).includes('130쪽') && (await m.text('[data-act="rEdit"]')).includes('+30'), 'row follows the resumed book');
  await m.ev(() => { localStorage.setItem('baton.debugOffset', String(debugOffset() + 1)); }); await m.p.reload(); // 다음 날
  await m.act('rEdit'); await pg(150); await m.act('rSave'); expect(await m.ev(() => readLog().by[today()] === 20), 'resumed book counts only new pages');
  await m.tab('read'); await m.act('bFinish'); expect(await m.ev((a) => S.books[a].finishedOn === today() && S.days[today()].reads[a] === 300 && readLog().by[today()] === 170, A), 'finish logs the last pages');
  await m.act('bUndo', `[data-id="${A}"]`); expect(await m.ev((a) => !S.books[a].finishedOn && S.books[a].reopenedOn === today() && activeBook().id === a && S.days[today()].reads[a] === 150 && readLog().by[today()] === 20, A), 'undo puts the page back');
  // 되돌린 책을 옛 사본이 다시 '다 읽음'으로 만들지 않는다
  await m.ev((a) => { importBackup(JSON.stringify({ schemaVersion: 1, books: { [a]: Object.assign({}, S.books[a], { finishedOn: today(), reopenedOn: null, updatedAt: 5 }) } })); }, A);
  await m.p.reload(); expect(await m.ev((a) => !S.books[a].finishedOn, A), 'old finished copy overrode the undo');
  // 삭제는 두 번 눌러야 한다
  await m.tab('read'); await m.act('bDel', `[data-id="${B}"]`); expect(await m.ev((b) => !S.books[b].deleted, B) && (await m.text(`[data-act="bDel"][data-id="${B}"]`)) === '한 번 더 누르면 삭제', 'first delete tap only asks');
  await m.tab('today'); await m.tab('read'); expect((await m.text(`[data-act="bDel"][data-id="${B}"]`)) === '삭제', 'leaving cancels the delete');
  await m.act('bDel', `[data-id="${B}"]`); await m.act('bDel', `[data-id="${B}"]`);
  expect(await m.ev((b) => S.books[b].deleted && Object.values(readLog().by).join() === '30,20', B) && (await m.text('#toast')) === '삭제했어요', 'second tap deletes and its pages leave the totals');
  // 전체 쪽수를 모르는 책은 쪽을 적으면서 다 읽음으로
  await m.act('bShelve'); await m.p.fill('#bTitle', '다'); await m.act('bSave'); const C = await bid('다');
  await m.tab('today'); await m.act('rEdit'); await pg(40); await m.act('rDone');
  expect(await m.ev((c) => S.books[c].finishedOn === today() && S.days[today()].reads[c] === 40, C), 'finish from the ruler for a book without a page count');
  await m.ev((ids) => { for (const id of ids) put('books', Object.assign(S.books[id], { title: '아주 긴 제목의 책 '.repeat(6).trim().slice(0, 60) })); render(); }, [A, C]);
  for (const w of [320, 390]) { await m.p.setViewportSize({ width: w, height: 800 }); await m.tab('read');
    expect(await m.ev(() => document.documentElement.scrollWidth <= innerWidth), 'book lists overflow at ' + w);
    await m.act('bDel', `[data-id="${A}"]`); expect(await m.ev(() => document.documentElement.scrollWidth <= innerWidth), 'armed delete row overflows at ' + w); await m.tab('read'); }
  // 첫 버전의 '그만 읽기'(지움 표시만 있는 읽던 책)는 덮어 둔 책으로 되살아난다. 그다음 버전에서 지운 책(덮어 둔 책, 다 읽은 책)은 지운 대로 있고 쪽수도 빠진다.
  await m.ev(() => { importBackup(JSON.stringify({ schemaVersion: 1, books: { old1: { id: 'old1', title: '그만둔 책', pages: 200, startedOn: '2019-03-01', finishedOn: null, deleted: true, updatedAt: 4 }, old2: { id: 'old2', title: '지운 책', pages: 100, startedOn: '2019-03-01', finishedOn: '2019-03-09', deleted: true, updatedAt: 4 },
      old3: { id: 'old3', title: '덮어 두고 지운 책', pages: 100, startedOn: '2019-03-01', finishedOn: null, paused: true, deleted: true, updatedAt: 4 } },
    days: { '2019-03-02': { id: '2019-03-02', read: { book: 'old1', page: 40 }, updatedAt: 4 }, '2019-03-05': { id: '2019-03-05', read: { book: 'old3', page: 30 }, updatedAt: 4 }, '2019-03-09': { id: '2019-03-09', read: { book: 'old2', page: 100 }, updatedAt: 4 } } })); });
  // 같은 날 되돌렸다가 다시 다 읽은 책은 옛 사본이 되돌리지 못하고, 나중에 지운 책은 옛 '다 읽음' 사본이 되살리지 못한다
  await m.ev(() => { const t = today(), k = { id: 'same1', title: '같은 날', startedOn: t };
    importBackup(JSON.stringify({ schemaVersion: 1, books: { same1: Object.assign({ finishedOn: t, reopenedOn: null, updatedAt: 20 }, k), gone1: { id: 'gone1', title: '지운 책 둘', startedOn: t, paused: true, deleted: true, deletedOn: t, updatedAt: 20 } } }));
    importBackup(JSON.stringify({ schemaVersion: 1, books: { same1: Object.assign({ finishedOn: null, reopenedOn: t, paused: true, updatedAt: 10 }, k), gone1: { id: 'gone1', title: '지운 책 둘', startedOn: t, finishedOn: t, updatedAt: 10 } } })); });
  expect(await m.ev(() => S.books.same1.finishedOn === today() && S.books.gone1.deleted), 'older copies overrode a later finish or a later delete');
  // 이름이 내장 속성과 겹치는 id, 없는 날짜는 받지 않고, 가져오기가 멈추지 않는다
  await m.ev(() => { importBackup(JSON.stringify({ schemaVersion: 1, books: { constructor: { id: 'constructor', title: 'x', startedOn: '2019-01-01' } }, days: { '0026-12-20': { id: '0026-12-20', weight: 70 }, '2019-02-31': { id: '2019-02-31', weight: 70 } }, unread: { constructor: { foo: { id: 'foo' } }, u1: 'str' } })); });
  expect(await m.ev(() => !own(S.books, 'constructor') && !S.days['0026-12-20'] && !S.days['2019-02-31'] && typeof Object.foo === 'undefined' && S.unread.books.constructor.title === 'x'), 'odd ids and impossible dates go to unread');
  await m.tab('book'); expect((await m.p.$$('.log-row')).length > 0, 'log still renders');
  expect(await m.ev(() => { const by = readLog().by, shelf = shelvedBooks().map(b => b.id);
    return !S.books.old1.deleted && S.books.old1.paused && shelf.includes('old1') && by['2019-03-02'] === 40 && S.books.old2.deleted && by['2019-03-09'] === undefined && S.books.old3.deleted && !shelf.includes('old3') && by['2019-03-05'] === undefined; }), 'a book dropped by the first version comes back; books deleted later stay deleted and uncounted');
  // 옛 모양(read 한 칸)은 reads로 옮겨지고, 두 기기의 책별 기록은 합쳐진다
  await m.ev(() => { importBackup(JSON.stringify({ schemaVersion: 1, days: { '2019-05-05': { id: '2019-05-05', read: { book: 'kk', page: 7 }, updatedAt: 3 }, [today()]: { id: today(), reads: { other: 9 }, checks: {}, updatedAt: Date.now() + 1e9 } } })); });
  expect(await m.ev(([a, c]) => S.days['2019-05-05'].reads.kk === 7 && !('read' in S.days['2019-05-05']) && S.days[today()].reads.other === 9 && S.days[today()].reads[a] === 150 && S.days[today()].reads[c] === 40, [A, C]), 'legacy read converted, per-book pages merged');
  // 한 날에 옛 모양과 새 모양이 같이 있으면 같은 책은 더 뒤쪽을 남긴다
  await m.ev(() => { importBackup(JSON.stringify({ schemaVersion: 1, books: { bk2: { id: 'bk2', title: '두 모양', startedOn: '2019-01-01', updatedAt: 3 } },
    days: { '2019-01-02': { id: '2019-01-02', reads: { bk2: 50 }, read: { book: 'bk2', page: 80 }, updatedAt: 3 }, '2019-01-03': { id: '2019-01-03', reads: { bk2: 90 }, read: { book: 'bk2', page: 85 }, updatedAt: 3 }, '2019-01-04': { id: '2019-01-04', reads: { other2: 5 }, read: { book: 'bk2', page: 95 }, updatedAt: 3 } } })); });
  expect(await m.ev(() => { const d = S.days, by = readLog().by; return d['2019-01-02'].reads.bk2 === 80 && d['2019-01-03'].reads.bk2 === 90 && d['2019-01-04'].reads.bk2 === 95 && d['2019-01-04'].reads.other2 === 5 && !('read' in d['2019-01-02']) && by['2019-01-02'] === 80 && by['2019-01-03'] === 10 && by['2019-01-04'] === 10; }), 'a day with both shapes keeps the further page: ' + await m.ev(() => JSON.stringify([S.days['2019-01-02'], S.days['2019-01-03'], S.days['2019-01-04'], readLog().by['2019-01-04']])));
  // 새 쪽에서 끈 체크는 옛 사본이 되살리지 못한다. 새 쪽이 건드리지 않은 항목은 옛 사본에서 온다.
  await m.ev(() => { const d = '2019-06-01'; importBackup(JSON.stringify({ schemaVersion: 1, days: { [d]: { id: d, checks: { dinner: null, study: '20' }, updatedAt: 50 } } })); importBackup(JSON.stringify({ schemaVersion: 1, days: { [d]: { id: d, checks: { dinner: 'full', spend: 'zero' }, updatedAt: 40 } } })); });
  expect(await m.ev(() => { const c = S.days['2019-06-01'].checks; return c.dinner == null && c.study === '20' && c.spend === 'zero'; }), 'a check turned off later stays off; untouched ones still merge');
  // 이 버전이 모르는 묶음은 지우지 않고 들고 다닌다
  await m.ev(() => { importBackup(JSON.stringify({ schemaVersion: 1, habits: { h1: { id: 'h1', name: '옛', updatedAt: 5 }, h2: { id: 'h2', updatedAt: 1 } }, theme: 'x', unread: { habits: { z: { id: 'z' } } } })); });
  await m.ev(() => { importBackup(JSON.stringify({ schemaVersion: 1, habits: { h1: { id: 'h1', name: '새', updatedAt: 9 }, h2: { id: 'h2', name: '더 옛', updatedAt: 0 } } })); addMemo('저장 한 번', today()); });
  await m.p.reload();
  expect(await m.ev(() => { const d = JSON.parse(localStorage.getItem('baton.v1')), out = JSON.parse(backupText()); return d.habits.h1.name === '새' && !d.habits.h2.name && d.theme === 'x' && d.unread.habits.z.id === 'z' && out.habits.h1.name === '새' && S.habits.h1.name === '새'; }), 'unknown collections are carried through save, reload and backup');
  expect((await m.ev(() => { try { importBackup('{"schemaVersion":2}'); return ''; } catch (e) { return e.message; } })).includes('새 버전'), 'newer backup is refused with a reason');
  // 마우스: 눈금을 휠과 끌기로 옮긴다
  const dk = on(await mk({ viewport: { width: 1100, height: 800 } })); await dk.p.goto(URL);
  await dk.p.fill('#weight', '80'); await dk.act('wSave'); await dk.act('wEdit'); await dk.p.waitForSelector('#ruler');
  const box = await dk.p.$eval('#ruler', (r) => { const b = r.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; });
  await dk.p.mouse.move(box.x, box.y); await dk.p.mouse.wheel(0, 90); await dk.p.waitForTimeout(150);
  expect((await dk.text('#wVal')) === '80.3', 'wheel moves the ruler: ' + await dk.text('#wVal'));
  await dk.p.mouse.down(); await dk.p.mouse.move(box.x - 80, box.y, { steps: 4 }); await dk.p.mouse.up(); await dk.p.waitForTimeout(150);
  expect((await dk.text('#wVal')) === '81.3', 'mouse drag moves the ruler: ' + await dk.text('#wVal'));

  /* ---------- 2-2. 체중 평균과 목표, 봉인 화면의 지난 결과, 사용법 ---------- */
  const g = on(await mk()); await g.p.goto(URL);
  expect(await g.has('.intro [data-act="guide"]'), 'intro links to the guide');
  const toastOf = () => g.text('#toast');
  // 기록이 하나뿐일 때는 평균이 없다: 저장하면 이전과 견준다
  await g.ev(() => { importBackup(JSON.stringify({ schemaVersion: 1, days: { [addDays(today(), -1)]: { id: addDays(today(), -1), weight: 80, updatedAt: 1 } } })); render(); });
  await g.act('wSave'); expect((await toastOf()) === '이전과 같아요' && await g.ev(() => weightTrend(today()).now === null), 'two readings: no average yet');
  expect(!((await g.text('.wrow-d').catch(() => '')) || '').startsWith('평균'), 'no average on the row yet');
  // 46일 동안 하루 0.1kg씩 내려가고 하루 걸러 0.4kg씩 흔들리는 기록
  await g.ev(() => { const days = {}; for (let i = 45; i >= 0; i--) { const d = addDays(today(), -i); days[d] = { id: d, weight: Math.round((90 - (45 - i) * 0.1 + (i % 2 ? 0.4 : -0.4)) * 10) / 10, updatedAt: Date.now() + 1000 }; }
    importBackup(JSON.stringify({ schemaVersion: 1, days })); render(); });
  const tr = await g.ev(() => weightTrend(today()));
  expect(tr.now != null && tr.span === 45 && tr.week != null && tr.month <= -2.6 && tr.month >= -3.0, 'differences from the averages a week and four weeks ago: ' + JSON.stringify(tr));
  expect(((await g.text('.wrow-d')) || '') === '평균 ' + tr.now.toFixed(1), 'today row shows the 7-day average');
  await g.act('wEdit'); await g.act('wSave'); expect((await toastOf()) === '7일 평균 ' + tr.now.toFixed(1) + 'kg', 'save toast speaks in the average: ' + await toastOf());
  await g.tab('me');
  expect((await g.text('.wstat.is-now small')) === '7일 평균' && (await g.p.$$('.wc-dot')).length === 28 && await g.has('.wc-key'), 'chart: average line, dots for the last 4 weeks');
  expect((await g.text('.wchart ~ .plain')).includes('4주 전보다 \u2212' + Math.abs(tr.month).toFixed(1) + 'kg'), 'four-week line: ' + await g.text('.wchart ~ .plain'));
  // 목표: 숫자로 한 번 적는다. 틀린 값은 받지 않는다.
  await g.act('gEdit'); expect(await g.ev(() => document.activeElement.id === 'gKg'), 'goal field focused');
  await g.p.fill('#gKg', '가나'); await g.act('gSave'); expect(await g.has('#gKg') && await g.ev(() => goalKg() === null), 'bad goal refused');
  await g.p.fill('#gKg', '80'); await g.p.press('#gKg', 'Enter');
  expect(await g.ev(() => S.prefs.weight.goal === 80 && S.prefs.weight.from === weightNow(today())) && !(await g.has('#gKg')) && (await g.text('[data-act="gEdit"]')).includes('목표 80.0'), 'goal saved with Enter');
  const wl = await g.text('.wchart ~ .plain');
  expect(wl.includes('목표까지 ' + (tr.now - 80).toFixed(1) + 'kg') && /이 속도면 (내년 )?\d+월쯤/.test(wl), 'distance and month: ' + wl);
  for (const w of [320, 390]) { await g.p.setViewportSize({ width: w, height: 800 }); await g.tab('me'); expect(await g.ev(() => document.documentElement.scrollWidth <= innerWidth), 'weight section overflows at ' + w); await g.act('gEdit'); expect(await g.ev(() => document.documentElement.scrollWidth <= innerWidth), 'goal form overflows at ' + w);
    await g.act('gClear'); expect(await g.ev(() => document.documentElement.scrollWidth <= innerWidth && goalKg() === 80), 'armed clear overflows at ' + w); await g.act('gCancel'); }
  // 목표를 지나면 닿았다고만 말한다. 반대 방향 목표에는 달을 말하지 않는다.
  await g.ev(() => { put('prefs', Object.assign(S.prefs.weight, { goal: 88, from: 90 })); render(); }); expect((await g.text('.wchart ~ .plain')).includes('목표 88.0kg에 닿았어요'), 'goal reached: ' + await g.text('.wchart ~ .plain'));
  await g.ev(() => { put('prefs', Object.assign(S.prefs.weight, { goal: 95, from: 90 })); render(); }); // 찌우는 목표인데 빠지는 중: 남은 무게만 말한다
  expect(/목표까지 \d+\.\dkg/.test(await g.text('.wchart ~ .plain')) && !(await g.text('.wchart ~ .plain')).includes('월쯤'), 'no month when moving away from the goal');
  await g.ev(() => { put('prefs', Object.assign(S.prefs.weight, { goal: 95, from: 97 })); render(); }); expect((await g.text('.wchart ~ .plain')).includes('목표 95.0kg에 닿았어요'), 'direction comes from the weight when the goal was set');
  await g.ev(() => { importBackup(JSON.stringify({ schemaVersion: 1, prefs: { weight: { id: 'weight', goal: 999, updatedAt: Date.now() + 5000 }, later: { id: 'later', x: 1, updatedAt: 5 } } })); render(); });
  expect(await g.ev(() => goalKg() === null && S.prefs.later.x === 1 && JSON.parse(backupText()).prefs.later.x === 1), 'bad goal value dropped, unknown settings carried');
  await g.act('gEdit'); await g.p.fill('#gKg', '82,5'); await g.act('gSave'); expect(await g.ev(() => goalKg() === 82.5), 'comma decimal');
  const moved = on(await mk()); await moved.p.goto(URL); const bk = await g.ev(() => backupText());
  await moved.ev((t) => { importBackup(t); }, bk); expect(await moved.ev(() => goalKg() === 82.5 && weights().length === 46), 'goal travels in the backup'); await moved.p.context().close();
  // 기록이 짧을 때: 일주일 전과의 차이만 말하고, 6주가 되기 전에는 목표에 닿는 달을 말하지 않는다
  const early = on(await mk()); await early.p.goto(URL);
  const series = (n, stamp) => early.ev(([n, stamp]) => { const days = {}; for (let i = n - 1; i >= 0; i--) { const d = addDays(today(), -i); days[d] = { id: d, weight: Math.round((90 - (n - 1 - i) * 0.1) * 10) / 10, updatedAt: stamp }; }
    importBackup(JSON.stringify({ schemaVersion: 1, days, prefs: { weight: { id: 'weight', goal: 80, from: 90, updatedAt: stamp } } })); ui.tab = 'me'; render(); }, [n, stamp]);
  await series(2, 5); expect(await early.ev(() => weightTrend(today()).now === null), 'two readings: no average');
  await series(3, 6); expect(await early.ev(() => { const t = weightTrend(today()); return t.now != null && t.week === null && t.month === null; }), 'three readings in a week make an average');
  await series(14, 7); let el = await early.text('.wchart ~ .plain');
  expect(/목표까지 \d+\.\dkg/.test(el) && el.includes('일주일 전보다 \u22120.7kg') && !el.includes('월쯤') && !el.includes('4주'), 'short record: the week difference only: ' + el);
  await series(40, 8); el = await early.text('.wchart ~ .plain');
  expect(el.includes('4주 전보다 \u22122.8kg') && !el.includes('일주일') && !el.includes('월쯤'), 'no month before six weeks: ' + el);
  await series(43, 9); el = await early.text('.wchart ~ .plain');
  expect(/이 속도면 (내년 )?\d+월쯤/.test(el), 'the month appears after six weeks: ' + el);
  const slope = (n, per, stamp) => early.ev(([n, per, stamp]) => { const days = {}; for (let i = n - 1; i >= 0; i--) { const d = addDays(today(), -i); days[d] = { id: d, weight: Math.round((95 - (n - 1 - i) * per) * 10) / 10, updatedAt: stamp }; }
    importBackup(JSON.stringify({ schemaVersion: 1, days })); const now = weightTrend(today()).now; put('prefs', Object.assign(S.prefs.weight, { goal: Math.round((now - 10) * 10) / 10, from: now })); ui.tab = 'me'; render(); return now; }, [n, per, stamp]);
  await slope(60, 0.03, 10); el = await early.text('.wchart ~ .plain');
  expect(el.includes('목표까지 10.0kg') && !el.includes('월쯤'), 'a drift slower than the threshold names no month: ' + el);
  await slope(60, 0.3, 11); el = await early.text('.wchart ~ .plain');
  const due = await early.ev(() => { const on = addDays(today(), 70); return '이 속도면 ' + (on.slice(0, 4) !== today().slice(0, 4) ? '내년 ' : '') + (+on.slice(5, 7)) + '월쯤'; }); // 10kg을 주당 1kg으로: 70일 뒤
  expect(el.includes(due), 'speed is capped at 1kg a week, and next year is said so: ' + el + ' / ' + due);
  await goDate(early.p, '12-01', 1); await slope(60, 0.3, 12); el = await early.text('.wchart ~ .plain'); // 12월 1일에서 70일 뒤는 다음 해 2월
  expect(el.includes('이 속도면 내년 2월쯤'), 'a month in the next year says so: ' + el);
  await goDate(early.p, '02-01', 1); await slope(60, 0.3, 13); el = await early.text('.wchart ~ .plain'); // 2월 1일에서 70일 뒤는 같은 해 4월
  expect(el.includes('이 속도면 4월쯤') && !el.includes('내년'), 'a month in the same year does not: ' + el);
  await early.p.context().close();
  await g.act('gEdit'); await g.act('gClear'); expect(await g.ev(() => goalKg() === 82.5) && (await g.text('[data-act="gClear"]')) === '한 번 더 누르면 지워요', 'clearing the goal takes two taps');
  await g.act('gClear'); expect(await g.ev(() => goalKg() === null) && !(await g.text('.wchart ~ .plain')).includes('목표'), 'goal cleared');
  await g.act('gEdit'); await g.tab('today'); await g.tab('me'); expect(!(await g.has('#gKg')), 'goal form closes on tab change');
  // 잰 지 오래되면 평균 대신 마지막 값
  await g.ev(() => { localStorage.setItem('baton.debugOffset', '5'); }); await g.p.reload(); await g.tab('me');
  expect(await g.ev(() => weightTrend(today()).now === null) && (await g.text('.wstat.is-now small')) === '현재', 'stale readings fall back to the last value');
  await g.ev(() => { localStorage.setItem('baton.debugOffset', '0'); }); await g.p.reload();
  // 봉인할 때: 지금 고른 확률로 건 지난 결과(5번부터)
  await g.ev(() => { const envelopes = {}, v = ['done', 'done', 'done', 'half', 'fail', 'done'];
    v.forEach((verdict, i) => { const o = addDays(today(), -i - 1); envelopes['env-' + o] = { id: 'env-' + o, sealedOn: addDays(o, -1), opensOn: o, challenge: { id: 'own', cat: '몸', text: '미션' }, prob: i < 5 ? 70 : 90, message: '', verdict, openedOn: o, peekedOn: o, updatedAt: 3 }; });
    importBackup(JSON.stringify({ schemaVersion: 1, envelopes })); render(); });
  await g.tab('today'); await g.p.click('[data-act="prob"][data-p="70"]');
  expect((await g.text('.payoff-was')) === '70%에 건 5번 중 성공 3번, 절반 1번', 'past results at the chosen probability: ' + await g.text('.payoff-was').catch(() => ''));
  await g.p.click('[data-act="prob"][data-p="90"]'); expect(!(await g.has('.payoff-was')), 'no line below 5 results');
  // 스무 번부터는 성공률로, 최근 30번까지만 센다. 통계의 확률 감각과 같은 숫자다.
  await g.ev(() => { const envelopes = {};
    for (let i = 0; i < 34; i++) { const o = addDays(today(), -10 - i); envelopes['env-' + o] = { id: 'env-' + o, sealedOn: addDays(o, -1), opensOn: o, challenge: { id: 'own', cat: '몸', text: '미션' }, prob: 10, message: '', verdict: i < 30 ? (i % 2 ? 'done' : 'fail') : 'done', openedOn: o, peekedOn: o, updatedAt: 3 }; }
    importBackup(JSON.stringify({ schemaVersion: 1, envelopes })); render(); });
  await g.p.click('[data-act="prob"][data-p="10"]');
  expect((await g.text('.payoff-was')) === '10%에 건 최근 30번, 실제 성공률 50%', 'a rate from 20 results, the latest 30 only: ' + await g.text('.payoff-was').catch(() => ''));
  await g.tab('me');
  expect(await g.ev(() => { const rows = [...document.querySelectorAll('.calib-row')], of = (p) => rows.find(r => r.querySelector('.calib-k').textContent.startsWith(p));
    return of('10').querySelector('.calib-n').textContent === '30회' && of('10').querySelector('.calib-v').textContent === '50%' && of('90').classList.contains('is-thin') && !of('70').classList.contains('is-thin') && of('50').classList.contains('is-empty'); }), 'the chart uses the same counts; fewer than 5 is drawn hollow');
  expect(await g.ev(() => calibLine() === null), 'no rate sentence below 10 high bets');
  await g.tab('today');
  // 사용법: 통계 탭에서 열고, 닫기나 탭으로 닫는다. 점수표는 points()와 같다.
  await g.tab('me'); await g.p.click('.set[data-act="guide"]');
  expect((await g.text('.main h2')) === '사용법' && (await g.p.$$('.g-table tbody tr')).length === 5, 'guide opens');
  expect(await g.ev(() => [...document.querySelectorAll('.g-table tbody tr')].every((r, i) => r.children[1].textContent === signed(points({ prob: PROBS[i], verdict: 'done' })) && r.children[3].textContent === signed(points({ prob: PROBS[i], verdict: 'fail' })))), 'guide score table matches points()');
  expect(await g.ev(() => JSON.stringify(PROBS.map(p => ['done', 'half', 'fail'].map(v => points({ prob: p, verdict: v })))) === '[[10,8,5],[26,14,1],[38,16,-7],[46,14,-19],[50,8,-35]]'), 'the score table is the one written in the README');
  // 점수 규칙의 성질: 될 것 같은 확률을 그대로 거는 쪽의 기대 점수가 가장 크다(절반은 성공 0.5번으로 친다). 성공 > 절반 > 실패. 가장 낮은 성공도 가장 높은 실패보다 크다.
  const why = await g.ev(() => { const pt = (p, v) => points({ prob: p, verdict: v }), bad = [];
    for (const q of PROBS) { const ev = (p) => q * pt(p, 'done') + (100 - q) * pt(p, 'fail'), best = PROBS.filter(p => p !== q).every(p => ev(q) > ev(p)); if (!best) bad.push('bet ' + q); }
    for (const q of PROBS) for (const h of [0, 20, 40]) { const d = q - h / 2; if (d < 0 || d + h > 100) continue; const ev = (p) => d * pt(p, 'done') + h * pt(p, 'half') + (100 - d - h) * pt(p, 'fail'); if (!PROBS.filter(p => p !== q).every(p => ev(q) > ev(p))) bad.push('half ' + q + '/' + h); }
    for (const p of PROBS) if (!(pt(p, 'done') > pt(p, 'half') && pt(p, 'half') > pt(p, 'fail'))) bad.push('order ' + p);
    if (!(Math.min(...PROBS.map(p => pt(p, 'done'))) > Math.max(...PROBS.map(p => pt(p, 'fail'))))) bad.push('done below fail');
    return bad.join(', '); });
  expect(why === '', 'score rule properties broken (' + why + '): ' + await g.ev(() => JSON.stringify(PROBS.map(p => ['done', 'half', 'fail'].map(v => points({ prob: p, verdict: v }))))));
  for (const w of [320, 390]) { await g.p.setViewportSize({ width: w, height: 800 }); expect(await g.ev(() => document.documentElement.scrollWidth <= innerWidth), 'guide overflows at ' + w); }
  // 그림 설명서(guide.html): 앱의 사용법에서 열리고, 사진이 모두 있고, 점수표가 points()와 같고, 앱으로 돌아온다.
  const pic = on(await mk()); await pic.p.goto(URL);
  const table = await pic.ev(() => PROBS.map(p => [p + '%'].concat(['done', 'half', 'fail'].map(v => signed(points({ prob: p, verdict: v }))))));
  await pic.p.click('.intro [data-act="guide"]'); await pic.p.click('a[href="guide.html"]'); await pic.p.waitForLoadState('load');
  expect((await pic.p.title()) === '바통 사용법' && await pic.ev(() => document.images.length >= 7 && [...document.images].every(i => i.naturalWidth > 0)), 'picture guide opens with all pictures');
  const shown = await pic.ev(() => [...document.querySelectorAll('table.score tbody tr')].map(r => [...r.children].map(c => c.textContent)));
  expect(JSON.stringify(shown) === JSON.stringify(table), 'picture guide score table matches points(): ' + JSON.stringify(shown));
  for (const w of [320, 390]) { await pic.p.setViewportSize({ width: w, height: 800 }); expect(await pic.ev(() => document.documentElement.scrollWidth <= innerWidth), 'picture guide overflows at ' + w); }
  await pic.p.click('a.back'); await pic.p.waitForLoadState('load'); expect(await pic.has('.tabs'), 'back link returns to the app');
  await pic.p.context().close();
  // 합계가 0보다 작으면 빼기표는 다른 점수와 같은 글자(−). 결과 이름이 VERDICT에 없으면('constructor' 같은 이름, 글자가 아닌 값) 판정하지 않은 봉투로 읽는다.
  const neg = on(await mk()); await neg.p.goto(URL);
  await neg.ev(() => { const T = today(), envelopes = {}; [['fail', 90], ['constructor', 70], [['done'], 90]].forEach(([verdict, prob], i) => { const o = addDays(T, -1 - i); envelopes['env-' + o] = { id: 'env-' + o, sealedOn: addDays(o, -1), opensOn: o, challenge: { id: 'own', cat: '몸', text: '미션' }, prob, message: '', verdict, openedOn: o, peekedOn: o, updatedAt: 5 }; });
    importBackup(JSON.stringify({ schemaVersion: 1, envelopes })); ui.tab = 'me'; render(); });
  await neg.p.waitForTimeout(750); // 합계가 굴러서 멈춘 뒤에 읽는다
  expect(await neg.ev(() => totalScore() === -35 && envelopes().filter(e => e.verdict).length === 1 && stats().judged === 1) && (await neg.text('#score')) === '\u221235' && (await neg.text('.total-n')) === '\u221235' && !(await neg.text('.calib')).includes('NaN'), 'a negative total uses the minus sign; unknown verdict names are not judged: ' + await neg.ev(() => JSON.stringify([totalScore(), envelopes().map(e => e.verdict), document.getElementById('score').textContent])));
  await neg.p.context().close();
  await g.p.click('.g-end'); expect(!(await g.has('.g-table')) && await g.ev(() => ui.tab === 'me' && !ui.guide), 'guide closes back to the same tab');
  await g.p.click('.set[data-act="guide"]'); await g.tab('today'); expect(!(await g.has('.g-table')) && await g.has('[data-act="seal"]'), 'a tab closes the guide');
  await g.p.context().close();

  /* ---------- 2-3. 월요일의 지난주, 알림 한 칸의 순서, 독서 하루 쪽수 ---------- */
  const k = on(await mk()); await k.p.goto(URL);
  // 다음 월요일로 가서, 그 전 주(월~일)의 기록을 넣는다
  await k.ev(() => { const t = today(); localStorage.setItem('baton.debugOffset', String(debugOffset() + ((8 - parse(t).getDay()) % 7 || 7))); }); await k.p.reload();
  expect(await k.ev(() => parse(today()).getDay() === 1), 'moved to a Monday');
  // 이 월요일이나 그 주가 1월 첫 주에 걸려도 같은 결과가 나오게, 독서 목표는 먼저 정해 둔다
  await k.ev(() => { const T = today(), goals = {}; [T, addDays(T, 5)].forEach(d => { const id = 'read-' + d.slice(0, 4); goals[id] = { id, books: 12, updatedAt: 5 }; }); importBackup(JSON.stringify({ schemaVersion: 1, goals })); render(); });
  // 지난주에 적은 날이 사흘뿐이면 말하지 않는다
  await k.ev(() => { const T = today(), days = {}; [-13, -6, -5, -4].forEach(n => { const d = addDays(T, n); days[d] = { id: d, weight: 80, updatedAt: 5 }; }); importBackup(JSON.stringify({ schemaVersion: 1, days })); render(); });
  expect(await k.ev(() => lastWeekLines(today()).length === 0) && !(await k.has('.nudge')), 'no week line with fewer than 4 recorded days');
  await k.ev(() => { const T = today(), at = (n) => addDays(T, n), envelopes = {}, days = {}, stamp = 7;
    ['done', 'done', 'done', 'half', 'fail'].forEach((verdict, i) => { const o = at(-7 + i); envelopes['env-' + o] = { id: 'env-' + o, sealedOn: addDays(o, -1), opensOn: o, challenge: { id: 'own', cat: '몸', text: '미션' }, prob: 50, message: '', verdict, openedOn: o, peekedOn: o, updatedAt: stamp }; });
    [81, 81, 81, 81].forEach((weight, i) => { days[at(-13 + i)] = { id: at(-13 + i), weight, updatedAt: stamp }; });
    [80, 80.2, 79.8, 80].forEach((weight, i) => { days[at(-6 + i)] = { id: at(-6 + i), weight, checks: { dinner: i < 2 ? 'full' : 'diet' }, updatedAt: stamp }; });
    days[at(-3)].reads = { bk: 30 }; days[at(-2)] = { id: at(-2), reads: { bk: 50 }, updatedAt: stamp };
    importBackup(JSON.stringify({ schemaVersion: 1, envelopes, days, books: { bk: { id: 'bk', title: '책', pages: 200, startedOn: at(-3), updatedAt: stamp } },
      goals: { ['read-' + T.slice(0, 4)]: { id: 'read-' + T.slice(0, 4), books: 12, updatedAt: stamp } },
      memos: { 'memo-w': { id: 'memo-w', createdOn: at(-8), text: '다시 볼 메모', status: 'alive', reviews: [], nextReview: at(-5), updatedAt: stamp } } })); render(); });
  // 월요일에는 지난주가 먼저다(백업과 메모는 하루 기다린다)
  const weekHtml = () => k.ev(() => (document.querySelector('.nudge.is-week .nudge-t') || {}).innerHTML);
  expect((await k.p.$$('.nudge')).length === 1 && (await weekHtml()) === '체중 평균 80.0kg, 그 전 주보다 \u22121.0<br>미션 5번 중 성공 3번, 독서 50쪽', 'last week on Monday, before the backup notice: ' + await weekHtml());
  await k.ev(() => { put('prefs', { id: 'cap-dinner', n: 2 }); render(); });
  expect((await weekHtml()) === '체중 평균 80.0kg, 그 전 주보다 \u22121.0<br>저녁 다 먹음 2번, 미션 5번 중 성공 3번, 독서 50쪽', 'the weekly count joins the line once a number is chosen: ' + await weekHtml());
  for (const w of [320, 390]) { await k.p.setViewportSize({ width: w, height: 800 }); expect(await k.ev(() => document.documentElement.scrollWidth <= innerWidth), 'week line overflows at ' + w); }
  // 독서: 적기 전에는 줄에 하루치가 보이고, 눈금에는 그만큼 간 자리가 짧은 선으로 남는다
  expect((await k.text('[data-act="rEdit"] .wrow-d')) === '하루 10쪽', 'a day\'s pages on the reading row: ' + await k.text('[data-act="rEdit"] .wrow-d').catch(() => ''));
  await k.act('rEdit'); expect(await k.ev(() => { const a = document.querySelector('#pruler .aim'), p = document.querySelector('#pruler .prev'); return !!a && !!p && parseInt(a.style.left, 10) - parseInt(p.style.left, 10) === 10 * W_PX; }), 'the mark sits a day\'s pages past the last entry');
  for (const w of [320, 390]) { await k.p.setViewportSize({ width: w, height: 800 }); expect(await k.ev(() => document.documentElement.scrollWidth <= innerWidth), 'page ruler overflows at ' + w); }
  await k.act('rCancel');
  await k.tab('read');
  const pace = await k.ev(() => readPace(today(), readLog()));
  expect(pace == null && (await k.text('.plain')).includes('하루 10쪽쯤이면 12권') && !(await k.text('.plain')).includes('요즘'), 'pages a day for the goal; no pace before a week of logs: ' + await k.text('.plain'));
  await k.act('goalEdit'); expect((await k.text('.goal-hint')) === '6권은 하루 5쪽, 12권은 10쪽, 24권은 20쪽쯤이에요.', 'goal hint: ' + await k.text('.goal-hint'));
  for (const w of [320, 390]) { await k.p.setViewportSize({ width: w, height: 800 }); expect(await k.ev(() => document.documentElement.scrollWidth <= innerWidth), 'goal hint overflows at ' + w); }
  // 화요일: 지난주는 사라지고 백업, 백업을 하면 메모
  await k.ev(() => { localStorage.setItem('baton.debugOffset', String(debugOffset() + 1)); }); await k.p.reload();
  expect(!(await k.has('.nudge.is-week')) && await k.has('.nudge [data-act="copyBackup"]') && (await k.p.$$('.nudge')).length === 1, 'Tuesday: the backup notice');
  await k.ev(() => { localStorage.setItem('baton.backupOn', today()); render(); });
  expect(await k.has('.nudge [data-act="mKeep"]') && (await k.p.$$('.nudge')).length === 1, 'then the memo');
  await k.ev(() => { localStorage.setItem('baton.debugOffset', String(debugOffset() + 4)); }); await k.p.reload(); await k.tab('read'); // 책을 적기 시작한 지 8일째
  expect((await k.text('.plain')).includes('요즘 하루 6쪽'), 'recent pace: 50 pages over 8 days: ' + await k.text('.plain'));
  await k.p.context().close();

  /* ---------- 2-4. 일주일 횟수(다 먹는 저녁) ---------- */
  const dn = on(await mk()); await dn.p.goto(URL);
  // 다음 수요일로 간다(월요일의 지난주와 겹치지 않게). 지난 엿새의 저녁과 다시 볼 메모 하나를 넣는다.
  await dn.ev(() => { const t = today(); localStorage.setItem('baton.debugOffset', String(debugOffset() + ((10 - parse(t).getDay()) % 7 || 7))); }); await dn.p.reload();
  expect(await dn.ev(() => parse(today()).getDay() === 3), 'moved to a Wednesday');
  await dn.ev(() => { const T = today(), days = {}; ['full', 'full', 'diet', 'half', 'full', 'diet'].forEach((dinner, i) => { const d = addDays(T, -7 + i); days[d] = { id: d, checks: { dinner }, updatedAt: 5 }; });
    importBackup(JSON.stringify({ schemaVersion: 1, days, goals: { ['read-' + T.slice(0, 4)]: { id: 'read-' + T.slice(0, 4), books: 12, updatedAt: 5 } },
      memos: { 'memo-w': { id: 'memo-w', createdOn: addDays(T, -8), text: '다시 볼 메모', status: 'alive', reviews: [], nextReview: addDays(T, -5), updatedAt: 5 } } })); render(); });
  expect(!(await dn.has('.nudge.is-cap')) && await dn.has('.nudge [data-act="mKeep"]') && !(await dn.has('.check-cap')), 'six logged dinners: not asked yet');
  await dn.ev(() => { const d = addDays(today(), -1); importBackup(JSON.stringify({ schemaVersion: 1, days: { [d]: { id: d, checks: { dinner: 'full' }, updatedAt: 6 } } })); render(); });
  // 일곱 번 적었으면 한 번 묻는다. 메모보다 먼저다.
  expect((await dn.p.$$('.nudge')).length === 1 && (await dn.text('.nudge.is-cap .nudge-k')) === '다 먹는 저녁' && (await dn.text('.nudge.is-cap .sub')) === '요즘은 일주일에 4번쯤' && (await dn.p.$$('.nudge.is-cap [data-act="cap"]')).length === 4, 'asked once after seven logged dinners');
  for (const w of [320, 390]) { await dn.p.setViewportSize({ width: w, height: 800 }); expect(await dn.ev(() => document.documentElement.scrollWidth <= innerWidth), 'weekly count question overflows at ' + w); }
  await dn.p.click('.nudge.is-cap [data-act="cap"][data-n="2"]');
  expect((await dn.text('#toast')) === '일주일에 2번까지' && await dn.ev(() => S.prefs['cap-dinner'].n === 2) && !(await dn.has('.nudge.is-cap')) && await dn.has('.nudge [data-act="mKeep"]'), 'a number chosen: the question is gone and the memo is back');
  // 저녁 줄 아래에 이번 주(월요일부터) 횟수. 넘어도 같은 말이다.
  expect((await dn.text('.check-cap')) === '이번 주 다 먹음 1 / 2번', 'this week\'s count under the row: ' + await dn.text('.check-cap').catch(() => ''));
  await dn.p.click('[data-act="check"][data-k="dinner"][data-o="full"]'); expect((await dn.text('.check-cap')) === '이번 주 다 먹음 2 / 2번', 'the count follows the tap');
  await dn.p.click('[data-act="check"][data-k="dinner"][data-o="half"]'); expect((await dn.text('.check-cap')) === '이번 주 다 먹음 1 / 2번', 'half a dinner is not counted');
  await dn.p.click('[data-act="check"][data-k="dinner"][data-o="full"]');
  await dn.ev(() => { put('prefs', Object.assign(S.prefs['cap-dinner'], { n: 1 })); render(); }); expect((await dn.text('.check-cap')) === '이번 주 다 먹음 2 / 1번', 'over the number: the same plain count');
  for (const w of [320, 390]) { await dn.p.setViewportSize({ width: w, height: 800 }); expect(await dn.ev(() => document.documentElement.scrollWidth <= innerWidth), 'weekly count caption overflows at ' + w); }
  // 통계: 횟수를 바꾸는 칸과 끝난 주의 기록. 지난주는 적은 날 5일에 다 먹음 3번.
  await dn.tab('me'); await dn.act('fold', '[data-k="cap-dinner"]');
  const capFold = () => dn.ev(() => { const f = document.querySelector('[data-k="cap-dinner"]').closest('.fold'); return { note: f.querySelector('.set small').textContent, cells: [...f.querySelectorAll('.cap-w i')].map(i => i.className), subs: [...f.querySelectorAll('.fold-b .sub')].map(x => x.textContent) }; });
  let cf = await capFold(); expect(cf.note === '주 1번' && cf.cells.join() === 'c-b' && cf.subs[cf.subs.length - 1].startsWith('지난 1주 가운데 지킨 주 0.'), 'a finished week over the number: ' + JSON.stringify(cf));
  await dn.p.click('.fold-b [data-act="cap"][data-n="3"]'); cf = await capFold();
  expect(cf.note === '주 3번' && cf.cells.join() === 'c-a' && cf.subs[cf.subs.length - 1].startsWith('지난 1주 가운데 지킨 주 1.'), 'changing the number re-reads past weeks: ' + JSON.stringify(cf));
  for (const w of [320, 390]) { await dn.p.setViewportSize({ width: w, height: 800 }); expect(await dn.ev(() => document.documentElement.scrollWidth <= innerWidth), 'weekly count settings overflow at ' + w); }
  await dn.p.click('.fold-b [data-act="cap"][data-n="0"]'); cf = await capFold();
  expect(cf.note === '안 정함' && !cf.cells.length && (await dn.text('#toast')) === '정하지 않았어요', 'turned off: ' + JSON.stringify(cf));
  await dn.tab('today'); expect(!(await dn.has('.check-cap')) && !(await dn.has('.nudge.is-cap')), 'off: no caption and no second question');
  // 백업에 실려 가고, 틀린 값은 '안 정함'이 된다
  expect(await dn.ev(() => JSON.parse(backupText()).prefs['cap-dinner'].n === 0), 'the choice travels in the backup');
  await dn.ev(() => { importBackup(JSON.stringify({ schemaVersion: 1, prefs: { 'cap-dinner': { id: 'cap-dinner', n: 9, updatedAt: Date.now() + 5000 } } })); render(); }); expect(await dn.ev(() => S.prefs['cap-dinner'].n === 0), 'an impossible number is read as off');
  await dn.ev(() => { importBackup(JSON.stringify({ schemaVersion: 1, prefs: { 'cap-dinner': { id: 'cap-dinner', n: 2, updatedAt: Date.now() + 9000 } } })); render(); }); expect((await dn.text('.check-cap')) === '이번 주 다 먹음 2 / 2번', 'a newer choice from another device wins');
  await dn.p.context().close();

  /* ---------- 2-5. 지난주 줄의 조건, 1월 첫 주의 알림 순서, 백업 복사를 두 번 두드렸을 때 ---------- */
  const monday = async (x) => { await x.ev(() => { const t = today(); localStorage.setItem('baton.debugOffset', String(debugOffset() + ((8 - parse(t).getDay()) % 7 || 7))); }); await x.p.reload(); };
  const fw = on(await mk()); await fw.p.goto(URL); await monday(fw);
  // 지난주 목요일에 쓰기 시작했으면(적은 날은 나흘) 아직 말하지 않는다
  await fw.ev(() => { const T = today(), days = {}, goals = {}; [-4, -3, -2, -1].forEach(n => { const d = addDays(T, n); days[d] = { id: d, weight: 80, updatedAt: 5 }; }); [T, addDays(T, 5)].forEach(d => { const id = 'read-' + d.slice(0, 4); goals[id] = { id, books: 12, updatedAt: 5 }; });
    importBackup(JSON.stringify({ schemaVersion: 1, days, goals })); render(); });
  expect(await fw.ev(() => lastWeekLines(today()).length === 0) && !(await fw.has('.nudge')), 'no week line when use began after last Monday');
  // 지난주 월요일 기록이 생기면 말한다. 횟수를 정해 두었어도 지난주에 저녁을 적지 않았으면 저녁은 빠진다.
  await fw.ev(() => { const d = addDays(today(), -7); importBackup(JSON.stringify({ schemaVersion: 1, days: { [d]: { id: d, weight: 80, updatedAt: 5 } }, prefs: { 'cap-dinner': { id: 'cap-dinner', n: 2, updatedAt: 5 } } })); render(); });
  expect(await fw.ev(() => { const l = lastWeekLines(today()); return l.length === 1 && l[0] === '체중 평균 80.0kg' && JSON.stringify(capWeeks(capChecks()[0], today())) === '[null]'; }), 'a week with no dinner entries: no dinner part, and the week is neither kept nor over: ' + await fw.ev(() => JSON.stringify([lastWeekLines(today()), capWeeks(capChecks()[0], today())])));
  await fw.p.context().close();
  // 경계: 결과 4번은 속이 빈 점, 5번은 찬 점. 그 체크를 적은 날이 4일인 주는 빈칸, 5일이면 지킨 주. 끝난 주는 12주까지만.
  const ed = on(await mk()); await ed.p.goto(URL); await monday(ed);
  await ed.ev(() => { const T = today(), mon = monday(T), envelopes = {}, days = {};
    [[70, 4], [90, 5]].forEach(([prob, n], j) => { for (let i = 0; i < n; i++) { const o = addDays(T, -1 - i - j * 10); envelopes['env-' + o] = { id: 'env-' + o, sealedOn: addDays(o, -1), opensOn: o, challenge: { id: 'own', cat: '몸', text: '미션' }, prob, message: '', verdict: 'done', openedOn: o, peekedOn: o, updatedAt: 5 }; } });
    for (let w = 1; w <= 15; w++) for (let k = 0; k < (w === 3 ? 4 : 5); k++) { const d = addDays(mon, -7 * w + k); days[d] = { id: d, checks: { dinner: 'diet' }, updatedAt: 5 }; }
    importBackup(JSON.stringify({ schemaVersion: 1, envelopes, days, prefs: { 'cap-dinner': { id: 'cap-dinner', n: 2, updatedAt: 5 } } })); ui.tab = 'me'; render(); });
  expect(await ed.ev(() => { const of = (p) => [...document.querySelectorAll('.calib-row')].find(r => r.querySelector('.calib-k').textContent === p); return of('70').classList.contains('is-thin') && !of('90').classList.contains('is-thin'); }), 'four results are drawn hollow, five are not');
  expect(await ed.ev(() => { const w = capWeeks(capChecks()[0], today()); return w.length === 12 && w[9] === null && w.filter(x => x === 'kept').length === 11; }), 'twelve finished weeks at most; four logged days is a blank week, five a kept one: ' + await ed.ev(() => JSON.stringify(capWeeks(capChecks()[0], today()))));
  await ed.p.context().close();
  // 1월 첫 주의 월요일: 지난주가 먼저, 다음 날 독서 목표, 고르고 나면 백업
  const jn = on(await mk()); await jn.p.goto(URL);
  await jn.ev(() => { const y = +today().slice(0, 4) + 1; let d = y + '-01-01'; while (parse(d).getDay() !== 1) d = addDays(d, 1); localStorage.setItem('baton.debugOffset', String(debugOffset() + diffDays(today(), d))); }); await jn.p.reload();
  expect(await jn.ev(() => parse(today()).getDay() === 1 && today().slice(5) <= '01-07'), 'moved to the Monday in the first week of January');
  await jn.ev(() => { const T = today(), at = (n) => addDays(T, n), days = {}, envelopes = {};
    [-7, -6, -5, -4].forEach(n => { days[at(n)] = { id: at(n), weight: 80, updatedAt: 5 }; });
    for (let i = 0; i < 5; i++) { const o = at(-12 + i); envelopes['env-' + o] = { id: 'env-' + o, sealedOn: addDays(o, -1), opensOn: o, challenge: { id: 'own', cat: '몸', text: '미션' }, prob: 50, message: '', verdict: 'done', openedOn: o, peekedOn: o, updatedAt: 5 }; }
    importBackup(JSON.stringify({ schemaVersion: 1, days, envelopes })); render(); });
  expect((await jn.p.$$('.nudge')).length === 1 && await jn.has('.nudge.is-week'), 'January Monday: last week comes before the reading goal');
  if (await jn.ev(() => today().slice(5) < '01-07')) {
    await jn.ev(() => { localStorage.setItem('baton.debugOffset', String(debugOffset() + 1)); }); await jn.p.reload();
    expect((await jn.p.$$('.nudge')).length === 1 && await jn.has('.nudge [data-act="goal"]') && !(await jn.has('.nudge [data-act="copyBackup"]')), 'then the reading goal, before the backup notice');
    await jn.act('goal', '[data-n="12"]'); expect((await jn.p.$$('.nudge')).length === 1 && await jn.has('.nudge [data-act="copyBackup"]'), 'then the backup notice');
  }
  await jn.p.context().close();
  // 백업 복사를 두 번 두드려도 뒤따라 나온 메모의 '남기기'가 눌리지 않는다
  const dt = on(await mk({ permissions: ['clipboard-read', 'clipboard-write'] })); await dt.p.goto(URL);
  await dt.ev(() => { const t = today(); localStorage.setItem('baton.debugOffset', String(debugOffset() + ((10 - parse(t).getDay()) % 7 || 7))); }); await dt.p.reload();
  await dt.ev(() => { const T = today(), at = (n) => addDays(T, n), envelopes = {};
    for (let i = 0; i < 5; i++) { const o = at(-5 + i); envelopes['env-' + o] = { id: 'env-' + o, sealedOn: addDays(o, -1), opensOn: o, challenge: { id: 'own', cat: '몸', text: '미션' }, prob: 50, message: '', verdict: 'done', openedOn: o, peekedOn: o, updatedAt: 5 }; }
    importBackup(JSON.stringify({ schemaVersion: 1, envelopes, goals: { ['read-' + T.slice(0, 4)]: { id: 'read-' + T.slice(0, 4), books: 12, updatedAt: 5 } },
      memos: { 'memo-w': { id: 'memo-w', createdOn: at(-8), text: '다시 볼 메모', status: 'alive', reviews: [], nextReview: at(-5), updatedAt: 5 } } })); render(); });
  expect(await dt.has('.nudge [data-act="copyBackup"]'), 'backup notice before the double tap');
  const spot = await dt.p.$eval('.nudge [data-act="copyBackup"]', el => { el.scrollIntoView({ block: 'center' }); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await dt.p.waitForTimeout(400); await dt.p.mouse.click(spot.x, spot.y); await dt.p.waitForTimeout(120);
  // 복사가 끝나 메모가 그 칸에 들어왔다. '남기기'가 손가락 자리에 오게 맞춘 다음 같은 자리를 다시 누른다.
  const under = await dt.ev(([x, y]) => { const k = document.querySelector('.nudge [data-act="mKeep"]'); if (!k) return 'no memo'; const r = k.getBoundingClientRect(); window.scrollBy(0, r.top + r.height / 2 - y);
    const el = document.elementFromPoint(x, y), a = el && el.closest('[data-act]'); return a ? a.dataset.act : 'none'; }, [spot.x, spot.y]);
  expect(under === 'mKeep', 'the memo button sits under the same spot: ' + under);
  await dt.p.mouse.click(spot.x, spot.y); await dt.p.waitForTimeout(300);
  expect(await dt.ev(() => !!localStorage.getItem('baton.backupOn') && S.memos['memo-w'].reviews.length === 0) && await dt.has('.nudge [data-act="mKeep"]'), 'a double tap on the backup button does not press the memo that follows: ' + await dt.ev(() => JSON.stringify([localStorage.getItem('baton.backupOn'), S.memos['memo-w'].reviews])));
  await dt.p.context().close();

  /* ---------- 3. 다른 기기로 옮기기, 병합 ---------- */
  const r = on(await mk()); const p2 = r.p; await p2.goto(URL);
  const imp = async (obj) => { await r.tab('me'); if (!(await r.has('#importBox'))) await r.act('fold', '[data-k="backup"]'); await p2.fill('#importBox', typeof obj === 'string' ? obj : JSON.stringify(obj)); await r.act('import'); return r.text('#toast'); };
  console.log('import:', await imp(st.backup));
  expect(await r.ev(() => totalScore()) === st.score, 'merged score differs');
  expect(await r.ev(() => Object.values(readLog().by).join()) === st.read.join(), 'reading log differs after import');
  console.log('bad json:', await imp('{bad'));
  const bad = { schemaVersion: 1, envelopes: { x: { id: 'x', sealedOn: 'nope' }, y: 5, 'env-2020-01-02': { id: 'env-2020-01-02', sealedOn: '2020-01-01', opensOn: '2020-01-02', challenge: { id: 'b01', cat: '<img src=x onerror=alert(1)>', text: '<i>x</i>' }, prob: 70, verdict: 'betray', openedOn: '2020-01-02', updatedAt: 5 } },
    days: { '2020-01-02': { id: '2020-01-02', weight: 'abc', read: { book: '<b>', page: 5 }, checks: { dinner: '<b>', move: ['swim', 5, '<i>'], 'bad key': 'x' } } }, memos: { s: { id: 's', createdOn: '2020-01-01', text: 't', reviews: 'x' } }, custom: null,
    books: { k: { id: 'k', title: '<i>t</i>', pages: 'abc', startedOn: '2020-01-01' }, z: { id: 'z', title: '' } }, goals: { 'read-2020': { id: 'read-2020', books: 12 }, nope: { id: 'nope', books: 3 } } };
  console.log('odd records:', await imp(bad));
  expect(await r.ev(() => S.envelopes['env-2020-01-02'].verdict === 'fail' && S.days['2020-01-02'].weight === null && Object.keys(S.days['2020-01-02'].reads).length === 0 && !('read' in S.days['2020-01-02']) && S.days['2020-01-02'].checks.dinner === null && S.days['2020-01-02'].checks.move.join() === 'swim'
    && S.books.k.pages === null && !S.books.z && S.goals['read-2020'].books === 12 && !S.goals.nope), 'odd records normalized');
  // 읽지 못한 레코드는 버리지 않고 그대로 들고 다닌다
  expect(await r.ev(() => { const d = JSON.parse(localStorage.getItem('baton.v1')), out = JSON.parse(backupText()); return d.unread.envelopes.x.sealedOn === 'nope' && d.unread.books.z.id === 'z' && d.unread.goals.nope.books === 3 && !('y' in d.unread.envelopes) && out.unread.envelopes.x.sealedOn === 'nope'; }), 'unread records are carried');
  await p2.reload(); expect(await r.ev(() => S.unread.envelopes.x.sealedOn === 'nope' && store.dropped === 0), 'unread survives reload without a new warning');
  for (const t of ['today', 'book', 'read', 'memo', 'me']) { await r.tab(t); expect(!(await r.text('#app')).includes('띄우지 못했어요'), 'crash after odd import on ' + t); }
  expect(!(await r.ev(() => document.body.innerHTML.includes('<img src=x') || document.body.innerHTML.includes('<i>t</i>'))), 'xss via imported text');
  // 한쪽에만 있는 체중, 체크, 독서가 합쳐진다
  const day = await r.ev(() => Object.keys(S.days).filter(k => S.days[k].weight && Object.keys(S.days[k].reads).length && k > '2021').pop());
  await imp({ schemaVersion: 1, days: { [day]: { id: day, weight: null, checks: { study: '60' }, updatedAt: Date.now() + 1e9 } } });
  expect(await r.ev((d) => !!S.days[d].weight && Object.keys(S.days[d].reads).length === 1 && S.days[d].checks.study === '60' && !!S.days[d].checks.dinner, day), 'day merge lost fields');
  // 결과를 누르지 않은 더 새 사본이 결과를 지우지 않는다(다시 열어도)
  const envId = await r.ev(() => Object.values(S.envelopes).find(e => e.verdict && e.sealedOn > '2021').id);
  await imp(await r.ev((id) => JSON.stringify({ schemaVersion: 1, envelopes: { [id]: Object.assign({}, S.envelopes[id], { verdict: null, openedOn: null, updatedAt: Date.now() + 1e9 }) } }), envId));
  expect(await r.ev((id) => !!S.envelopes[id].verdict, envId), 'unjudged copy replaced judged');
  await p2.reload(); expect(await r.ev((id) => !!S.envelopes[id].verdict && !!JSON.parse(localStorage.getItem('baton.v1')).envelopes[id].verdict, envId), 'verdict lost after reload');
  const bookId = await r.ev(() => Object.values(S.books).find(k => k.finishedOn && k.startedOn > '2021').id);
  await imp(await r.ev((id) => JSON.stringify({ schemaVersion: 1, books: { [id]: Object.assign({}, S.books[id], { finishedOn: null, updatedAt: Date.now() + 1e9 }) } }), bookId));
  await p2.reload(); expect(await r.ev((id) => !!S.books[id].finishedOn, bookId), 'unfinished copy replaced finished book');
  // 파일에서 가져오기
  await r.tab('me'); await r.act('fold', '[data-k="backup"]');
  await p2.setInputFiles('#importFile', { name: 'baton.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ schemaVersion: 1, memos: { f1: { id: 'f1', createdOn: '2024-01-01', text: '파일에서 온 메모', updatedAt: 3 } } })) });
  await p2.waitForTimeout(200); expect(await r.ev(() => !!S.memos.f1 && document.getElementById('importFile').value === ''), 'file import');

  // 두 탭이 서로의 기록을 덮지 않는다
  const p3 = watch(await p2.context().newPage(), 'tab2'); await p3.goto(URL);
  await r.tab('memo'); await p2.fill('#memoNew', '탭A'); await r.act('mAdd');
  await p3.evaluate(() => { addMemo('탭B', today()); });
  const both = await p3.evaluate(() => Object.values(JSON.parse(localStorage.getItem('baton.v1')).memos).map(x => x.text).filter(t => t.startsWith('탭')).sort().join(','));
  expect(both === '탭A,탭B', 'two tabs overwrote: ' + both);
  await p2.waitForTimeout(200); expect(await r.ev(() => Object.values(S.memos).some(x => x.text === '탭B')), 'storage event did not sync');

  /* ---------- 4. 날짜 ---------- */
  // 고르던 중에 날짜가 바뀌면 고르던 것을 버린다
  const p5 = await mk(); await p5.goto(URL); await p5.click('[data-act="pick"][data-i="0"]');
  await p5.evaluate(() => localStorage.setItem('baton.debugOffset', '1')); await p5.click('[data-act="prob"][data-p="50"]');
  expect((await p5.textContent('#toast')).includes('날짜가 바뀌었어요'), 'rollover toast'); expect(await p5.evaluate(() => ui.prob === null && ui.sel === null), 'rollover reset');
  // 새벽 4시 전은 전날이다
  const c7 = await b.newContext({ timezoneId: 'Asia/Seoul', serviceWorkers: 'block' });
  if (c7.clock) {
    const p7 = watch(await c7.newPage(), 'clock');
    await c7.clock.install({ time: new Date('2027-03-10T02:30:00+09:00') }); await p7.goto(URL);
    expect(await p7.evaluate(() => today()) === '2027-03-09', 'before 4am is the previous day');
    await c7.clock.setFixedTime(new Date('2027-03-10T04:30:00+09:00'));
    expect(await p7.evaluate(() => today()) === '2027-03-10', 'after 4am is the new day');
  } else console.log('clock control not available, skipped the 4am check');

  /* ---------- 5. 망가진 저장소 ---------- */
  // 읽을 수 없는 기록은 덮어쓰지 않는다
  const l = on(await mk()); const p4 = l.p; await p4.goto(URL); await p4.evaluate(() => localStorage.setItem('baton.v1', '{"schemaVersion":2,"envelopes":{"a":1}}')); await p4.reload();
  expect((await l.text('#app')).includes('멈췄어요'), 'locked banner');
  await l.act('check', '[data-k="dinner"][data-o="diet"]');
  expect(await l.ev(() => localStorage.getItem('baton.v1') === '{"schemaVersion":2,"envelopes":{"a":1}}'), 'locked data overwritten');
  await l.act('startFresh'); await l.act('startFresh');
  expect(await l.ev(() => JSON.parse(localStorage.getItem('baton.v1')).schemaVersion === 1 && localStorage.getItem('baton.rescue').includes('"schemaVersion":2')), 'startFresh keeps rescue');
  await p4.evaluate(() => localStorage.setItem('baton.v1', 'not json')); await p4.reload(); expect((await l.text('#app')).includes('깨져서'), 'garbage banner');
  // 저장이 막힌 브라우저(사생활 보호 모드 등)에서도 열린다
  const c6 = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  await c6.addInitScript(() => { Storage.prototype.getItem = () => { throw new Error('denied'); }; Storage.prototype.setItem = () => { throw new Error('denied'); }; });
  const p6 = watch(await c6.newPage(), 'blocked'); await p6.goto(URL);
  await p6.click('[data-act="check"][data-k="dinner"][data-o="diet"]');
  expect((await p6.textContent('#app')).includes('저장이 안 돼요') && await p6.evaluate(() => S.days[today()].checks.dinner === 'diet'), 'blocked storage mode');

  /* ---------- 6. 인터넷 없이 열기, 새 버전 알림 ---------- */
  const c8 = await b.newContext({ viewport: { width: 390, height: 844 } }); const p8 = watch(await c8.newPage(), 'sw'); await p8.goto(URL);
  const ready = await p8.evaluate(() => 'serviceWorker' in navigator ? Promise.race([navigator.serviceWorker.ready.then(() => true), new Promise(r => setTimeout(() => r(false), 5000))]) : false);
  if (ready) {
    await p8.reload(); await p8.waitForFunction(() => !!navigator.serviceWorker.controller);
    const other = await c8.newPage(); await other.goto(URL.replace(/[^/]*$/, 'manifest.webmanifest')).catch(() => {}); await other.waitForTimeout(500); await other.close();
    expect(await p8.evaluate(async () => { const c = await caches.open((await caches.keys()).find(k => k.startsWith('baton-'))); return (await (await c.match('index.html')).text()).includes('id="app"') && (await (await c.match('./')).text()).includes('id="app"'); }), 'opening another file replaced the saved page');
    await c8.setOffline(true); await p8.reload();
    expect((await p8.$$('#tabs .tab')).length === 5 && await p8.evaluate(() => document.fonts.ready.then(() => document.fonts.check('16px Pretendard'))), 'opens offline with its font');
    await c8.setOffline(false);
    // 저장해 둔 화면이 서버 것과 다르면 알린다
    await p8.evaluate(async () => { const c = await caches.open((await caches.keys()).find(k => k.startsWith('baton-'))); const res = await c.match('index.html'); await c.put('index.html', new Response((await res.text()).replace('</body>', '<!-- old --></body>'), { headers: { 'Content-Type': 'text/html; charset=utf-8' } })); });
    await p8.reload(); await p8.waitForSelector('[data-act="reload"]', { timeout: 5000 }).catch(() => {});
    expect(await p8.$('[data-act="reload"]'), 'update notice');
    expect((await p8.content()).includes('<!-- old -->'), 'old copy on screen before applying');
    await p8.click('[data-act="reload"]'); await p8.waitForLoadState('load'); await p8.waitForTimeout(600);
    expect(!(await p8.$('[data-act="reload"]')) && !(await p8.content()).includes('<!-- old -->'), 'reload applies the new version');
  } else errs.push('FAIL service worker did not start');

  console.log('ERRS', JSON.stringify(errs, null, 1)); await b.close();
  process.exit(errs.length ? 1 : 0);
})().catch(e => { console.error('CRASH', e); process.exit(1); });
