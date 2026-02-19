// =============================================================================
// Abstract AI Provider — Base class and factory for AI analysis providers.
// =============================================================================

import { v4 as uuidv4 } from 'uuid';
import type {
  AIProviderConfig,
  AIProviderType,
  ScreenData,
  Hotspot,
  AIDetectedHotspot,
  AIFlowMapping,
  PrototypeProject,
} from '../../shared/types';
import type { ScreenHotspotSummary } from './prompts';

// -----------------------------------------------------------------------------
// Types
// -----------------------------------------------------------------------------

export interface AIAnalysisResult {
  screens: ScreenData[];
  hotspots: Hotspot[];
  startScreenId: string;
}

export type ProgressCallback = (progress: {
  screenId: string;
  phase: 'detecting' | 'mapping';
  percent: number;
  message: string;
}) => void;

export type ScreenDoneCallback = (result: {
  screenId: string;
  hotspots: Hotspot[];
}) => void;

// -----------------------------------------------------------------------------
// Abstract Provider
// -----------------------------------------------------------------------------

export abstract class AIProvider {
  protected config: AIProviderConfig;
  protected abortController: AbortController;

  constructor(config: AIProviderConfig) {
    this.config = config;
    this.abortController = new AbortController();
  }

  /**
   * Run the full two-phase analysis: hotspot detection, then flow mapping.
   */
  async analyze(
    screens: ScreenData[],
    onProgress: ProgressCallback,
    onScreenDone: ScreenDoneCallback
  ): Promise<AIAnalysisResult> {
    this.abortController = new AbortController();

    // Phase 1: Detect hotspots on each screen
    const allHotspots: Hotspot[] = [];
    const screenHotspotMap = new Map<string, Hotspot[]>();

    const detectedByScreen = await this.identifyHotspots(
      screens,
      onProgress,
      this.abortController.signal
    );

    for (const [screenId, detected] of detectedByScreen) {
      const hotspots = detected.map((h) => this.toHotspot(h, screenId));
      allHotspots.push(...hotspots);
      screenHotspotMap.set(screenId, hotspots);
      onScreenDone({ screenId, hotspots });
    }

    this.checkAborted();

    // Phase 2: Map flows between screens
    const hotspotSummary: ScreenHotspotSummary[] = screens.map((s) => ({
      screenName: s.name,
      hotspotLabels: (screenHotspotMap.get(s.id) ?? []).map((h) => h.label),
    }));

    const flows = await this.mapFlows(
      screens,
      hotspotSummary,
      onProgress,
      this.abortController.signal
    );

    // Apply flow mappings to hotspots
    this.applyFlowMappings(allHotspots, flows, screens);

    return {
      screens,
      hotspots: allHotspots,
      startScreenId: screens[0]?.id ?? '',
    };
  }

  /**
   * Cancel an in-progress analysis.
   */
  cancel(): void {
    this.abortController.abort();
  }

  /**
   * Validate the API key by making a lightweight API call.
   * Returns true if valid, false otherwise.
   */
  abstract validateKey(): Promise<boolean>;

  // ---- Abstract methods for subclasses to implement ----

  /**
   * Phase 1: Identify hotspots on each screen.
   * Returns a Map of screenId → detected hotspots.
   */
  protected abstract identifyHotspots(
    screens: ScreenData[],
    onProgress: ProgressCallback,
    signal: AbortSignal
  ): Promise<Map<string, AIDetectedHotspot[]>>;

  /**
   * Phase 2: Map navigation flows between screens.
   */
  protected abstract mapFlows(
    screens: ScreenData[],
    hotspotSummary: ScreenHotspotSummary[],
    onProgress: ProgressCallback,
    signal: AbortSignal
  ): Promise<AIFlowMapping[]>;

  // ---- Helpers ----

  /** Convert an AI-detected hotspot to a full Hotspot with ID and metadata. */
  protected toHotspot(detected: AIDetectedHotspot, screenId: string): Hotspot {
    return {
      id: uuidv4(),
      screenId,
      label: detected.label,
      bbox: detected.bbox,
      targetScreenId: null,
      confidence: detected.confidence,
      source: 'ai',
    };
  }

  /** Apply flow mappings to hotspots by matching labels and screen names. */
  protected applyFlowMappings(
    hotspots: Hotspot[],
    flows: AIFlowMapping[],
    screens: ScreenData[]
  ): void {
    const screenByName = new Map(screens.map((s) => [s.name.toLowerCase(), s]));

    for (const flow of flows) {
      const sourceScreen = screenByName.get(
        flow.sourceScreenName.toLowerCase()
      );
      const targetScreen = screenByName.get(
        flow.targetScreenName.toLowerCase()
      );

      if (!sourceScreen || !targetScreen) continue;

      // Find the hotspot on the source screen with matching label
      const hotspot = hotspots.find(
        (h) =>
          h.screenId === sourceScreen.id &&
          h.label.toLowerCase() === flow.hotspotLabel.toLowerCase()
      );

      if (hotspot) {
        hotspot.targetScreenId = targetScreen.id;
      }
    }
  }

  /** Throw if analysis was cancelled. */
  protected checkAborted(): void {
    if (this.abortController.signal.aborted) {
      throw new AnalysisCancelledError();
    }
  }

  /**
   * Sleep with abort support. Throws AnalysisCancelledError if aborted during wait.
   */
  protected sleep(ms: number, signal: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
      if (signal.aborted) {
        reject(new AnalysisCancelledError());
        return;
      }
      const timer = setTimeout(resolve, ms);
      const onAbort = () => {
        clearTimeout(timer);
        reject(new AnalysisCancelledError());
      };
      signal.addEventListener('abort', onAbort, { once: true });
    });
  }

  /**
   * Retry a function with exponential backoff on retryable errors.
   */
  protected async withRetry<T>(
    fn: () => Promise<T>,
    signal: AbortSignal,
    maxRetries = 3,
    baseDelayMs = 1000
  ): Promise<T> {
    let lastError: unknown;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      this.checkAborted();
      try {
        return await fn();
      } catch (error) {
        lastError = error;
        if (error instanceof AnalysisCancelledError) throw error;
        if (!this.isRetryableError(error) || attempt === maxRetries) throw error;
        const delay = baseDelayMs * Math.pow(2, attempt);
        await this.sleep(delay, signal);
      }
    }
    throw lastError;
  }

  /** Check if an error is retryable (rate limit, server error, network). */
  protected isRetryableError(error: unknown): boolean {
    if (error instanceof Error) {
      const msg = error.message.toLowerCase();
      // Rate limit
      if (msg.includes('429') || msg.includes('rate limit')) return true;
      // Server errors
      if (msg.includes('500') || msg.includes('502') || msg.includes('503'))
        return true;
      // Network errors
      if (msg.includes('econnreset') || msg.includes('timeout')) return true;
    }
    // Check for status code on error objects from SDKs
    if (error && typeof error === 'object' && 'status' in error) {
      const status = (error as { status: number }).status;
      if (status === 429 || status >= 500) return true;
    }
    return false;
  }

  /**
   * Extract JSON from a text response that may contain markdown fences or extra text.
   * Finds the first { and last } to extract the JSON object.
   */
  protected extractJson(text: string): unknown {
    // Try direct parse first
    try {
      return JSON.parse(text);
    } catch {
      // Fall through
    }

    // Try to find JSON in markdown code fences
    const fenceMatch = text.match(/```(?:json)?\s*\n?([\s\S]*?)\n?\s*```/);
    if (fenceMatch) {
      try {
        return JSON.parse(fenceMatch[1]);
      } catch {
        // Fall through
      }
    }

    // Find first { to last } as fallback
    const firstBrace = text.indexOf('{');
    const lastBrace = text.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      try {
        return JSON.parse(text.slice(firstBrace, lastBrace + 1));
      } catch {
        // Fall through
      }
    }

    throw new Error('Could not extract JSON from AI response');
  }
}

// -----------------------------------------------------------------------------
// Custom Errors
// -----------------------------------------------------------------------------

export class AnalysisCancelledError extends Error {
  constructor() {
    super('Analysis was cancelled');
    this.name = 'AnalysisCancelledError';
  }
}

export class AIProviderError extends Error {
  public retryable: boolean;

  constructor(message: string, retryable = false) {
    super(message);
    this.name = 'AIProviderError';
    this.retryable = retryable;
  }
}

// -----------------------------------------------------------------------------
// Factory
// -----------------------------------------------------------------------------

/**
 * Create an AI provider instance for the given configuration.
 * Lazy-imports provider modules to avoid loading all SDKs upfront.
 */
export async function createProvider(
  config: AIProviderConfig
): Promise<AIProvider> {
  switch (config.provider) {
    case 'gemini': {
      const { GeminiProvider } = await import('./gemini-provider');
      return new GeminiProvider(config);
    }
    case 'claude': {
      const { ClaudeProvider } = await import('./claude-provider');
      return new ClaudeProvider(config);
    }
    case 'openai': {
      const { OpenAIProvider } = await import('./openai-provider');
      return new OpenAIProvider(config);
    }
    default:
      throw new Error(`Unknown AI provider: ${config.provider}`);
  }
}
