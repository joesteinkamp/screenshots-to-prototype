import type { Hotspot } from '../../shared/types';
import type { ResizeHandle } from '../stores/prototype-store';

interface HotspotOverlayProps {
  hotspot: Hotspot;
  isSelected: boolean;
  isPreview: boolean;
  imageWidth: number;
  imageHeight: number;
  onMouseDown?: (e: React.MouseEvent, hotspotId: string) => void;
  onHandleMouseDown?: (e: React.MouseEvent, hotspotId: string, handle: ResizeHandle) => void;
  onClick?: (hotspotId: string) => void;
  onContextMenu?: (e: React.MouseEvent, hotspotId: string) => void;
}

const HANDLES: { handle: ResizeHandle; getPos: (x1: number, y1: number, x2: number, y2: number) => [number, number] }[] = [
  { handle: 'nw', getPos: (x1, y1) => [x1, y1] },
  { handle: 'n', getPos: (x1, y1, x2) => [(x1 + x2) / 2, y1] },
  { handle: 'ne', getPos: (_x1, y1, x2) => [x2, y1] },
  { handle: 'e', getPos: (_x1, y1, x2, y2) => [x2, (y1 + y2) / 2] },
  { handle: 'se', getPos: (_x1, _y1, x2, y2) => [x2, y2] },
  { handle: 's', getPos: (x1, _y1, x2, y2) => [(x1 + x2) / 2, y2] },
  { handle: 'sw', getPos: (x1, _y1, _x2, y2) => [x1, y2] },
  { handle: 'w', getPos: (x1, y1, _x2, y2) => [x1, (y1 + y2) / 2] },
];

const CURSOR_MAP: Record<ResizeHandle, string> = {
  nw: 'nw-resize',
  n: 'n-resize',
  ne: 'ne-resize',
  e: 'e-resize',
  se: 'se-resize',
  s: 's-resize',
  sw: 'sw-resize',
  w: 'w-resize',
};

export default function HotspotOverlay({
  hotspot,
  isSelected,
  isPreview,
  imageWidth,
  imageHeight,
  onMouseDown,
  onHandleMouseDown,
  onClick,
  onContextMenu,
}: HotspotOverlayProps) {
  const [x1, y1, x2, y2] = hotspot.bbox;

  // Convert normalized coords to pixel coords
  const px = x1 * imageWidth;
  const py = y1 * imageHeight;
  const pw = (x2 - x1) * imageWidth;
  const ph = (y2 - y1) * imageHeight;

  // Handle radius in pixels (fixed screen size regardless of zoom)
  const handleRadius = 5;

  if (isPreview) {
    return (
      <rect
        x={px}
        y={py}
        width={pw}
        height={ph}
        className="hotspot-preview"
        onClick={(e) => {
          e.stopPropagation();
          onClick?.(hotspot.id);
        }}
      />
    );
  }

  // Determine CSS class based on state
  const isLinked = hotspot.targetScreenId !== null;
  let rectClass = 'hotspot';
  if (isSelected) {
    rectClass = 'hotspot hotspot--selected';
  } else if (!isLinked) {
    rectClass = 'hotspot hotspot--unlinked';
  } else {
    rectClass = 'hotspot hotspot--linked';
  }

  return (
    <g>
      {/* Main hotspot rect */}
      <rect
        x={px}
        y={py}
        width={pw}
        height={ph}
        className={rectClass}
        onMouseDown={(e) => onMouseDown?.(e, hotspot.id)}
        onContextMenu={(e) => onContextMenu?.(e, hotspot.id)}
        style={{ cursor: 'move' }}
      />

      {/* Label text below the rect */}
      <text
        x={px + 4}
        y={py + ph + 14}
        className="hotspot-label"
        style={{ fontSize: '11px' }}
      >
        {hotspot.label}
      </text>

      {/* Warning dot for unlinked hotspots */}
      {!isLinked && !isSelected && (
        <circle
          cx={px + pw - 6}
          cy={py + 6}
          className="hotspot-warning-dot"
        />
      )}

      {/* Resize handles — only when selected */}
      {isSelected &&
        HANDLES.map(({ handle, getPos }) => {
          const [hx, hy] = getPos(x1, y1, x2, y2);
          return (
            <circle
              key={handle}
              cx={hx * imageWidth}
              cy={hy * imageHeight}
              r={handleRadius}
              className="hotspot-handle"
              style={{ cursor: CURSOR_MAP[handle] }}
              onMouseDown={(e) => onHandleMouseDown?.(e, hotspot.id, handle)}
            />
          );
        })}
    </g>
  );
}
