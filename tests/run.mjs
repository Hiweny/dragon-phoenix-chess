import assert from 'node:assert/strict';
import { Game } from './engine.mjs';
import { getGeometry } from './geometry.mjs';

let pass = 0;
const failures = [];
function test(name, fn) {
  try {
    fn();
    pass++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failures.push({ name, e });
    console.log(`  ✗ ${name}\n     ${e && e.message ? e.message : e}`);
  }
}

const HANDS = { red: 6, blue: 6 };

function mk(mode, pieces, opts = {}) {
  const g = new Game(mode);
  g.setPosition(pieces, { phase: 'placing', current: 'red', hand: HANDS, ...opts });
  return g;
}

/** 在棋盘上找 n 个互不相邻（因此不可能成线）的空闲节点 */
function spare(mode, used, n) {
  const g = getGeometry(mode);
  const picked = [];
  for (const node of g.nodes) {
    if (used.includes(node)) continue;
    if (picked.some((p) => g.adj[p].includes(node))) continue;
    picked.push(node);
    if (picked.length === n) return picked;
  }
  return picked;
}

const hasEffect = (res, type) => res.effects.some((e) => e.type === type);

// ─────────────────────────────────────────────
console.log('\n[1] 棋盘几何');
// ─────────────────────────────────────────────
test('龙棋 24 节点 / 16 条成龙线 / 0 条成凤线', () => {
  const g = getGeometry('dragon');
  assert.equal(g.nodes.length, 24);
  assert.equal(g.dragonLines.length, 16);
  assert.equal(g.phoenixLines.length, 0);
});
test('凤棋 32 节点 / 32 条成龙线 / 8 条成凤线', () => {
  const g = getGeometry('phoenix');
  assert.equal(g.nodes.length, 32);
  assert.equal(g.dragonLines.length, 32);
  assert.equal(g.phoenixLines.length, 8);
});
test('所有线的相邻两点之间都有真实连线', () => {
  for (const mode of ['dragon', 'phoenix']) {
    const g = getGeometry(mode);
    const edges = new Set(g.edges.map(([a, b]) => [a, b].sort().join('|')));
    for (const line of [...g.dragonLines, ...g.phoenixLines]) {
      for (let i = 0; i < line.length - 1; i++) {
        const k = [line[i], line[i + 1]].sort().join('|');
        assert.ok(edges.has(k), `${mode} 线 ${line.join(' ')} 中 ${line[i]}-${line[i + 1]} 无边`);
      }
    }
  }
});
test('不存在「几何共线但棋盘无连线」的假成龙线', () => {
  for (const mode of ['dragon', 'phoenix']) {
    const g = getGeometry(mode);
    const keys = new Set(g.dragonLines.map((l) => [...l].sort().join('|')));
    const fake = [
      ['0,2', '1,1', '2,0'],
      ['0,-2', '1,-1', '2,0'],
      ['-2,0', '-1,1', '0,2'],
      ['-2,0', '-1,-1', '0,-2'],
    ];
    for (const f of fake) {
      if (f.every((n) => g.nodes.includes(n))) {
        assert.ok(!keys.has([...f].sort().join('|')), `${mode} 不应把 ${f.join(' ')} 算作成龙线`);
      }
    }
  }
});

// ─────────────────────────────────────────────
console.log('\n[2] 成龙触发');
// ─────────────────────────────────────────────
test('三子连线触发成龙并进入吃子阶段', () => {
  const pieces = { '0,1': 'red', '0,2': 'red' };
  const sp = spare('phoenix', ['0,1', '0,2', '0,3'], 2);
  pieces[sp[0]] = 'blue';
  pieces[sp[1]] = 'blue';
  const g = mk('phoenix', pieces);
  const r = g.placeAt('0,3');
  assert.ok(r.ok, r.message);
  assert.ok(hasEffect(r, 'dragon'), '应产生成龙特效');
  assert.equal(g.phase, 'eating');
  assert.equal(g.eatQueue.length, 1);
  assert.equal(g.eatQueue[0].kind, 'dragon');
});
test('假线（(0,2)(1,1)(2,0)）不触发成龙', () => {
  const g = mk('phoenix', { '0,2': 'red', '1,1': 'red', '4,-4': 'blue' });
  const r = g.placeAt('2,0');
  assert.ok(r.ok, r.message);
  assert.ok(!hasEffect(r, 'dragon'), '不应触发成龙');
  assert.notEqual(g.phase, 'eating');
});
test('32 条成龙线逐一验证都能触发成龙', () => {
  const geom = getGeometry('phoenix');
  for (const line of geom.dragonLines) {
    const pieces = { [line[0]]: 'red', [line[1]]: 'red' };
    const sp = spare('phoenix', line, 2);
    pieces[sp[0]] = 'blue';
    pieces[sp[1]] = 'blue';
    const g = mk('phoenix', pieces);
    const r = g.placeAt(line[2]);
    assert.ok(r.ok, `${line.join(' ')} -> ${r.message}`);
    assert.ok(hasEffect(r, 'dragon'), `${line.join(' ')} 未触发成龙`);
  }
});

// ─────────────────────────────────────────────
console.log('\n[3] 成凤触发与覆盖');
// ─────────────────────────────────────────────
test('已有成龙线再补一子成凤 → 只触发成凤一次', () => {
  const pieces = { '0,1': 'red', '0,2': 'red', '0,3': 'red' };
  const sp = spare('phoenix', ['0,1', '0,2', '0,3', '0,4'], 2);
  pieces[sp[0]] = 'blue';
  pieces[sp[1]] = 'blue';
  const g = mk('phoenix', pieces);
  const r = g.placeAt('0,4');
  assert.ok(hasEffect(r, 'phoenix'), '应触发成凤');
  assert.equal(g.eatQueue.length, 1, `吃子任务数应为 1，实际 ${g.eatQueue.length}`);
  assert.equal(g.eatQueue[0].kind, 'phoenix');
});
test('四子中隔一个空点，补子直接成凤 → 只触发一次成凤', () => {
  const pieces = { '0,1': 'red', '0,2': 'red', '0,4': 'red' };
  const sp = spare('phoenix', ['0,1', '0,2', '0,3', '0,4'], 2);
  pieces[sp[0]] = 'blue';
  pieces[sp[1]] = 'blue';
  const g = mk('phoenix', pieces);
  const r = g.placeAt('0,3');
  assert.ok(hasEffect(r, 'phoenix'));
  assert.equal(g.eatQueue.length, 1);
  assert.equal(g.eatQueue[0].kind, 'phoenix');
});
test('8 条成凤线全部可触发且只触发一次成凤', () => {
  const geom = getGeometry('phoenix');
  for (const line of geom.phoenixLines) {
    const pieces = { [line[0]]: 'red', [line[1]]: 'red', [line[2]]: 'red' };
    const sp = spare('phoenix', line, 2);
    pieces[sp[0]] = 'blue';
    pieces[sp[1]] = 'blue';
    const g = mk('phoenix', pieces);
    const r = g.placeAt(line[3]);
    assert.ok(r.ok, `${line.join(' ')} -> ${r.message}`);
    assert.ok(hasEffect(r, 'phoenix'), `${line.join(' ')} 未成凤`);
    assert.equal(
      g.eatQueue.filter((t) => t.kind === 'phoenix').length,
      1,
      `${line.join(' ')} 成凤次数应为 1`,
    );
  }
});

// ─────────────────────────────────────────────
console.log('\n[4] 吃子规则');
// ─────────────────────────────────────────────
test('成龙只能吃普通子', () => {
  const sp = spare('phoenix', ['0,1', '0,2', '0,3'], 2);
  const g = mk('phoenix', { '0,1': 'red', '0,2': 'red', [sp[0]]: 'blue', [sp[1]]: 'blue' });
  g.placeAt('0,3');
  assert.equal(g.phase, 'eating');
  assert.deepEqual(g.getEatTargets().sort(), sp.slice().sort());
  const r = g.eatAt(sp[0]);
  assert.ok(r.ok, r.message);
  assert.equal(g.board.get(sp[0]), null);
  assert.notEqual(g.phase, 'eating');
});
test('成龙不能吃龙子', () => {
  const blueLine = ['-1,1', '-1,0', '-1,-1'];
  const extra = spare('phoenix', ['0,1', '0,2', '0,3', ...blueLine], 1);
  const g = mk('phoenix', {
    '0,1': 'red', '0,2': 'red',
    [blueLine[0]]: 'blue', [blueLine[1]]: 'blue', [blueLine[2]]: 'blue',
    [extra[0]]: 'blue',
  });
  g.placeAt('0,3');
  assert.equal(g.phase, 'eating');
  assert.deepEqual(g.getEatTargets(), [extra[0]], '可吃目标只有普通子');
  const r = g.eatAt('-1,0');
  assert.equal(r.ok, false);
  assert.match(r.message, /普通/);
});
test('成龙不能吃凤子', () => {
  const g = mk('phoenix', {
    '0,1': 'red', '0,2': 'red',
    '-4,0': 'blue', '-3,0': 'blue', '-2,0': 'blue', '-1,0': 'blue',
  });
  g.placeAt('0,3');
  const r = g.eatAt('-2,0');
  assert.equal(r.ok, false);
});
test('成凤可吃两颗普通子', () => {
  const sp = spare('phoenix', ['0,1', '0,2', '0,3', '0,4'], 3);
  const g = mk('phoenix', {
    '0,1': 'red', '0,2': 'red', '0,3': 'red',
    [sp[0]]: 'blue', [sp[1]]: 'blue', [sp[2]]: 'blue',
  });
  g.placeAt('0,4');
  assert.equal(g.phase, 'eating');
  const r1 = g.eatAt(sp[0]);
  assert.ok(r1.ok, r1.message);
  assert.equal(r1.kind, 'select');
  assert.equal(g.board.get(sp[0]), 'blue', '第一颗尚未移除');
  const r2 = g.eatAt(sp[1]);
  assert.ok(r2.ok, r2.message);
  assert.equal(g.board.get(sp[0]), null);
  assert.equal(g.board.get(sp[1]), null);
});
test('成凤可改吃一颗龙子', () => {
  const g = mk('phoenix', {
    '0,1': 'red', '0,2': 'red', '0,3': 'red',
    '-1,1': 'blue', '-1,0': 'blue', '-1,-1': 'blue',
  });
  g.placeAt('0,4');
  assert.equal(g.phase, 'eating');
  const r = g.eatAt('-1,0');
  assert.ok(r.ok, r.message);
  assert.equal(g.board.get('-1,0'), null);
  assert.notEqual(g.phase, 'eating');
});
test('成凤不能吃凤子', () => {
  const blueLine = ['-4,0', '-3,0', '-2,0', '-1,0'];
  const extra = spare('phoenix', ['0,1', '0,2', '0,3', '0,4', ...blueLine], 1);
  const g = mk('phoenix', {
    '0,1': 'red', '0,2': 'red', '0,3': 'red',
    '-4,0': 'blue', '-3,0': 'blue', '-2,0': 'blue', '-1,0': 'blue',
    [extra[0]]: 'blue',
  });
  g.placeAt('0,4');
  assert.equal(g.phase, 'eating');
  assert.deepEqual(g.getEatTargets(), [extra[0]], '凤子不可被选');
  const r = g.eatAt('-2,0');
  assert.equal(r.ok, false);
  assert.match(r.message, /凤子/);
});
test('对方只有凤子时成龙无法吃子，自动进入下一回合', () => {
  const g = mk('phoenix', {
    '0,1': 'red', '0,2': 'red',
    '-4,0': 'blue', '-3,0': 'blue', '-2,0': 'blue', '-1,0': 'blue',
  });
  g.placeAt('0,3');
  assert.notEqual(g.phase, 'eating', '应自动跳过吃子');
  assert.equal(g.current, 'blue');
});
test('对手只有一颗普通子时成凤只吃一颗', () => {
  const sp = spare('phoenix', ['0,1', '0,2', '0,3', '0,4'], 1);
  const g = mk('phoenix', { '0,1': 'red', '0,2': 'red', '0,3': 'red', [sp[0]]: 'blue' });
  g.placeAt('0,4');
  const r = g.eatAt(sp[0]);
  assert.ok(r.ok, r.message);
  assert.equal(g.board.get(sp[0]), null);
});

// ─────────────────────────────────────────────
console.log('\n[5] 走子与线的动态变化');
// ─────────────────────────────────────────────
test('成凤线中段被打开且无成龙线 → 剩余子全部变普通', () => {
  const g = new Game('phoenix');
  g.setPosition(
    {
      '0,1': 'red', '0,2': 'red', '0,3': 'red', '0,4': 'red',
      '4,4': 'red', '4,-4': 'blue', '3,-3': 'blue',
    },
    { phase: 'moving', current: 'red' },
  );
  assert.equal(g.roleOf('0,1'), 'phoenix');
  const r = g.moveFrom('0,2', '2,2');
  assert.ok(r.ok, r.message);
  assert.equal(g.roleOf('0,1'), 'normal');
  assert.equal(g.roleOf('0,3'), 'normal');
  assert.equal(g.roleOf('0,4'), 'normal');
  assert.notEqual(g.phase, 'eating');
});
test('走出成凤一端，剩余成龙线保持效力（不额外吃子）', () => {
  const g = new Game('phoenix');
  g.setPosition(
    {
      '0,1': 'red', '0,2': 'red', '0,3': 'red', '0,4': 'red',
      '4,-4': 'blue', '3,-3': 'blue',
    },
    { phase: 'moving', current: 'red' },
  );
  const r = g.moveFrom('0,4', '4,4');
  assert.ok(r.ok, r.message);
  assert.equal(g.phase, 'moving', '不应进入吃子阶段');
  assert.equal(g.roleOf('0,1'), 'dragon');
  assert.equal(g.roleOf('0,3'), 'dragon');
});
test('把子走回成凤线 → 再次触发成凤', () => {
  const g = new Game('phoenix');
  g.setPosition(
    {
      '0,1': 'red', '0,3': 'red', '0,4': 'red', '2,2': 'red', '4,4': 'red',
      '4,-4': 'blue', '3,-3': 'blue',
    },
    { phase: 'moving', current: 'red' },
  );
  const r = g.moveFrom('2,2', '0,2');
  assert.ok(r.ok, r.message);
  assert.ok(hasEffect(r, 'phoenix'), '走回成凤应触发成凤');
  assert.equal(g.eatQueue.length, 1);
  assert.equal(g.eatQueue[0].kind, 'phoenix');
});
test('走子形成成龙也会触发吃子', () => {
  const g = new Game('phoenix');
  g.setPosition(
    { '1,1': 'red', '1,0': 'red', '0,-1': 'red', '4,-4': 'blue' },
    { phase: 'moving', current: 'red' },
  );
  const r = g.moveFrom('0,-1', '1,-1');
  assert.ok(r.ok, r.message);
  assert.ok(hasEffect(r, 'dragon'));
  assert.equal(g.phase, 'eating');
});

// ─────────────────────────────────────────────
console.log('\n[6] 胜负与阶段');
// ─────────────────────────────────────────────
test('吃光对方最后一子判胜', () => {
  const sp = spare('phoenix', ['0,1', '0,2', '0,3'], 1);
  const g = mk('phoenix', { '0,1': 'red', '0,2': 'red', [sp[0]]: 'blue' }, { hand: { red: 1, blue: 0 } });
  g.placeAt('0,3');
  const r = g.eatAt(sp[0]);
  assert.equal(g.phase, 'gameover');
  assert.equal(g.winner, 'red');
  assert.ok(hasEffect(r, 'win'));
});
test('双方手牌落完后进入走子阶段', () => {
  const sp = spare('dragon', ['0,1', '1,1'], 1);
  const g = mk('dragon', { [sp[0]]: 'blue' }, { hand: { red: 1, blue: 0 } });
  g.placeAt('0,1');
  assert.equal(g.phase, 'moving');
});
test('满盘时 hasAnyMove 为 false', () => {
  const geom = getGeometry('phoenix');
  const pieces = {};
  geom.nodes.forEach((n, i) => {
    pieces[n] = i % 2 === 0 ? 'red' : 'blue';
  });
  const g = new Game('phoenix');
  g.setPosition(pieces, { phase: 'moving', current: 'red' });
  assert.equal(g.hasAnyMove('red'), false);
  assert.equal(g.hasAnyMove('blue'), false);
});

// ─────────────────────────────────────────────
console.log('\n[7] 序列化与对局一致性');
// ─────────────────────────────────────────────
test('serialize / load 往返一致', () => {
  const sp = spare('phoenix', ['0,1', '0,2', '0,3'], 1);
  const g = mk('phoenix', { '0,1': 'red', '0,2': 'red', [sp[0]]: 'blue' });
  g.placeAt('0,3');
  const s = g.serialize();
  const g2 = new Game('phoenix');
  g2.load(s);
  assert.deepEqual(g2.serialize(), s);
  assert.equal(g2.getEatTargets().sort().join('|'), g.getEatTargets().sort().join('|'));
});
test('随机对局（两种模式各 400 步）不崩溃且状态自洽', () => {
  for (const mode of ['dragon', 'phoenix']) {
    const g = new Game(mode);
    let guard = 0;
    while (g.phase !== 'gameover' && guard++ < 400) {
      if (g.phase === 'placing') {
        const empty = g.geom.nodes.filter((n) => !g.board.get(n));
        if (!empty.length) break;
        g.placeAt(empty[Math.floor(Math.random() * empty.length)]);
      } else if (g.phase === 'moving') {
        const movable = g.geom.nodes.filter((n) => g.board.get(n) === g.current && g.hasMove(n));
        if (!movable.length) break;
        const from = movable[Math.floor(Math.random() * movable.length)];
        const tos = g.getLegalMoves(from);
        g.moveFrom(from, tos[Math.floor(Math.random() * tos.length)]);
      } else if (g.phase === 'eating') {
        const t = g.getEatTargets();
        if (!t.length) g.skipEat();
        else g.eatAt(t[Math.floor(Math.random() * t.length)]);
      }
      const cnt = g.getPieces().length;
      assert.equal(cnt, g.getOnBoardCount('red') + g.getOnBoardCount('blue'));
      if (g.phase === 'eating') assert.ok(g.eatQueue.length > 0);
      if (g.phase !== 'eating') assert.equal(g.eatPick, null);
    }
    assert.ok(guard <= 400, `${mode} 随机对局异常`) ;
  }
});

console.log(`\n结果：${pass} 通过，${failures.length} 失败`);
if (failures.length) {
  for (const f of failures) console.log(`\n[${f.name}]\n${f.e && f.e.stack ? f.e.stack : f.e}`);
  process.exit(1);
}
