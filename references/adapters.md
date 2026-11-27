# Cross-Platform Capture Adapters

Use these recipes to capture screenshots and reliable coordinates in whichever environment your harness runs. Never estimate pixel boxes by eye; degrade cleanly from L1 (`box`) → L2 (`point`) → L3 (`highlights: []`).

---

## 1. Web (AGY Browser / Playwright / Puppeteer / Chrome DevTools)

- **Recommended `coordSpace`**: `viewport_css`
- **Screenshot**: Capture the **viewport** (not `fullPage: true`) right after reading `window.innerWidth` / `window.innerHeight` **on every step**. Never hardcode or reuse a viewport from an earlier step (browser panels and routes can resize). The CLI enforces aspect-ratio parity between `viewport` and the actual screenshot and will fail validation if they drift >3%.

### Getting L1 `box` + `viewport` in one eval call
```js
(() => {
  const el = document.querySelector('#submit-btn');
  if (!el) return null;
  el.scrollIntoView({ block: 'center', inline: 'center' });
  const r = el.getBoundingClientRect();
  return {
    coordSpace: {
      mode: 'viewport_css',
      viewport: { width: window.innerWidth, height: window.innerHeight }
    },
    highlight: {
      kind: 'box',
      x: Math.round(r.left),
      y: Math.round(r.top),
      w: Math.round(r.width),
      h: Math.round(r.height)
    }
  };
})()
```

### Playwright native equivalent
```js
const box = await locator.boundingBox();
const vp = page.viewportSize();
await page.screenshot({ path: 'step-01.png' }); // viewport screenshot
// coordSpace: { mode: 'viewport_css', viewport: vp }
// highlight: { kind: 'box', x: box.x, y: box.y, w: box.width, h: box.height }
```

---

## 2. Android (`adb` / Android CLI / Emulator / Real Device)

- **Recommended `coordSpace`**: `image_px`
- **Screenshot**:
  ```bash
  adb exec-out screencap -p > /tmp/step-01.png
  ```

### Getting L1 `box` from UIAutomator
```bash
adb shell uiautomator dump /sdcard/window_dump.xml
adb exec-out cat /sdcard/window_dump.xml
```
Parse `bounds="[x1,y1][x2,y2]"` into:
- `x = x1`, `y = y1`, `w = x2 - x1`, `h = y2 - y1`

### Degrading to L2 `point` when using `adb input tap`
If the UI is a WebView/Canvas/Flutter surface without useful UIAutomator nodes and you tapped at `(x, y)` via `adb shell input tap 741 1323`:
```json
"coordSpace": { "mode": "image_px" },
"highlights": [{ "kind": "point", "x": 741, "y": 1323, "label": "adb tap (741, 1323)" }]
```

---

## 3. iOS Simulator (`xcrun simctl` / `idb`)

- **Screenshot**:
  ```bash
  xcrun simctl io booted screenshot /tmp/step-01.png
  ```
- **L1 `box` via `idb`**:
  - `idb ui describe-all --json` returns element `frame: { x, y, width, height }` in logical points.
  - Pair with `coordSpace: { mode: "viewport_css", viewport: { width: logicalW, height: logicalH } }` (e.g. `393x852` for iPhone 15 Pro), so Retina `3x` screenshots map accurately without manual multiplication.
- **L2/L3 fallback**: If only `simctl` is available without `idb`, use `highlights: []` (L3 full-view) for visual inspection checkpoints.

---

## 4. WeChat MiniProgram Simulator (微信开发者工具)

- **Via `miniprogram-automator`**:
  - Capture with `await miniProgram.screenshot({ path: '/tmp/step-01.png' })`.
  - Get L1 `box` using `element.offset()` and `element.size()`, paired with `coordSpace.mode = "viewport_css"` and the simulator's logical screen size (e.g. `375x667` or `390x844`).
- **Via OS window screenshot (no automator)**:
  - If capturing the simulator window directly via `screencap` / macOS `screencapture`, simulator chrome/borders shift coordinates. Use **L3 (`highlights: []`)** unless you cropped strictly to the canvas and know the exact click point.

---

## 5. Desktop Apps / CLI TUI

- Capture window with `screencapture -l <windowId> /tmp/step-01.png` (macOS) or platform equivalent.
- Usually best paired with **L3 (`highlights: []`)** or **L2 (`point`)** if driven by accessibility/coordinate click tools.
