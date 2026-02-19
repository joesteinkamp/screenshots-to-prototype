// =============================================================================
// Core Domain Types — THE source of truth for the entire application.
// Every other module imports from here. Do not define domain types elsewhere.
// =============================================================================

/** Supported AI providers */
export type AIProviderType = 'claude' | 'openai' | 'gemini';

/** Bounding box: [x1, y1, x2, y2] normalized 0-1 */
export type BBox = [number, number, number, number];

// -----------------------------------------------------------------------------
// Screen & Hotspot
// -----------------------------------------------------------------------------

export interface ScreenData {
  id: string;
  name: string; // editable, derived from filename initially
  filePath: string;
  width: number;
  height: number;
  order: number; // for drag-and-drop reordering
  thumbnailDataUrl?: string; // ~200px wide for sidebar
}

export interface Hotspot {
  id: string;
  screenId: string;
  label: string;
  bbox: BBox; // [x1, y1, x2, y2] normalized 0-1
  targetScreenId: string | null;
  confidence: number;
  source: 'ai' | 'manual'; // distinguish AI-detected vs user-drawn
}

// -----------------------------------------------------------------------------
// Project
// -----------------------------------------------------------------------------

export interface PrototypeProject {
  version: 1; // schema version for future migrations
  screens: ScreenData[];
  hotspots: Hotspot[];
  startScreenId: string;
  settings: ProjectSettings;
}

export interface ProjectSettings {
  provider: AIProviderType;
}

// -----------------------------------------------------------------------------
// Settings & Config
// -----------------------------------------------------------------------------

export interface AIProviderConfig {
  provider: AIProviderType;
  apiKey: string;
  model?: string; // override default model for the provider
}

export interface Settings {
  activeProvider: AIProviderType;
  apiKeys: Partial<Record<AIProviderType, string>>; // encrypted at rest
  models: Partial<Record<AIProviderType, string>>; // optional model overrides
}

// -----------------------------------------------------------------------------
// AI Analysis — request/response types
// -----------------------------------------------------------------------------

export interface AnalysisConfig {
  provider: AIProviderType;
  apiKey: string;
  model?: string;
  concurrency?: number; // default 3
}

/** A single hotspot detected by AI (before adding screenId) */
export interface AIDetectedHotspot {
  label: string;
  bbox: BBox;
  confidence: number;
}

/** AI response for hotspot detection on a single screen */
export interface AIHotspotDetectionResponse {
  hotspots: AIDetectedHotspot[];
}

/** A single flow mapping from AI */
export interface AIFlowMapping {
  hotspotLabel: string;
  sourceScreenName: string;
  targetScreenName: string;
  confidence: number;
  reasoning?: string;
}

/** AI response for flow mapping across all screens */
export interface AIFlowMappingResponse {
  flows: AIFlowMapping[];
}

// -----------------------------------------------------------------------------
// IPC Channel Definitions
// -----------------------------------------------------------------------------

/** IPC channels the renderer invokes (request/response via ipcRenderer.invoke) */
export interface IpcInvokeChannels {
  'dialog:selectDirectory': {
    args: [];
    result: string | null;
  };
  'fs:readScreenshots': {
    args: [dirPath: string];
    result: ScreenData[];
  };
  'ai:analyze': {
    args: [screens: ScreenData[], config: AnalysisConfig];
    result: void;
  };
  'ai:cancel': {
    args: [];
    result: void;
  };
  'settings:get': {
    args: [];
    result: Settings;
  };
  'settings:setApiKey': {
    args: [provider: AIProviderType, key: string];
    result: void;
  };
  'settings:validateApiKey': {
    args: [provider: AIProviderType, key: string];
    result: boolean;
  };
  'export:stats': {
    args: [data: PrototypeProject, jpegQuality: number];
    result: ExportStats;
  };
  'export:html': {
    args: [data: PrototypeProject, opts: ExportOptions];
    result: string; // saved file path
  };
  'project:save': {
    args: [data: PrototypeProject];
    result: string; // saved file path
  };
  'project:load': {
    args: [filePath: string];
    result: PrototypeProject;
  };
  'project:autoSave': {
    args: [data: PrototypeProject];
    result: void;
  };
  'project:loadSample': {
    args: [];
    result: PrototypeProject;
  };
  'shell:openPath': {
    args: [filePath: string];
    result: string; // empty string on success, error message on failure
  };
}

/** IPC channels pushed from main to renderer (events via webContents.send) */
export interface IpcEventChannels {
  'ai:progress': AIProgressEvent;
  'ai:screen-done': AIScreenDoneEvent;
  'ai:error': AIErrorEvent;
  'ai:complete': AICompleteEvent;
}

// -----------------------------------------------------------------------------
// IPC Event Payloads
// -----------------------------------------------------------------------------

export interface AIProgressEvent {
  screenId: string;
  phase: 'detecting' | 'mapping';
  percent: number;
  message: string;
}

export interface AIScreenDoneEvent {
  screenId: string;
  hotspots: Hotspot[];
}

export interface AIErrorEvent {
  message: string;
  screenId?: string;
  retryable: boolean;
}

export interface AICompleteEvent {
  prototypeData: PrototypeProject;
}

// -----------------------------------------------------------------------------
// Export
// -----------------------------------------------------------------------------

export interface ExportOptions {
  format: 'html' | 'zip';
  jpegQuality: number; // 1-100, default 85
  outputPath?: string; // if not provided, show save dialog
}

export interface ExportStats {
  screenCount: number;
  hotspotCount: number;
  flowCount: number; // hotspots with a targetScreenId
  unlinkedScreens: string[]; // screen names with no outbound hotspots
  estimatedSizeBytes: number;
}

// -----------------------------------------------------------------------------
// Preload API — the shape of window.api exposed via contextBridge
// -----------------------------------------------------------------------------

export interface PreloadApi {
  // Invoke channels (renderer → main, returns Promise)
  selectDirectory: () => Promise<string | null>;
  readScreenshots: (dirPath: string) => Promise<ScreenData[]>;
  analyze: (screens: ScreenData[], config: AnalysisConfig) => Promise<void>;
  cancelAnalysis: () => Promise<void>;
  getSettings: () => Promise<Settings>;
  setApiKey: (provider: AIProviderType, key: string) => Promise<void>;
  validateApiKey: (provider: AIProviderType, key: string) => Promise<boolean>;
  getExportStats: (data: PrototypeProject, jpegQuality: number) => Promise<ExportStats>;
  exportHtml: (data: PrototypeProject, opts: ExportOptions) => Promise<string>;
  saveProject: (data: PrototypeProject) => Promise<string>;
  loadProject: (filePath: string) => Promise<PrototypeProject>;
  autoSave: (data: PrototypeProject) => Promise<void>;
  loadSampleProject: () => Promise<PrototypeProject>;
  openPath: (filePath: string) => Promise<string>;

  // Event listeners (main → renderer)
  onProgress: (callback: (event: AIProgressEvent) => void) => () => void;
  onScreenDone: (callback: (event: AIScreenDoneEvent) => void) => () => void;
  onError: (callback: (event: AIErrorEvent) => void) => () => void;
  onComplete: (callback: (event: AICompleteEvent) => void) => () => void;
}

// Augment window with the preload API
declare global {
  interface Window {
    api: PreloadApi;
  }
}
