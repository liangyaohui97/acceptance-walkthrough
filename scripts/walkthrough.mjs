#!/usr/bin/env node
/**
 * acceptance-walkthrough CLI (zero external dependencies, Node 18+)
 *
 * Commands:
 *   init <runDir> --title <title> [--platform web] [--harness agy] [--env "..."] [--entry "..."] [--force]
 *   add <runDir> (--json <json> | --json-file <path> | --title ... --screenshot ...)
 *   summary <runDir> [--verdict pass|pass_with_warnings|fail] [--notes "..."]
 *   validate <runDir>
 *   render <runDir> [--out report.html] [--summary summary.md] [--no-inline] [--max-width 1600]
 */

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TEMPLATE_PATH = path.join(__dirname, "template.html");
const VALID_STATUSES = new Set(["pass", "warn", "fail", "info"]);
const VALID_VERDICTS = new Set(["pass", "pass_with_warnings", "fail"]);
const VALID_COORD_MODES = new Set(["normalized", "image_px", "viewport_css"]);

function die(msg) {
  console.error(`[walkthrough] ERROR: ${msg}`);
  process.exit(1);
}

function parseArgs(argv) {
  const positionals = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith("--")) {
      const eqIdx = arg.indexOf("=");
      if (eqIdx !== -1) {
        flags[arg.slice(2, eqIdx)] = arg.slice(eqIdx + 1);
      } else {
        const key = arg.slice(2);
        const next = argv[i + 1];
        if (next === undefined || next.startsWith("--")) {
          flags[key] = true;
        } else {
          flags[key] = next;
          i++;
        }
      }
    } else {
      positionals.push(arg);
    }
  }
  return { positionals, flags };
}

function manifestPath(runDir) {
  return path.join(runDir, "manifest.json");
}

function loadManifest(runDir) {
  const p = manifestPath(runDir);
  if (!fs.existsSync(p)) {
    die(`manifest.json not found in ${runDir}. Run "init" first.`);
  }
  try {
    return JSON.parse(fs.readFileSync(p, "utf8"));
  } catch (err) {
    die(`Invalid JSON in ${p}: ${err.message}`);
  }
}

function saveManifest(runDir, data) {
  fs.writeFileSync(manifestPath(runDir), JSON.stringify(data, null, 2) + "\n", "utf8");
}

function readImageDimensions(filePath) {
  const buf = fs.readFileSync(filePath);
  const ext = path.extname(filePath).toLowerCase();

  // PNG: bytes 16..23 big-endian width/height
  if (buf.length >= 24 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), mime: "image/png" };
  }
  // JPEG: scan SOF0/SOF2 markers
  if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let offset = 2;
    while (offset < buf.length - 9) {
      if (buf[offset] !== 0xff) break;
      const marker = buf[offset + 1];
      const len = buf.readUInt16BE(offset + 2);
      if (marker === 0xc0 || marker === 0xc2) {
        return { width: buf.readUInt16BE(offset + 7), height: buf.readUInt16BE(offset + 5), mime: "image/jpeg" };
      }
      offset += 2 + len;
    }
    return { width: null, height: null, mime: "image/jpeg" };
  }
  // WebP
  if (buf.length >= 30 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") {
    return { width: null, height: null, mime: "image/webp" };
  }
  // SVG
  if (ext === ".svg") {
    const text = buf.toString("utf8", 0, Math.min(buf.length, 4096));
    const wMatch = text.match(/\bwidth=["'](\d+(?:\.\d+)?)/i);
    const hMatch = text.match(/\bheight=["'](\d+(?:\.\d+)?)/i);
    return {
      width: wMatch ? Number(wMatch[1]) : null,
      height: hMatch ? Number(hMatch[1]) : null,
      mime: "image/svg+xml"
    };
  }
  return { width: null, height: null, mime: "application/octet-stream" };
}

function stageScreenshot(runDir, rawPath, stepId, suffix = "") {
  if (!rawPath) return null;
  if (rawPath.startsWith("data:")) return rawPath;
  const absCandidate = path.isAbsolute(rawPath) ? rawPath : path.resolve(runDir, rawPath);
  const cwdCandidate = path.resolve(process.cwd(), rawPath);
  const srcPath = fs.existsSync(absCandidate) ? absCandidate : (fs.existsSync(cwdCandidate) ? cwdCandidate : null);
  if (!srcPath) {
    die(`Screenshot file not found: ${rawPath}`);
  }
  const relToRun = path.relative(path.resolve(runDir), srcPath);
  if (!relToRun.startsWith("..") && !path.isAbsolute(relToRun)) {
    return relToRun.split(path.sep).join("/");
  }
  // Copy external screenshot into <runDir>/shots/ so the run folder stays self-contained
  const shotsDir = path.join(runDir, "shots");
  fs.mkdirSync(shotsDir, { recursive: true });
  const ext = path.extname(srcPath) || ".png";
  const destName = `${stepId}${suffix}${ext}`;
  const destPath = path.join(shotsDir, destName);
  fs.copyFileSync(srcPath, destPath);
  return `shots/${destName}`;
}

function inferVerdict(steps) {
  if (steps.some(s => s.status === "fail")) return "fail";
  if (steps.some(s => s.status === "warn")) return "pass_with_warnings";
  return "pass";
}

function validateManifest(runDir, manifest) {
  const errors = [];
  if (!manifest.title) errors.push("Missing top-level 'title'.");
  if (!Array.isArray(manifest.steps)) {
    errors.push("'steps' must be an array.");
    return errors;
  }
  const seenIds = new Set();
  manifest.steps.forEach((step, idx) => {
    const prefix = `steps[${idx}] (${step.id || "no-id"})`;
    if (!step.id) errors.push(`${prefix}: missing 'id'.`);
    else if (seenIds.has(step.id)) errors.push(`${prefix}: duplicate step id '${step.id}'.`);
    else seenIds.add(step.id);

    if (!step.title) errors.push(`${prefix}: missing 'title'.`);
    if (!step.screenshot) errors.push(`${prefix}: missing 'screenshot'.`);
    if (step.status && !VALID_STATUSES.has(step.status)) {
      errors.push(`${prefix}: invalid status '${step.status}'.`);
    }

    let imgDims = null;
    if (step.screenshot && !step.screenshot.startsWith("data:")) {
      const fullShot = path.resolve(runDir, step.screenshot);
      if (!fs.existsSync(fullShot)) {
        errors.push(`${prefix}: screenshot not found at '${step.screenshot}'.`);
      } else {
        imgDims = readImageDimensions(fullShot);
      }
    }
    if (step.afterScreenshot && !step.afterScreenshot.startsWith("data:")) {
      const fullAfter = path.resolve(runDir, step.afterScreenshot);
      if (!fs.existsSync(fullAfter)) {
        errors.push(`${prefix}: afterScreenshot not found at '${step.afterScreenshot}'.`);
      }
    }

    const mode = step.coordSpace?.mode || "normalized";
    if (!VALID_COORD_MODES.has(mode)) {
      errors.push(`${prefix}: invalid coordSpace.mode '${mode}'.`);
    }
    if (mode === "viewport_css" && (step.highlights || []).length > 0) {
      const vp = step.coordSpace?.viewport;
      if (!vp || !(vp.width > 0) || !(vp.height > 0)) {
        errors.push(`${prefix}: coordSpace.mode='viewport_css' requires coordSpace.viewport={width, height}.`);
      } else if (imgDims?.width && imgDims?.height) {
        const imgRatio = imgDims.width / imgDims.height;
        const vpRatio = vp.width / vp.height;
        const drift = Math.abs(imgRatio - vpRatio) / imgRatio;
        if (drift > 0.03) {
          errors.push(
            `${prefix}: viewport (${vp.width}x${vp.height}, ratio ${vpRatio.toFixed(2)}) does not match screenshot (${imgDims.width}x${imgDims.height}, ratio ${imgRatio.toFixed(2)}). Read live window.innerWidth/innerHeight on every step and capture a viewport screenshot, or use highlights: [] (L3).`
          );
        }
      }
    }

    (step.highlights || []).forEach((hl, hIdx) => {
      const hp = `${prefix}.highlights[${hIdx}]`;
      if (hl.kind !== "box" && hl.kind !== "point") {
        errors.push(`${hp}: kind must be 'box' or 'point'.`);
        return;
      }
      if (typeof hl.x !== "number" || typeof hl.y !== "number") {
        errors.push(`${hp}: x and y must be numbers.`);
        return;
      }
      if (hl.kind === "box" && (typeof hl.w !== "number" || typeof hl.h !== "number" || hl.w <= 0 || hl.h <= 0)) {
        errors.push(`${hp}: box highlight requires positive w and h.`);
      }
      if (mode === "normalized") {
        if (hl.x < 0 || hl.x > 1 || hl.y < 0 || hl.y > 1) {
          errors.push(`${hp}: normalized coordinates must be in [0, 1].`);
        }
      } else if (mode === "image_px" && imgDims?.width && imgDims?.height) {
        if (hl.x < 0 || hl.x > imgDims.width || hl.y < 0 || hl.y > imgDims.height) {
          errors.push(`${hp}: image_px (${hl.x}, ${hl.y}) outside image bounds ${imgDims.width}x${imgDims.height}.`);
        }
      } else if (mode === "viewport_css" && step.coordSpace?.viewport) {
        const vp = step.coordSpace.viewport;
        if (hl.x < 0 || hl.x > vp.width || hl.y < 0 || hl.y > vp.height) {
          errors.push(`${hp}: viewport_css (${hl.x}, ${hl.y}) outside viewport ${vp.width}x${vp.height}.`);
        }
      }
    });
  });
  return errors;
}

function encodeImageToDataUri(filePath, maxWidth) {
  if (filePath.startsWith("data:")) return filePath;
  const dims = readImageDimensions(filePath);
  // Optionally compress large PNG/JPEG on macOS using built-in `sips`
  if (
    process.platform === "darwin" &&
    maxWidth > 0 &&
    (dims.mime === "image/png" || dims.mime === "image/jpeg") &&
    dims.width && dims.width > maxWidth
  ) {
    const tmpOut = path.join(os.tmpdir(), `wt-${Date.now()}-${Math.random().toString(36).slice(2)}.jpg`);
    try {
      execFileSync("sips", ["-Z", String(maxWidth), "-s", "format", "jpeg", "-s", "formatOptions", "82", filePath, "--out", tmpOut], {
        stdio: "ignore"
      });
      if (fs.existsSync(tmpOut)) {
        const b64 = fs.readFileSync(tmpOut).toString("base64");
        fs.unlinkSync(tmpOut);
        return `data:image/jpeg;base64,${b64}`;
      }
    } catch {
      if (fs.existsSync(tmpOut)) fs.unlinkSync(tmpOut);
    }
  }
  const b64 = fs.readFileSync(filePath).toString("base64");
  return `data:${dims.mime};base64,${b64}`;
}

function buildSummaryMarkdown(manifest) {
  const steps = manifest.steps || [];
  const counts = { pass: 0, warn: 0, fail: 0, info: 0 };
  steps.forEach(s => { if (counts[s.status] !== undefined) counts[s.status]++; });
  const verdict = manifest.summary?.verdict || inferVerdict(steps);

  const lines = [
    `# ${manifest.title}`,
    "",
    `- **Verdict**: \`${verdict}\``,
    `- **Platform / Harness**: ${manifest.target?.platform || "-"} / ${manifest.target?.harness || "-"}`,
    `- **Environment**: ${manifest.target?.env || "-"}`,
    `- **Steps**: ${steps.length} total (${counts.pass} pass, ${counts.warn} warn, ${counts.fail} fail)`,
    ""
  ];
  if (manifest.summary?.notes) {
    lines.push(`> ${manifest.summary.notes}`, "");
  }
  lines.push("## Steps", "", "| # | Group | Title | Action | Status | Actual |", "| :-: | --- | --- | --- | :-: | --- |");
  steps.forEach((s, i) => {
    const safe = (v) => String(v || "-").replace(/\|/g, "\\|").replace(/\n/g, " ");
    lines.push(`| ${i + 1} | ${safe(s.group)} | ${safe(s.title)} | \`${safe(s.action)}\` | **${String(s.status || "info").toUpperCase()}** | ${safe(s.actual)} |`);
  });

  const issues = steps.filter(s => s.status === "warn" || s.status === "fail");
  if (issues.length) {
    lines.push("", "## Findings (Warn / Fail)", "");
    issues.forEach(s => {
      lines.push(`### [${s.status.toUpperCase()}] ${s.title}`);
      if (s.intent) lines.push(`- **Intent**: ${s.intent}`);
      if (s.expected) lines.push(`- **Expected**: ${s.expected}`);
      if (s.actual) lines.push(`- **Actual**: ${s.actual}`);
      if (s.screenshot) lines.push(`- **Screenshot**: \`${s.screenshot}\``);
      lines.push("");
    });
  }
  return lines.join("\n") + "\n";
}

function cmdInit(runDir, flags) {
  if (!runDir) die("Usage: walkthrough init <runDir> --title <title>");
  fs.mkdirSync(path.join(runDir, "shots"), { recursive: true });
  const p = manifestPath(runDir);
  if (fs.existsSync(p) && !flags.force) {
    console.log(`[walkthrough] Already initialized: ${p} (pass --force to overwrite)`);
    return;
  }
  const manifest = {
    schemaVersion: "1.0",
    title: flags.title || path.basename(path.resolve(runDir)),
    target: {
      platform: flags.platform || "web",
      harness: flags.harness || "agent",
      env: flags.env || "",
      entry: flags.entry || ""
    },
    createdAt: new Date().toISOString(),
    summary: {
      verdict: "pass",
      notes: ""
    },
    steps: []
  };
  saveManifest(runDir, manifest);
  console.log(`[walkthrough] Initialized ${p}`);
}

function cmdAdd(runDir, flags) {
  if (!runDir) die("Usage: walkthrough add <runDir> --json <json> | --title ... --screenshot ...");
  const manifest = loadManifest(runDir);

  let step;
  if (flags.json) {
    try { step = JSON.parse(flags.json); } catch (e) { die(`Invalid --json: ${e.message}`); }
  } else if (flags["json-file"]) {
    try { step = JSON.parse(fs.readFileSync(flags["json-file"], "utf8")); } catch (e) { die(`Invalid --json-file: ${e.message}`); }
  } else {
    step = {
      id: flags.id,
      group: flags.group || "",
      title: flags.title,
      intent: flags.intent || "",
      action: flags.action || "assert",
      platformLabel: flags["platform-label"] || "",
      screenshot: flags.screenshot,
      afterScreenshot: flags.after || null,
      coordSpace: {
        mode: flags["coord-mode"] || "normalized",
        viewport: flags.viewport ? JSON.parse(flags.viewport) : null
      },
      highlights: flags.highlights ? JSON.parse(flags.highlights) : [],
      expected: flags.expected || "",
      actual: flags.actual || "",
      status: flags.status || "pass",
      evidence: flags.evidence ? JSON.parse(flags.evidence) : []
    };
  }

  const nextNum = String(manifest.steps.length + 1).padStart(2, "0");
  step.id = step.id || `step-${nextNum}`;
  step.status = step.status || "pass";
  step.highlights = Array.isArray(step.highlights) ? step.highlights : [];
  step.coordSpace = step.coordSpace || { mode: "normalized" };

  if (!step.title) die("Step requires 'title'.");
  if (!step.screenshot) die("Step requires 'screenshot'.");

  step.screenshot = stageScreenshot(runDir, step.screenshot, step.id, "");
  if (step.afterScreenshot) {
    step.afterScreenshot = stageScreenshot(runDir, step.afterScreenshot, step.id, "-after");
  } else {
    delete step.afterScreenshot;
  }

  manifest.steps.push(step);
  if (!manifest.summary) manifest.summary = {};
  manifest.summary.verdict = inferVerdict(manifest.steps);

  const errors = validateManifest(runDir, manifest);
  if (errors.length) {
    die(`Step validation failed:\n  - ${errors.join("\n  - ")}`);
  }

  saveManifest(runDir, manifest);
  console.log(`[walkthrough] Added ${step.id} (${step.status}): ${step.title}`);
}

function cmdSummary(runDir, flags) {
  if (!runDir) die("Usage: walkthrough summary <runDir> [--verdict ...] [--notes ...]");
  const manifest = loadManifest(runDir);
  manifest.summary = manifest.summary || {};
  if (flags.verdict) {
    if (!VALID_VERDICTS.has(flags.verdict)) die(`Invalid verdict '${flags.verdict}'.`);
    manifest.summary.verdict = flags.verdict;
  }
  if (flags.notes !== undefined) {
    manifest.summary.notes = String(flags.notes);
  }
  saveManifest(runDir, manifest);
  console.log(`[walkthrough] Updated summary: verdict=${manifest.summary.verdict}`);
}

function cmdValidate(runDir) {
  if (!runDir) die("Usage: walkthrough validate <runDir>");
  const manifest = loadManifest(runDir);
  const errors = validateManifest(runDir, manifest);
  if (errors.length) {
    console.error(`[walkthrough] Validation failed (${errors.length} issue(s)):`);
    errors.forEach(e => console.error(`  - ${e}`));
    process.exit(1);
  }
  console.log(`[walkthrough] Valid (${manifest.steps.length} steps).`);
}

function cmdRender(runDir, flags) {
  if (!runDir) die("Usage: walkthrough render <runDir> [--out report.html] [--summary summary.md]");
  const manifest = loadManifest(runDir);
  const errors = validateManifest(runDir, manifest);
  if (errors.length) {
    die(`Cannot render invalid manifest:\n  - ${errors.join("\n  - ")}`);
  }
  if (!fs.existsSync(TEMPLATE_PATH)) {
    die(`Template not found at ${TEMPLATE_PATH}`);
  }

  const inline = !flags["no-inline"];
  const maxWidth = flags["max-width"] ? Number(flags["max-width"]) : 1600;
  const renderData = structuredClone(manifest);
  renderData.summary = renderData.summary || {};
  renderData.summary.verdict = renderData.summary.verdict || inferVerdict(renderData.steps);

  if (inline) {
    renderData.steps.forEach(step => {
      if (step.screenshot && !step.screenshot.startsWith("data:")) {
        step.screenshot = encodeImageToDataUri(path.resolve(runDir, step.screenshot), maxWidth);
      }
      if (step.afterScreenshot && !step.afterScreenshot.startsWith("data:")) {
        step.afterScreenshot = encodeImageToDataUri(path.resolve(runDir, step.afterScreenshot), maxWidth);
      }
    });
  }

  const safeTitle = String(renderData.title || "验收走查引导报告")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  const safeJson = JSON.stringify(renderData).replace(/<\//g, "<\\/");

  const template = fs.readFileSync(TEMPLATE_PATH, "utf8");
  const html = template
    .replace("__REPORT_TITLE__", safeTitle)
    .replace("/*__WALKTHROUGH_DATA__*/null", safeJson);

  const outHtml = path.resolve(runDir, flags.out || "report.html");
  fs.writeFileSync(outHtml, html, "utf8");

  const outMd = path.resolve(runDir, flags.summary || "summary.md");
  fs.writeFileSync(outMd, buildSummaryMarkdown(manifest), "utf8");

  const sizeKb = Math.round(Buffer.byteLength(html, "utf8") / 1024);
  console.log(`[walkthrough] Rendered ${outHtml} (${sizeKb} KB) and ${outMd}`);
}

const { positionals, flags } = parseArgs(process.argv.slice(2));
const [cmd, runDir] = positionals;

switch (cmd) {
  case "init": cmdInit(runDir, flags); break;
  case "add": cmdAdd(runDir, flags); break;
  case "summary": cmdSummary(runDir, flags); break;
  case "validate": cmdValidate(runDir); break;
  case "render": cmdRender(runDir, flags); break;
  default:
    console.log(`acceptance-walkthrough CLI

Usage:
  node walkthrough.mjs init <runDir> --title <title> [--platform web] [--harness agy] [--env "..."] [--entry "..."]
  node walkthrough.mjs add <runDir> --json '<stepJson>'
  node walkthrough.mjs summary <runDir> [--verdict pass|pass_with_warnings|fail] [--notes "..."]
  node walkthrough.mjs validate <runDir>
  node walkthrough.mjs render <runDir> [--out report.html] [--summary summary.md] [--no-inline] [--max-width 1600]`);
    process.exit(cmd ? 1 : 0);
}
