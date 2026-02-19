import { useState, useRef, useCallback } from 'react';
import {
  usePrototypeStore,
  selectOrderedScreens,
  selectScreenHotspotCount,
} from '../stores/prototype-store';
import type { ScreenData } from '../../shared/types';

/**
 * ScreenThumbnailList — Left sidebar for the editor.
 *
 * Displays a vertical scrollable list of screen thumbnails with:
 * - Click to select/navigate
 * - Double-click screen name to edit inline
 * - Hotspot count badge
 * - Drag-to-reorder with visual drop indicator
 * - "Add screenshots" button at the bottom
 */
export default function ScreenThumbnailList() {
  const screens = usePrototypeStore(selectOrderedScreens);
  const activeScreenId = usePrototypeStore((s) => s.activeScreenId);
  const setActiveScreen = usePrototypeStore((s) => s.setActiveScreen);
  const reorderScreens = usePrototypeStore((s) => s.reorderScreens);
  const renameScreen = usePrototypeStore((s) => s.renameScreen);

  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [dragSourceIndex, setDragSourceIndex] = useState<number | null>(null);
  const dragCounter = useRef(0);

  const handleAddScreenshots = useCallback(async () => {
    const dirPath = await window.api.selectDirectory();
    if (!dirPath) return;
    const loaded = await window.api.readScreenshots(dirPath);
    if (loaded.length > 0) {
      usePrototypeStore.getState().addScreens(loaded);
    }
  }, []);

  // --- Drag handlers ---

  const handleDragStart = useCallback(
    (e: React.DragEvent, index: number) => {
      setDragSourceIndex(index);
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', String(index));
      if (e.currentTarget instanceof HTMLElement) {
        e.currentTarget.style.opacity = '0.5';
      }
    },
    []
  );

  const handleDragEnd = useCallback((e: React.DragEvent) => {
    if (e.currentTarget instanceof HTMLElement) {
      e.currentTarget.style.opacity = '1';
    }
    setDragSourceIndex(null);
    setDragOverIndex(null);
    dragCounter.current = 0;
  }, []);

  const handleDragEnter = useCallback((_e: React.DragEvent, index: number) => {
    dragCounter.current++;
    setDragOverIndex(index);
  }, []);

  const handleDragLeave = useCallback(() => {
    dragCounter.current--;
    if (dragCounter.current <= 0) {
      setDragOverIndex(null);
      dragCounter.current = 0;
    }
  }, []);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent, dropIndex: number) => {
      e.preventDefault();
      setDragOverIndex(null);
      setDragSourceIndex(null);
      dragCounter.current = 0;

      const sourceIndex = parseInt(e.dataTransfer.getData('text/plain'), 10);
      if (isNaN(sourceIndex) || sourceIndex === dropIndex) return;

      const ids = screens.map((s) => s.id);
      const [movedId] = ids.splice(sourceIndex, 1);
      ids.splice(dropIndex, 0, movedId);
      reorderScreens(ids);
    },
    [screens, reorderScreens]
  );

  // --- Empty state ---

  if (screens.length === 0) {
    return (
      <div className="editor-sidebar flex flex-col">
        <div className="p-3 border-b border-chrome-800">
          <span className="text-xs font-semibold text-chrome-400 uppercase tracking-wider">
            Screens
          </span>
        </div>
        <div className="flex-1 flex flex-col items-center justify-center p-4 text-center">
          <svg
            className="w-10 h-10 text-chrome-700 mb-3"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={1.5}
              d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"
            />
          </svg>
          <p className="text-sm text-chrome-500 mb-4">No screens yet</p>
          <button onClick={handleAddScreenshots} className="btn-primary text-xs px-3 py-1.5">
            Add Screenshots
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="editor-sidebar flex flex-col">
      {/* Header */}
      <div className="p-3 border-b border-chrome-800 flex items-center justify-between">
        <span className="text-xs font-semibold text-chrome-400 uppercase tracking-wider">
          Screens
        </span>
        <span className="text-2xs text-chrome-500">{screens.length}</span>
      </div>

      {/* Scrollable list */}
      <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
        {screens.map((screen, index) => (
          <ScreenItem
            key={screen.id}
            screen={screen}
            isActive={screen.id === activeScreenId}
            isDragOver={dragOverIndex === index}
            isDragSource={dragSourceIndex === index}
            onClick={() => setActiveScreen(screen.id)}
            onRename={(name) => renameScreen(screen.id, name)}
            onDragStart={(e) => handleDragStart(e, index)}
            onDragEnd={handleDragEnd}
            onDragEnter={(e) => handleDragEnter(e, index)}
            onDragLeave={handleDragLeave}
            onDragOver={handleDragOver}
            onDrop={(e) => handleDrop(e, index)}
          />
        ))}
      </div>

      {/* Add button */}
      <div className="p-2 border-t border-chrome-800">
        <button
          onClick={handleAddScreenshots}
          className="w-full btn-ghost text-xs py-2 gap-1.5 justify-center"
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
          </svg>
          Add Screenshots
        </button>
      </div>
    </div>
  );
}

// =============================================================================
// ScreenItem — individual thumbnail card in the sidebar
// =============================================================================

function ScreenItem({
  screen,
  isActive,
  isDragOver,
  isDragSource,
  onClick,
  onRename,
  onDragStart,
  onDragEnd,
  onDragEnter,
  onDragLeave,
  onDragOver,
  onDrop,
}: {
  screen: ScreenData;
  isActive: boolean;
  isDragOver: boolean;
  isDragSource: boolean;
  onClick: () => void;
  onRename: (name: string) => void;
  onDragStart: (e: React.DragEvent) => void;
  onDragEnd: (e: React.DragEvent) => void;
  onDragEnter: (e: React.DragEvent) => void;
  onDragLeave: () => void;
  onDragOver: (e: React.DragEvent) => void;
  onDrop: (e: React.DragEvent) => void;
}) {
  const hotspotCount = usePrototypeStore(selectScreenHotspotCount(screen.id));

  const [isEditing, setIsEditing] = useState(false);
  const [editValue, setEditValue] = useState(screen.name);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleDoubleClick = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      setEditValue(screen.name);
      setIsEditing(true);
      setTimeout(() => inputRef.current?.select(), 0);
    },
    [screen.name]
  );

  const commitRename = useCallback(() => {
    const trimmed = editValue.trim();
    if (trimmed && trimmed !== screen.name) {
      onRename(trimmed);
    }
    setIsEditing(false);
  }, [editValue, screen.name, onRename]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        commitRename();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        setEditValue(screen.name);
        setIsEditing(false);
      }
    },
    [commitRename, screen.name]
  );

  return (
    <div
      className={`
        screen-card group
        ${isActive ? 'screen-card--active' : ''}
        ${isDragSource ? 'opacity-50' : ''}
        ${isDragOver ? 'ring-2 ring-hotspot-light ring-offset-1 ring-offset-chrome-900' : ''}
      `}
      onClick={onClick}
      draggable
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragEnter={onDragEnter}
      onDragLeave={onDragLeave}
      onDragOver={onDragOver}
      onDrop={onDrop}
    >
      {/* Thumbnail */}
      <div className="relative aspect-[16/10] bg-chrome-900 overflow-hidden">
        {screen.thumbnailDataUrl ? (
          <img
            src={screen.thumbnailDataUrl}
            alt={screen.name}
            className="w-full h-full object-cover"
            draggable={false}
          />
        ) : screen.filePath ? (
          <img
            src={`file://${screen.filePath}`}
            alt={screen.name}
            className="w-full h-full object-cover"
            draggable={false}
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center">
            <svg
              className="w-6 h-6 text-chrome-700"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={1.5}
                d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"
              />
            </svg>
          </div>
        )}

        {/* Hotspot count badge */}
        {hotspotCount > 0 && (
          <span className="screen-card__badge">{hotspotCount}</span>
        )}

        {/* Drag handle (visible on hover) */}
        <div className="absolute top-1 left-1 opacity-0 group-hover:opacity-60 transition-opacity pointer-events-none">
          <svg className="w-3.5 h-3.5 text-chrome-300" viewBox="0 0 16 16" fill="currentColor">
            <circle cx="5" cy="3" r="1.5" />
            <circle cx="11" cy="3" r="1.5" />
            <circle cx="5" cy="8" r="1.5" />
            <circle cx="11" cy="8" r="1.5" />
            <circle cx="5" cy="13" r="1.5" />
            <circle cx="11" cy="13" r="1.5" />
          </svg>
        </div>
      </div>

      {/* Screen name (editable on double-click) */}
      <div className="px-2 py-1.5">
        {isEditing ? (
          <input
            ref={inputRef}
            type="text"
            value={editValue}
            onChange={(e) => setEditValue(e.target.value)}
            onBlur={commitRename}
            onKeyDown={handleKeyDown}
            onClick={(e) => e.stopPropagation()}
            className="w-full bg-chrome-700 text-chrome-100 text-xs px-1.5 py-0.5
                       rounded border border-hotspot focus:outline-none focus:ring-1
                       focus:ring-hotspot/50"
            autoFocus
          />
        ) : (
          <p
            className={`text-xs truncate ${isActive ? 'text-chrome-100 font-medium' : 'text-chrome-300'}`}
            onDoubleClick={handleDoubleClick}
            title={`Double-click to rename: ${screen.name}`}
          >
            {screen.name}
          </p>
        )}
      </div>
    </div>
  );
}
