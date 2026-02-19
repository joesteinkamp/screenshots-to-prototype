// =============================================================================
// HTML Exporter — Generates self-contained clickable prototype as HTML file.
// =============================================================================

import { nativeImage } from 'electron';
import fs from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type {
  PrototypeProject,
  ExportOptions,
  ExportStats,
  ScreenData,
  Hotspot,
} from '../../shared/types';

// Re-export for convenience
export type { ExportStats } from '../../shared/types';

/**
 * Calculate pre-export summary stats. Call before exportHtml to show
 * the user a summary and size warning.
 */
export async function getExportStats(
  data: PrototypeProject,
  jpegQuality: number
): Promise<ExportStats> {
  const flowCount = data.hotspots.filter((h) => h.targetScreenId !== null).length;

  // Screens that have no outbound hotspot links
  const screensWithOutbound = new Set(
    data.hotspots
      .filter((h) => h.targetScreenId !== null)
      .map((h) => h.screenId)
  );
  const unlinkedScreens = data.screens
    .filter((s) => !screensWithOutbound.has(s.id))
    .map((s) => s.name);

  // Estimate size by summing image file sizes (JPEG re-encoding reduces ~60-80%)
  let totalImageBytes = 0;
  for (const screen of data.screens) {
    try {
      const stat = await fs.promises.stat(screen.filePath);
      totalImageBytes += stat.size;
    } catch {
      // skip missing files
    }
  }

  // JPEG re-encoding at quality 85 typically reduces PNG screenshots by ~70%
  const compressionFactor = jpegQuality < 100 ? 0.3 + (jpegQuality / 100) * 0.4 : 1.0;
  // Base64 encoding adds ~33% overhead
  const base64Overhead = 1.33;
  const estimatedImageBytes = totalImageBytes * compressionFactor * base64Overhead;
  // HTML/CSS/JS overhead is relatively small
  const htmlOverhead = 10000 + data.hotspots.length * 200;

  return {
    screenCount: data.screens.length,
    hotspotCount: data.hotspots.length,
    flowCount,
    unlinkedScreens,
    estimatedSizeBytes: Math.round(estimatedImageBytes + htmlOverhead),
  };
}

// -----------------------------------------------------------------------------
// XSS Prevention
// -----------------------------------------------------------------------------

/** HTML-escape a string to prevent XSS. */
function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;');
}

// -----------------------------------------------------------------------------
// Image encoding
// -----------------------------------------------------------------------------

async function encodeImage(
  filePath: string,
  jpegQuality: number
): Promise<{ dataUri: string; sizeBytes: number }> {
  const buffer = await readFile(filePath);
  const image = nativeImage.createFromBuffer(buffer);

  if (image.isEmpty()) {
    // Fallback: raw file as PNG data URI
    const b64 = buffer.toString('base64');
    return {
      dataUri: `data:image/png;base64,${b64}`,
      sizeBytes: b64.length,
    };
  }

  if (jpegQuality > 0 && jpegQuality < 100) {
    const jpeg = image.toJPEG(Math.round(jpegQuality));
    const b64 = jpeg.toString('base64');
    return {
      dataUri: `data:image/jpeg;base64,${b64}`,
      sizeBytes: b64.length,
    };
  }

  const png = image.toPNG();
  const b64 = png.toString('base64');
  return {
    dataUri: `data:image/png;base64,${b64}`,
    sizeBytes: b64.length,
  };
}

// -----------------------------------------------------------------------------
// HTML generation helpers
// -----------------------------------------------------------------------------

function generateCss(): string {
  return `
    * { margin: 0; padding: 0; box-sizing: border-box; }
    html, body {
      width: 100%; height: 100%; overflow: hidden;
      background: #0B0F19;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
      color: #F1F5F9;
    }

    /* Subtle vignette for presentation feel */
    body::after {
      content: ''; position: fixed; inset: 0; z-index: 0; pointer-events: none;
      background: radial-gradient(ellipse at center, transparent 50%, rgba(0,0,0,0.4) 100%);
    }

    /* --- Screen slides --- */
    .screen {
      position: absolute; inset: 0;
      display: flex; align-items: center; justify-content: center;
      padding: 24px 24px 80px;
      opacity: 0; pointer-events: none;
      transition: opacity 0.3s ease;
      z-index: 0;
    }
    .screen.active { opacity: 1; pointer-events: auto; z-index: 1; }

    /* --- Screen container with shadow frame --- */
    .screen-container {
      position: relative; max-width: 100%; max-height: 100%;
      border-radius: 8px;
      overflow: hidden;
      box-shadow: 0 8px 40px rgba(0,0,0,0.5), 0 0 0 1px rgba(255,255,255,0.06);
    }
    .screen-container img {
      display: block; max-width: 100%; max-height: calc(100vh - 104px);
      width: auto; height: auto;
      object-fit: contain;
    }

    /* --- Hotspot overlays --- */
    .hotspot {
      position: absolute; cursor: pointer;
      background: rgba(59,130,246,0);
      border: 2px solid transparent;
      border-radius: 6px;
      transition: background 0.2s ease, border-color 0.2s ease, box-shadow 0.2s ease;
      outline: none;
    }
    .hotspot:hover, .hotspot:focus-visible {
      background: rgba(59,130,246,0.15);
      border-color: rgba(59,130,246,0.5);
      box-shadow: 0 0 12px rgba(59,130,246,0.25);
    }
    .hotspot:active {
      background: rgba(59,130,246,0.25);
      border-color: rgba(59,130,246,0.7);
      box-shadow: 0 0 16px rgba(59,130,246,0.35);
    }
    .hotspot:focus-visible {
      outline: 2px solid rgba(59,130,246,0.8);
      outline-offset: 2px;
    }

    /* --- Hint flash on first screen visit --- */
    .hint-flash .hotspot {
      animation: hintPulse 1.2s ease-out;
    }
    @keyframes hintPulse {
      0%   { background: rgba(59,130,246,0.35); border-color: rgba(59,130,246,0.7); box-shadow: 0 0 20px rgba(59,130,246,0.4); }
      60%  { background: rgba(59,130,246,0.1);  border-color: rgba(59,130,246,0.3); box-shadow: 0 0 8px rgba(59,130,246,0.15); }
      100% { background: rgba(59,130,246,0);    border-color: transparent;           box-shadow: none; }
    }

    /* --- Navigation bar --- */
    .nav-bar {
      position: fixed; bottom: 20px; left: 50%; transform: translateX(-50%);
      z-index: 100; display: flex; align-items: center; gap: 4px;
      background: rgba(15,23,42,0.85);
      backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
      border: 1px solid rgba(255,255,255,0.08);
      padding: 6px 8px; border-radius: 28px;
      font-size: 13px; user-select: none;
      box-shadow: 0 4px 24px rgba(0,0,0,0.4);
    }
    .nav-bar button {
      background: rgba(255,255,255,0.08); border: none; color: #E2E8F0;
      padding: 7px 14px; border-radius: 20px; cursor: pointer; font-size: 13px;
      font-weight: 500; transition: background 0.15s ease, color 0.15s ease;
      white-space: nowrap;
    }
    .nav-bar button:hover { background: rgba(255,255,255,0.15); color: #fff; }
    .nav-bar button:active { background: rgba(255,255,255,0.2); }
    .nav-bar button:disabled { opacity: 0.3; cursor: default; }
    .nav-bar button:disabled:hover { background: rgba(255,255,255,0.08); color: #E2E8F0; }
    .nav-divider {
      width: 1px; height: 20px; background: rgba(255,255,255,0.1); margin: 0 4px; flex-shrink: 0;
    }
    .nav-screen-name {
      padding: 0 8px; font-weight: 500; color: #F1F5F9; white-space: nowrap;
      max-width: 200px; overflow: hidden; text-overflow: ellipsis;
    }
    .nav-screen-idx {
      padding: 4px 10px; border-radius: 12px;
      background: rgba(255,255,255,0.06); color: #94A3B8;
      font-size: 12px; font-weight: 500; font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }

    /* --- Dead-end overlay --- */
    .dead-end-msg {
      position: fixed; top: 50%; left: 50%; transform: translate(-50%,-50%) scale(0.95);
      background: rgba(15,23,42,0.92);
      backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
      border: 1px solid rgba(255,255,255,0.08);
      color: #E2E8F0; padding: 20px 28px;
      border-radius: 16px; font-size: 14px; z-index: 200;
      text-align: center; line-height: 1.5;
      opacity: 0; pointer-events: none;
      transition: opacity 0.3s ease, transform 0.3s ease;
      box-shadow: 0 8px 32px rgba(0,0,0,0.4);
      max-width: 320px;
    }
    .dead-end-icon { display: block; font-size: 24px; margin-bottom: 8px; opacity: 0.6; }
    .dead-end-hint { display: block; margin-top: 8px; font-size: 12px; color: #64748B; }
    .dead-end-msg.visible { opacity: 1; transform: translate(-50%,-50%) scale(1); }

    /* --- Mobile responsive --- */
    @media (max-width: 640px) {
      .screen { padding: 8px 8px 72px; }
      .screen-container { border-radius: 4px; }
      .screen-container img { max-height: calc(100vh - 88px); }
      .nav-bar {
        bottom: 12px; padding: 5px 6px; border-radius: 24px;
        gap: 3px; font-size: 12px;
        max-width: calc(100vw - 24px);
      }
      .nav-bar button { padding: 6px 10px; font-size: 12px; }
      .nav-screen-name { max-width: 120px; padding: 0 6px; }
      .nav-screen-idx { padding: 3px 8px; font-size: 11px; }
    }

    /* --- Reduced motion --- */
    @media (prefers-reduced-motion: reduce) {
      .screen { transition: none; }
      .hotspot { transition: none; }
      .dead-end-msg { transition: none; }
      .hint-flash .hotspot { animation: none; }
    }
  `;
}

function generateJs(
  screens: ScreenData[],
  hotspotsByScreen: Map<string, Hotspot[]>,
  startScreenId: string
): string {
  // Build navigation data as JSON
  const navData: Record<string, Array<{ bbox: number[]; target: string; label: string }>> = {};
  for (const screen of screens) {
    const hotspots = hotspotsByScreen.get(screen.id) ?? [];
    navData[screen.id] = hotspots
      .filter((h) => h.targetScreenId !== null)
      .map((h) => ({
        bbox: h.bbox,
        target: h.targetScreenId!,
        label: h.label,
      }));
  }

  const screenNames: Record<string, string> = {};
  for (const s of screens) {
    screenNames[s.id] = s.name;
  }

  return `
    (function() {
      var history = [];
      var currentScreenId = ${JSON.stringify(startScreenId)};
      var screenNames = ${JSON.stringify(screenNames)};
      var totalScreens = ${screens.length};

      function navigateTo(screenId, pushHistory) {
        if (pushHistory !== false && currentScreenId) {
          history.push(currentScreenId);
        }
        var prev = document.querySelector('.screen.active');
        if (prev) prev.classList.remove('active');
        var next = document.getElementById('screen-' + screenId);
        if (next) {
          next.classList.add('active');
          // Flash hotspot hints on first visit
          if (!next.dataset.visited) {
            next.classList.add('hint-flash');
            setTimeout(function() { next.classList.remove('hint-flash'); }, 1500);
            next.dataset.visited = '1';
          }
        }
        currentScreenId = screenId;
        updateNav();
        checkDeadEnd(screenId);
      }

      function goBack() {
        if (history.length > 0) {
          navigateTo(history.pop(), false);
        }
      }

      function updateNav() {
        var nameEl = document.getElementById('nav-screen-name');
        var idxEl = document.getElementById('nav-screen-idx');
        var backBtn = document.getElementById('nav-back');
        if (nameEl) nameEl.textContent = screenNames[currentScreenId] || '';
        if (idxEl) {
          var keys = Object.keys(screenNames);
          var idx = keys.indexOf(currentScreenId);
          idxEl.textContent = (idx + 1) + '/' + totalScreens;
        }
        if (backBtn) backBtn.disabled = history.length === 0;
      }

      function checkDeadEnd(screenId) {
        var el = document.getElementById('screen-' + screenId);
        var hotspots = el ? el.querySelectorAll('.hotspot[data-target]') : [];
        var msgEl = document.getElementById('dead-end-msg');
        if (hotspots.length === 0 && msgEl) {
          msgEl.classList.add('visible');
          setTimeout(function() { msgEl.classList.remove('visible'); }, 2500);
        }
      }

      // Keyboard nav
      document.addEventListener('keydown', function(e) {
        if (e.key === 'Backspace' || (e.key === 'ArrowLeft' && e.altKey)) {
          e.preventDefault();
          goBack();
        }
        if (e.key === 'Escape') {
          goBack();
        }
      });

      // Expose for hotspot onclick
      window.__navigateTo = navigateTo;
      window.__goBack = goBack;

      // Initial screen
      navigateTo(currentScreenId, false);
    })();
  `;
}

// -----------------------------------------------------------------------------
// Main export functions
// -----------------------------------------------------------------------------

/**
 * Export a prototype project as a self-contained HTML file.
 * Uses streaming write for large projects.
 */
export async function exportHtml(
  data: PrototypeProject,
  opts: ExportOptions & { outputPath: string }
): Promise<string> {
  if (opts.format === 'zip') {
    return exportZip(data, opts);
  }

  return exportSingleHtml(data, opts);
}

async function exportSingleHtml(
  data: PrototypeProject,
  opts: ExportOptions & { outputPath: string }
): Promise<string> {
  const { outputPath, jpegQuality } = opts;

  // Group hotspots by screen
  const hotspotsByScreen = new Map<string, Hotspot[]>();
  for (const screen of data.screens) {
    hotspotsByScreen.set(screen.id, []);
  }
  for (const hotspot of data.hotspots) {
    const list = hotspotsByScreen.get(hotspot.screenId);
    if (list) list.push(hotspot);
  }

  // Use streaming write for memory efficiency on large projects
  const stream = fs.createWriteStream(outputPath, { encoding: 'utf-8' });

  const write = (chunk: string): Promise<void> =>
    new Promise((resolve, reject) => {
      const ok = stream.write(chunk);
      if (ok) resolve();
      else stream.once('drain', resolve);
      stream.once('error', reject);
    });

  try {
    // HTML head
    await write('<!DOCTYPE html>\n<html lang="en">\n<head>\n');
    await write('<meta charset="UTF-8">\n');
    await write('<meta name="viewport" content="width=device-width, initial-scale=1.0">\n');
    await write(`<title>${escapeHtml('Prototype')}</title>\n`);
    await write(`<style>${generateCss()}</style>\n`);
    await write('</head>\n<body>\n');

    // Screen slides
    for (const screen of data.screens) {
      const hotspots = hotspotsByScreen.get(screen.id) ?? [];
      const { dataUri } = await encodeImage(screen.filePath, jpegQuality);

      await write(`<div class="screen" id="screen-${escapeHtml(screen.id)}">\n`);
      await write(`  <div class="screen-container">\n`);
      await write(`    <img src="${dataUri}" alt="${escapeHtml(screen.name)}" draggable="false" width="${screen.width}" height="${screen.height}">\n`);

      // Hotspot overlays
      for (const hotspot of hotspots) {
        const [x1, y1, x2, y2] = hotspot.bbox;
        const left = (x1 * 100).toFixed(3);
        const top = (y1 * 100).toFixed(3);
        const width = ((x2 - x1) * 100).toFixed(3);
        const height = ((y2 - y1) * 100).toFixed(3);

        const hasTarget = hotspot.targetScreenId !== null;
        const onclick = hasTarget
          ? `onclick="window.__navigateTo('${escapeHtml(hotspot.targetScreenId!)}')"`
          : '';
        const dataTarget = hasTarget
          ? `data-target="${escapeHtml(hotspot.targetScreenId!)}"`
          : '';

        await write(
          `    <div class="hotspot" role="button" tabindex="0" ` +
          `aria-label="${escapeHtml(hotspot.label)}" ` +
          `style="left:${left}%;top:${top}%;width:${width}%;height:${height}%" ` +
          `${dataTarget} ${onclick} ` +
          `onkeydown="if(event.key==='Enter'||event.key===' '){this.click();}"></div>\n`
        );
      }

      await write(`  </div>\n</div>\n`);
    }

    // Navigation bar
    await write('<div class="nav-bar">\n');
    await write('  <button id="nav-back" onclick="window.__goBack()" aria-label="Go back">&#8592; Back</button>\n');
    await write('  <span class="nav-divider"></span>\n');
    await write('  <span id="nav-screen-name" class="nav-screen-name"></span>\n');
    await write('  <span id="nav-screen-idx" class="nav-screen-idx"></span>\n');
    await write('</div>\n');

    // Dead-end message
    await write('<div id="dead-end-msg" class="dead-end-msg">\n');
    await write('  <span class="dead-end-icon">&#x26A0;</span>\n');
    await write('  No outbound links on this screen.\n');
    await write('  <span class="dead-end-hint">Press Backspace or click Back to return.</span>\n');
    await write('</div>\n');

    // JS
    await write('<script>\n');
    await write(generateJs(data.screens, hotspotsByScreen, data.startScreenId));
    await write('\n</script>\n');

    await write('</body>\n</html>\n');
  } finally {
    await new Promise<void>((resolve, reject) => {
      stream.end((err: Error | null | undefined) => {
        if (err) reject(err);
        else resolve();
      });
    });
  }

  return outputPath;
}

/**
 * Zip export: HTML + separate image files for large prototypes (20+ screenshots).
 * Avoids massive base64 in a single file.
 * Stages files in a temp directory, zips them, then cleans up.
 */
async function exportZip(
  data: PrototypeProject,
  opts: ExportOptions & { outputPath: string }
): Promise<string> {
  const { app } = await import('electron');
  const { zipDirectory } = await import('./zip-exporter');
  const { outputPath, jpegQuality } = opts;

  // Stage files in a temp directory, then zip
  const tempBase = path.join(app.getPath('temp'), `s2p-export-${Date.now()}`);
  const zipDir = tempBase;
  const imagesDir = path.join(zipDir, 'images');

  // Create directories
  await fs.promises.mkdir(imagesDir, { recursive: true });

  // Group hotspots by screen
  const hotspotsByScreen = new Map<string, Hotspot[]>();
  for (const screen of data.screens) {
    hotspotsByScreen.set(screen.id, []);
  }
  for (const hotspot of data.hotspots) {
    const list = hotspotsByScreen.get(hotspot.screenId);
    if (list) list.push(hotspot);
  }

  // Copy/re-encode images into the images/ folder
  const imageFileMap = new Map<string, string>(); // screenId → relative path
  for (const screen of data.screens) {
    const buffer = await readFile(screen.filePath);
    const image = nativeImage.createFromBuffer(buffer);

    let ext = 'png';
    let outBuffer: Buffer;
    if (!image.isEmpty() && jpegQuality > 0 && jpegQuality < 100) {
      outBuffer = image.toJPEG(Math.round(jpegQuality));
      ext = 'jpg';
    } else if (!image.isEmpty()) {
      outBuffer = image.toPNG();
    } else {
      outBuffer = buffer;
    }

    const filename = `${screen.id}.${ext}`;
    await fs.promises.writeFile(path.join(imagesDir, filename), outBuffer);
    imageFileMap.set(screen.id, `images/${filename}`);
  }

  // Generate HTML referencing local images
  const htmlPath = path.join(zipDir, 'index.html');
  const stream = fs.createWriteStream(htmlPath, { encoding: 'utf-8' });

  const write = (chunk: string): Promise<void> =>
    new Promise((resolve, reject) => {
      const ok = stream.write(chunk);
      if (ok) resolve();
      else stream.once('drain', resolve);
      stream.once('error', reject);
    });

  try {
    await write('<!DOCTYPE html>\n<html lang="en">\n<head>\n');
    await write('<meta charset="UTF-8">\n');
    await write('<meta name="viewport" content="width=device-width, initial-scale=1.0">\n');
    await write(`<title>${escapeHtml('Prototype')}</title>\n`);
    await write(`<style>${generateCss()}</style>\n`);
    await write('</head>\n<body>\n');

    for (const screen of data.screens) {
      const hotspots = hotspotsByScreen.get(screen.id) ?? [];
      const imgSrc = imageFileMap.get(screen.id) ?? '';

      await write(`<div class="screen" id="screen-${escapeHtml(screen.id)}">\n`);
      await write(`  <div class="screen-container">\n`);
      await write(`    <img src="${escapeHtml(imgSrc)}" alt="${escapeHtml(screen.name)}" draggable="false" width="${screen.width}" height="${screen.height}">\n`);

      for (const hotspot of hotspots) {
        const [x1, y1, x2, y2] = hotspot.bbox;
        const left = (x1 * 100).toFixed(3);
        const top = (y1 * 100).toFixed(3);
        const width = ((x2 - x1) * 100).toFixed(3);
        const height = ((y2 - y1) * 100).toFixed(3);

        const hasTarget = hotspot.targetScreenId !== null;
        const onclick = hasTarget
          ? `onclick="window.__navigateTo('${escapeHtml(hotspot.targetScreenId!)}')"`
          : '';
        const dataTarget = hasTarget
          ? `data-target="${escapeHtml(hotspot.targetScreenId!)}"`
          : '';

        await write(
          `    <div class="hotspot" role="button" tabindex="0" ` +
          `aria-label="${escapeHtml(hotspot.label)}" ` +
          `style="left:${left}%;top:${top}%;width:${width}%;height:${height}%" ` +
          `${dataTarget} ${onclick} ` +
          `onkeydown="if(event.key==='Enter'||event.key===' '){this.click();}"></div>\n`
        );
      }

      await write(`  </div>\n</div>\n`);
    }

    await write('<div class="nav-bar">\n');
    await write('  <button id="nav-back" onclick="window.__goBack()" aria-label="Go back">&#8592; Back</button>\n');
    await write('  <span class="nav-divider"></span>\n');
    await write('  <span id="nav-screen-name" class="nav-screen-name"></span>\n');
    await write('  <span id="nav-screen-idx" class="nav-screen-idx"></span>\n');
    await write('</div>\n');
    await write('<div id="dead-end-msg" class="dead-end-msg">\n');
    await write('  <span class="dead-end-icon">&#x26A0;</span>\n');
    await write('  No outbound links on this screen.\n');
    await write('  <span class="dead-end-hint">Press Backspace or click Back to return.</span>\n');
    await write('</div>\n');
    await write('<script>\n');
    await write(generateJs(data.screens, hotspotsByScreen, data.startScreenId));
    await write('\n</script>\n');
    await write('</body>\n</html>\n');
  } finally {
    await new Promise<void>((resolve, reject) => {
      stream.end((err: Error | null | undefined) => {
        if (err) reject(err);
        else resolve();
      });
    });
  }

  // Create the .zip archive from the staging directory
  await zipDirectory(zipDir, outputPath);

  // Clean up the temp staging directory
  await fs.promises.rm(zipDir, { recursive: true, force: true });

  return outputPath;
}
