import { useState, useEffect, useRef } from 'react';
import type { ExportStats, ExportOptions, PrototypeProject } from '../../shared/types';

interface ExportDialogProps {
  project: PrototypeProject;
  onExport: (opts: Pick<ExportOptions, 'format' | 'jpegQuality'>) => void;
  onCancel: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function ExportDialog({ project, onExport, onCancel }: ExportDialogProps) {
  const [stats, setStats] = useState<ExportStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [format, setFormat] = useState<'html' | 'zip'>('html');
  const [jpegQuality, setJpegQuality] = useState(85);
  const debounceRef = useRef<ReturnType<typeof setTimeout>>();

  // Fetch stats, debounced when quality changes
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    let cancelled = false;

    debounceRef.current = setTimeout(() => {
      setLoading(true);
      window.api
        .getExportStats(project, jpegQuality)
        .then((s) => {
          if (!cancelled) {
            setStats(s);
            setLoading(false);
          }
        })
        .catch(() => {
          if (!cancelled) setLoading(false);
        });
    }, 300);

    return () => {
      cancelled = true;
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [project, jpegQuality]);

  const isLargeExport = stats && stats.estimatedSizeBytes > 20 * 1024 * 1024;

  return (
    <div className="dialog-backdrop" onClick={onCancel}>
      <div className="dialog max-w-lg" onClick={(e) => e.stopPropagation()}>
        <h3 className="dialog__title">Export Prototype</h3>

        {loading && !stats ? (
          <div className="py-6 flex items-center justify-center">
            <div className="w-6 h-6 border-2 border-chrome-600 border-t-hotspot-light rounded-full animate-spin" />
          </div>
        ) : stats ? (
          <div className="space-y-4 mt-4">
            {/* Stats summary */}
            <div className="grid grid-cols-3 gap-3">
              <StatCard label="Screens" value={stats.screenCount} />
              <StatCard label="Hotspots" value={stats.hotspotCount} />
              <StatCard label="Flows" value={stats.flowCount} />
            </div>

            {/* Warnings */}
            {stats.unlinkedScreens.length > 0 && (
              <div className="bg-warning/10 border border-warning/30 rounded-lg px-3 py-2">
                <p className="text-warning-light font-medium text-xs mb-1">
                  {stats.unlinkedScreens.length} screen{stats.unlinkedScreens.length !== 1 ? 's have' : ' has'} no outbound links
                </p>
                <p className="text-chrome-400 text-xs">
                  {stats.unlinkedScreens.join(', ')}
                </p>
              </div>
            )}

            {isLargeExport && (
              <div className="bg-warning/10 border border-warning/30 rounded-lg px-3 py-2">
                <p className="text-warning-light font-medium text-xs">
                  Estimated size: ~{formatBytes(stats.estimatedSizeBytes)}
                </p>
                <p className="text-chrome-400 text-xs mt-0.5">
                  Consider using ZIP format or lowering JPEG quality.
                </p>
              </div>
            )}

            {/* Format selector */}
            <div>
              <label className="block text-xs text-chrome-400 mb-1.5 font-medium">
                Format
              </label>
              <div className="flex gap-2">
                <button
                  onClick={() => setFormat('html')}
                  className={`flex-1 px-3 py-2 rounded-lg text-sm font-medium transition-all ${
                    format === 'html'
                      ? 'bg-hotspot text-white'
                      : 'bg-chrome-800 text-chrome-400 hover:bg-chrome-700'
                  }`}
                >
                  Single HTML
                </button>
                <button
                  onClick={() => setFormat('zip')}
                  className={`flex-1 px-3 py-2 rounded-lg text-sm font-medium transition-all ${
                    format === 'zip'
                      ? 'bg-hotspot text-white'
                      : 'bg-chrome-800 text-chrome-400 hover:bg-chrome-700'
                  }`}
                >
                  ZIP Archive
                </button>
              </div>
            </div>

            {/* JPEG quality slider */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs text-chrome-400 font-medium">
                  JPEG Quality
                </label>
                <span className="text-xs text-chrome-400 font-mono">{jpegQuality}%</span>
              </div>
              <input
                type="range"
                min={30}
                max={100}
                value={jpegQuality}
                onChange={(e) => setJpegQuality(Number(e.target.value))}
                className="w-full accent-hotspot"
              />
              <div className="flex justify-between text-2xs text-chrome-500 mt-0.5">
                <span>Smaller file</span>
                <span>~{formatBytes(stats.estimatedSizeBytes)}</span>
                <span>Higher quality</span>
              </div>
            </div>
          </div>
        ) : (
          <p className="dialog__message">Unable to calculate export stats.</p>
        )}

        <div className="dialog__actions mt-6">
          <button onClick={onCancel} className="btn-secondary">
            Cancel
          </button>
          <button
            onClick={() => onExport({ format, jpegQuality })}
            disabled={loading && !stats}
            className="btn-primary"
          >
            Export
          </button>
        </div>
      </div>
    </div>
  );
}

function StatCard({ label, value }: { label: string; value: number }) {
  return (
    <div className="bg-chrome-800 rounded-lg p-3 text-center">
      <p className="text-lg font-bold text-chrome-100">{value}</p>
      <p className="text-2xs text-chrome-500">{label}</p>
    </div>
  );
}
