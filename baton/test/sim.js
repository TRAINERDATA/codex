// 바통 자동 점검. 열흘을 사람처럼 눌러 보고(아침: 열기, 체중 / 밤: 결과, 독서, 체크, 봉인), 저장·병합·백업·오프라인을 확인한다.
// 준비: 한 단계 위 폴더(index.html이 있는 곳)에서 로컬 서버를 연다.  python3 -m http.server 8771
// 실행: node sim.js [URL]   기본 http://localhost:8771/index.html   끝에 ERRS []가 나오면 통과.
const { chromium } = require('playwright');
const URL = process.argv[2] || 'http://localhost:8771/index.html';
// 되돌리기 어려운 버튼은 화면이 바뀐 직후 350ms 동안 눌리지 않는다(app.js의 GUARDED). 그래서 누르기 전에 기다린다.
const GUARDED = new Set(['judge', 'seal', 'reset', 'startFresh', 'mDrop', 'cDel', 'wSave', 'rDone', 'bFinish', 'bShelve', 'bResume', 'bUndo', 'bDel']);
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
  const p = await mk(); await p.goto(URL); await p.evaluate(() => document.fonts.ready);
  const { act, has, text, tab, ev } = on(p);
  const nextDay = async () => { await tab('me'); if (!(await has('[data-act="dbg"]'))) await act('fold', '[data-k="test"]'); await act('dbg', '[data-n="1"]'); await tab('today'); };
  const kg = (v) => setRuler(p, 'ruler', Math.round((v - 30) * 10 * 8));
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
      expect(await has('.nudge [data-act="mKeep"]'), 'memo nudge on day 4'); await act('mKeep'); expect(await ev(() => Object.values(S.memos).some(m => m.reviews.length === 1 && m.nextReview === addDays(today(), 7))), 'keep -> 7 days');
      await act('mDrop'); expect(await ev(() => aliveMemos().length === 2), 'drop');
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
  await tab('today'); expect(await has('.nudge [data-act="copyBackup"]') || await has('.nudge [data-act="mKeep"]'), 'backup nudge after 5 envelopes');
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
  await m.tab('read'); await m.act('bResume', `[data-id="${A}"]`);
  expect(await m.ev(([a, b]) => activeBook().id === a && S.books[b].paused && pageNow(S.books[a], today()).at === 130, [A, B]), 'resume keeps the page and shelves the other');
  await m.tab('today'); expect((await m.text('[data-act="rEdit"]')).includes('130쪽') && (await m.text('[data-act="rEdit"]')).includes('+30'), 'row follows the resumed book');
  await goDate(m.p, await m.ev(() => addDays(today(), 1).slice(5)), 0);
  await m.act('rEdit'); await pg(150); await m.act('rSave'); expect(await m.ev(() => readLog().by[today()] === 20), 'resumed book counts only new pages');
  await m.tab('read'); await m.act('bFinish'); expect(await m.ev((a) => S.books[a].finishedOn === today() && S.days[today()].reads[a] === 300 && readLog().by[today()] === 170, A), 'finish logs the last pages');
  await m.act('bUndo', `[data-id="${A}"]`); expect(await m.ev((a) => !S.books[a].finishedOn && S.books[a].reopenedOn === today() && activeBook().id === a, A), 'finish can be undone');
  // 되돌린 책을 옛 사본이 다시 '다 읽음'으로 만들지 않는다
  await m.ev((a) => { importBackup(JSON.stringify({ schemaVersion: 1, books: { [a]: Object.assign({}, S.books[a], { finishedOn: today(), reopenedOn: null, updatedAt: 5 }) } })); }, A);
  await m.p.reload(); expect(await m.ev((a) => !S.books[a].finishedOn, A), 'old finished copy overrode the undo');
  // 삭제는 두 번 눌러야 한다
  await m.tab('read'); await m.act('bDel', `[data-id="${B}"]`); expect(await m.ev((b) => !S.books[b].deleted, B) && (await m.text(`[data-act="bDel"][data-id="${B}"]`)) === '한 번 더 누르면 삭제', 'first delete tap only asks');
  await m.tab('today'); await m.tab('read'); expect((await m.text(`[data-act="bDel"][data-id="${B}"]`)) === '삭제', 'leaving cancels the delete');
  await m.act('bDel', `[data-id="${B}"]`); await m.act('bDel', `[data-id="${B}"]`);
  expect(await m.ev((b) => S.books[b].deleted && Object.values(readLog().by).join() === '30,170', B) && (await m.text('#toast')) === '삭제했어요', 'second tap deletes and its pages leave the totals');
  // 전체 쪽수를 모르는 책은 쪽을 적으면서 다 읽음으로
  await m.act('bShelve'); await m.p.fill('#bTitle', '다'); await m.act('bSave'); const C = await bid('다');
  await m.tab('today'); await m.act('rEdit'); await pg(40); await m.act('rDone');
  expect(await m.ev((c) => S.books[c].finishedOn === today() && S.days[today()].reads[c] === 40, C), 'finish from the ruler for a book without a page count');
  for (const w of [320, 390]) { await m.p.setViewportSize({ width: w, height: 800 }); await m.tab('read'); expect(await m.ev(() => document.documentElement.scrollWidth <= innerWidth), 'book lists overflow at ' + w); }
  // 옛 모양(read 한 칸)은 reads로 옮겨지고, 두 기기의 책별 기록은 합쳐진다
  await m.ev(() => { importBackup(JSON.stringify({ schemaVersion: 1, days: { '2019-05-05': { id: '2019-05-05', read: { book: 'kk', page: 7 }, updatedAt: 3 }, [today()]: { id: today(), reads: { other: 9 }, checks: {}, updatedAt: Date.now() + 1e9 } } })); });
  expect(await m.ev(([a, c]) => S.days['2019-05-05'].reads.kk === 7 && !('read' in S.days['2019-05-05']) && S.days[today()].reads.other === 9 && S.days[today()].reads[a] === 300 && S.days[today()].reads[c] === 40, [A, C]), 'legacy read converted, per-book pages merged');
  // 이 버전이 모르는 묶음은 지우지 않고 들고 다닌다
  await m.ev(() => { importBackup(JSON.stringify({ schemaVersion: 1, habits: { h1: { id: 'h1', name: '옛', updatedAt: 5 }, h2: { id: 'h2', updatedAt: 1 } }, prefs: 'x', unread: { habits: { z: { id: 'z' } } } })); });
  await m.ev(() => { importBackup(JSON.stringify({ schemaVersion: 1, habits: { h1: { id: 'h1', name: '새', updatedAt: 9 }, h2: { id: 'h2', name: '더 옛', updatedAt: 0 } } })); addMemo('저장 한 번', today()); });
  await m.p.reload();
  expect(await m.ev(() => { const d = JSON.parse(localStorage.getItem('baton.v1')), out = JSON.parse(backupText()); return d.habits.h1.name === '새' && !d.habits.h2.name && d.prefs === 'x' && d.unread.habits.z.id === 'z' && out.habits.h1.name === '새' && S.habits.h1.name === '새'; }), 'unknown collections are carried through save, reload and backup');
  expect((await m.ev(() => { try { importBackup('{"schemaVersion":2}'); return ''; } catch (e) { return e.message; } })).includes('새 버전'), 'newer backup is refused with a reason');
  // 마우스: 눈금을 휠과 끌기로 옮긴다
  const dk = on(await mk({ viewport: { width: 1100, height: 800 } })); await dk.p.goto(URL);
  await dk.p.fill('#weight', '80'); await dk.act('wSave'); await dk.act('wEdit'); await dk.p.waitForSelector('#ruler');
  const box = await dk.p.$eval('#ruler', (r) => { const b = r.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; });
  await dk.p.mouse.move(box.x, box.y); await dk.p.mouse.wheel(0, 90); await dk.p.waitForTimeout(150);
  expect((await dk.text('#wVal')) === '80.3', 'wheel moves the ruler: ' + await dk.text('#wVal'));
  await dk.p.mouse.down(); await dk.p.mouse.move(box.x - 80, box.y, { steps: 4 }); await dk.p.mouse.up(); await dk.p.waitForTimeout(150);
  expect((await dk.text('#wVal')) === '81.3', 'mouse drag moves the ruler: ' + await dk.text('#wVal'));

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
    await p8.evaluate(async () => { const c = await caches.open((await caches.keys()).find(k => k.startsWith('baton-'))); const res = await c.match('index.html'); await c.put('index.html', new Response((await res.text()) + '<!-- old -->', { headers: { 'Content-Type': 'text/html; charset=utf-8' } })); });
    await p8.reload(); await p8.waitForSelector('[data-act="reload"]', { timeout: 5000 }).catch(() => {});
    expect(await p8.$('[data-act="reload"]'), 'update notice');
    await p8.click('[data-act="reload"]'); await p8.waitForLoadState('load'); await p8.waitForTimeout(600);
    expect(!(await p8.$('[data-act="reload"]')) && !(await p8.content()).includes('<!-- old -->'), 'reload applies the new version');
  } else errs.push('FAIL service worker did not start');

  console.log('ERRS', JSON.stringify(errs, null, 1)); await b.close();
  process.exit(errs.length ? 1 : 0);
})().catch(e => { console.error('CRASH', e); process.exit(1); });
