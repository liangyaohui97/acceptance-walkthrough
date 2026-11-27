# Walkthrough Manifest Schema (`v1.0`)

`manifest.json` lives at the root of each walkthrough run directory (e.g. `.walkthrough/<run-id>/manifest.json`).

## Top-Level Fields

| Field | Type | Required | Description |
| :--- | :--- | :---: | :--- |
| `schemaVersion` | `"1.0"` | Yes | Protocol version. |
| `title` | `string` | Yes | Human-readable report title. |
| `target` | `object` | No | `{ platform, harness, env, entry }` describing what was verified and by which agent. |
| `createdAt` | `string` | No | ISO-8601 timestamp. |
| `summary` | `object` | No | `{ verdict: "pass" \| "pass_with_warnings" \| "fail", notes: string }`. |
| `steps` | `Step[]` | Yes | Ordered list of acceptance checkpoints. |

## `Step` Fields

| Field | Type | Required | Description |
| :--- | :--- | :---: | :--- |
| `id` | `string` | Auto | Unique ID (auto-generated as `step-01`, `step-02` by `walkthrough add`). |
| `group` | `string` | No | Sidebar section label (e.g. `"Web 后台下单"`, `"Android 端支付"`). |
| `title` | `string` | Yes | Short imperative checkpoint title shown in sidebar and popover. |
| `intent` | `string` | No | Why this checkpoint matters (business requirement being verified). |
| `action` | `string` | No | Short verb such as `navigate`, `click`, `tap`, `input`, `swipe`, `assert`. |
| `platformLabel` | `string` | No | Optional per-step badge (useful for cross-platform runs, e.g. `"Android · image_px"`). |
| `screenshot` | `string` | Yes | Relative path under the run directory (or external path copied by `add`) or `data:` URI. |
| `afterScreenshot` | `string` | No | Optional post-action screenshot for `Space`-key before/after comparison. |
| `coordSpace` | `CoordSpace` | No | Coordinate system for `highlights`. Defaults to `{ "mode": "normalized" }`. |
| `highlights` | `Highlight[]` | No | Zero or more spotlight targets. Empty array triggers L3 full-view mode. |
| `expected` | `string` | No | Expected behavior or visual state. |
| `actual` | `string` | No | Objective observation from screenshot and logs. |
| `status` | `string` | No | `"pass"` (default), `"warn"`, `"fail"`, or `"info"`. |
| `evidence` | `string[] \| object` | No | Raw logs, HTTP statuses, selector/bounds provenance, or error traces. |

## `CoordSpace`

```json
{
  "mode": "viewport_css | image_px | normalized",
  "viewport": { "width": 1280, "height": 760 }
}
```

- **`viewport_css`**: Coordinates are CSS logical pixels from the browser viewport. `viewport` (`window.innerWidth` / `window.innerHeight`) is **required** when `highlights` is non-empty. Eliminates Retina/HiDPI DPR mismatch.
- **`image_px`**: Coordinates are raw pixel coordinates in the screenshot image itself (e.g., `adb screencap` + `uiautomator bounds` or `adb input tap x y`). Validated against actual image dimensions.
- **`normalized`**: Coordinates are ratios in `[0.0, 1.0]` relative to image width and height.

## `Highlight`

- **L1 Precise Cutout (`box`)**:
  ```json
  { "kind": "box", "x": 650, "y": 2082, "w": 374, "h": 128, "label": "立即支付", "tone": "primary" }
  ```
- **L2 Tap/Click Ripple (`point`)**:
  ```json
  { "kind": "point", "x": 741, "y": 1323, "label": "adb tap", "tone": "danger" }
  ```
- **Tone values**: `"primary"` | `"success"` | `"warn"` | `"danger"` | `"info"`. If omitted, defaults based on `step.status`.

## CLI Commands Reference

```bash
node scripts/walkthrough.mjs init <runDir> --title <title> [--platform web] [--harness agy] [--env "..."] [--entry "..."] [--force]
node scripts/walkthrough.mjs add <runDir> --json '<stepJson>'
node scripts/walkthrough.mjs add <runDir> --json-file step.json
node scripts/walkthrough.mjs summary <runDir> [--verdict pass|pass_with_warnings|fail] [--notes "..."]
node scripts/walkthrough.mjs validate <runDir>
node scripts/walkthrough.mjs render <runDir> [--out report.html] [--summary summary.md] [--no-inline] [--max-width 1600]
```
