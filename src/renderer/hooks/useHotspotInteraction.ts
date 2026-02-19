import { useCallback, useRef } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { usePrototypeStore, type HotspotInteractionState, type ResizeHandle } from '../stores/prototype-store';
import type { BBox, Hotspot } from '../../shared/types';

/** Minimum drag distance before transitioning from selecting → dragging */
const DRAG_THRESHOLD = 4;

/** Minimum hotspot size (in normalized 0-1 coords) */
const MIN_HOTSPOT_SIZE = 0.02;

interface CanvasCoords {
  /** Convert client mouse position to normalized 0-1 coordinates relative to the image */
  clientToNormalized: (clientX: number, clientY: number) => { x: number; y: number } | null;
}

/**
 * Hook that implements the hotspot interaction state machine:
 *   idle → selecting (mousedown on hotspot)
 *        → drawing   (mousedown on empty canvas)
 *   selecting → idle     (mouseup without movement = select)
 *             → dragging (mousemove beyond threshold)
 *   dragging → idle (mouseup = commit position)
 *   resizing → idle (mouseup = commit size)
 *   drawing  → idle (mouseup = create hotspot)
 */
export function useHotspotInteraction(coordsRef: React.RefObject<CanvasCoords | null>) {
  const store = usePrototypeStore;
  const mouseStartClientRef = useRef<{ x: number; y: number } | null>(null);

  // --- Mouse down on a hotspot ---
  const onHotspotMouseDown = useCallback(
    (e: React.MouseEvent, hotspotId: string) => {
      e.stopPropagation();
      e.preventDefault();

      const state = store.getState();
      if (state.mode !== 'edit') return;

      const coords = coordsRef.current?.clientToNormalized(e.clientX, e.clientY);
      if (!coords) return;

      mouseStartClientRef.current = { x: e.clientX, y: e.clientY };

      // Shift+click = toggle selection
      if (e.shiftKey) {
        state.toggleHotspotSelection(hotspotId);
        return;
      }

      // Start selecting (might transition to dragging)
      state.selectHotspot(hotspotId);
      state.setInteractionState({
        type: 'selecting',
        hotspotId,
        startPos: coords,
      });
    },
    [coordsRef]
  );

  // --- Mouse down on a resize handle ---
  const onHandleMouseDown = useCallback(
    (e: React.MouseEvent, hotspotId: string, handle: ResizeHandle) => {
      e.stopPropagation();
      e.preventDefault();

      const state = store.getState();
      if (state.mode !== 'edit') return;

      const hotspot = state.hotspots[hotspotId];
      if (!hotspot) return;

      state.setInteractionState({
        type: 'resizing',
        hotspotId,
        handle,
        startBbox: hotspot.bbox,
      });
    },
    []
  );

  // --- Mouse down on empty canvas area ---
  const onCanvasMouseDown = useCallback(
    (e: React.MouseEvent) => {
      const state = store.getState();
      if (state.mode !== 'edit') return;

      const coords = coordsRef.current?.clientToNormalized(e.clientX, e.clientY);
      if (!coords) return;

      // Clear selection and start drawing
      state.clearSelection();
      state.setInteractionState({
        type: 'drawing',
        startPos: coords,
        currentPos: coords,
      });
    },
    [coordsRef]
  );

  // --- Mouse move (global handler during interaction) ---
  const onMouseMove = useCallback(
    (e: MouseEvent) => {
      const state = store.getState();
      const interaction = state.interactionState;

      if (interaction.type === 'idle') return;

      const coords = coordsRef.current?.clientToNormalized(e.clientX, e.clientY);
      if (!coords) return;

      if (interaction.type === 'selecting') {
        // Check if we should transition to dragging
        const start = mouseStartClientRef.current;
        if (start) {
          const dx = e.clientX - start.x;
          const dy = e.clientY - start.y;
          if (Math.sqrt(dx * dx + dy * dy) > DRAG_THRESHOLD) {
            const hotspot = state.hotspots[interaction.hotspotId];
            if (hotspot) {
              state.setInteractionState({
                type: 'dragging',
                hotspotId: interaction.hotspotId,
                startBbox: hotspot.bbox,
                offset: {
                  x: coords.x - interaction.startPos.x,
                  y: coords.y - interaction.startPos.y,
                },
              });
            }
          }
        }
        return;
      }

      if (interaction.type === 'dragging') {
        const hotspot = state.hotspots[interaction.hotspotId];
        if (!hotspot) return;

        const dx = coords.x - interaction.startBbox[0] - (interaction.offset.x || 0);
        const dy = coords.y - interaction.startBbox[1] - (interaction.offset.y || 0);
        const w = interaction.startBbox[2] - interaction.startBbox[0];
        const h = interaction.startBbox[3] - interaction.startBbox[1];

        // Clamp to 0-1 bounds
        const x1 = Math.max(0, Math.min(1 - w, interaction.startBbox[0] + dx));
        const y1 = Math.max(0, Math.min(1 - h, interaction.startBbox[1] + dy));

        state.updateHotspot(interaction.hotspotId, {
          bbox: [x1, y1, x1 + w, y1 + h],
        });

        // Update offset for continuous tracking
        state.setInteractionState({
          ...interaction,
          offset: {
            x: coords.x - interaction.startBbox[0] - dx,
            y: coords.y - interaction.startBbox[1] - dy,
          },
        });
        return;
      }

      if (interaction.type === 'resizing') {
        const { handle, startBbox } = interaction;
        const newBbox = computeResizedBbox(startBbox, handle, coords);
        state.updateHotspot(interaction.hotspotId, { bbox: newBbox });
        return;
      }

      if (interaction.type === 'drawing') {
        state.setInteractionState({
          ...interaction,
          currentPos: {
            x: Math.max(0, Math.min(1, coords.x)),
            y: Math.max(0, Math.min(1, coords.y)),
          },
        });
        return;
      }
    },
    [coordsRef]
  );

  // --- Mouse up (global handler) ---
  const onMouseUp = useCallback(() => {
    const state = store.getState();
    const interaction = state.interactionState;

    if (interaction.type === 'idle') return;

    if (interaction.type === 'selecting') {
      // Click without drag = just select (already done on mousedown)
      state.setInteractionState({ type: 'idle' });
      return;
    }

    if (interaction.type === 'dragging') {
      // Position was already committed continuously
      state.setInteractionState({ type: 'idle' });
      return;
    }

    if (interaction.type === 'resizing') {
      state.setInteractionState({ type: 'idle' });
      return;
    }

    if (interaction.type === 'drawing') {
      const { startPos, currentPos } = interaction;
      const x1 = Math.min(startPos.x, currentPos.x);
      const y1 = Math.min(startPos.y, currentPos.y);
      const x2 = Math.max(startPos.x, currentPos.x);
      const y2 = Math.max(startPos.y, currentPos.y);

      // Only create if large enough
      if (x2 - x1 >= MIN_HOTSPOT_SIZE && y2 - y1 >= MIN_HOTSPOT_SIZE) {
        const activeScreenId = state.activeScreenId;
        if (activeScreenId) {
          const newHotspot: Hotspot = {
            id: uuidv4(),
            screenId: activeScreenId,
            label: 'New Hotspot',
            bbox: [x1, y1, x2, y2],
            targetScreenId: null,
            confidence: 1.0,
            source: 'manual',
          };
          state.addHotspot(newHotspot);
          state.selectHotspot(newHotspot.id);
        }
      }

      state.setInteractionState({ type: 'idle' });
      return;
    }
  }, []);

  return {
    onHotspotMouseDown,
    onHandleMouseDown,
    onCanvasMouseDown,
    onMouseMove,
    onMouseUp,
  };
}

/**
 * Compute new bbox after resizing from a specific handle.
 */
function computeResizedBbox(
  start: BBox,
  handle: ResizeHandle,
  mouse: { x: number; y: number }
): BBox {
  let [x1, y1, x2, y2] = start;

  switch (handle) {
    case 'nw':
      x1 = Math.min(mouse.x, x2 - MIN_HOTSPOT_SIZE);
      y1 = Math.min(mouse.y, y2 - MIN_HOTSPOT_SIZE);
      break;
    case 'n':
      y1 = Math.min(mouse.y, y2 - MIN_HOTSPOT_SIZE);
      break;
    case 'ne':
      x2 = Math.max(mouse.x, x1 + MIN_HOTSPOT_SIZE);
      y1 = Math.min(mouse.y, y2 - MIN_HOTSPOT_SIZE);
      break;
    case 'e':
      x2 = Math.max(mouse.x, x1 + MIN_HOTSPOT_SIZE);
      break;
    case 'se':
      x2 = Math.max(mouse.x, x1 + MIN_HOTSPOT_SIZE);
      y2 = Math.max(mouse.y, y1 + MIN_HOTSPOT_SIZE);
      break;
    case 's':
      y2 = Math.max(mouse.y, y1 + MIN_HOTSPOT_SIZE);
      break;
    case 'sw':
      x1 = Math.min(mouse.x, x2 - MIN_HOTSPOT_SIZE);
      y2 = Math.max(mouse.y, y1 + MIN_HOTSPOT_SIZE);
      break;
    case 'w':
      x1 = Math.min(mouse.x, x2 - MIN_HOTSPOT_SIZE);
      break;
  }

  // Clamp to [0, 1]
  return [
    Math.max(0, x1),
    Math.max(0, y1),
    Math.min(1, x2),
    Math.min(1, y2),
  ];
}
