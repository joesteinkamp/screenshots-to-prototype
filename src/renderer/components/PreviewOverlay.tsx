import { useState, useEffect, useCallback, useRef } from 'react';
import type { ScreenData, Hotspot } from '../../shared/types';

interface PreviewOverlayProps {
  screens: Record<string, ScreenData>;
  screenOrder: string[];
  hotspots: Record<string, Hotspot>;
  startScreenId: string;
  onClose: () => void;
}

/**
 * PreviewOverlay — Full-screen clickable prototype preview.
 *
 * Overlays the entire editor with a dark presentation-mode backdrop.
 * Hotspots are invisible by default and reveal with a blue highlight
 * on hover (using the hotspot-preview CSS class). Clicking a linked
 * hotspot navigates to its target screen with a slide transition.
 */
export default function PreviewOverlay({
  screens,
  screenOrder,
  hotspots,
  startScreenId,
  onClose,
}: PreviewOverlayProps) {
  const [currentScreenId, setCurrentScreenId] = useState(startScreenId);
  const [history, setHistory] = useState<string[]>([]);
  const [visitedScreens] = useState(() => new Set<string>());
  const [showHints, setShowHints] = useState(false);
  const [deadEndVisible, setDeadEndVisible] = useState(false);
  const [slideDirection, setSlideDirection] = useState<'none' | 'left' | 'right'>('none');
  const deadEndTimer = useRef<ReturnType<typeof setTimeout>>();
  const hintTimer = useRef<ReturnType<typeof setTimeout>>();

  const currentScreen = screens[currentScreenId] ?? null;
  const screenHotspots = Object.values(hotspots).filter(
    (h) => h.screenId === currentScreenId
  );
  const screenIndex = screenOrder.indexOf(currentScreenId);
  const totalScreens = screenOrder.length;

  // Flash hotspot hints on first visit to each screen
  const triggerHints = useCallback((screenId: string) => {
    if (visitedScreens.has(screenId)) return;
    visitedScreens.add(screenId);
    setShowHints(true);
    if (hintTimer.current) clearTimeout(hintTimer.current);
    hintTimer.current = setTimeout(() => setShowHints(false), 1200);
  }, [visitedScreens]);

  // Show dead-end message if no outbound hotspots
  const checkDeadEnd = useCallback((screenId: string) => {
    const screenHs = Object.values(hotspots).filter(
      (h) => h.screenId === screenId && h.targetScreenId !== null
    );
    if (screenHs.length === 0) {
      setDeadEndVisible(true);
      if (deadEndTimer.current) clearTimeout(deadEndTimer.current);
      deadEndTimer.current = setTimeout(() => setDeadEndVisible(false), 3000);
    }
  }, [hotspots]);

  // Navigate to a screen
  const navigateTo = useCallback((targetScreenId: string) => {
    setSlideDirection('left');
    setCurrentScreenId((prev) => {
      setHistory((h) => [...h, prev]);
      return targetScreenId;
    });
  }, []);

  // Go back in history
  const goBack = useCallback(() => {
    setHistory((prev) => {
      if (prev.length === 0) return prev;
      const newHistory = [...prev];
      const previousScreen = newHistory.pop()!;
      setSlideDirection('right');
      setCurrentScreenId(previousScreen);
      return newHistory;
    });
  }, []);

  // Trigger hints and dead-end check when screen changes
  useEffect(() => {
    triggerHints(currentScreenId);
    checkDeadEnd(currentScreenId);
    // Reset slide direction after transition
    const timer = setTimeout(() => setSlideDirection('none'), 300);
    return () => clearTimeout(timer);
  }, [currentScreenId, triggerHints, checkDeadEnd]);

  // Initial hints on mount
  useEffect(() => {
    triggerHints(startScreenId);
    checkDeadEnd(startScreenId);
  }, [startScreenId, triggerHints, checkDeadEnd]);

  // Cleanup timers
  useEffect(() => {
    return () => {
      if (deadEndTimer.current) clearTimeout(deadEndTimer.current);
      if (hintTimer.current) clearTimeout(hintTimer.current);
    };
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'Backspace' || (e.key === 'ArrowLeft' && e.altKey)) {
        e.preventDefault();
        goBack();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, goBack]);

  if (!currentScreen) return null;

  const slideClass =
    slideDirection === 'left'
      ? 'animate-slide-from-right'
      : slideDirection === 'right'
        ? 'animate-slide-from-left'
        : '';

  return (
    <div className="preview-overlay">
      {/* Dark backdrop with vignette */}
      <div className="preview-backdrop" />

      {/* Screen indicator pill — top center */}
      <div className="preview-indicator">
        <span className="preview-indicator__name">
          {currentScreen.name}
        </span>
        <span className="preview-indicator__index">
          {screenIndex + 1} of {totalScreens}
        </span>
      </div>

      {/* Back button — top left */}
      <button
        className="preview-back-btn"
        onClick={goBack}
        disabled={history.length === 0}
        aria-label="Go back"
      >
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
        </svg>
        Back
      </button>

      {/* Close button — top right */}
      <button
        className="preview-close-btn"
        onClick={onClose}
        aria-label="Close preview (Esc)"
      >
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
        </svg>
      </button>

      {/* Screenshot + hotspot overlays */}
      <div className={`preview-screen ${slideClass}`}>
        <div className="preview-screen__container">
          {/* Screenshot image */}
          {currentScreen.thumbnailDataUrl ? (
            <img
              src={currentScreen.thumbnailDataUrl}
              alt={currentScreen.name}
              className="preview-screen__image"
              draggable={false}
            />
          ) : currentScreen.filePath ? (
            <img
              src={`file://${currentScreen.filePath}`}
              alt={currentScreen.name}
              className="preview-screen__image"
              draggable={false}
            />
          ) : (
            <div className="preview-screen__placeholder">
              <span className="text-chrome-500 text-sm">No image</span>
            </div>
          )}

          {/* Hotspot overlays */}
          <svg
            className="absolute inset-0 w-full h-full"
            viewBox="0 0 1 1"
            preserveAspectRatio="none"
            style={{ pointerEvents: 'none' }}
          >
            {screenHotspots.map((hotspot) => {
              const [x1, y1, x2, y2] = hotspot.bbox;
              const hasTarget = hotspot.targetScreenId !== null;

              return (
                <rect
                  key={hotspot.id}
                  className={
                    showHints
                      ? 'hotspot-hint'
                      : hasTarget
                        ? 'hotspot-preview'
                        : 'hotspot-preview hotspot-preview--no-target'
                  }
                  x={x1}
                  y={y1}
                  width={x2 - x1}
                  height={y2 - y1}
                  rx={0.006}
                  style={{ pointerEvents: 'auto' }}
                  role="button"
                  tabIndex={hasTarget ? 0 : -1}
                  aria-label={hotspot.label}
                  onClick={
                    hasTarget
                      ? () => navigateTo(hotspot.targetScreenId!)
                      : undefined
                  }
                  onKeyDown={
                    hasTarget
                      ? (e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            navigateTo(hotspot.targetScreenId!);
                          }
                        }
                      : undefined
                  }
                />
              );
            })}
          </svg>
        </div>
      </div>

      {/* Dead-end message */}
      <div
        className={`preview-dead-end ${deadEndVisible ? 'preview-dead-end--visible' : ''}`}
        role="status"
        aria-live="polite"
      >
        <span className="dead-end-icon">&#x26A0;</span>
        No outbound links on this screen.
        <span className="dead-end-hint">Press Backspace or Esc to go back.</span>
      </div>

      {/* Bottom hint */}
      <div className="preview-bottom-hint">
        Click highlighted areas to navigate &middot; Esc to exit
      </div>
    </div>
  );
}
