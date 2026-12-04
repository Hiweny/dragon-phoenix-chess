# 龙凤棋 · Dragon & Phoenix

一款东方风格的策略棋类游戏，包含 **龙棋** 与 **凤棋** 两种玩法，支持本地双人、**在线联机对战**（实时同步 + 对局聊天 + 认输）与 **AI 对弈**。

在线体验：<https://dpc.hiweny.kdns.fr/>

---

## 玩法

### 棋盘
- **龙棋**：3 圈同心方环，24 个交叉点，双方各 9 子。
- **凤棋**：4 圈同心方环 + 4 条对角射线，32 个交叉点，双方各 12 子。

连线只有三类：每环内部的 8 段边、四条十字轴，以及凤棋的四条对角射线。

### 阶段
1. **落子**：双方轮流在空点放子，直到手中棋子用完。
2. **走子**：每回合把一颗己方棋子沿连线移到相邻空点。

### 成龙
三颗同色棋子在同一条连线上连续相邻（中间无空点）→ 成龙，可吃对方 **1 颗普通棋子**（不能吃龙子、凤子）。

### 成凤（仅凤棋）
四颗同色棋子在同一条连线上连续相邻 → 成凤。成凤线只有 8 条（4 条十字轴 + 4 条对角射线）。
成凤可吃对方 **2 颗普通棋子**，或改吃 **1 颗龙子**；凤子不可被吃。

- **成凤覆盖成龙**：同一条线同时成龙与成凤只算成凤一次；先成龙再补子成凤则各触发一次。
- 四点上已有三子但中间隔空、补一子直接成凤，只算一次成凤。
- 棋子的「龙 / 凤 / 普通」身份是**动态**的：线被打开后该线的子会变回普通子；该子走回重新成凤会再次触发生效（从成凤一端走掉一子而剩余三子仍成龙时，成龙线保持有效，但不额外吃子）。
- 对方没有可吃棋子时，本次吃子作废，直接换手。

### 胜负
一方场上棋子被吃光且手中无子即负；走子阶段双方都无法行动判和；对局中可随时认输。

---

## 功能

- 🎨 **三套主题**：玄玉（墨玉 + 金）、宣纸（纸白 + 墨）、夜澜（深蓝 + 银青），可切换。
- ♟ **四套棋子**：玉石、围棋子、印章、灵珠，与主题独立组合。
- 🐉 **成龙 / 成凤特效**：金色游龙穿过成龙线、凤凰展翼于成凤线，均为程序化 SVG 动画，不使用 emoji。
- 🔊 **实时合成音效**：落子（己方 / 对方音色不同）、走子、吃子、龙吟、凤鸣、胜负，全部用 Web Audio 合成，无外部音频依赖。
- 🌐 **在线联机**：Cloudflare Workers + Durable Objects，WebSocket 实时同步，服务端权威校验，断线自动重连，房间码 / 邀请链接加入，内置对局聊天与认输 / 再战。
- 🤖 **AI 对弈**：默认使用公益接口（无需 Key），可添加多个自定义 OpenAI 兼容接口；AI 能读懂完整棋盘与规则并按协议落子，支持与 AI 对话、通过对话要求 AI 放水。
- 📱 **移动端优先**：竖屏 / 横屏自适应，安全区适配。

---

## 技术架构

```
浏览器 (React 19 + 手写 CSS)
   │  wss://dpc.hiweny.kdns.fr/ws
   ▼
Cloudflare Worker  ──►  Durable Object「Room」(房间状态 + 引擎校验 + 广播)
   │
   └─ 静态资源（前端构建产物内联进 Worker）
```

- **规则引擎**（`src/lib/game/`）是纯逻辑、可序列化，前端与 Worker 共用同一份代码 —— 客户端与服务端永远一致。
- 线的生成基于「沿真实连线行走」，杜绝把几何共线但无连线的三点误判为成龙。

## 部署

本项目采用「一个 Cloudflare Worker 同时托管前端与联机服务」的方式：

- **静态前端**（`dist/` 构建产物）在构建时内联进 Worker（base64），由 Worker 直接返回；
- **联机服务**是同域的 `wss://<域名>/ws`，路由到 Durable Object 房间；
- 自定义域：`dpc.hiweny.kdns.fr`（Cloudflare 免费计划，DNS 代理开启）。

为什么不用 GitHub Pages 单独承载联机：GitHub Pages 只能托管静态文件，无法运行 WebSocket 服务端。
若把前端放到 GitHub Pages，联机仍必须连回 Cloudflare（`src/lib/net.ts` 已做兼容：非本站域名时自动指向 Cloudflare），
但 `*.github.io` 在国内的可达性与速度并不稳定，因此主站保留在 Cloudflare。

### 首屏优化

- HTML 内联全部关键 CSS（省一次 RTT），并内置骨架屏（JS 加载完成前即可看到标题与加载条）
- JS/CSS 产物带内容 hash，`Cache-Control: immutable`，二次访问零请求
- 成龙/成凤贴图外置为独立 webp，空闲时预加载，不拖慢首屏
- Worker 侧使用 Cache API 缓存 HTML（TTFB 从 ~2.2s 降到 ~0.7s）

## 本地开发

```bash
npm install
npm run engine:test      # 规则引擎单元测试（27 项）
node build.mjs           # 构建前端 → dist/
node build-worker.mjs    # 打包 Worker → server/worker.js
python3 scripts/deploy.py  # 部署（需要 CLOUDFLARE_API_TOKEN）
```

## 调试参数

- `?dev=moving`：直接进入走子阶段的测试局面
- `?dev=pieces`：棋子样式总览
- `?room=XXXXX`：直接用邀请码进入联机房间

## 目录

```
src/
  lib/game/       规则引擎（geometry / engine）
  lib/ai.ts       AI 决策与对话
  lib/net.ts      联机客户端（WebSocket + 重连）
  lib/sound.ts    合成音效
  components/     棋盘、棋子、特效、弹层、聊天
  screens/        首页 / 本地与 AI 对局 / 联机对局
server/
  room.ts         Durable Object + Worker 入口
tests/
  run.mjs         引擎单元测试
  e2e.mjs         Playwright 截图与冒烟测试
```
