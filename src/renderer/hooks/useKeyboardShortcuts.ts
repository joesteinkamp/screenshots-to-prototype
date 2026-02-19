import { useEffect } from 'react';
import { usePrototypeStore } from '../stores/prototype-store';

/**
 * Global keyboard shortcuts.
 * - Cmd/Ctrl+Z: Undo
 * - Cmd/Ctrl+Shift+Z: Redo
 * - Delete/Backspace: Delete selected hotspots
 * - Escape: Clear selection / exit preview mode
 * - Space: Toggle preview mode (when in editor)
 * - Arrow keys: Nudge selected hotspot
 */
export function useKeyboardShortcuts() {
  const store = usePrototypeStore;

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const state = store.getState();
      const isMod = e.metaKey || e.ctrlKey;

      // Don't intercept when typing in inputs
      const tag = (e.target as HTMLElement).tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      // Undo: Cmd/Ctrl+Z
      if (isMod && !e.shiftKey && e.key === 'z') {
        e.preventDefault();
        store.temporal.getState().undo();
        return;
      }

      // Redo: Cmd/Ctrl+Shift+Z
      if (isMod && e.shiftKey && e.key === 'z') {
        e.preventDefault();
        store.temporal.getState().redo();
        return;
      }

      // Only handle the rest when in editor screen
      if (state.currentAppScreen !== 'editor') return;

      // Delete selected hotspots
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (state.selectedHotspotIds.length > 0) {
          e.preventDefault();
          state.removeHotspots(state.selectedHotspotIds);
        }
        return;
      }

      // Escape: clear selection or exit preview
      if (e.key === 'Escape') {
        if (state.mode === 'preview') {
          state.setMode('edit');
        } else {
          state.clearSelection();
        }
        return;
      }

      // Space: toggle preview mode
      if (e.key === ' ' && !isMod) {
        e.preventDefault();
        state.setMode(state.mode === 'preview' ? 'edit' : 'preview');
        return;
      }

      // Arrow keys: nudge selected hotspots
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
        if (state.selectedHotspotIds.length > 0 && state.mode === 'edit') {
          e.preventDefault();
          const step = e.shiftKey ? 0.01 : 0.002; // Shift = larger nudge
          const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
          const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;

          for (const id of state.selectedHotspotIds) {
            const h = state.hotspots[id];
            if (!h) continue;
            const [x1, y1, x2, y2] = h.bbox;
            const w = x2 - x1;
            const hh = y2 - y1;
            const newX1 = Math.max(0, Math.min(1 - w, x1 + dx));
            const newY1 = Math.max(0, Math.min(1 - hh, y1 + dy));
            state.updateHotspot(id, {
              bbox: [newX1, newY1, newX1 + w, newY1 + hh],
            });
          }
        }
        return;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);
}
