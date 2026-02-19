import { useState, useEffect, useCallback, useRef } from 'react';
import { usePrototypeStore } from '../stores/prototype-store';
import type { AIProviderType } from '../../shared/types';

const PROVIDERS: { id: AIProviderType; name: string; getKeyUrl: string; hint: string }[] = [
  {
    id: 'gemini',
    name: 'Google Gemini',
    getKeyUrl: 'https://aistudio.google.com/apikey',
    hint: 'Free tier: 15 requests/min. Best for getting started.',
  },
  {
    id: 'claude',
    name: 'Anthropic Claude',
    getKeyUrl: 'https://console.anthropic.com/settings/keys',
    hint: 'Excellent accuracy. Requires paid API access.',
  },
  {
    id: 'openai',
    name: 'OpenAI GPT-4o',
    getKeyUrl: 'https://platform.openai.com/api-keys',
    hint: 'Good balance of speed and accuracy.',
  },
];

interface SettingsPanelProps {
  onClose: () => void;
}

export default function SettingsPanel({ onClose }: SettingsPanelProps) {
  const provider = usePrototypeStore((s) => s.provider);
  const setProvider = usePrototypeStore((s) => s.setProvider);

  const [apiKeys, setApiKeys] = useState<Partial<Record<AIProviderType, string>>>({});
  const [keyStatuses, setKeyStatuses] = useState<
    Partial<Record<AIProviderType, 'idle' | 'validating' | 'valid' | 'invalid'>>
  >({});
  const validateTimeoutRefs = useRef<Partial<Record<AIProviderType, ReturnType<typeof setTimeout>>>>({});

  // Load saved settings on mount
  useEffect(() => {
    window.api.getSettings().then((settings) => {
      setApiKeys(settings.apiKeys);
      const statuses: typeof keyStatuses = {};
      for (const [p, key] of Object.entries(settings.apiKeys)) {
        if (key) statuses[p as AIProviderType] = 'valid';
      }
      setKeyStatuses(statuses);
    });
  }, []);

  // Handle API key change with debounced validation
  const handleKeyChange = useCallback(
    (providerId: AIProviderType, value: string) => {
      setApiKeys((prev) => ({ ...prev, [providerId]: value }));

      const ref = validateTimeoutRefs.current;
      if (ref[providerId]) clearTimeout(ref[providerId]);

      if (!value.trim()) {
        setKeyStatuses((prev) => ({ ...prev, [providerId]: 'idle' }));
        return;
      }

      setKeyStatuses((prev) => ({ ...prev, [providerId]: 'validating' }));
      ref[providerId] = setTimeout(async () => {
        try {
          const valid = await window.api.validateApiKey(providerId, value.trim());
          setKeyStatuses((prev) => ({
            ...prev,
            [providerId]: valid ? 'valid' : 'invalid',
          }));
          if (valid) {
            await window.api.setApiKey(providerId, value.trim());
          }
        } catch {
          setKeyStatuses((prev) => ({ ...prev, [providerId]: 'invalid' }));
        }
      }, 800);
    },
    []
  );

  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div
        className="bg-chrome-800 rounded-xl shadow-panel p-6 w-full max-w-lg animate-slide-in-up"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-6">
          <h3 className="text-lg font-semibold text-chrome-100">Settings</h3>
          <button onClick={onClose} className="btn-icon">
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Provider API keys */}
        <div className="space-y-5">
          {PROVIDERS.map((p) => {
            const status = keyStatuses[p.id] ?? 'idle';
            const isActive = provider === p.id;

            return (
              <div key={p.id} className="space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setProvider(p.id)}
                      className={`
                        w-3 h-3 rounded-full border-2 transition-colors
                        ${isActive
                          ? 'border-hotspot bg-hotspot'
                          : 'border-chrome-500 bg-transparent hover:border-chrome-400'
                        }
                      `}
                    />
                    <label className="text-sm font-medium text-chrome-200">
                      {p.name}
                    </label>
                    {isActive && (
                      <span className="text-2xs text-hotspot-light font-medium">Active</span>
                    )}
                  </div>
                  <a
                    href={p.getKeyUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-2xs text-hotspot-light hover:text-hotspot transition-colors"
                    onClick={(e) => {
                      e.preventDefault();
                      window.open(p.getKeyUrl, '_blank');
                    }}
                  >
                    Get API key →
                  </a>
                </div>

                <div className="relative">
                  <input
                    type="password"
                    value={apiKeys[p.id] ?? ''}
                    onChange={(e) => handleKeyChange(p.id, e.target.value)}
                    placeholder={`Enter ${p.name} API key`}
                    className={`
                      settings-input pr-9
                      ${status === 'valid' ? 'settings-input--valid' : ''}
                      ${status === 'invalid' ? 'settings-input--invalid' : ''}
                    `}
                  />
                  <div className="absolute right-2.5 top-1/2 -translate-y-1/2">
                    {status === 'validating' && (
                      <div className="w-4 h-4 border-2 border-chrome-600 border-t-hotspot-light rounded-full animate-spin" />
                    )}
                    {status === 'valid' && (
                      <svg className="w-4 h-4 text-success" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                      </svg>
                    )}
                    {status === 'invalid' && (
                      <svg className="w-4 h-4 text-danger" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M6 18L18 6M6 6l12 12" />
                      </svg>
                    )}
                  </div>
                </div>

                <p className="text-2xs text-chrome-500">{p.hint}</p>
              </div>
            );
          })}
        </div>

        <div className="mt-6 flex justify-end">
          <button onClick={onClose} className="btn-primary">
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
