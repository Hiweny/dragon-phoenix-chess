import { chromium, devices } from 'playwright';
import fs from 'node:fs';

const base = process.argv[2] || 'http://127.0.0.1:8130';
const outDir = process.argv[3] || 'shots';
fs.mkdirSync(outDir, { recursive: true });

const errors = [];

// 总超时保护，避免 CI 卡住
const hardStop = setTimeout(() => {
  console.error('E2E 超时，强制结束');
  process.exit(1);
}, 240000);
hardStop.unref?.();
const results = [];

function log(...a) {
  console.log(...a);
  results.push(a.join(' '));
}

async function openPage(browser, opts, tag) {
  const ctx = await browser.newContext({ locale: 'zh-CN', deviceScaleFactor: 1.5, ...opts });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`[${tag}] pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`[${tag}] console: ${m.text()}`);
  });
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(900);
  return { ctx, page };
}

async function shot(page, name) {
  await page.screenshot({ path: `${outDir}/${name}.jpg`, type: 'jpeg', quality: 82 });
}

async function clickNode(page, x, y) {
  const box = await page.locator('.board-svg').boundingBox({ timeout: 6000 }).catch(() => null);
  if (!box) {
    log('  找不到棋盘，跳过点击');
    return false;
  }
  const px = box.x + ((500 + x * 100) / 1000) * box.width;
  const py = box.y + ((500 - y * 100) / 1000) * box.height;
  await page.mouse.click(px, py);
  await page.waitForTimeout(320);
  return true;
}

async function run() {
  const browser = await chromium.launch();

  {
    const { ctx, page } = await openPage(browser, { viewport: { width: 1280, height: 900 } }, 'desktop');
    await shot(page, '01-home-desktop');
    log('首页标题:', await page.locator('.hero-title').innerText());

    await page.locator('.btn-primary').first().click();
    await page.waitForTimeout(900);
    await shot(page, '02-game-desktop');
    log('进入对局，棋盘节点数:', await page.locator('.node').count());

    await clickNode(page, 0, 1);
    let pieces = await page.locator('.piece').count();
    log('落子后棋子数:', pieces);
    await shot(page, '03-after-move');

    await clickNode(page, 0, -1);
    pieces = await page.locator('.piece').count();
    log('双方各落一子后:', pieces);
    await shot(page, '04-two-pieces');

    await page.locator('.tb-btn').first().click();
    await page.waitForTimeout(600);
    await shot(page, '05-back-home');

    await ctx.close();
  }

  {
    const { ctx, page } = await openPage(browser, { ...devices['iPhone 13'], viewport: { width: 390, height: 844 } }, 'mobile');
    await shot(page, '06-home-mobile');
    await page.locator('.btn-primary').first().click();
    await page.waitForTimeout(900);
    await shot(page, '07-game-mobile');
    await clickNode(page, 1, 1);
    await page.waitForTimeout(400);
    await shot(page, '08-mobile-piece');
    await page.setViewportSize({ width: 844, height: 390 });
    await page.waitForTimeout(500);
    await shot(page, '09-mobile-landscape');
    await ctx.close();
  }

  // ---- 设置与规则弹窗 ----
  {
    const { ctx, page } = await openPage(browser, { viewport: { width: 430, height: 900 } }, 'settings');
    await page.getByText('外观与设置').click();
    await page.waitForTimeout(600);
    await shot(page, '26-settings');
    await page.getByText('宣纸').click();
    await page.waitForTimeout(500);
    await shot(page, '27-settings-paper');
    await page.getByText('棋规').first().click().catch(() => {});
    await ctx.close();
  }

  // ---- 规则弹窗 ----
  {
    const { ctx, page } = await openPage(browser, { viewport: { width: 430, height: 900 } }, 'rules');
    await page.getByText('棋规').click();
    await page.waitForTimeout(700);
    await shot(page, '28-rules');
    await ctx.close();
  }

  // ---- 棋子样式总览 ----
  {
    const { ctx, page } = await openPage(browser, { viewport: { width: 480, height: 900 } }, 'pieces');
    await page.goto(`${base}?dev=pieces`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(900);
    await shot(page, '24-pieces');
    await ctx.close();
  }

  // ---- 走子阶段（回归：黑屏） ----
  {
    const { ctx, page } = await openPage(browser, { viewport: { width: 390, height: 844 } }, 'moving');
    await page.goto(`${base}?dev=moving`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1500);
    const bodyLen = (await page.locator('body').innerText()).length;
    log('走子页 body 文本长度:', bodyLen, '棋子:', await page.locator('.piece').count(), '节点:', await page.locator('.node').count());
    await shot(page, '23-moving');
    const box = await page.locator('.board-svg').boundingBox().catch(() => null);
    log('棋盘尺寸:', box ? `${Math.round(box.width)}x${Math.round(box.height)}` : 'null');

    // 走子：选中 (0,1) → 移到 (-1,1)
    await clickNode(page, 0, 1);
    await page.waitForTimeout(350);
    await clickNode(page, -1, 1);
    await page.waitForTimeout(600);
    log('走子后状态:', (await page.locator('.status-bar').innerText()).trim(), '棋子:', await page.locator('.piece').count());
    await shot(page, '25-after-move');
    await ctx.close();
  }

  // ---- 龙棋模式 ----
  {
    const { ctx, page } = await openPage(browser, { viewport: { width: 390, height: 844 } }, 'dragon');
    await page.locator('.mode-card').first().click();
    await page.waitForTimeout(400);
    await page.locator('.btn-primary').first().click();
    await page.waitForTimeout(900);
    await clickNode(page, 0, 1);
    await clickNode(page, 1, 1);
    await clickNode(page, 0, 2);
    await page.waitForTimeout(300);
    await shot(page, '21-dragon-mode');
    log('龙棋节点数:', await page.locator('.node').count(), '棋子:', await page.locator('.piece').count());
    await ctx.close();
  }

  // ---- 成龙特效 ----
  {
    const { ctx, page } = await openPage(browser, { viewport: { width: 1280, height: 900 } }, 'fx');
    await page.locator('.btn-primary').first().click();
    await page.waitForTimeout(700);
    await clickNode(page, 0, 1);
    await clickNode(page, 1, 1);
    await clickNode(page, 0, 2);
    await clickNode(page, 1, 0);
    const box = await page.locator('.board-svg').boundingBox();
    const px = box.x + ((500 + 0 * 100) / 1000) * box.width;
    const py = box.y + ((500 - 3 * 100) / 1000) * box.height;
    await page.mouse.click(px, py);
    await page.waitForTimeout(140);
    log('fx-debug:', await page.locator('#fx-debug').innerText());
    log('fx-layer 元素:', await page.locator('.fx-layer').count(), '龙:', await page.locator('.fx-dragon').count());
    await shot(page, '11-dragon-fx');
    await page.waitForTimeout(520);
    await shot(page, '12-dragon-fx2');
    log('fx-layer(second):', await page.locator('.fx-layer').count());
    log('成龙特效后棋子数:', await page.locator('.piece').count());
    await ctx.close();
  }

  // ---- 成凤特效 ----
  {
    const { ctx, page } = await openPage(browser, { viewport: { width: 1280, height: 900 } }, 'phx');
    await page.locator('.btn-primary').first().click();
    await page.waitForTimeout(700);
    await clickNode(page, 0, 1);
    await clickNode(page, 1, 1);
    await clickNode(page, 0, 2);
    await clickNode(page, 1, 0);
    await clickNode(page, 0, 3);
    await page.waitForTimeout(300);
    await clickNode(page, 1, 1); // 吃掉蓝子，结束吃子
    await page.waitForTimeout(500);
    await clickNode(page, 3, 0);
    await clickNode(page, 0, 4);
    await page.waitForTimeout(300);
    log('成凤阶段 fx:', await page.locator('.fx-phoenix').count(), '状态:', await page.locator('.status-bar').innerText());
    await shot(page, '19-phoenix-fx');
    await page.waitForTimeout(600);
    await shot(page, '20-phoenix-fx2');
    await ctx.close();
  }

  // ---- 联机大厅 ----
  {
    const { ctx, page } = await openPage(browser, { ...devices['iPhone 13'], viewport: { width: 390, height: 844 } }, 'online');
    await page.getByText('联机对战').click();
    await page.waitForTimeout(700);
    await shot(page, '13-online-lobby');
    await ctx.close();
  }

  {
    const { ctx, page } = await openPage(browser, { viewport: { width: 1280, height: 900 } }, 'theme');
    for (const t of ['paper', 'night']) {
      await page.evaluate((theme) => {
        document.documentElement.dataset.theme = theme;
      }, t);
      await page.waitForTimeout(400);
      await shot(page, `10-theme-${t}`);
    }
    await ctx.close();
  }


  // ---- AI 对局 ----
  {
    const { ctx, page } = await openPage(browser, { viewport: { width: 1280, height: 900 } }, 'ai');
    await page.getByText('与 AI 对弈').click();
    await page.waitForTimeout(800);
    await clickNode(page, 0, 1);
    let ok = false;
    for (let i = 0; i < 60; i++) {
      await page.waitForTimeout(500);
      const n = await page.locator('.piece').count();
      if (n >= 2) {
        ok = true;
        break;
      }
    }
    log('AI 是否落子:', ok, '棋子数:', await page.locator('.piece').count());
    await shot(page, '14-ai-game');
    try {
      const input = page.locator('.chat-input .input').first();
      if ((await input.count()) > 0) {
        await input.fill('这局让着我点吧');
        await page.locator('.chat-input button').first().click();
        for (let i = 0; i < 24; i++) {
          await page.waitForTimeout(700);
          const n = await page.locator('.chat-list .msg').count();
          if (n >= 3) break;
        }
        log('对话消息数:', await page.locator('.chat-list .msg').count());
        await shot(page, '22-ai-chat');
      }
    } catch (e) {
      log('AI 对话测试异常:', String(e).slice(0, 80));
    }
    await ctx.close();
  }

  // ---- 联机双端 ----
  {
    const ctxA = await browser.newContext({ viewport: { width: 1100, height: 820 }, locale: 'zh-CN' });
    const pageA = await ctxA.newPage();
    pageA.on('pageerror', (e) => errors.push('[onlineA] ' + e.message));
    await pageA.goto(base, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await pageA.getByText('联机对战').click();
    await pageA.getByPlaceholder('给自己起个名字').fill('甲');
    await pageA.getByText('创建房间').click();
    let code = '';
    for (let i = 0; i < 40; i++) {
      await pageA.waitForTimeout(400);
      const el = pageA.locator('[data-code]');
      if ((await el.count()) > 0) {
        code = (await el.getAttribute('data-code')) || '';
        break;
      }
    }
    log('房间码:', code);
    await shot(pageA, '15-online-waiting');

    if (code) {
      const ctxB = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'zh-CN' });
      const pageB = await ctxB.newPage();
      pageB.on('pageerror', (e) => errors.push('[onlineB] ' + e.message));
      await pageB.goto(`${base}?room=${code}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      let bReady = false;
      for (let i = 0; i < 30; i++) {
        await pageB.waitForTimeout(500);
        if ((await pageB.locator('.board-svg').count()) > 0) {
          bReady = true;
          break;
        }
      }
      log('B 端是否进入对局:', bReady, '页面提示:', (await pageB.locator('.hint').first().innerText().catch(() => '')).slice(0, 60));
      await shot(pageB, '18-online-b-join');

      await clickNode(pageA, 0, 1);
      await pageB.waitForTimeout(1400);
      log('B 端看到棋子数:', await pageB.locator('.piece').count());
      await clickNode(pageB, 0, -1);
      await pageA.waitForTimeout(1400);
      log('A 端看到棋子数:', await pageA.locator('.piece').count());

      // 聊天 + 未读红点
      await pageA.locator('.side .chat-input .input').fill('你好呀');
      await pageA.locator('.side .chat-input button').click();
      await pageB.waitForTimeout(1600);
      log('B 端未读红点:', await pageB.locator('.badge').count(), 'B 端消息数:', await pageB.locator('.msg').count());
      await shot(pageA, '16-online-game');
      await shot(pageB, '17-online-mobile');
      await ctxB.close();
    }
    await ctxA.close();
  }

  await browser.close();

  log('控制台错误数:', errors.length);
  for (const e of errors.slice(0, 20)) log('  !', e);
  fs.writeFileSync(`${outDir}/report.txt`, results.join('\n'));
  if (errors.length) process.exitCode = 1;
}

run().catch((e) => {
  console.error('E2E 失败:', e);
  for (const er of errors) console.error('  !', er);
  process.exitCode = 1;
});
