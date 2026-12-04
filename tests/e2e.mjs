import { chromium, devices } from 'playwright';
import fs from 'node:fs';

const base = process.argv[2] || 'http://127.0.0.1:8130';
const outDir = process.argv[3] || 'shots';
fs.mkdirSync(outDir, { recursive: true });

const errors = [];
const results = [];

function log(...a) {
  console.log(...a);
  results.push(a.join(' '));
}

async function openPage(browser, opts, tag) {
  const ctx = await browser.newContext({ locale: 'zh-CN', deviceScaleFactor: 2, ...opts });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`[${tag}] pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`[${tag}] console: ${m.text()}`);
  });
  await page.goto(base, { waitUntil: 'networkidle', timeout: 45000 });
  await page.waitForTimeout(900);
  return { ctx, page };
}

async function clickNode(page, x, y) {
  const box = await page.locator('.board-svg').boundingBox();
  if (!box) throw new Error('找不到棋盘');
  const px = box.x + ((500 + x * 100) / 1000) * box.width;
  const py = box.y + ((500 - y * 100) / 1000) * box.height;
  await page.mouse.click(px, py);
  await page.waitForTimeout(320);
}

async function run() {
  const browser = await chromium.launch();

  {
    const { ctx, page } = await openPage(browser, { viewport: { width: 1280, height: 900 } }, 'desktop');
    await page.screenshot({ path: `${outDir}/01-home-desktop.png` });
    log('首页标题:', await page.locator('.hero-title').innerText());

    await page.locator('.btn-primary').first().click();
    await page.waitForTimeout(900);
    await page.screenshot({ path: `${outDir}/02-game-desktop.png` });
    log('进入对局，棋盘节点数:', await page.locator('.node').count());

    await clickNode(page, 0, 1);
    let pieces = await page.locator('.piece').count();
    log('落子后棋子数:', pieces);
    await page.screenshot({ path: `${outDir}/03-after-move.png` });

    await clickNode(page, 0, -1);
    pieces = await page.locator('.piece').count();
    log('双方各落一子后:', pieces);
    await page.screenshot({ path: `${outDir}/04-two-pieces.png` });

    await page.locator('.tb-btn').first().click();
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${outDir}/05-back-home.png` });

    await ctx.close();
  }

  {
    const { ctx, page } = await openPage(browser, { ...devices['iPhone 13'], viewport: { width: 390, height: 844 } }, 'mobile');
    await page.screenshot({ path: `${outDir}/06-home-mobile.png` });
    await page.locator('.btn-primary').first().click();
    await page.waitForTimeout(900);
    await page.screenshot({ path: `${outDir}/07-game-mobile.png` });
    await clickNode(page, 1, 1);
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${outDir}/08-mobile-piece.png` });
    await page.setViewportSize({ width: 844, height: 390 });
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${outDir}/09-mobile-landscape.png` });
    await ctx.close();
  }

  {
    const { ctx, page } = await openPage(browser, { viewport: { width: 1280, height: 900 } }, 'theme');
    for (const t of ['paper', 'night']) {
      await page.evaluate((theme) => {
        document.documentElement.dataset.theme = theme;
      }, t);
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${outDir}/10-theme-${t}.png` });
    }
    await ctx.close();
  }

  await browser.close();

  log('控制台错误数:', errors.length);
  for (const e of errors.slice(0, 20)) log('  !', e);
  fs.writeFileSync(`${outDir}/report.txt`, results.join('\n'));
  if (errors.length) process.exitCode = 1;
}

run().catch((e) => {
  console.error('E2E 失败:', e);
  process.exitCode = 1;
});
