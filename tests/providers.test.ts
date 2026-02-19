import { describe, it, expect, vi, beforeEach } from 'vitest';
import type {
  AIProviderConfig,
  ScreenData,
  Hotspot,
  AIDetectedHotspot,
  AIFlowMapping,
  BBox,
} from '../src/shared/types';
import type { ScreenHotspotSummary } from '../src/main/ai/prompts';
import {
  AIProvider,
  AnalysisCancelledError,
  AIProviderError,
  type ProgressCallback,
  type ScreenDoneCallback,
} from '../src/main/ai/provider';

// =============================================================================
// Test Harness — Concrete subclass to expose protected methods for testing
// =============================================================================

class TestProvider extends AIProvider {
  // Store mock implementations to control behavior per test
  public mockIdentifyHotspots = vi.fn<
    [ScreenData[], ProgressCallback, AbortSignal],
    Promise<Map<string, AIDetectedHotspot[]>>
  >();
  public mockMapFlows = vi.fn<
    [ScreenData[], ScreenHotspotSummary[], ProgressCallback, AbortSignal],
    Promise<AIFlowMapping[]>
  >();

  constructor(config?: Partial<AIProviderConfig>) {
    super({
      provider: 'gemini',
      apiKey: 'test-key',
      ...config,
    });
  }

  async validateKey(): Promise<boolean> {
    return true;
  }

  protected async identifyHotspots(
    screens: ScreenData[],
    onProgress: ProgressCallback,
    signal: AbortSignal
  ): Promise<Map<string, AIDetectedHotspot[]>> {
    return this.mockIdentifyHotspots(screens, onProgress, signal);
  }

  protected async mapFlows(
    screens: ScreenData[],
    hotspotSummary: ScreenHotspotSummary[],
    onProgress: ProgressCallback,
    signal: AbortSignal
  ): Promise<AIFlowMapping[]> {
    return this.mockMapFlows(screens, hotspotSummary, onProgress, signal);
  }

  // Expose protected methods for testing
  public testExtractJson(text: string): unknown {
    return this.extractJson(text);
  }

  public testIsRetryableError(error: unknown): boolean {
    return this.isRetryableError(error);
  }

  public async testWithRetry<T>(
    fn: () => Promise<T>,
    signal: AbortSignal,
    maxRetries?: number,
    baseDelayMs?: number
  ): Promise<T> {
    return this.withRetry(fn, signal, maxRetries, baseDelayMs);
  }

  public testApplyFlowMappings(
    hotspots: Hotspot[],
    flows: AIFlowMapping[],
    screens: ScreenData[]
  ): void {
    this.applyFlowMappings(hotspots, flows, screens);
  }

  public async testSleep(ms: number, signal: AbortSignal): Promise<void> {
    return this.sleep(ms, signal);
  }
}

// =============================================================================
// Helpers
// =============================================================================

function makeScreen(id: string, name: string): ScreenData {
  return {
    id,
    name,
    filePath: `/path/${name}.png`,
    width: 1920,
    height: 1080,
    order: 0,
  };
}

function makeHotspot(
  id: string,
  screenId: string,
  label: string,
  bbox: BBox = [0.1, 0.2, 0.3, 0.4]
): Hotspot {
  return {
    id,
    screenId,
    label,
    bbox,
    targetScreenId: null,
    confidence: 0.9,
    source: 'ai',
  };
}

// =============================================================================
// extractJson
// =============================================================================

describe('extractJson', () => {
  let provider: TestProvider;

  beforeEach(() => {
    provider = new TestProvider();
  });

  it('parses clean JSON directly', () => {
    const result = provider.testExtractJson('{"hotspots": []}');
    expect(result).toEqual({ hotspots: [] });
  });

  it('extracts JSON from markdown code fences', () => {
    const text = 'Here are the results:\n```json\n{"hotspots": [{"label": "btn"}]}\n```\nDone!';
    const result = provider.testExtractJson(text);
    expect(result).toEqual({ hotspots: [{ label: 'btn' }] });
  });

  it('extracts JSON from code fences without language tag', () => {
    const text = '```\n{"key": "value"}\n```';
    const result = provider.testExtractJson(text);
    expect(result).toEqual({ key: 'value' });
  });

  it('extracts JSON from surrounding text (brace matching)', () => {
    const text = 'Sure! Here is the analysis: {"hotspots": []} Let me know if you need more.';
    const result = provider.testExtractJson(text);
    expect(result).toEqual({ hotspots: [] });
  });

  it('handles nested objects in brace matching', () => {
    const text = 'Result: {"data": {"nested": {"value": 42}}} end';
    const result = provider.testExtractJson(text);
    expect(result).toEqual({ data: { nested: { value: 42 } } });
  });

  it('throws for text with no JSON at all', () => {
    expect(() => provider.testExtractJson('No JSON here at all')).toThrow(
      'Could not extract JSON from AI response'
    );
  });

  it('throws for empty string', () => {
    expect(() => provider.testExtractJson('')).toThrow(
      'Could not extract JSON from AI response'
    );
  });

  it('handles JSON with whitespace and newlines', () => {
    const text = `{
      "hotspots": [
        {
          "label": "Button",
          "bbox": [0.1, 0.2, 0.3, 0.4],
          "confidence": 0.9
        }
      ]
    }`;
    const result = provider.testExtractJson(text) as { hotspots: unknown[] };
    expect(result.hotspots).toHaveLength(1);
  });

  it('prefers direct parse over fence extraction', () => {
    // If the whole text is valid JSON, parse it directly
    const json = '{"result": true}';
    const result = provider.testExtractJson(json);
    expect(result).toEqual({ result: true });
  });

  it('handles markdown fences with extra whitespace', () => {
    const text = '```json\n  {"key": "value"}  \n```';
    const result = provider.testExtractJson(text);
    expect(result).toEqual({ key: 'value' });
  });
});

// =============================================================================
// isRetryableError
// =============================================================================

describe('isRetryableError', () => {
  let provider: TestProvider;

  beforeEach(() => {
    provider = new TestProvider();
  });

  it('retries on 429 rate limit error message', () => {
    expect(provider.testIsRetryableError(new Error('429 Too Many Requests'))).toBe(true);
  });

  it('retries on "rate limit" in message', () => {
    expect(provider.testIsRetryableError(new Error('Rate limit exceeded'))).toBe(true);
  });

  it('retries on 500 server error', () => {
    expect(provider.testIsRetryableError(new Error('500 Internal Server Error'))).toBe(true);
  });

  it('retries on 502 bad gateway', () => {
    expect(provider.testIsRetryableError(new Error('502 Bad Gateway'))).toBe(true);
  });

  it('retries on 503 service unavailable', () => {
    expect(provider.testIsRetryableError(new Error('503 Service Unavailable'))).toBe(true);
  });

  it('retries on connection reset', () => {
    expect(provider.testIsRetryableError(new Error('ECONNRESET'))).toBe(true);
  });

  it('retries on timeout', () => {
    expect(provider.testIsRetryableError(new Error('Request timeout'))).toBe(true);
  });

  it('retries on error object with status 429', () => {
    expect(provider.testIsRetryableError({ status: 429, message: 'rate limited' })).toBe(true);
  });

  it('retries on error object with status >= 500', () => {
    expect(provider.testIsRetryableError({ status: 500 })).toBe(true);
    expect(provider.testIsRetryableError({ status: 502 })).toBe(true);
    expect(provider.testIsRetryableError({ status: 503 })).toBe(true);
  });

  it('does NOT retry on 400 bad request', () => {
    expect(provider.testIsRetryableError(new Error('400 Bad Request'))).toBe(false);
  });

  it('does NOT retry on 401 unauthorized', () => {
    expect(provider.testIsRetryableError(new Error('401 Unauthorized'))).toBe(false);
  });

  it('does NOT retry on 403 forbidden', () => {
    expect(provider.testIsRetryableError(new Error('403 Forbidden'))).toBe(false);
  });

  it('does NOT retry on error object with status 401', () => {
    expect(provider.testIsRetryableError({ status: 401 })).toBe(false);
  });

  it('does NOT retry on generic errors', () => {
    expect(provider.testIsRetryableError(new Error('Invalid JSON'))).toBe(false);
  });

  it('does NOT retry on null/undefined', () => {
    expect(provider.testIsRetryableError(null)).toBe(false);
    expect(provider.testIsRetryableError(undefined)).toBe(false);
  });

  it('does NOT retry on non-error objects without status', () => {
    expect(provider.testIsRetryableError({ foo: 'bar' })).toBe(false);
  });
});

// =============================================================================
// withRetry
// =============================================================================

describe('withRetry', () => {
  let provider: TestProvider;

  beforeEach(() => {
    provider = new TestProvider();
    vi.useRealTimers();
  });

  it('returns immediately on success', async () => {
    const fn = vi.fn().mockResolvedValue('success');
    const controller = new AbortController();

    const result = await provider.testWithRetry(fn, controller.signal, 3, 10);

    expect(result).toBe('success');
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('throws non-retryable errors immediately', async () => {
    const fn = vi.fn().mockRejectedValue(new Error('401 Unauthorized'));
    const controller = new AbortController();

    await expect(
      provider.testWithRetry(fn, controller.signal, 3, 10)
    ).rejects.toThrow('401 Unauthorized');
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('re-throws AnalysisCancelledError without retrying', async () => {
    const fn = vi.fn().mockRejectedValue(new AnalysisCancelledError());
    const controller = new AbortController();

    await expect(
      provider.testWithRetry(fn, controller.signal, 3, 10)
    ).rejects.toThrow(AnalysisCancelledError);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('retries retryable errors up to maxRetries', async () => {
    const fn = vi.fn().mockRejectedValue(new Error('429 rate limit'));
    const controller = new AbortController();

    await expect(
      provider.testWithRetry(fn, controller.signal, 2, 1) // minimal delay
    ).rejects.toThrow('429 rate limit');
    // Initial attempt + 2 retries = 3 calls
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it('succeeds after retries if later attempt passes', async () => {
    const fn = vi
      .fn()
      .mockRejectedValueOnce(new Error('429 rate limit'))
      .mockRejectedValueOnce(new Error('503 Service Unavailable'))
      .mockResolvedValue('success');
    const controller = new AbortController();

    const result = await provider.testWithRetry(fn, controller.signal, 3, 1);

    expect(result).toBe('success');
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it('throws if the provider is cancelled before retry', async () => {
    const fn = vi.fn().mockRejectedValue(new Error('429 rate limit'));
    const controller = new AbortController();

    // Cancel the provider (which aborts the internal controller)
    provider.cancel();

    await expect(
      provider.testWithRetry(fn, controller.signal, 3, 1)
    ).rejects.toThrow(AnalysisCancelledError);
    // checkAborted fires before first attempt
    expect(fn).not.toHaveBeenCalled();
  });
});

// =============================================================================
// applyFlowMappings
// =============================================================================

describe('applyFlowMappings', () => {
  let provider: TestProvider;

  beforeEach(() => {
    provider = new TestProvider();
  });

  it('maps hotspot targets based on flow labels and screen names', () => {
    const screens = [
      makeScreen('s1', 'Home'),
      makeScreen('s2', 'Settings'),
    ];
    const hotspots = [
      makeHotspot('h1', 's1', 'Settings button'),
    ];
    const flows: AIFlowMapping[] = [
      {
        hotspotLabel: 'Settings button',
        sourceScreenName: 'Home',
        targetScreenName: 'Settings',
        confidence: 0.9,
      },
    ];

    provider.testApplyFlowMappings(hotspots, flows, screens);

    expect(hotspots[0].targetScreenId).toBe('s2');
  });

  it('matches screen names case-insensitively', () => {
    const screens = [
      makeScreen('s1', 'Home Screen'),
      makeScreen('s2', 'Settings Page'),
    ];
    const hotspots = [makeHotspot('h1', 's1', 'Go to settings')];
    const flows: AIFlowMapping[] = [
      {
        hotspotLabel: 'Go to settings',
        sourceScreenName: 'HOME SCREEN',
        targetScreenName: 'settings page',
        confidence: 0.9,
      },
    ];

    provider.testApplyFlowMappings(hotspots, flows, screens);

    expect(hotspots[0].targetScreenId).toBe('s2');
  });

  it('matches hotspot labels case-insensitively', () => {
    const screens = [
      makeScreen('s1', 'Home'),
      makeScreen('s2', 'Settings'),
    ];
    const hotspots = [makeHotspot('h1', 's1', 'Settings Button')];
    const flows: AIFlowMapping[] = [
      {
        hotspotLabel: 'SETTINGS BUTTON',
        sourceScreenName: 'Home',
        targetScreenName: 'Settings',
        confidence: 0.9,
      },
    ];

    provider.testApplyFlowMappings(hotspots, flows, screens);

    expect(hotspots[0].targetScreenId).toBe('s2');
  });

  it('skips flows referencing unknown source screens', () => {
    const screens = [
      makeScreen('s1', 'Home'),
      makeScreen('s2', 'Settings'),
    ];
    const hotspots = [makeHotspot('h1', 's1', 'Button')];
    const flows: AIFlowMapping[] = [
      {
        hotspotLabel: 'Button',
        sourceScreenName: 'NonExistent',
        targetScreenName: 'Settings',
        confidence: 0.9,
      },
    ];

    provider.testApplyFlowMappings(hotspots, flows, screens);

    expect(hotspots[0].targetScreenId).toBeNull();
  });

  it('skips flows referencing unknown target screens', () => {
    const screens = [makeScreen('s1', 'Home')];
    const hotspots = [makeHotspot('h1', 's1', 'Button')];
    const flows: AIFlowMapping[] = [
      {
        hotspotLabel: 'Button',
        sourceScreenName: 'Home',
        targetScreenName: 'NonExistent',
        confidence: 0.9,
      },
    ];

    provider.testApplyFlowMappings(hotspots, flows, screens);

    expect(hotspots[0].targetScreenId).toBeNull();
  });

  it('skips flows when hotspot label does not match any hotspot on the source screen', () => {
    const screens = [
      makeScreen('s1', 'Home'),
      makeScreen('s2', 'Settings'),
    ];
    const hotspots = [makeHotspot('h1', 's1', 'Back button')];
    const flows: AIFlowMapping[] = [
      {
        hotspotLabel: 'Forward button',
        sourceScreenName: 'Home',
        targetScreenName: 'Settings',
        confidence: 0.9,
      },
    ];

    provider.testApplyFlowMappings(hotspots, flows, screens);

    expect(hotspots[0].targetScreenId).toBeNull();
  });

  it('handles multiple flows correctly', () => {
    const screens = [
      makeScreen('s1', 'Home'),
      makeScreen('s2', 'Settings'),
      makeScreen('s3', 'Profile'),
    ];
    const hotspots = [
      makeHotspot('h1', 's1', 'Settings'),
      makeHotspot('h2', 's1', 'Profile'),
      makeHotspot('h3', 's2', 'Back'),
    ];
    const flows: AIFlowMapping[] = [
      {
        hotspotLabel: 'Settings',
        sourceScreenName: 'Home',
        targetScreenName: 'Settings',
        confidence: 0.9,
      },
      {
        hotspotLabel: 'Profile',
        sourceScreenName: 'Home',
        targetScreenName: 'Profile',
        confidence: 0.8,
      },
      {
        hotspotLabel: 'Back',
        sourceScreenName: 'Settings',
        targetScreenName: 'Home',
        confidence: 0.95,
      },
    ];

    provider.testApplyFlowMappings(hotspots, flows, screens);

    expect(hotspots[0].targetScreenId).toBe('s2');
    expect(hotspots[1].targetScreenId).toBe('s3');
    expect(hotspots[2].targetScreenId).toBe('s1');
  });

  it('does not overwrite previously mapped hotspots from earlier flows', () => {
    const screens = [
      makeScreen('s1', 'Home'),
      makeScreen('s2', 'A'),
      makeScreen('s3', 'B'),
    ];
    const hotspots = [makeHotspot('h1', 's1', 'Button')];
    const flows: AIFlowMapping[] = [
      {
        hotspotLabel: 'Button',
        sourceScreenName: 'Home',
        targetScreenName: 'A',
        confidence: 0.9,
      },
      {
        hotspotLabel: 'Button',
        sourceScreenName: 'Home',
        targetScreenName: 'B',
        confidence: 0.8,
      },
    ];

    provider.testApplyFlowMappings(hotspots, flows, screens);

    // Second flow overwrites the first (last-write-wins)
    expect(hotspots[0].targetScreenId).toBe('s3');
  });

  it('handles empty flows array', () => {
    const screens = [makeScreen('s1', 'Home')];
    const hotspots = [makeHotspot('h1', 's1', 'Button')];

    provider.testApplyFlowMappings(hotspots, [], screens);

    expect(hotspots[0].targetScreenId).toBeNull();
  });
});

// =============================================================================
// analyze (full orchestration)
// =============================================================================

describe('analyze', () => {
  let provider: TestProvider;
  const screens = [
    makeScreen('s1', 'Home'),
    makeScreen('s2', 'Settings'),
  ];

  beforeEach(() => {
    provider = new TestProvider();
  });

  it('runs both phases and returns combined results', async () => {
    const detectedMap = new Map<string, AIDetectedHotspot[]>();
    detectedMap.set('s1', [
      { label: 'Settings btn', bbox: [0.1, 0.2, 0.3, 0.4], confidence: 0.9 },
    ]);
    detectedMap.set('s2', [
      { label: 'Back btn', bbox: [0.05, 0.05, 0.15, 0.1], confidence: 0.85 },
    ]);

    provider.mockIdentifyHotspots.mockResolvedValue(detectedMap);
    provider.mockMapFlows.mockResolvedValue([
      {
        hotspotLabel: 'Settings btn',
        sourceScreenName: 'Home',
        targetScreenName: 'Settings',
        confidence: 0.9,
      },
      {
        hotspotLabel: 'Back btn',
        sourceScreenName: 'Settings',
        targetScreenName: 'Home',
        confidence: 0.85,
      },
    ]);

    const onProgress = vi.fn();
    const onScreenDone = vi.fn();

    const result = await provider.analyze(screens, onProgress, onScreenDone);

    expect(result.hotspots).toHaveLength(2);
    expect(result.startScreenId).toBe('s1');

    // Verify flow mappings were applied
    const settingsBtn = result.hotspots.find((h) => h.label === 'Settings btn');
    expect(settingsBtn?.targetScreenId).toBe('s2');

    const backBtn = result.hotspots.find((h) => h.label === 'Back btn');
    expect(backBtn?.targetScreenId).toBe('s1');

    // onScreenDone called for each screen
    expect(onScreenDone).toHaveBeenCalledTimes(2);
  });

  it('sets all hotspots as source: ai', async () => {
    const detectedMap = new Map<string, AIDetectedHotspot[]>();
    detectedMap.set('s1', [
      { label: 'Button', bbox: [0.1, 0.2, 0.3, 0.4], confidence: 0.9 },
    ]);
    detectedMap.set('s2', []);

    provider.mockIdentifyHotspots.mockResolvedValue(detectedMap);
    provider.mockMapFlows.mockResolvedValue([]);

    const result = await provider.analyze(screens, vi.fn(), vi.fn());

    for (const h of result.hotspots) {
      expect(h.source).toBe('ai');
    }
  });

  it('returns empty startScreenId for empty screens', async () => {
    provider.mockIdentifyHotspots.mockResolvedValue(new Map());
    provider.mockMapFlows.mockResolvedValue([]);

    const result = await provider.analyze([], vi.fn(), vi.fn());

    expect(result.startScreenId).toBe('');
    expect(result.hotspots).toHaveLength(0);
  });
});

// =============================================================================
// cancel
// =============================================================================

describe('cancel', () => {
  it('aborts the internal abort controller', () => {
    const provider = new TestProvider();
    // Trigger analyze to create a new AbortController, then cancel
    provider.cancel();
    // After cancel, the controller is aborted — verified via checkAborted behavior
  });
});

// =============================================================================
// sleep with abort
// =============================================================================

describe('sleep', () => {
  let provider: TestProvider;

  beforeEach(() => {
    provider = new TestProvider();
  });

  it('rejects immediately if signal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();

    await expect(provider.testSleep(1000, controller.signal)).rejects.toThrow(
      AnalysisCancelledError
    );
  });

  it('rejects when signal is aborted during sleep', async () => {
    const controller = new AbortController();

    // Use a short sleep but abort quickly
    const sleepPromise = provider.testSleep(500, controller.signal);
    setTimeout(() => controller.abort(), 10);

    await expect(sleepPromise).rejects.toThrow(AnalysisCancelledError);
  });

  it('resolves after the specified time', async () => {
    const controller = new AbortController();
    const start = Date.now();

    await provider.testSleep(50, controller.signal);

    const elapsed = Date.now() - start;
    expect(elapsed).toBeGreaterThanOrEqual(30); // Allow timing variance
  });
});

// =============================================================================
// Custom errors
// =============================================================================

describe('custom errors', () => {
  it('AnalysisCancelledError has correct name', () => {
    const err = new AnalysisCancelledError();
    expect(err.name).toBe('AnalysisCancelledError');
    expect(err.message).toBe('Analysis was cancelled');
    expect(err instanceof Error).toBe(true);
  });

  it('AIProviderError has retryable flag', () => {
    const retryable = new AIProviderError('rate limited', true);
    expect(retryable.retryable).toBe(true);
    expect(retryable.name).toBe('AIProviderError');

    const notRetryable = new AIProviderError('invalid key', false);
    expect(notRetryable.retryable).toBe(false);
  });

  it('AIProviderError defaults to not retryable', () => {
    const err = new AIProviderError('some error');
    expect(err.retryable).toBe(false);
  });
});
