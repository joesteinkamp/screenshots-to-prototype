import { app, dialog } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { prototypeProjectSchema } from '../../shared/schemas';
import type { PrototypeProject } from '../../shared/types';

/** Directory for auto-save files */
function getAutoSaveDir(): string {
  return path.join(app.getPath('userData'), 'autosave');
}

/** Ensure the auto-save directory exists */
function ensureAutoSaveDir(): void {
  const dir = getAutoSaveDir();
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

/**
 * Save a project to a user-chosen .s2p file.
 * Shows a save dialog if no previous save path exists.
 * Returns the file path where the project was saved.
 */
export async function saveProject(data: PrototypeProject): Promise<string> {
  const result = await dialog.showSaveDialog({
    title: 'Save Project',
    defaultPath: 'untitled.s2p',
    filters: [
      { name: 'Screenshot Prototype', extensions: ['s2p'] },
      { name: 'All Files', extensions: ['*'] },
    ],
  });

  if (result.canceled || !result.filePath) {
    throw new Error('Save cancelled');
  }

  const json = JSON.stringify(data, null, 2);
  await fs.promises.writeFile(result.filePath, json, 'utf-8');
  return result.filePath;
}

/**
 * Load a project from a .s2p file.
 * Validates the file contents against the project schema.
 */
export async function loadProject(filePath: string): Promise<PrototypeProject> {
  const raw = await fs.promises.readFile(filePath, 'utf-8');
  let parsed: unknown;

  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`Invalid project file: not valid JSON`);
  }

  const result = prototypeProjectSchema.safeParse(parsed);
  if (!result.success) {
    throw new Error(
      `Invalid project file: ${result.error.issues.map((i) => i.message).join(', ')}`
    );
  }

  return result.data;
}

// Debounce timer for auto-save
let autoSaveTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Auto-save project data. Debounced to avoid excessive writes.
 * Saves to the app's userData directory as a recovery file.
 */
export function autoSave(data: PrototypeProject): void {
  if (autoSaveTimer) {
    clearTimeout(autoSaveTimer);
  }

  autoSaveTimer = setTimeout(() => {
    try {
      ensureAutoSaveDir();
      const filePath = path.join(getAutoSaveDir(), 'autosave.s2p');
      const json = JSON.stringify(data);
      fs.writeFileSync(filePath, json, 'utf-8');
    } catch {
      // Auto-save failures are silent — not critical
    }
    autoSaveTimer = null;
  }, 2000); // 2s debounce
}

/**
 * Load the auto-saved project if one exists.
 * Returns null if no auto-save is found or if it's invalid.
 */
export async function loadAutoSave(): Promise<PrototypeProject | null> {
  const filePath = path.join(getAutoSaveDir(), 'autosave.s2p');
  if (!fs.existsSync(filePath)) {
    return null;
  }

  try {
    return await loadProject(filePath);
  } catch {
    return null;
  }
}
