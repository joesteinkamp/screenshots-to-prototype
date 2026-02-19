import { ipcMain, dialog, BrowserWindow, nativeImage, app, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { v4 as uuidv4 } from 'uuid';
import type { ScreenData, AnalysisConfig, PrototypeProject, ExportOptions, AIProviderType } from '../shared/types';
import { getSettings, setApiKey } from './store/settings-store';
import { saveProject, loadProject, autoSave } from './project/project-io';
import { generateThumbnail } from './ai/image-utils';
import { AnalysisCancelledError } from './ai/provider';
import { setWindowTitle } from './index';

// Supported image extensions
const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.bmp', '.gif']);

/**
 * Register all IPC handlers. Call once during app startup, before creating windows.
 */
export function registerIpcHandlers(): void {
  // ---- Dialog ----

  ipcMain.handle('dialog:selectDirectory', async () => {
    const result = await dialog.showOpenDialog({
      properties: ['openDirectory'],
      title: 'Select Screenshot Directory',
    });
    return result.canceled ? null : result.filePaths[0];
  });

  // ---- File System ----

  ipcMain.handle(
    'fs:readScreenshots',
    async (_event, dirPath: string): Promise<ScreenData[]> => {
      const entries = await fs.promises.readdir(dirPath, {
        withFileTypes: true,
      });

      const imageFiles = entries
        .filter(
          (e) =>
            e.isFile() &&
            IMAGE_EXTENSIONS.has(path.extname(e.name).toLowerCase())
        )
        .sort((a, b) => a.name.localeCompare(b.name));

      const screens: ScreenData[] = [];
      for (let i = 0; i < imageFiles.length; i++) {
        const entry = imageFiles[i];
        const filePath = path.join(dirPath, entry.name);

        try {
          const { dataUrl, width, height } = await generateThumbnail(filePath);

          screens.push({
            id: uuidv4(),
            name: path.basename(entry.name, path.extname(entry.name)),
            filePath,
            width,
            height,
            order: i,
            thumbnailDataUrl: dataUrl,
          });
        } catch {
          // Skip corrupt/unreadable images silently
          continue;
        }
      }

      return screens;
    }
  );

  // ---- AI Analysis ----

  // Current analysis provider (for cancellation)
  let currentProvider: import('./ai/provider').AIProvider | null = null;

  ipcMain.handle(
    'ai:analyze',
    async (event, screens: ScreenData[], config: AnalysisConfig) => {
      const win = BrowserWindow.fromWebContents(event.sender);
      if (!win) return;

      try {
        const { createProvider } = await import('./ai/provider');
        const provider = await createProvider(config);
        currentProvider = provider;

        const result = await provider.analyze(
          screens,
          // onProgress — forward to renderer
          (progress) => {
            if (!win.isDestroyed()) {
              win.webContents.send('ai:progress', progress);
            }
          },
          // onScreenDone — forward to renderer
          (screenResult) => {
            if (!win.isDestroyed()) {
              win.webContents.send('ai:screen-done', screenResult);
            }
          }
        );

        if (!win.isDestroyed()) {
          win.webContents.send('ai:complete', {
            prototypeData: {
              version: 1 as const,
              screens: result.screens,
              hotspots: result.hotspots,
              startScreenId: result.startScreenId,
              settings: { provider: config.provider },
            },
          });
        }
      } catch (err: unknown) {
        if (err instanceof AnalysisCancelledError) return;
        if (!win.isDestroyed()) {
          win.webContents.send('ai:error', {
            message: err instanceof Error ? err.message : 'Analysis failed',
            retryable: true,
          });
        }
      } finally {
        currentProvider = null;
      }
    }
  );

  ipcMain.handle('ai:cancel', async () => {
    currentProvider?.cancel();
    currentProvider = null;
  });

  // ---- Settings ----

  ipcMain.handle('settings:get', async () => {
    return getSettings();
  });

  ipcMain.handle(
    'settings:setApiKey',
    async (_event, provider: AIProviderType, key: string) => {
      setApiKey(provider, key);
    }
  );

  ipcMain.handle(
    'settings:validateApiKey',
    async (_event, provider: AIProviderType, key: string): Promise<boolean> => {
      try {
        const { createProvider } = await import('./ai/provider');
        const testProvider = await createProvider({
          provider,
          apiKey: key,
        });
        return await testProvider.validateKey();
      } catch {
        return false;
      }
    }
  );

  // ---- Export ----

  ipcMain.handle(
    'export:stats',
    async (_event, data: PrototypeProject, jpegQuality: number) => {
      const { getExportStats } = await import('./export/html-exporter');
      return getExportStats(data, jpegQuality);
    }
  );

  ipcMain.handle(
    'export:html',
    async (_event, data: PrototypeProject, opts: ExportOptions): Promise<string> => {
      let outputPath = opts.outputPath;

      if (!outputPath) {
        const defaultName = 'prototype';
        const result = await dialog.showSaveDialog({
          title: 'Export Prototype',
          defaultPath: `${defaultName}.${opts.format === 'zip' ? 'zip' : 'html'}`,
          filters:
            opts.format === 'zip'
              ? [{ name: 'ZIP Archive', extensions: ['zip'] }]
              : [{ name: 'HTML File', extensions: ['html'] }],
        });
        if (result.canceled || !result.filePath) {
          throw new Error('Export cancelled');
        }
        outputPath = result.filePath;
      }

      const { exportHtml } = await import('./export/html-exporter');
      return exportHtml(data, { ...opts, outputPath });
    }
  );

  // ---- Project Save/Load ----

  ipcMain.handle(
    'project:save',
    async (_event, data: PrototypeProject): Promise<string> => {
      return saveProject(data);
    }
  );

  ipcMain.handle(
    'project:load',
    async (_event, filePath: string): Promise<PrototypeProject> => {
      const project = await loadProject(filePath);
      // Update window title with project filename
      const projectName = path.basename(filePath, path.extname(filePath));
      setWindowTitle(projectName);
      return project;
    }
  );

  ipcMain.handle(
    'project:autoSave',
    async (_event, data: PrototypeProject) => {
      autoSave(data);
    }
  );

  // ---- Sample Project ----

  ipcMain.handle('project:loadSample', async (): Promise<PrototypeProject> => {
    const isDev = !app.isPackaged;
    const sampleDir = isDev
      ? path.join(app.getAppPath(), 'resources', 'sample')
      : path.join(process.resourcesPath, 'sample');

    const projectPath = path.join(sampleDir, 'sample-project.s2p');
    const project = await loadProject(projectPath);

    // Resolve relative filePaths to absolute paths
    project.screens = project.screens.map((screen) => ({
      ...screen,
      filePath: path.resolve(sampleDir, screen.filePath),
    }));

    setWindowTitle('Sample Project');
    return project;
  });

  // ---- Shell ----

  ipcMain.handle(
    'shell:openPath',
    async (_event, filePath: string): Promise<string> => {
      return shell.openPath(filePath);
    }
  );
}
