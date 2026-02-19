import { useCallback, useState } from 'react';
import { usePrototypeStore } from '../stores/prototype-store';
import ScreenThumbnailList from '../components/ScreenThumbnailList';
import PrototypeCanvas from '../components/PrototypeCanvas';
import PropertiesPanel from '../components/PropertiesPanel';
import PreviewOverlay from '../components/PreviewOverlay';
import SettingsPanel from '../components/SettingsPanel';
import ExportDialog from '../components/ExportDialog';

export default function EditorScreen() {
  const mode = usePrototypeStore((s) => s.mode);
  const setMode = usePrototypeStore((s) => s.setMode);
  const screens = usePrototypeStore((s) => s.screens);
  const screenOrder = usePrototypeStore((s) => s.screenOrder);
  const hotspots = usePrototypeStore((s) => s.hotspots);
  const startScreenId = usePrototypeStore((s) => s.startScreenId);
  const selectedHotspotIds = usePrototypeStore((s) => s.selectedHotspotIds);
  const store = usePrototypeStore;

  const [showSettings, setShowSettings] = useState(false);
  const [showExportDialog, setShowExportDialog] = useState(false);

  const hotspotCount = Object.keys(hotspots).length;

  // Undo/Redo
  const handleUndo = useCallback(() => {
    store.temporal.getState().undo();
  }, []);

  const handleRedo = useCallback(() => {
    store.temporal.getState().redo();
  }, []);

  // Export — two-step: dialog first, then actual export
  const handleExportClick = useCallback(() => {
    setShowExportDialog(true);
  }, []);

  const handleExport = useCallback(
    async (opts: { format: 'html' | 'zip'; jpegQuality: number }) => {
      setShowExportDialog(false);
      const project = usePrototypeStore.getState().toProject();
      try {
        const filePath = await window.api.exportHtml(project, {
          format: opts.format,
          jpegQuality: opts.jpegQuality,
        });
        if (filePath) {
          const { toast } = await import('../components/Toast');
          toast.success(`Exported to ${filePath}`, {
            label: 'Open',
            onClick: () => window.api.openPath(filePath),
          });
        }
      } catch (err) {
        if (err instanceof Error && err.message === 'Export cancelled') return;
        const { toast } = await import('../components/Toast');
        toast.error(err instanceof Error ? err.message : 'Export failed');
      }
    },
    []
  );

  const hasSelection = selectedHotspotIds.length > 0;

  return (
    <div className="flex-1 flex flex-col h-screen">
      {/* Toolbar */}
      <div className="editor-toolbar justify-between">
        <div className="flex items-center gap-2">
          {/* Edit/Preview toggle */}
          <div className="flex bg-chrome-800 rounded-md p-0.5">
            <button
              onClick={() => setMode('edit')}
              className={`px-3 py-1 text-xs font-medium rounded transition-colors ${
                mode === 'edit'
                  ? 'bg-hotspot text-white'
                  : 'text-chrome-400 hover:text-chrome-200'
              }`}
            >
              Edit
            </button>
            <button
              onClick={() => setMode('preview')}
              className={`px-3 py-1 text-xs font-medium rounded transition-colors ${
                mode === 'preview'
                  ? 'bg-hotspot text-white'
                  : 'text-chrome-400 hover:text-chrome-200'
              }`}
            >
              Preview
            </button>
          </div>

          <div className="w-px h-5 bg-chrome-700 mx-1" />

          {/* Undo/Redo */}
          <button onClick={handleUndo} className="btn-icon" title="Undo (Cmd+Z)">
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h10a5 5 0 015 5v2M3 10l4-4M3 10l4 4" />
            </svg>
          </button>
          <button onClick={handleRedo} className="btn-icon" title="Redo (Cmd+Shift+Z)">
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 10H11a5 5 0 00-5 5v2m15-7l-4-4m4 4l-4 4" />
            </svg>
          </button>

          <div className="w-px h-5 bg-chrome-700 mx-1" />

          {/* Stats */}
          <span className="text-2xs text-chrome-500">
            {screenOrder.length} screens · {hotspotCount} hotspots
          </span>
        </div>

        <div className="flex items-center gap-2">
          {/* Export */}
          <button onClick={handleExportClick} className="btn-primary text-xs py-1.5">
            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
            </svg>
            Export
          </button>

          {/* Settings gear */}
          <button
            onClick={() => setShowSettings(true)}
            className="btn-icon"
            title="Settings"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.066 2.573c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.573 1.066c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.066-2.573c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
            </svg>
          </button>
        </div>
      </div>

      {/* Main layout: sidebar + canvas + properties panel */}
      <div className="flex-1 flex overflow-hidden">
        <ScreenThumbnailList />
        <PrototypeCanvas />
        {hasSelection && <PropertiesPanel />}
      </div>

      {/* Preview overlay */}
      {mode === 'preview' && startScreenId && (
        <PreviewOverlay
          screens={screens}
          screenOrder={screenOrder}
          hotspots={hotspots}
          startScreenId={startScreenId}
          onClose={() => setMode('edit')}
        />
      )}

      {/* Settings modal */}
      {showSettings && (
        <SettingsPanel onClose={() => setShowSettings(false)} />
      )}

      {/* Export dialog */}
      {showExportDialog && (
        <ExportDialog
          project={usePrototypeStore.getState().toProject()}
          onExport={handleExport}
          onCancel={() => setShowExportDialog(false)}
        />
      )}
    </div>
  );
}
