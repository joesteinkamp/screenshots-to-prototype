// =============================================================================
// Preload Script — contextBridge exposes a typed API to the renderer.
// This is the only bridge between renderer and main process.
// =============================================================================

import { contextBridge, ipcRenderer } from 'electron';
import type {
  AIProgressEvent,
  AIScreenDoneEvent,
  AIErrorEvent,
  AICompleteEvent,
  PreloadApi,
} from '../shared/types';

const api: PreloadApi = {
  // ---- Invoke channels (renderer → main, returns Promise) ----

  selectDirectory: () => ipcRenderer.invoke('dialog:selectDirectory'),

  readScreenshots: (dirPath) =>
    ipcRenderer.invoke('fs:readScreenshots', dirPath),

  analyze: (screens, config) =>
    ipcRenderer.invoke('ai:analyze', screens, config),

  cancelAnalysis: () => ipcRenderer.invoke('ai:cancel'),

  getSettings: () => ipcRenderer.invoke('settings:get'),

  setApiKey: (provider, key) =>
    ipcRenderer.invoke('settings:setApiKey', provider, key),

  validateApiKey: (provider, key) =>
    ipcRenderer.invoke('settings:validateApiKey', provider, key),

  getExportStats: (data, jpegQuality) =>
    ipcRenderer.invoke('export:stats', data, jpegQuality),

  exportHtml: (data, opts) => ipcRenderer.invoke('export:html', data, opts),

  saveProject: (data) => ipcRenderer.invoke('project:save', data),

  loadProject: (filePath) => ipcRenderer.invoke('project:load', filePath),

  autoSave: (data) => ipcRenderer.invoke('project:autoSave', data),

  loadSampleProject: () => ipcRenderer.invoke('project:loadSample'),

  openPath: (filePath) => ipcRenderer.invoke('shell:openPath', filePath),

  // ---- Event listeners (main → renderer) ----
  // Each returns an unsubscribe function for cleanup.

  onProgress: (callback: (event: AIProgressEvent) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, data: AIProgressEvent) =>
      callback(data);
    ipcRenderer.on('ai:progress', handler);
    return () => ipcRenderer.removeListener('ai:progress', handler);
  },

  onScreenDone: (callback: (event: AIScreenDoneEvent) => void) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      data: AIScreenDoneEvent
    ) => callback(data);
    ipcRenderer.on('ai:screen-done', handler);
    return () => ipcRenderer.removeListener('ai:screen-done', handler);
  },

  onError: (callback: (event: AIErrorEvent) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, data: AIErrorEvent) =>
      callback(data);
    ipcRenderer.on('ai:error', handler);
    return () => ipcRenderer.removeListener('ai:error', handler);
  },

  onComplete: (callback: (event: AICompleteEvent) => void) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      data: AICompleteEvent
    ) => callback(data);
    ipcRenderer.on('ai:complete', handler);
    return () => ipcRenderer.removeListener('ai:complete', handler);
  },
};

contextBridge.exposeInMainWorld('api', api);
