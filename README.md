# acceptance-walkthrough

A harness-agnostic, cross-platform Agent Skill for recording UI/app acceptance walkthroughs and rendering them as self-contained **Spotlight Coach-Mark** interactive HTML reports (`report.html`) plus Markdown summaries (`summary.md`).

Works with any coding agent harness (Antigravity / AGY, Codex, Claude Code, Cursor, etc.) and any target platform (Web, Android `adb`, iOS Simulator, WeChat MiniProgram, Desktop) without coupling to a specific browser or automation driver.

## Features

- **Spotlight Coach-Mark Replay (`report.html`)**: Dimmed overlay with crisp SVG cutouts, smart-positioned explanation popovers, keyboard navigation (`←`/`→`, `Space` for before/after comparison, `H` to toggle mask), auto-play, and one-click filtering for `Warn` / `Fail` steps.
- **Zero-Dependency CLI (`scripts/walkthrough.mjs`)**: Pure Node.js (18+) with `init`, `add`, `summary`, `validate`, and `render` commands.
- **DPR-Safe Coordinate Normalization**: Supports `viewport_css`, `image_px`, and `normalized` coordinate spaces so Retina/HiDPI and mobile screenshots never drift.
- **3-Level Graceful Degradation**:
  - **L1 (`box`)**: Precise bounding box cutout from DOM / `uiautomator` / accessibility tree.
  - **L2 (`point`)**: Pulsing ripple marker when only tap/click coordinates exist.
  - **L3 (`highlights: []`)**: Clean full-screen card when no reliable coordinates exist.
- **Offline Single-File Sharing**: Images are automatically inlined (with optional compression via macOS `sips`).

## Install as an Agent Skill

Clone directly into your harness's skills directory:

```bash
# Antigravity (AGY)
git clone https://github.com/liangyaohui97/acceptance-walkthrough.git ~/.gemini/config/skills/acceptance-walkthrough

# Claude Code
git clone https://github.com/liangyaohui97/acceptance-walkthrough.git ~/.claude/skills/acceptance-walkthrough

# Codex
git clone https://github.com/liangyaohui97/acceptance-walkthrough.git ~/.codex/skills/acceptance-walkthrough

# Project-local (shared via repo)
git clone https://github.com/liangyaohui97/acceptance-walkthrough.git .agents/skills/acceptance-walkthrough
```

## Quick Start

```bash
WT=scripts/walkthrough.mjs

# 1. Initialize a run
node "$WT" init .walkthrough/checkout-demo \
  --title "Checkout Flow Acceptance" \
  --platform "web" \
  --harness "agy" \
  --env "Chrome 131 (1280x760)"

# 2. Record checkpoints
node "$WT" add .walkthrough/checkout-demo --json '{
  "group": "Checkout",
  "title": "Click Create Order button",
  "intent": "Verify order drawer opens cleanly",
  "action": "click",
  "screenshot": "/path/to/before.png",
  "afterScreenshot": "/path/to/after.png",
  "coordSpace": { "mode": "viewport_css", "viewport": { "width": 1280, "height": 760 } },
  "highlights": [{ "kind": "box", "x": 1096, "y": 16, "w": 148, "h": 36, "label": "Create Order" }],
  "expected": "Order drawer opens with SKU and coupon fields",
  "actual": "Drawer opened cleanly with 0 console errors",
  "status": "pass",
  "evidence": ["console.errors: 0"]
}'

# 3. Render standalone report.html and summary.md
node "$WT" render .walkthrough/checkout-demo
```

## Repository Structure

```text
acceptance-walkthrough/
├── SKILL.md                  # Agent instructions, checkpoint granularity & anti-hallucination rules
├── references/
│   ├── schema.md             # manifest.json v1.0 specification
│   └── adapters.md           # Web / Android adb / iOS / MiniProgram / Desktop capture recipes
├── scripts/
│   ├── walkthrough.mjs       # Zero-dependency Node 18+ CLI
│   └── template.html         # Spotlight interactive HTML report template
└── examples/
    └── demo-report.html      # Interactive standalone demo (open directly in browser)
```
