---
name: acceptance-walkthrough
description: Record UI/app acceptance walkthroughs across any harness (AGY, Codex, Claude Code) and any platform (Web, MiniProgram, Android adb, iOS, Desktop), then render a self-contained Spotlight Coach-Mark interactive HTML report (report.html) and summary.md for asynchronous human review. Use when verifying features, running UI acceptance checks, producing walkthrough docs, or when the user asks for 验收, 走查, 走查引导, or visual verification reports.
---

# Acceptance Walkthrough（验收走查引导）

Record step-by-step visual proof while verifying an application so a human can asynchronously replay your acceptance check like an interactive product tour (dimmed mask + spotlight cutout + coach-mark popover).

This skill is **harness-agnostic and driver-agnostic**. Use whichever tool your runtime provides (built-in browser, Playwright, Chrome DevTools, `adb`, `xcrun simctl`, WeChat MiniProgram CLI, desktop screenshot) to drive the app and capture screenshots. This skill only standardizes how checkpoints are recorded and rendered.

## Workflow (4 Steps)

Locate the bundled CLI at `scripts/walkthrough.mjs` inside this skill's directory (referred to below as `$WT`).

### 1. Initialize a run directory
Create an isolated output directory inside the project (for example `.walkthrough/<timestamp>-<slug>/`):

```bash
node "$WT" init .walkthrough/20261127-checkout \
  --title "订单支付与退款验收" \
  --platform "web" \
  --harness "agy" \
  --env "Chrome 131 (1280x760)" \
  --entry "http://localhost:3000/orders"
```

### 2. Drive the app and record acceptance checkpoints
As you verify the feature, record **business checkpoints** (not every micro-click or retry). For each checkpoint:
1. Wait until the UI reaches a settled state (no half-loaded skeletons or mid-transition animations).
2. Capture a screenshot (and optionally an `afterScreenshot` right after the action completes).
3. Extract focus coordinates from your driver tool if available (see [`references/adapters.md`](references/adapters.md)).
4. Append the step via CLI (automatically stages screenshots into `shots/` and validates bounds):

```bash
node "$WT" add .walkthrough/20261127-checkout --json '{
  "group": "下单流程",
  "title": "点击右上角「+ 创建订单」按钮",
  "intent": "验证订单列表页可触发新建订单抽屉",
  "action": "click",
  "platformLabel": "Web · viewport_css",
  "screenshot": "/tmp/step-01-before.png",
  "afterScreenshot": "/tmp/step-01-after.png",
  "coordSpace": { "mode": "viewport_css", "viewport": { "width": 1280, "height": 760 } },
  "highlights": [
    { "kind": "box", "x": 1096, "y": 16, "w": 148, "h": 36, "label": "点击触发按钮", "tone": "primary" }
  ],
  "expected": "右侧滑出新建订单抽屉，包含 SKU 与优惠券表单",
  "actual": "抽屉正常滑出，表单完整，Console 0 报错",
  "status": "pass",
  "evidence": ["console.errors: 0", "POST /api/orders -> 200"]
}'
```

### 3. Write final summary notes (optional)
The CLI auto-infers `verdict` (`fail` > `pass_with_warnings` > `pass`), and you can attach an overall summary note:

```bash
node "$WT" summary .walkthrough/20261127-checkout \
  --notes "主流程通过；优惠券提示存在轻微折行告警。"
```

### 4. Render the interactive Spotlight report
```bash
node "$WT" render .walkthrough/20261127-checkout
```
This validates `manifest.json`, compresses/inlines screenshots, and produces:
- `report.html` — self-contained offline Spotlight Coach-Mark interactive walkthrough report
- `summary.md` — concise Markdown summary suitable for PR comments or chat handoff

Always hand the user the exact path to `report.html` (and `summary.md` when useful), plus a brief verdict highlighting any `warn` or `fail` steps.

## Non-Negotiable Rules

1. **Record checkpoints, not noise.** If you mis-click, retry, or wait for a server restart, do not record those retries as steps. Aim for 4–12 clean business checkpoints per flow.
2. **Never guess pixel boxes with vision.**
   - **L1 (`box`)**: Only use `kind: "box"` when coordinates come from a real programmatic source (DOM `getBoundingClientRect`, Android `uiautomator bounds`, iOS accessibility frame, MiniProgram `boundingClientRect`).
   - **L2 (`point`)**: When you only know the tap/click coordinate (e.g., `adb shell input tap x y`), use `kind: "point"`.
   - **L3 (`highlights: []`)**: When no reliable coordinate exists or you are inspecting a full screen, leave `highlights` empty. **A clean full-screen card is always better than a misaligned box.**
3. **Pick the native `coordSpace.mode` instead of doing manual DPR math.**
   - Web DOM rects → `viewport_css` with **live** `viewport: { width: window.innerWidth, height: window.innerHeight }` captured on that exact step right before taking a **viewport** (non-fullPage) screenshot. Never hardcode or reuse a previous step's viewport — the CLI rejects any step whose `viewport` aspect ratio drifts >3% from the actual screenshot.
   - Android `adb` / raw screenshot coordinates → `image_px`.
   - Pre-normalized ratios → `normalized` (`0.0` to `1.0`).
4. **Keep copy scannable (anti-wall-of-text).** Humans skim a walkthrough in 30 seconds; the popover only displays `title` and `actual` by default (collapsing `intent`, `expected`, and `evidence` into a details drawer).
   - `title`: **≤ 18 chars**, state the action or core finding directly (e.g. `积分商品列表缺新建按钮`).
   - `actual`: **1 concise sentence (≤ 40 chars)** stating the single takeaway or defect. Never dump paragraphs.
   - `expected` / `intent`: optional, **≤ 25 chars** each; do not repeat `title` or `actual`.
   - `summary.notes`: **≤ 60 chars**, only the top 1–2 blockers or overall conclusion.
5. **No hallucinated passes.** `actual` must reflect what is visibly rendered in the captured screenshot and observed in logs/network. When a step is `fail` or `warn`, highlight the failing area if possible and attach raw error evidence in `evidence`.
6. **Pair before/after on high-value transitions.** Use `afterScreenshot` on key button clicks or form submissions so the reviewer can press `Space` to inspect cause and effect in one step.

## References

- Full `manifest.json` protocol and validation rules: [`references/schema.md`](references/schema.md)
- Platform coordinate & screenshot recipes (Web, Android `adb`, iOS, WeChat MiniProgram, Desktop): [`references/adapters.md`](references/adapters.md)
