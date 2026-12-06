/**
 * AI 对局基准测试
 *  用法：
 *    node tests/ai-bench.mjs free            # 公益接口
 *    node tests/ai-bench.mjs openai <baseUrl> <apiKey> <model>
 * 说明：脚本控制「红方」用本地启发式走棋，AI 执蓝方，跑完整一局。
 */
const { Game, AIBrain, fallbackMove, applyAIMove, describeGame } = await import('./ai.mjs');

const who = process.argv[2] || 'free';
const baseUrl = process.argv[3] || '';
const apiKey = process.argv[4] || '';
const model = process.argv[5] || '';

const settings = {
  theme: 'mist',
  redPiece: 'apple',
  bluePiece: 'orbit',
  sound: false,
  volume: 0,
  playerName: '',
  aiProvider: who === 'openai' ? 'test' : 'free',
  profiles: baseUrl ? [{ id: 'test', name: 'test', baseUrl, apiKey, model, vision: !!process.env.VISION }] : [],
  persona: '',
  showHints: false,
  animLevel: 'lite',
};

const mode = process.argv[6] || 'phoenix';
const g = new Game(mode);
const brain = new AIBrain(mode, 'blue', settings);

function randomMove(gg) {
  const geom = gg.geom;
  if (gg.phase === 'placing') {
    const e = geom.nodes.filter((n) => !gg.board.get(n));
    return e.length ? { action: 'place', node: e[Math.floor(Math.random() * e.length)] } : { action: 'skip' };
  }
  if (gg.phase === 'moving') {
    const opts = [];
    for (const n of geom.nodes) {
      if (gg.board.get(n) !== 'red') continue;
      for (const t of (geom.adj[n] || []).filter((x) => !gg.board.get(x))) opts.push({ action: 'move', from: n, to: t });
    }
    return opts.length ? opts[Math.floor(Math.random() * opts.length)] : { action: 'skip' };
  }
  const t = gg.getEatTargets();
  return t.length ? { action: 'eat', node: t[Math.floor(Math.random() * t.length)] } : { action: 'skip' };
}

const stats = { turns: 0, openai: 0, free: 0, local: 0, illegal: 0, ms: [] };
const t0 = Date.now();

for (let step = 0; step < 80; step++) {
  if (g.phase === 'gameover') break;
  if (g.current === 'red') {
    const mv = process.env.RANDOM_RED ? randomMove(g) : fallbackMove(g);
    const r = applyAIMove(g, mv);
    if (!r) break;
    brain.notePlayer(`你${mv.action === 'place' ? `在 ${mv.node} 落子` : mv.action === 'move' ? `把 ${mv.from} 走到 ${mv.to}` : mv.action === 'eat' ? `吃掉 ${mv.node}` : '跳过'}`);
    continue;
  }
  const started = Date.now();
  const snap = g.clone();
  let dec;
  try {
    dec = await brain.decide(snap);
  } catch (e) {
    stats.illegal++;
    console.log('  !! decide 抛错', String(e).slice(0, 120));
    break;
  }
  const cost = Date.now() - started;
  stats.ms.push(cost);
  stats.turns++;
  stats[dec.source] = (stats[dec.source] || 0) + 1;
  const res = applyAIMove(g, dec.move);
  if (!res) {
    stats.illegal++;
    console.log('  ✗ 非法动作', JSON.stringify(dec.move));
    break;
  }
  if (step % 4 === 0 || g.phase === 'gameover') {
    console.log(
      `[${String(stats.turns).padStart(2)}] ${dec.source.padEnd(6)} ${cost}ms  ${JSON.stringify(dec.move)}` +
        (dec.said ? `  说：${String(dec.said).slice(0, 30)}` : ''),
    );
  }
}

const dur = ((Date.now() - t0) / 1000).toFixed(1);
const avg = stats.ms.length ? Math.round(stats.ms.reduce((a, b) => a + b, 0) / stats.ms.length) : 0;
console.log('\n===== 结果 =====');
console.log('模式', mode, '| 手数', stats.turns, '| 总耗时', dur + 's', '| 平均每手', avg + 'ms');
console.log('来源: openai', stats.openai || 0, '/ free', stats.free || 0, '/ local', stats.local || 0, '| 非法', stats.illegal);
console.log('终局:', g.phase, g.winner ? `${g.winner} 胜` : g.draw ? '和棋' : '未完');
console.log('剩余子: 红', g.getOnBoardCount('red'), '蓝', g.getOnBoardCount('blue'));
if (process.env.DUMP_LAST) console.log('\n' + describeGame(g, 'blue'));
