import { useState, useCallback, useRef, useEffect } from 'react';
import { usePrototypeStore, selectOrderedScreens } from '../stores/prototype-store';
import type { ScreenData, AIProviderType } from '../../shared/types';
import SettingsPanel from '../components/SettingsPanel';

const PROVIDERS: { id: AIProviderType; name: string; getKeyUrl: string }[] = [
  { id: 'gemini', name: 'Google Gemini', getKeyUrl: 'https://aistudio.google.com/apikey' },
  { id: 'claude', name: 'Anthropic Claude', getKeyUrl: 'https://console.anthropic.com/settings/keys' },
  { id: 'openai', name: 'OpenAI GPT-4o', getKeyUrl: 'https://platform.openai.com/api-keys' },
];

export default function WelcomeScreen() {
  const store = usePrototypeStore();
  const screens = usePrototypeStore(selectOrderedScreens);
  const provider = usePrototypeStore((s) => s.provider);

  const [isLoading, setIsLoading] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [apiKey, setApiKey] = useState('');
  const [keyStatus, setKeyStatus] = useState<'idle' | 'validating' | 'valid' | 'invalid'>('idle');
  const [showSettings, setShowSettings] = useState(false);

  const validateTimeoutRef = useRef<ReturnType<typeof setTimeout>>();

  // Load saved API key on mount / provider change
  useEffect(() => {
    let cancelled = false;
    window.api.getSettings().then((settings) => {
      if (cancelled) return;
      const key = settings.apiKeys[provider];
      if (key) {
        setApiKey(key);
        setKeyStatus('valid');
      } else {
        setApiKey('');
        setKeyStatus('idle');
      }
    });
    return () => { cancelled = true; };
  }, [provider]);

  // Debounced API key validation
  const handleApiKeyChange = useCallback(
    (value: string) => {
      setApiKey(value);
      if (validateTimeoutRef.current) clearTimeout(validateTimeoutRef.current);

      if (!value.trim()) {
        setKeyStatus('idle');
        return;
      }

      setKeyStatus('validating');
      validateTimeoutRef.current = setTimeout(async () => {
        try {
          const valid = await window.api.validateApiKey(provider, value.trim());
          setKeyStatus(valid ? 'valid' : 'invalid');
          if (valid) {
            await window.api.setApiKey(provider, value.trim());
          }
        } catch {
          setKeyStatus('invalid');
        }
      }, 800);
    },
    [provider]
  );

  // Pick directory via native dialog
  const handleSelectDirectory = useCallback(async () => {
    setError(null);
    const dirPath = await window.api.selectDirectory();
    if (!dirPath) return;
    await loadScreenshots(dirPath);
  }, []);

  const loadScreenshots = useCallback(async (dirPath: string) => {
    setIsLoading(true);
    setError(null);
    try {
      const loaded = await window.api.readScreenshots(dirPath);
      if (loaded.length === 0) {
        setError('No supported images found in this directory. Supported formats: PNG, JPG, WebP, BMP, GIF.');
        return;
      }
      store.addScreens(loaded);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to read screenshots');
    } finally {
      setIsLoading(false);
    }
  }, [store]);

  // Drag-and-drop handlers
  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
  }, []);

  const handleDrop = useCallback(
    async (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragOver(false);

      const items = e.dataTransfer.files;
      if (items.length === 0) return;

      const firstItem = items[0];
      if (firstItem.type === '' && items.length === 1) {
        await loadScreenshots(firstItem.path);
      } else {
        const dirPath = firstItem.path.substring(0, firstItem.path.lastIndexOf('/'));
        if (dirPath) {
          await loadScreenshots(dirPath);
        }
      }
    },
    [loadScreenshots]
  );

  // Start analysis
  const handleAnalyze = useCallback(() => {
    if (screens.length === 0 || keyStatus !== 'valid') return;
    store.setAnalysisStatus('analyzing');
    store.setAnalysisProgress(null);
    store.clearAnalysisErrors();
    store.setCurrentAppScreen('analysis');

    window.api.analyze(screens, {
      provider,
      apiKey: apiKey.trim(),
    });
  }, [screens, keyStatus, provider, apiKey, store]);

  // Load bundled sample project
  const handleLoadSample = useCallback(async () => {
    setError(null);
    setIsLoading(true);
    try {
      const project = await window.api.loadSampleProject();
      store.loadProject(project);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load sample project');
    } finally {
      setIsLoading(false);
    }
  }, [store]);

  const currentProvider = PROVIDERS.find((p) => p.id === provider)!;
  const canAnalyze = screens.length > 0 && keyStatus === 'valid';

  return (
    <div className="flex-1 flex flex-col items-center justify-center p-8 overflow-auto">
      {/* Header */}
      <div className="text-center mb-8">
        <h1 className="text-3xl font-bold text-chrome-100 mb-2">
          Screenshots to Prototype
        </h1>
        <p className="text-chrome-400 text-sm max-w-md">
          Turn screenshots into clickable prototypes using AI.
          Drop a folder of screenshots to get started.
        </p>
      </div>

      {/* Drop Zone */}
      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`
          w-full max-w-2xl rounded-xl cursor-pointer
          ${screens.length > 0
            ? 'p-4 border-2 border-chrome-700 bg-chrome-900/50'
            : `drop-zone ${isDragOver ? 'drop-zone--active' : ''} p-12`
          }
        `}
        onClick={screens.length === 0 ? handleSelectDirectory : undefined}
      >
        {isLoading ? (
          <div className="text-center py-8">
            <div className="inline-block w-8 h-8 border-2 border-chrome-600 border-t-hotspot-light rounded-full animate-spin" />
            <p className="mt-3 text-chrome-400 text-sm">Loading screenshots...</p>
          </div>
        ) : screens.length === 0 ? (
          <div className="text-center">
            <svg className="mx-auto w-12 h-12 text-chrome-600 mb-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5m-13.5-9L12 3m0 0l4.5 4.5M12 3v13.5" />
            </svg>
            <p className="text-chrome-200 font-medium mb-1">
              Drop a screenshot folder here
            </p>
            <p className="text-chrome-500 text-sm">
              or click to browse
            </p>
          </div>
        ) : (
          <div>
            <div className="flex items-center justify-between mb-3">
              <span className="text-sm text-chrome-300 font-medium">
                {screens.length} screenshot{screens.length !== 1 ? 's' : ''} loaded
              </span>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  handleSelectDirectory();
                }}
                className="text-xs text-hotspot-light hover:text-hotspot transition-colors"
              >
                Change folder
              </button>
            </div>
            <div className="grid grid-cols-4 sm:grid-cols-5 md:grid-cols-6 gap-2 max-h-48 overflow-y-auto">
              {screens.map((screen) => (
                <ScreenThumbnail key={screen.id} screen={screen} />
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Error message */}
      {error && (
        <div className="mt-4 w-full max-w-2xl bg-danger/10 border border-danger/30 rounded-lg px-4 py-3 text-danger-light text-sm">
          {error}
        </div>
      )}

      {/* Provider & API Key */}
      <div className="mt-6 w-full max-w-2xl space-y-4">
        {/* Provider selector */}
        <div>
          <label className="block text-xs text-chrome-400 mb-1.5 font-medium">
            AI Provider
          </label>
          <div className="flex gap-2">
            {PROVIDERS.map((p) => (
              <button
                key={p.id}
                onClick={() => store.setProvider(p.id)}
                className={`
                  flex-1 px-3 py-2 rounded-lg text-sm font-medium transition-all
                  ${provider === p.id
                    ? 'bg-hotspot text-white'
                    : 'bg-chrome-800 text-chrome-400 hover:bg-chrome-700 hover:text-chrome-300'
                  }
                `}
              >
                {p.name}
              </button>
            ))}
          </div>
        </div>

        {/* API Key input */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label className="text-xs text-chrome-400 font-medium">
              API Key
            </label>
            <a
              href={currentProvider.getKeyUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs text-hotspot-light hover:text-hotspot transition-colors"
              onClick={(e) => {
                e.preventDefault();
                window.open(currentProvider.getKeyUrl, '_blank');
              }}
            >
              Get a {currentProvider.name} key →
            </a>
          </div>
          <div className="relative">
            <input
              type="password"
              value={apiKey}
              onChange={(e) => handleApiKeyChange(e.target.value)}
              placeholder={`Enter your ${currentProvider.name} API key`}
              className={`
                settings-input pr-9
                ${keyStatus === 'valid' ? 'settings-input--valid' : ''}
                ${keyStatus === 'invalid' ? 'settings-input--invalid' : ''}
              `}
            />
            <div className="absolute right-3 top-1/2 -translate-y-1/2">
              {keyStatus === 'validating' && (
                <div className="w-4 h-4 border-2 border-chrome-600 border-t-hotspot-light rounded-full animate-spin" />
              )}
              {keyStatus === 'valid' && (
                <svg className="w-4 h-4 text-success" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                </svg>
              )}
              {keyStatus === 'invalid' && (
                <svg className="w-4 h-4 text-danger" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M6 18L18 6M6 6l12 12" />
                </svg>
              )}
            </div>
          </div>
          {keyStatus === 'invalid' && (
            <p className="mt-1 text-xs text-danger">
              Invalid API key. Please check and try again.
            </p>
          )}
        </div>
      </div>

      {/* Action Buttons */}
      <div className="mt-8 flex gap-3">
        <button
          onClick={() => setShowSettings(true)}
          className="btn-secondary"
        >
          Settings
        </button>
        <button
          onClick={handleLoadSample}
          disabled={isLoading}
          className="btn-ghost"
        >
          Try with sample
        </button>
        <button
          onClick={handleAnalyze}
          disabled={!canAnalyze}
          className="btn-primary px-8"
        >
          Analyze {screens.length > 0 ? `${screens.length} Screenshots` : 'Screenshots'}
        </button>
      </div>

      {/* Settings Modal */}
      {showSettings && (
        <SettingsPanel onClose={() => setShowSettings(false)} />
      )}
    </div>
  );
}

function ScreenThumbnail({ screen }: { screen: ScreenData }) {
  return (
    <div className="screen-card group aspect-[4/3]">
      {screen.thumbnailDataUrl ? (
        <img
          src={screen.thumbnailDataUrl}
          alt={screen.name}
          className="w-full h-full object-cover"
        />
      ) : (
        <div className="w-full h-full flex items-center justify-center text-chrome-600">
          <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M2.25 15.75l5.159-5.159a2.25 2.25 0 013.182 0l5.159 5.159m-1.5-1.5l1.409-1.409a2.25 2.25 0 013.182 0l2.909 2.909M3.75 21h16.5A2.25 2.25 0 0022.5 18.75V5.25A2.25 2.25 0 0020.25 3H3.75A2.25 2.25 0 001.5 5.25v13.5A2.25 2.25 0 003.75 21z" />
          </svg>
        </div>
      )}
      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent p-1.5 opacity-0 group-hover:opacity-100 transition-opacity">
        <p className="text-2xs text-chrome-300 truncate">{screen.name}</p>
      </div>
    </div>
  );
}
