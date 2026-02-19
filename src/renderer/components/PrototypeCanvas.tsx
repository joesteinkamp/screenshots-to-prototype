import { useRef, useState, useCallback, useEffect } from 'react';
import { TransformWrapper, TransformComponent } from 'react-zoom-pan-pinch';
import { v4 as uuidv4 } from 'uuid';
import { usePrototypeStore, selectHotspotsForScreen, selectActiveScreen } from '../stores/prototype-store';
import HotspotOverlay from './HotspotOverlay';
import ContextMenu from './ContextMenu';
import type { ContextMenuItem } from './ContextMenu';
import { useHotspotInteraction } from '../hooks/useHotspotInteraction';
import type { HotspotInteractionState } from '../stores/prototype-store';

export default function PrototypeCanvas() {
  const activeScreen = usePrototypeStore(selectActiveScreen);
  const hotspots = usePrototypeStore(
    selectHotspotsForScreen(activeScreen?.id ?? '')
  );
  const selectedHotspotIds = usePrototypeStore((s) => s.selectedHotspotIds);
  const interactionState = usePrototypeStore((s) => s.interactionState);
  const mode = usePrototypeStore((s) => s.mode);

  const imgRef = useRef<HTMLImageElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [imageDims, setImageDims] = useState<{ width: number; height: number }>({ width: 0, height: 0 });

  // Context menu state
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    hotspotId: string;
  } | null>(null);

  // Coordinate conversion ref for the interaction hook
  // Use null union type so .current is mutable
  const coordsRef = useRef<{
    clientToNormalized: (clientX: number, clientY: number) => { x: number; y: number } | null;
  } | null>(null);

  // Update coordsRef whenever image dims change
  coordsRef.current = {
    clientToNormalized: (clientX: number, clientY: number) => {
      const img = imgRef.current;
      if (!img) return null;
      const rect = img.getBoundingClientRect();
      const x = (clientX - rect.left) / rect.width;
      const y = (clientY - rect.top) / rect.height;
      return { x: Math.max(0, Math.min(1, x)), y: Math.max(0, Math.min(1, y)) };
    },
  };

  const {
    onHotspotMouseDown,
    onHandleMouseDown,
    onCanvasMouseDown,
    onMouseMove,
    onMouseUp,
  } = useHotspotInteraction(coordsRef);

  // Global mousemove/mouseup during interactions
  useEffect(() => {
    if (interactionState.type === 'idle') return;

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [interactionState.type, onMouseMove, onMouseUp]);

  // Track image natural dimensions
  const handleImageLoad = useCallback(() => {
    const img = imgRef.current;
    if (img) {
      setImageDims({ width: img.naturalWidth, height: img.naturalHeight });
    }
  }, []);

  // Handle preview hotspot click — navigate to target screen
  const handlePreviewClick = useCallback(
    (hotspotId: string) => {
      const state = usePrototypeStore.getState();
      const hotspot = state.hotspots[hotspotId];
      if (hotspot?.targetScreenId) {
        state.setActiveScreen(hotspot.targetScreenId);
      }
    },
    []
  );

  // Right-click context menu
  const handleContextMenu = useCallback(
    (e: React.MouseEvent, hotspotId: string) => {
      e.preventDefault();
      e.stopPropagation();
      const state = usePrototypeStore.getState();
      if (!state.selectedHotspotIds.includes(hotspotId)) {
        state.selectHotspot(hotspotId);
      }
      setContextMenu({ x: e.clientX, y: e.clientY, hotspotId });
    },
    []
  );

  // Build context menu items
  const contextMenuItems: ContextMenuItem[] = contextMenu
    ? (() => {
        const state = usePrototypeStore.getState();
        const hotspot = state.hotspots[contextMenu.hotspotId];
        if (!hotspot) return [];
        return [
          {
            label: 'Set Target...',
            onClick: () => {
              state.selectHotspot(contextMenu.hotspotId);
            },
          },
          {
            label: 'Duplicate',
            onClick: () => {
              const newId = uuidv4();
              const [x1, y1, x2, y2] = hotspot.bbox;
              const offsetX = 0.02;
              const offsetY = 0.02;
              state.addHotspot({
                ...hotspot,
                id: newId,
                bbox: [
                  Math.min(1, x1 + offsetX),
                  Math.min(1, y1 + offsetY),
                  Math.min(1, x2 + offsetX),
                  Math.min(1, y2 + offsetY),
                ],
                label: `${hotspot.label} (copy)`,
                source: 'manual',
              });
              state.selectHotspot(newId);
            },
          },
          {
            label: 'Select All on Screen',
            onClick: () => {
              const screenHotspots = Object.values(state.hotspots).filter(
                (h) => h.screenId === hotspot.screenId
              );
              // Select the first, then toggle the rest
              if (screenHotspots.length > 0) {
                state.selectHotspot(screenHotspots[0].id);
                for (let i = 1; i < screenHotspots.length; i++) {
                  state.toggleHotspotSelection(screenHotspots[i].id);
                }
              }
            },
          },
          { label: '', onClick: () => {}, divider: true },
          {
            label: 'Delete',
            danger: true,
            onClick: () => {
              const ids =
                state.selectedHotspotIds.length > 0
                  ? state.selectedHotspotIds
                  : [contextMenu.hotspotId];
              state.removeHotspots(ids);
            },
          },
        ];
      })()
    : [];

  if (!activeScreen) {
    return (
      <div className="editor-canvas flex items-center justify-center">
        <div className="text-center text-chrome-500">
          <p className="text-sm">Select a screen from the sidebar</p>
        </div>
      </div>
    );
  }

  const cursor = getCursorForState(interactionState);
  const isDrawing = interactionState.type === 'drawing';

  return (
    <div ref={containerRef} className="editor-canvas" style={{ cursor }}>
      <TransformWrapper
        initialScale={1}
        minScale={0.1}
        maxScale={5}
        centerOnInit
        limitToBounds={false}
        panning={{ disabled: interactionState.type !== 'idle' || mode === 'edit' }}
        wheel={{ step: 0.1 }}
      >
        {({ zoomIn, zoomOut, resetTransform }) => (
          <>
            <TransformComponent
              wrapperStyle={{ width: '100%', height: '100%' }}
              contentStyle={{ width: 'fit-content', height: 'fit-content' }}
            >
              <div
                className="relative inline-block"
                onMouseDown={(e) => {
                  // Only if clicking on the SVG / empty area (not on a hotspot)
                  if (e.target === e.currentTarget || (e.target as HTMLElement).tagName === 'svg') {
                    onCanvasMouseDown(e);
                  }
                }}
              >
                <img
                  ref={imgRef}
                  src={`file://${activeScreen.filePath}`}
                  alt={activeScreen.name}
                  onLoad={handleImageLoad}
                  className="block max-w-none"
                  draggable={false}
                  style={{ imageRendering: 'auto' }}
                />

                {/* SVG overlay for hotspots */}
                {imageDims.width > 0 && (
                  <svg
                    className="absolute inset-0 pointer-events-none"
                    width={imageDims.width}
                    height={imageDims.height}
                    viewBox={`0 0 ${imageDims.width} ${imageDims.height}`}
                    style={{ pointerEvents: 'none' }}
                    onMouseDown={(e) => {
                      if (e.target === e.currentTarget) {
                        onCanvasMouseDown(e);
                      }
                    }}
                  >
                    <g style={{ pointerEvents: 'all' }}>
                      {hotspots.map((h) => (
                        <HotspotOverlay
                          key={h.id}
                          hotspot={h}
                          isSelected={selectedHotspotIds.includes(h.id)}
                          isPreview={mode === 'preview'}
                          imageWidth={imageDims.width}
                          imageHeight={imageDims.height}
                          onMouseDown={onHotspotMouseDown}
                          onHandleMouseDown={onHandleMouseDown}
                          onClick={mode === 'preview' ? handlePreviewClick : undefined}
                          onContextMenu={mode === 'edit' ? handleContextMenu : undefined}
                        />
                      ))}

                      {/* Drawing preview rect */}
                      {isDrawing && interactionState.type === 'drawing' && (
                        <rect
                          x={Math.min(interactionState.startPos.x, interactionState.currentPos.x) * imageDims.width}
                          y={Math.min(interactionState.startPos.y, interactionState.currentPos.y) * imageDims.height}
                          width={Math.abs(interactionState.currentPos.x - interactionState.startPos.x) * imageDims.width}
                          height={Math.abs(interactionState.currentPos.y - interactionState.startPos.y) * imageDims.height}
                          className="hotspot-drawing"
                        />
                      )}
                    </g>
                  </svg>
                )}
              </div>
            </TransformComponent>

            {/* Zoom controls */}
            <div className="absolute bottom-4 right-4 flex gap-1 bg-chrome-900/90 rounded-lg p-1 shadow-panel">
              <button
                onClick={() => resetTransform()}
                className="btn-icon text-xs"
                title="Fit to view"
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 8V4m0 0h4M4 4l5 5m11-1V4m0 0h-4m4 0l-5 5M4 16v4m0 0h4m-4 0l5-5m11 5l-5-5m5 5v-4m0 4h-4" />
                </svg>
              </button>
              <button
                onClick={() => zoomOut()}
                className="btn-icon text-xs"
                title="Zoom out"
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20 12H4" />
                </svg>
              </button>
              <button
                onClick={() => zoomIn()}
                className="btn-icon text-xs"
                title="Zoom in"
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                </svg>
              </button>
            </div>
          </>
        )}
      </TransformWrapper>

      {/* Context menu */}
      {contextMenu && mode === 'edit' && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          items={contextMenuItems}
          onClose={() => setContextMenu(null)}
        />
      )}
    </div>
  );
}

function getCursorForState(state: HotspotInteractionState): string {
  switch (state.type) {
    case 'drawing':
      return 'crosshair';
    case 'dragging':
      return 'move';
    case 'resizing':
      return `${state.handle}-resize`;
    default:
      return 'default';
  }
}
