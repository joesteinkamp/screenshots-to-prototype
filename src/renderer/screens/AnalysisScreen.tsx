import { useEffect, useCallback, useMemo, useRef, useState } from 'react';
import { usePrototypeStore, selectOrderedScreens } from '../stores/prototype-store';
import type { Hotspot } from '../../shared/types';
import ProgressBar from '../components/ProgressBar';

export default function AnalysisScreen() {
  const store = usePrototypeStore();
  const screens = usePrototypeStore(selectOrderedScreens);
  const hotspots = usePrototypeStore((s) => s.hotspots);
  const analysisStatus = usePrototypeStore((s) => s.analysisStatus);
  const analysisProgress = usePrototypeStore((s) => s.analysisProgress);
  const analysisErrors = usePrototypeStore((s) => s.analysisErrors);

  const [completedScreenIds, setCompletedScreenIds] = useState<Set<string>>(new Set());
  const [timeEstimate, setTimeEstimate] = useState<string | null>(null);
  const startTimeRef = useRef(Date.now());
  const completedCountRef = useRef(0);

  // Subscribe to IPC events from main process
  useEffect(() => {
    const unsubProgress = window.api.onProgress((event) => {
      store.setAnalysisProgress({
        phase: event.phase,
        current: event.percent,
        total: 100,
        message: event.message,
      });
    });

    const unsubScreenDone = window.api.onScreenDone((event) => {
      store.applyAIResults(event.screenId, event.hotspots);
      setCompletedScreenIds((prev) => new Set([...prev, event.screenId]));

      completedCountRef.current += 1;
      if (completedCountRef.current >= 2) {
        const elapsed = Date.now() - startTimeRef.current;
        const avgPerScreen = elapsed / completedCountRef.current;
        const remaining = screens.length - completedCountRef.current;
        const remainingMs = avgPerScreen * remaining;
        const remainingSec = Math.ceil(remainingMs / 1000);
        if (remainingSec > 60) {
          setTimeEstimate(`~${Math.ceil(remainingSec / 60)} min remaining`);
        } else if (remainingSec > 5) {
          setTimeEstimate(`~${remainingSec}s remaining`);
        } else {
          setTimeEstimate('Almost done...');
        }
      }
    });

    const unsubError = window.api.onError((event) => {
      store.addAnalysisError(event.message);
      if (!event.screenId) {
        store.setAnalysisStatus('error');
      }
    });

    const unsubComplete = window.api.onComplete((event) => {
      store.applyFullAIResults(event.prototypeData);
      store.setAnalysisStatus('complete');
    });

    return () => {
      unsubProgress();
      unsubScreenDone();
      unsubError();
      unsubComplete();
    };
  }, [store, screens.length]);

  // Auto-navigate to editor when complete
  useEffect(() => {
    if (analysisStatus === 'complete') {
      const timer = setTimeout(() => {
        store.setCurrentAppScreen('editor');
      }, 1500);
      return () => clearTimeout(timer);
    }
  }, [analysisStatus, store]);

  const handleCancel = useCallback(() => {
    window.api.cancelAnalysis();
    store.setAnalysisStatus('cancelled');
  }, [store]);

  const handleContinueWithPartial = useCallback(() => {
    store.setCurrentAppScreen('editor');
  }, [store]);

  const handleBack = useCallback(() => {
    store.setAnalysisStatus('idle');
    store.setAnalysisProgress(null);
    store.clearAnalysisErrors();
    store.setCurrentAppScreen('welcome');
  }, [store]);

  // Compute overall progress percentage
  const progress = useMemo(() => {
    if (!analysisProgress) return 0;
    const screenProgress = (completedScreenIds.size / screens.length) * 100;
    if (analysisProgress.phase === 'mapping') {
      return Math.min(90 + analysisProgress.current * 0.1, 100);
    }
    return Math.min(screenProgress, 90);
  }, [analysisProgress, completedScreenIds.size, screens.length]);

  const getScreenHotspots = useCallback(
    (screenId: string): Hotspot[] =>
      Object.values(hotspots).filter((h) => h.screenId === screenId),
    [hotspots]
  );

  // Phase display
  const phaseMessage = useMemo(() => {
    if (analysisStatus === 'complete') return 'Analysis complete!';
    if (analysisStatus === 'error') return 'Analysis encountered an error';
    if (analysisStatus === 'cancelled') return 'Analysis cancelled';
    if (!analysisProgress) return 'Starting analysis...';
    return analysisProgress.message;
  }, [analysisStatus, analysisProgress]);

  const phaseBadge = useMemo(() => {
    if (!analysisProgress || analysisStatus !== 'analyzing') return null;
    const cls = analysisProgress.phase === 'detecting'
      ? 'phase-badge phase-badge--detecting'
      : 'phase-badge phase-badge--mapping';
    const label = analysisProgress.phase === 'detecting'
      ? `Detecting elements ${completedScreenIds.size}/${screens.length}`
      : 'Mapping flows...';
    return <span className={cls}>{label}</span>;
  }, [analysisProgress, analysisStatus, completedScreenIds.size, screens.length]);

  const isRunning = analysisStatus === 'analyzing';
  const hasPartialResults = completedScreenIds.size > 0;

  return (
    <div className="flex-1 flex flex-col items-center p-8 overflow-auto">
      <div className="w-full max-w-3xl">
        {/* Header */}
        <div className="flex items-center justify-between mb-1">
          <h2 className="text-xl font-bold text-chrome-100">
            Analyzing Screenshots
          </h2>
          {phaseBadge}
        </div>
        <p className="text-sm text-chrome-400 mb-6">{phaseMessage}</p>

        {/* Progress bar */}
        <div className="mb-2">
          <ProgressBar
            value={analysisStatus === 'complete' ? 100 : progress}
            animated={isRunning}
          />
        </div>
        <div className="flex items-center justify-between text-xs text-chrome-500 mb-8">
          <span>
            {completedScreenIds.size} of {screens.length} screens processed
          </span>
          {timeEstimate && isRunning && <span>{timeEstimate}</span>}
        </div>

        {/* Screenshot grid with status overlays */}
        <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-3 mb-8">
          {screens.map((screen) => {
            const isDone = completedScreenIds.has(screen.id);
            const screenHotspots = getScreenHotspots(screen.id);
            const hasError = analysisErrors.some((e) =>
              e.includes(screen.id) || e.includes(screen.name)
            );

            return (
              <div
                key={screen.id}
                className={`
                  screen-card aspect-[4/3]
                  ${isDone ? 'ring-2 ring-success/50' : ''}
                  ${hasError ? 'ring-2 ring-danger/50' : ''}
                `}
              >
                {screen.thumbnailDataUrl ? (
                  <img
                    src={screen.thumbnailDataUrl}
                    alt={screen.name}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full bg-chrome-800" />
                )}

                {/* SVG hotspot overlay for completed screens */}
                {isDone && screenHotspots.length > 0 && (
                  <svg
                    className="absolute inset-0 w-full h-full pointer-events-none"
                    viewBox="0 0 1 1"
                    preserveAspectRatio="none"
                  >
                    {screenHotspots.map((h) => (
                      <rect
                        key={h.id}
                        x={h.bbox[0]}
                        y={h.bbox[1]}
                        width={h.bbox[2] - h.bbox[0]}
                        height={h.bbox[3] - h.bbox[1]}
                        fill="rgba(59, 130, 246, 0.15)"
                        stroke="rgba(59, 130, 246, 0.6)"
                        strokeWidth="0.003"
                      />
                    ))}
                  </svg>
                )}

                {/* Status indicator */}
                <div className="absolute top-1.5 right-1.5">
                  {isDone ? (
                    <div className="bg-success rounded-full p-0.5">
                      <svg className="w-3 h-3 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                      </svg>
                    </div>
                  ) : hasError ? (
                    <div className="bg-danger rounded-full p-0.5">
                      <svg className="w-3 h-3 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M12 9v2m0 4h.01" />
                      </svg>
                    </div>
                  ) : isRunning ? (
                    <div className="w-4 h-4 border-2 border-chrome-600 border-t-hotspot-light rounded-full animate-spin" />
                  ) : null}
                </div>

                {/* Hotspot count badge */}
                {isDone && screenHotspots.length > 0 && (
                  <div className="screen-card__badge bottom-6 top-auto right-1.5">
                    {screenHotspots.length}
                  </div>
                )}

                {/* Name */}
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent p-1.5">
                  <p className="text-2xs text-chrome-300 truncate">{screen.name}</p>
                </div>
              </div>
            );
          })}
        </div>

        {/* Error messages */}
        {analysisErrors.length > 0 && (
          <div className="mb-6 bg-danger/10 border border-danger/30 rounded-lg p-3">
            <p className="text-xs text-danger font-medium mb-1">Warnings:</p>
            <ul className="text-xs text-danger-light/80 space-y-0.5">
              {analysisErrors.map((err, i) => (
                <li key={i}>{err}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Action buttons */}
        <div className="flex items-center justify-center gap-3">
          {isRunning && (
            <button onClick={handleCancel} className="btn-secondary">
              Cancel
            </button>
          )}

          {(analysisStatus === 'cancelled' || analysisStatus === 'error') && (
            <>
              <button onClick={handleBack} className="btn-secondary">
                Back
              </button>
              {hasPartialResults && (
                <button onClick={handleContinueWithPartial} className="btn-primary">
                  Continue with {completedScreenIds.size} screen{completedScreenIds.size !== 1 ? 's' : ''}
                </button>
              )}
            </>
          )}

          {analysisStatus === 'complete' && (
            <button
              onClick={() => store.setCurrentAppScreen('editor')}
              className="btn-primary px-6"
            >
              Open Editor
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
