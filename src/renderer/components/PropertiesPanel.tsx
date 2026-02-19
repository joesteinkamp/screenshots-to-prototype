import { useState, useCallback, useRef, useEffect } from 'react';
import {
  usePrototypeStore,
  selectSelectedHotspots,
  selectOrderedScreens,
} from '../stores/prototype-store';
import type { Hotspot, ScreenData } from '../../shared/types';
import ConfirmDialog from './ConfirmDialog';

/**
 * PropertiesPanel — Right sidebar for editing hotspot properties.
 *
 * Slides in from right when a hotspot is selected. Shows:
 * - Editable label
 * - Target screen dropdown with thumbnail previews
 * - Transition type selector
 * - Color-coded confidence badge
 * - Source indicator (AI / Manual)
 * - Delete button with confirmation
 */
export default function PropertiesPanel() {
  const selectedHotspots = usePrototypeStore(selectSelectedHotspots);
  const screens = usePrototypeStore(selectOrderedScreens);
  const updateHotspot = usePrototypeStore((s) => s.updateHotspot);
  const setHotspotTarget = usePrototypeStore((s) => s.setHotspotTarget);
  const removeHotspot = usePrototypeStore((s) => s.removeHotspot);
  const removeHotspots = usePrototypeStore((s) => s.removeHotspots);
  const clearSelection = usePrototypeStore((s) => s.clearSelection);

  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  if (selectedHotspots.length === 0) return null;

  const isMultiSelect = selectedHotspots.length > 1;
  const hotspot = selectedHotspots[0];

  const handleDelete = () => {
    if (isMultiSelect) {
      removeHotspots(selectedHotspots.map((h) => h.id));
    } else {
      removeHotspot(hotspot.id);
    }
    setShowDeleteConfirm(false);
  };

  return (
    <div className="editor-panel">
      {/* Header with close button */}
      <div className="flex items-center justify-between p-3 border-b border-chrome-800">
        <span className="text-xs font-semibold text-chrome-400 uppercase tracking-wider">
          {isMultiSelect ? `${selectedHotspots.length} Selected` : 'Properties'}
        </span>
        <button
          onClick={clearSelection}
          className="btn-icon"
          aria-label="Close properties"
          title="Deselect (Esc)"
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </div>

      <div className="p-3 space-y-4">
        {isMultiSelect ? (
          <MultiSelectProperties
            hotspots={selectedHotspots}
            screens={screens}
            onDelete={() => setShowDeleteConfirm(true)}
          />
        ) : (
          <SingleHotspotProperties
            hotspot={hotspot}
            screens={screens}
            onLabelChange={(label) => updateHotspot(hotspot.id, { label })}
            onTargetChange={(targetScreenId) => setHotspotTarget(hotspot.id, targetScreenId)}
            onDelete={() => setShowDeleteConfirm(true)}
          />
        )}
      </div>

      {showDeleteConfirm && (
        <ConfirmDialog
          title={isMultiSelect ? 'Delete Hotspots' : 'Delete Hotspot'}
          message={
            isMultiSelect
              ? `Delete ${selectedHotspots.length} selected hotspots? This cannot be undone.`
              : `Delete "${hotspot.label}"? This cannot be undone.`
          }
          confirmLabel="Delete"
          variant="danger"
          onConfirm={handleDelete}
          onCancel={() => setShowDeleteConfirm(false)}
        />
      )}
    </div>
  );
}

// =============================================================================
// SingleHotspotProperties
// =============================================================================

function SingleHotspotProperties({
  hotspot,
  screens,
  onLabelChange,
  onTargetChange,
  onDelete,
}: {
  hotspot: Hotspot;
  screens: ScreenData[];
  onLabelChange: (label: string) => void;
  onTargetChange: (targetScreenId: string | null) => void;
  onDelete: () => void;
}) {
  const [labelValue, setLabelValue] = useState(hotspot.label);

  // Sync label when hotspot changes externally
  useEffect(() => {
    setLabelValue(hotspot.label);
  }, [hotspot.id, hotspot.label]);

  const commitLabel = useCallback(() => {
    const trimmed = labelValue.trim();
    if (trimmed && trimmed !== hotspot.label) {
      onLabelChange(trimmed);
    } else {
      setLabelValue(hotspot.label);
    }
  }, [labelValue, hotspot.label, onLabelChange]);

  return (
    <div className="space-y-4">
      {/* Label */}
      <FieldGroup label="Label">
        <input
          value={labelValue}
          onChange={(e) => setLabelValue(e.target.value)}
          onBlur={commitLabel}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commitLabel();
              (e.target as HTMLInputElement).blur();
            }
          }}
          className="settings-input text-sm"
          placeholder="Hotspot label"
        />
      </FieldGroup>

      {/* Target screen with thumbnails */}
      <FieldGroup label="Target Screen">
        <TargetScreenPicker
          screens={screens}
          currentScreenId={hotspot.screenId}
          targetScreenId={hotspot.targetScreenId}
          onChange={onTargetChange}
        />
      </FieldGroup>

      {/* Transition type */}
      <FieldGroup label="Transition">
        <select className="settings-input text-sm" defaultValue="fade">
          <option value="fade">Fade</option>
          <option value="slide-left">Slide Left</option>
          <option value="slide-right">Slide Right</option>
          <option value="instant">Instant</option>
        </select>
      </FieldGroup>

      {/* Source + Confidence row */}
      <div className="flex gap-3">
        <FieldGroup label="Source" className="flex-1">
          <SourceBadge source={hotspot.source} />
        </FieldGroup>
        <FieldGroup label="Confidence" className="flex-1">
          <ConfidenceBadge confidence={hotspot.confidence} />
        </FieldGroup>
      </div>

      {/* Bounding box (read-only) */}
      <FieldGroup label="Position">
        <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-2xs text-chrome-400 font-mono bg-chrome-800 rounded px-2.5 py-2">
          <span>x1: {hotspot.bbox[0].toFixed(3)}</span>
          <span>y1: {hotspot.bbox[1].toFixed(3)}</span>
          <span>x2: {hotspot.bbox[2].toFixed(3)}</span>
          <span>y2: {hotspot.bbox[3].toFixed(3)}</span>
        </div>
      </FieldGroup>

      {/* Delete */}
      <div className="pt-2 border-t border-chrome-800">
        <button onClick={onDelete} className="btn-danger w-full text-xs">
          <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
          </svg>
          Delete Hotspot
        </button>
      </div>
    </div>
  );
}

// =============================================================================
// MultiSelectProperties
// =============================================================================

function MultiSelectProperties({
  hotspots,
  screens,
  onDelete,
}: {
  hotspots: Hotspot[];
  screens: ScreenData[];
  onDelete: () => void;
}) {
  const setHotspotTarget = usePrototypeStore((s) => s.setHotspotTarget);

  const aiCount = hotspots.filter((h) => h.source === 'ai').length;
  const manualCount = hotspots.length - aiCount;
  const linkedCount = hotspots.filter((h) => h.targetScreenId !== null).length;

  return (
    <div className="space-y-4">
      {/* Summary */}
      <div className="bg-chrome-800 rounded-lg p-3 space-y-1.5">
        <p className="text-xs text-chrome-200 font-medium">
          {hotspots.length} hotspots selected
        </p>
        <div className="flex gap-3 text-2xs text-chrome-400">
          {aiCount > 0 && <span>{aiCount} AI-detected</span>}
          {manualCount > 0 && <span>{manualCount} manual</span>}
          <span>{linkedCount} linked</span>
        </div>
      </div>

      {/* Bulk target assignment */}
      <FieldGroup label="Set Target (all)">
        <select
          value=""
          onChange={(e) => {
            const target = e.target.value || null;
            for (const h of hotspots) {
              setHotspotTarget(h.id, target);
            }
          }}
          className="settings-input text-sm"
        >
          <option value="">Choose target...</option>
          <option value="">None (unlink all)</option>
          {screens.map((s) => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
        </select>
      </FieldGroup>

      {/* Delete all */}
      <div className="pt-2 border-t border-chrome-800">
        <button onClick={onDelete} className="btn-danger w-full text-xs">
          <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
          </svg>
          Delete {hotspots.length} Hotspots
        </button>
      </div>
    </div>
  );
}

// =============================================================================
// Sub-components
// =============================================================================

/** Consistent field group wrapper */
function FieldGroup({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={className}>
      <label className="block text-2xs text-chrome-500 mb-1.5 font-medium">{label}</label>
      {children}
    </div>
  );
}

/** Custom target screen picker with thumbnail previews */
function TargetScreenPicker({
  screens,
  currentScreenId,
  targetScreenId,
  onChange,
}: {
  screens: ScreenData[];
  currentScreenId: string;
  targetScreenId: string | null;
  onChange: (id: string | null) => void;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  // Close on click outside
  useEffect(() => {
    if (!isOpen) return;
    const handleClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [isOpen]);

  const targetScreen = targetScreenId
    ? screens.find((s) => s.id === targetScreenId) ?? null
    : null;

  const availableScreens = screens.filter((s) => s.id !== currentScreenId);

  return (
    <div ref={containerRef} className="relative">
      {/* Trigger button */}
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="settings-input text-sm text-left flex items-center gap-2 w-full"
      >
        {targetScreen ? (
          <>
            {/* Mini thumbnail */}
            <span className="w-6 h-4 rounded-sm overflow-hidden bg-chrome-700 flex-shrink-0">
              {targetScreen.thumbnailDataUrl && (
                <img
                  src={targetScreen.thumbnailDataUrl}
                  alt=""
                  className="w-full h-full object-cover"
                />
              )}
            </span>
            <span className="truncate flex-1 text-chrome-200">{targetScreen.name}</span>
          </>
        ) : (
          <span className="text-chrome-500 flex-1">None (dead end)</span>
        )}
        <svg className="w-3.5 h-3.5 text-chrome-500 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {/* Dropdown */}
      {isOpen && (
        <div className="absolute left-0 right-0 top-full mt-1 z-20 bg-chrome-800 border border-chrome-700 rounded-lg shadow-panel overflow-hidden animate-fade-in">
          <div className="max-h-64 overflow-y-auto">
            {/* None option */}
            <button
              onClick={() => { onChange(null); setIsOpen(false); }}
              className={`
                w-full text-left px-3 py-2 text-sm flex items-center gap-2
                hover:bg-chrome-700 transition-colors
                ${!targetScreenId ? 'bg-chrome-700/50 text-chrome-100' : 'text-chrome-400'}
              `}
            >
              <span className="w-6 h-4 rounded-sm bg-chrome-700 flex-shrink-0 flex items-center justify-center">
                <svg className="w-3 h-3 text-chrome-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M18.364 18.364A9 9 0 005.636 5.636m12.728 12.728A9 9 0 015.636 5.636m12.728 12.728L5.636 5.636" />
                </svg>
              </span>
              None (dead end)
            </button>

            {/* Screen options */}
            {availableScreens.map((s) => (
              <button
                key={s.id}
                onClick={() => { onChange(s.id); setIsOpen(false); }}
                className={`
                  w-full text-left px-3 py-2 text-sm flex items-center gap-2
                  hover:bg-chrome-700 transition-colors
                  ${s.id === targetScreenId ? 'bg-chrome-700/50 text-chrome-100' : 'text-chrome-300'}
                `}
              >
                <span className="w-6 h-4 rounded-sm overflow-hidden bg-chrome-700 flex-shrink-0">
                  {s.thumbnailDataUrl && (
                    <img src={s.thumbnailDataUrl} alt="" className="w-full h-full object-cover" />
                  )}
                </span>
                <span className="truncate">{s.name}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** Color-coded confidence badge */
function ConfidenceBadge({ confidence }: { confidence: number }) {
  const percent = Math.round(confidence * 100);
  const colorClasses =
    confidence > 0.7
      ? 'bg-success/15 text-success-light'
      : confidence > 0.4
        ? 'bg-warning/15 text-warning-light'
        : 'bg-danger/15 text-danger-light';

  return (
    <span className={`inline-flex items-center gap-1 px-2 py-1 text-2xs font-medium rounded-full ${colorClasses}`}>
      <span
        className={`w-1.5 h-1.5 rounded-full ${
          confidence > 0.7 ? 'bg-success' : confidence > 0.4 ? 'bg-warning' : 'bg-danger'
        }`}
      />
      {percent}%
    </span>
  );
}

/** Source indicator badge */
function SourceBadge({ source }: { source: 'ai' | 'manual' }) {
  return (
    <span
      className={`
        inline-flex items-center gap-1 px-2 py-1 text-2xs font-medium rounded-full
        ${source === 'ai'
          ? 'bg-purple-500/15 text-purple-400'
          : 'bg-hotspot/15 text-hotspot-light'
        }
      `}
    >
      {source === 'ai' ? (
        <>
          <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
          </svg>
          AI Detected
        </>
      ) : (
        <>
          <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
          </svg>
          Manual
        </>
      ) }
    </span>
  );
}
