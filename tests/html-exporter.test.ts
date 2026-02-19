import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import type { PrototypeProject, Hotspot, ScreenData } from '../src/shared/types';

// =============================================================================
// Mocks — electron nativeImage and fs.promises.stat for getExportStats
// =============================================================================

const mockToPNG = vi.fn(() => Buffer.from('fake-png-data'));
const mockToJPEG = vi.fn(() => Buffer.from('fake-jpeg-data'));
const mockIsEmpty = vi.fn(() => false);
const mockGetSize = vi.fn(() => ({ width: 1920, height: 1080 }));

vi.mock('electron', () => ({
  nativeImage: {
    createFromBuffer: vi.fn(() => ({
      isEmpty: mockIsEmpty,
      toPNG: mockToPNG,
      toJPEG: mockToJPEG,
      getSize: mockGetSize,
    })),
  },
  app: {
    getPath: vi.fn(() => os.tmpdir()),
  },
}));

// =============================================================================
// Helpers
// =============================================================================

function makeScreen(id: string, name: string): ScreenData {
  return {
    id,
    name,
    filePath: path.join(tempDir, `${id}.png`),
    width: 1920,
    height: 1080,
    order: 0,
  };
}

function makeHotspot(
  id: string,
  screenId: string,
  label: string,
  bbox: [number, number, number, number] = [0.1, 0.2, 0.5, 0.6],
  targetScreenId: string | null = null
): Hotspot {
  return {
    id,
    screenId,
    label,
    bbox,
    targetScreenId,
    confidence: 0.9,
    source: 'ai',
  };
}

function makeProject(
  screens: ScreenData[],
  hotspots: Hotspot[],
  startScreenId?: string
): PrototypeProject {
  return {
    version: 1,
    screens,
    hotspots,
    startScreenId: startScreenId ?? screens[0]?.id ?? '',
    settings: { provider: 'gemini' },
  };
}

let tempDir: string;

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'html-export-test-'));
  vi.clearAllMocks();
  mockIsEmpty.mockReturnValue(false);
  mockToPNG.mockReturnValue(Buffer.from('fake-png'));
  mockToJPEG.mockReturnValue(Buffer.from('fake-jpeg'));
});

afterEach(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});

/**
 * Helper: export a project and return the HTML string.
 */
async function exportAndRead(
  project: PrototypeProject,
  jpegQuality = 85
): Promise<string> {
  // Create fake image files for each screen
  for (const screen of project.screens) {
    fs.writeFileSync(screen.filePath, Buffer.from('fake-image-bytes'));
  }

  const outputPath = path.join(tempDir, 'output.html');
  const { exportHtml } = await import('../src/main/export/html-exporter');

  await exportHtml(project, {
    format: 'html',
    jpegQuality,
    outputPath,
  });

  return fs.readFileSync(outputPath, 'utf-8');
}

// =============================================================================
// XSS Escaping
// =============================================================================

describe('XSS escaping', () => {
  it('escapes script tags in hotspot labels', async () => {
    const screens = [makeScreen('s1', 'Home')];
    const hotspots = [
      makeHotspot('h1', 's1', '<script>alert("xss")</script>'),
    ];
    const project = makeProject(screens, hotspots);

    const html = await exportAndRead(project);

    // The raw <script> should NOT appear in aria-label
    expect(html).not.toContain('aria-label="<script>');
    // Should be escaped
    expect(html).toContain('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;');
  });

  it('escapes ampersands in screen names', async () => {
    const screens = [makeScreen('s1', 'Tom & Jerry')];
    const project = makeProject(screens, []);

    const html = await exportAndRead(project);

    expect(html).toContain('alt="Tom &amp; Jerry"');
  });

  it('escapes double quotes in labels', async () => {
    const screens = [makeScreen('s1', 'Home')];
    const hotspots = [makeHotspot('h1', 's1', 'Click "here"')];
    const project = makeProject(screens, hotspots);

    const html = await exportAndRead(project);

    expect(html).toContain('aria-label="Click &quot;here&quot;"');
  });

  it('escapes single quotes in labels', async () => {
    const screens = [makeScreen('s1', 'Home')];
    const hotspots = [makeHotspot('h1', 's1', "It's a button")];
    const project = makeProject(screens, hotspots);

    const html = await exportAndRead(project);

    expect(html).toContain('aria-label="It&#x27;s a button"');
  });

  it('escapes angle brackets in screen IDs', async () => {
    const screens = [makeScreen('<bad>', 'Hacked')];
    const project = makeProject(screens, []);

    const html = await exportAndRead(project);

    expect(html).toContain('id="screen-&lt;bad&gt;"');
    expect(html).not.toContain('id="screen-<bad>"');
  });

  it('escapes target screen IDs in onclick handlers', async () => {
    const screens = [
      makeScreen('s1', 'Home'),
      makeScreen("s2'><img src=x onerror=alert(1)>", 'Evil'),
    ];
    const hotspots = [
      makeHotspot('h1', 's1', 'Go', [0.1, 0.2, 0.3, 0.4], "s2'><img src=x onerror=alert(1)>"),
    ];
    const project = makeProject(screens, hotspots);

    const html = await exportAndRead(project);

    // The onclick attribute should have the target ID properly escaped
    // The JS string delimiter ' is literal, but the ID's own ' is escaped
    expect(html).toContain("__navigateTo('s2&#x27;");
    // The data-target attribute should be escaped
    expect(html).toContain('data-target="s2&#x27;');
    // < is escaped to &lt; so <img> can't become a real HTML element
    expect(html).not.toMatch(/onclick="[^"]*<img/);
    expect(html).toContain('&lt;img');
    // Single quotes are escaped so the JS string can't be broken
    // The only literal ' after the opening quote should be the closing ')
    expect(html).not.toMatch(/onclick="[^"]*__navigateTo\('[^']*'[^)]/);
    // The id attribute also has the injection escaped
    expect(html).toContain('id="screen-s2&#x27;');
  });
});

// =============================================================================
// getExportStats
// =============================================================================

describe('getExportStats', () => {
  it('counts screens, hotspots, and flows correctly', async () => {
    const screens = [
      makeScreen('s1', 'Home'),
      makeScreen('s2', 'Settings'),
      makeScreen('s3', 'Profile'),
    ];
    const hotspots = [
      makeHotspot('h1', 's1', 'Go to Settings', [0.1, 0.2, 0.3, 0.4], 's2'),
      makeHotspot('h2', 's1', 'Go to Profile', [0.5, 0.6, 0.7, 0.8], 's3'),
      makeHotspot('h3', 's2', 'Back', [0.1, 0.1, 0.2, 0.2], 's1'),
      makeHotspot('h4', 's3', 'Unlinked button', [0.3, 0.3, 0.4, 0.4], null),
    ];
    const project = makeProject(screens, hotspots);

    // Create fake files for stat
    for (const screen of screens) {
      fs.writeFileSync(screen.filePath, Buffer.alloc(100000)); // 100KB each
    }

    const { getExportStats } = await import('../src/main/export/html-exporter');
    const stats = await getExportStats(project, 85);

    expect(stats.screenCount).toBe(3);
    expect(stats.hotspotCount).toBe(4);
    expect(stats.flowCount).toBe(3); // 3 hotspots have targetScreenId
  });

  it('identifies unlinked screens (no outbound hotspots)', async () => {
    const screens = [
      makeScreen('s1', 'Home'),
      makeScreen('s2', 'Settings'),
      makeScreen('s3', 'Dead End'),
    ];
    const hotspots = [
      makeHotspot('h1', 's1', 'Go', [0.1, 0.2, 0.3, 0.4], 's2'),
      // s2 has no outbound links
      // s3 has no hotspots at all
    ];
    const project = makeProject(screens, hotspots);

    for (const screen of screens) {
      fs.writeFileSync(screen.filePath, Buffer.alloc(1000));
    }

    const { getExportStats } = await import('../src/main/export/html-exporter');
    const stats = await getExportStats(project, 85);

    expect(stats.unlinkedScreens).toContain('Settings');
    expect(stats.unlinkedScreens).toContain('Dead End');
    expect(stats.unlinkedScreens).not.toContain('Home');
  });

  it('returns higher estimated size for quality 100 (no JPEG compression)', async () => {
    const screens = [makeScreen('s1', 'Home')];
    const project = makeProject(screens, []);

    fs.writeFileSync(screens[0].filePath, Buffer.alloc(500000));

    const { getExportStats } = await import('../src/main/export/html-exporter');
    const stats85 = await getExportStats(project, 85);
    const stats100 = await getExportStats(project, 100);

    expect(stats100.estimatedSizeBytes).toBeGreaterThan(stats85.estimatedSizeBytes);
  });

  it('handles missing image files gracefully', async () => {
    const screens = [makeScreen('s1', 'Home')];
    // Don't create the file — it's missing
    const project = makeProject(screens, []);

    const { getExportStats } = await import('../src/main/export/html-exporter');
    const stats = await getExportStats(project, 85);

    expect(stats.screenCount).toBe(1);
    // Size should only be HTML overhead since images are missing
    expect(stats.estimatedSizeBytes).toBe(10000); // htmlOverhead only
  });

  it('returns empty unlinkedScreens when all screens have outbound flows', async () => {
    const screens = [
      makeScreen('s1', 'A'),
      makeScreen('s2', 'B'),
    ];
    const hotspots = [
      makeHotspot('h1', 's1', 'Go', [0.1, 0.2, 0.3, 0.4], 's2'),
      makeHotspot('h2', 's2', 'Back', [0.1, 0.2, 0.3, 0.4], 's1'),
    ];
    const project = makeProject(screens, hotspots);

    for (const screen of screens) {
      fs.writeFileSync(screen.filePath, Buffer.alloc(1000));
    }

    const { getExportStats } = await import('../src/main/export/html-exporter');
    const stats = await getExportStats(project, 85);

    expect(stats.unlinkedScreens).toEqual([]);
  });
});

// =============================================================================
// Hotspot CSS positioning
// =============================================================================

describe('hotspot CSS positioning', () => {
  it('converts bbox [0.1, 0.2, 0.5, 0.6] to correct CSS percentages', async () => {
    const screens = [makeScreen('s1', 'Home')];
    const hotspots = [
      makeHotspot('h1', 's1', 'Button', [0.1, 0.2, 0.5, 0.6]),
    ];
    const project = makeProject(screens, hotspots);

    const html = await exportAndRead(project);

    // left: x1 * 100 = 10%, top: y1 * 100 = 20%
    // width: (x2-x1) * 100 = 40%, height: (y2-y1) * 100 = 40%
    expect(html).toContain('left:10.000%');
    expect(html).toContain('top:20.000%');
    expect(html).toContain('width:40.000%');
    expect(html).toContain('height:40.000%');
  });

  it('handles precise floating point bbox values', async () => {
    const screens = [makeScreen('s1', 'Home')];
    const hotspots = [
      makeHotspot('h1', 's1', 'Precise', [0.123, 0.456, 0.789, 0.987]),
    ];
    const project = makeProject(screens, hotspots);

    const html = await exportAndRead(project);

    // left: 12.300%, top: 45.600%, width: 66.600%, height: 53.100%
    expect(html).toContain('left:12.300%');
    expect(html).toContain('top:45.600%');
    expect(html).toContain('width:66.600%');
    expect(html).toContain('height:53.100%');
  });

  it('handles bbox at edges [0, 0, 1, 1]', async () => {
    const screens = [makeScreen('s1', 'Home')];
    const hotspots = [
      makeHotspot('h1', 's1', 'Full', [0, 0, 1, 1]),
    ];
    const project = makeProject(screens, hotspots);

    const html = await exportAndRead(project);

    expect(html).toContain('left:0.000%');
    expect(html).toContain('top:0.000%');
    expect(html).toContain('width:100.000%');
    expect(html).toContain('height:100.000%');
  });

  it('positions multiple hotspots on the same screen independently', async () => {
    const screens = [makeScreen('s1', 'Home')];
    const hotspots = [
      makeHotspot('h1', 's1', 'Top-left', [0, 0, 0.5, 0.5]),
      makeHotspot('h2', 's1', 'Bottom-right', [0.5, 0.5, 1, 1]),
    ];
    const project = makeProject(screens, hotspots);

    const html = await exportAndRead(project);

    // Both hotspots should be present
    expect(html).toContain('aria-label="Top-left"');
    expect(html).toContain('aria-label="Bottom-right"');
    // Each with its own positioning
    expect(html).toContain('left:0.000%;top:0.000%;width:50.000%;height:50.000%');
    expect(html).toContain('left:50.000%;top:50.000%;width:50.000%;height:50.000%');
  });
});

// =============================================================================
// Accessibility attributes
// =============================================================================

describe('accessibility', () => {
  it('hotspots have role="button"', async () => {
    const screens = [makeScreen('s1', 'Home')];
    const hotspots = [makeHotspot('h1', 's1', 'Click me')];
    const project = makeProject(screens, hotspots);

    const html = await exportAndRead(project);

    expect(html).toContain('role="button"');
  });

  it('hotspots have tabindex="0" for keyboard focus', async () => {
    const screens = [makeScreen('s1', 'Home')];
    const hotspots = [makeHotspot('h1', 's1', 'Click me')];
    const project = makeProject(screens, hotspots);

    const html = await exportAndRead(project);

    expect(html).toContain('tabindex="0"');
  });

  it('hotspots have aria-label with the hotspot label', async () => {
    const screens = [makeScreen('s1', 'Home')];
    const hotspots = [makeHotspot('h1', 's1', 'Settings button')];
    const project = makeProject(screens, hotspots);

    const html = await exportAndRead(project);

    expect(html).toContain('aria-label="Settings button"');
  });

  it('hotspots have keyboard activation (Enter and Space)', async () => {
    const screens = [makeScreen('s1', 'Home')];
    const hotspots = [makeHotspot('h1', 's1', 'Btn')];
    const project = makeProject(screens, hotspots);

    const html = await exportAndRead(project);

    expect(html).toContain("onkeydown=\"if(event.key==='Enter'||event.key===' '){this.click();}\"");
  });

  it('back button has aria-label', async () => {
    const screens = [makeScreen('s1', 'Home')];
    const project = makeProject(screens, []);

    const html = await exportAndRead(project);

    expect(html).toContain('aria-label="Go back"');
  });

  it('images have alt text with screen name', async () => {
    const screens = [makeScreen('s1', 'Login Page')];
    const project = makeProject(screens, []);

    const html = await exportAndRead(project);

    expect(html).toContain('alt="Login Page"');
  });

  it('HTML has lang attribute', async () => {
    const screens = [makeScreen('s1', 'Home')];
    const project = makeProject(screens, []);

    const html = await exportAndRead(project);

    expect(html).toContain('<html lang="en">');
  });
});

// =============================================================================
// prefers-reduced-motion
// =============================================================================

describe('prefers-reduced-motion', () => {
  it('includes prefers-reduced-motion media query for screen transitions', async () => {
    const screens = [makeScreen('s1', 'Home')];
    const project = makeProject(screens, []);

    const html = await exportAndRead(project);

    expect(html).toContain('@media (prefers-reduced-motion: reduce)');
    expect(html).toContain('.screen { transition: none; }');
  });

  it('includes prefers-reduced-motion for hotspot transitions', async () => {
    const screens = [makeScreen('s1', 'Home')];
    const project = makeProject(screens, []);

    const html = await exportAndRead(project);

    expect(html).toContain('.hotspot { transition: none; }');
  });

  it('includes prefers-reduced-motion for hint flash animation', async () => {
    const screens = [makeScreen('s1', 'Home')];
    const project = makeProject(screens, []);

    const html = await exportAndRead(project);

    expect(html).toContain('.hint-flash .hotspot { animation: none; }');
  });
});

// =============================================================================
// Dead-end detection
// =============================================================================

describe('dead-end detection', () => {
  it('includes the dead-end message element', async () => {
    const screens = [makeScreen('s1', 'Home')];
    const project = makeProject(screens, []);

    const html = await exportAndRead(project);

    expect(html).toContain('id="dead-end-msg"');
    expect(html).toContain('class="dead-end-msg"');
    expect(html).toContain('No outbound links');
  });

  it('linked hotspots have data-target attribute', async () => {
    const screens = [
      makeScreen('s1', 'Home'),
      makeScreen('s2', 'Settings'),
    ];
    const hotspots = [
      makeHotspot('h1', 's1', 'Go', [0.1, 0.2, 0.3, 0.4], 's2'),
    ];
    const project = makeProject(screens, hotspots);

    const html = await exportAndRead(project);

    // Linked hotspot has data-target
    expect(html).toContain('data-target="s2"');
  });

  it('unlinked hotspots do NOT have data-target attribute', async () => {
    const screens = [makeScreen('s1', 'Home')];
    const hotspots = [
      makeHotspot('h1', 's1', 'Nowhere', [0.1, 0.2, 0.3, 0.4], null),
    ];
    const project = makeProject(screens, hotspots);

    const html = await exportAndRead(project);

    // The hotspot div should not have data-target
    const hotspotMatch = html.match(/class="hotspot"[^>]*aria-label="Nowhere"[^>]*/);
    expect(hotspotMatch).toBeTruthy();
    expect(hotspotMatch![0]).not.toContain('data-target');
  });

  it('JS includes checkDeadEnd function that queries .hotspot[data-target]', async () => {
    const screens = [makeScreen('s1', 'Home')];
    const project = makeProject(screens, []);

    const html = await exportAndRead(project);

    expect(html).toContain('function checkDeadEnd');
    expect(html).toContain(".hotspot[data-target]");
  });
});

// =============================================================================
// HTML structure and general export
// =============================================================================

describe('HTML structure', () => {
  it('produces valid HTML5 with doctype', async () => {
    const screens = [makeScreen('s1', 'Home')];
    const project = makeProject(screens, []);

    const html = await exportAndRead(project);

    expect(html).toMatch(/^<!DOCTYPE html>/);
    expect(html).toContain('</html>');
  });

  it('includes meta charset and viewport', async () => {
    const screens = [makeScreen('s1', 'Home')];
    const project = makeProject(screens, []);

    const html = await exportAndRead(project);

    expect(html).toContain('<meta charset="UTF-8">');
    expect(html).toContain('name="viewport"');
  });

  it('creates one screen div per screen', async () => {
    const screens = [
      makeScreen('s1', 'Home'),
      makeScreen('s2', 'Settings'),
      makeScreen('s3', 'Profile'),
    ];
    const project = makeProject(screens, []);

    const html = await exportAndRead(project);

    expect(html).toContain('id="screen-s1"');
    expect(html).toContain('id="screen-s2"');
    expect(html).toContain('id="screen-s3"');
  });

  it('includes navigation bar with back button', async () => {
    const screens = [makeScreen('s1', 'Home')];
    const project = makeProject(screens, []);

    const html = await exportAndRead(project);

    expect(html).toContain('class="nav-bar"');
    expect(html).toContain('id="nav-back"');
    expect(html).toContain('Back');
  });

  it('JS initializes with the start screen ID', async () => {
    const screens = [
      makeScreen('s1', 'Home'),
      makeScreen('s2', 'Settings'),
    ];
    const project = makeProject(screens, [], 's2');

    const html = await exportAndRead(project);

    expect(html).toContain('"s2"'); // startScreenId in JS
  });

  it('returns the output path', async () => {
    const screens = [makeScreen('s1', 'Home')];
    const project = makeProject(screens, []);

    fs.writeFileSync(screens[0].filePath, Buffer.from('img'));
    const outputPath = path.join(tempDir, 'result.html');
    const { exportHtml } = await import('../src/main/export/html-exporter');

    const result = await exportHtml(project, {
      format: 'html',
      jpegQuality: 85,
      outputPath,
    });

    expect(result).toBe(outputPath);
  });

  it('uses JPEG encoding when jpegQuality < 100', async () => {
    const screens = [makeScreen('s1', 'Home')];
    const project = makeProject(screens, []);

    await exportAndRead(project, 75);

    expect(mockToJPEG).toHaveBeenCalledWith(75);
  });

  it('uses PNG encoding when jpegQuality is 100', async () => {
    const screens = [makeScreen('s1', 'Home')];
    const project = makeProject(screens, []);

    const html = await exportAndRead(project, 100);

    expect(mockToJPEG).not.toHaveBeenCalled();
    expect(mockToPNG).toHaveBeenCalled();
    expect(html).toContain('data:image/png;base64,');
  });
});
