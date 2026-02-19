// =============================================================================
// Gemini Provider — Google Gemini AI integration for hotspot detection & flows.
// Uses @google/genai SDK with native box_2d support.
// =============================================================================

import { GoogleGenAI } from '@google/genai';
import pLimit from 'p-limit';
import type {
  AIProviderConfig,
  ScreenData,
  AIDetectedHotspot,
  AIFlowMapping,
} from '../../shared/types';
import {
  parseHotspotDetectionResponse,
  parseFlowMappingResponse,
  normalizeGeminiBbox,
} from '../../shared/schemas';
import {
  AIProvider,
  AIProviderError,
  type ProgressCallback,
} from './provider';
import { buildHotspotPrompt, buildFlowPrompt } from './prompts';
import type { ScreenHotspotSummary } from './prompts';
import { processImageForProvider } from './image-utils';

const DEFAULT_MODEL = 'gemini-2.5-flash';
const MAX_IMAGES_PER_REQUEST = 10;
const DEFAULT_CONCURRENCY = 3;

export class GeminiProvider extends AIProvider {
  private client: GoogleGenAI;
  private model: string;

  constructor(config: AIProviderConfig) {
    super(config);
    this.client = new GoogleGenAI({ apiKey: config.apiKey });
    this.model = config.model ?? DEFAULT_MODEL;
  }

  async validateKey(): Promise<boolean> {
    try {
      // Lightweight call: list models to verify API key
      await this.client.models.generateContent({
        model: this.model,
        contents: [{ role: 'user', parts: [{ text: 'Say "ok"' }] }],
        config: { maxOutputTokens: 5 },
      });
      return true;
    } catch {
      return false;
    }
  }

  protected async identifyHotspots(
    screens: ScreenData[],
    onProgress: ProgressCallback,
    signal: AbortSignal
  ): Promise<Map<string, AIDetectedHotspot[]>> {
    const results = new Map<string, AIDetectedHotspot[]>();
    const limit = pLimit(DEFAULT_CONCURRENCY);
    const batches = this.batchScreens(screens, MAX_IMAGES_PER_REQUEST);
    let completedScreens = 0;

    const tasks = batches.map((batch, batchIdx) =>
      limit(async () => {
        this.checkAborted();

        const batchResults = await this.withRetry(
          () => this.detectHotspotsBatch(batch, signal),
          signal
        );

        // Distribute results to individual screens
        for (const [screenId, hotspots] of batchResults) {
          results.set(screenId, hotspots);
          completedScreens++;
          onProgress({
            screenId,
            phase: 'detecting',
            percent: Math.round((completedScreens / screens.length) * 100),
            message: `Detecting elements ${completedScreens}/${screens.length}...`,
          });
        }
      })
    );

    await Promise.all(tasks);
    return results;
  }

  protected async mapFlows(
    screens: ScreenData[],
    hotspotSummary: ScreenHotspotSummary[],
    onProgress: ProgressCallback,
    signal: AbortSignal
  ): Promise<AIFlowMapping[]> {
    onProgress({
      screenId: '',
      phase: 'mapping',
      percent: 0,
      message: 'Mapping navigation flows...',
    });

    const screenNames = screens.map((s) => s.name);
    const prompt = buildFlowPrompt(screenNames, hotspotSummary);

    const result = await this.withRetry(async () => {
      const response = await this.client.models.generateContent({
        model: this.model,
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        config: {
          responseMimeType: 'application/json',
        },
      });

      const text = response.text ?? '';
      const json = this.extractJson(text);
      return parseFlowMappingResponse(json);
    }, signal);

    onProgress({
      screenId: '',
      phase: 'mapping',
      percent: 100,
      message: 'Flow mapping complete',
    });

    if (result.errors.length > 0) {
      console.warn('Flow mapping parse errors:', result.errors);
    }

    return result.flows;
  }

  // ---- Private Helpers ----

  /**
   * Detect hotspots for a batch of screens in a single API call.
   * Returns a Map of screenId → detected hotspots.
   */
  private async detectHotspotsBatch(
    batch: ScreenData[],
    signal: AbortSignal
  ): Promise<Map<string, AIDetectedHotspot[]>> {
    const results = new Map<string, AIDetectedHotspot[]>();

    // Process each screen individually for cleaner results
    // (multi-image prompts can confuse bbox attribution)
    for (const screen of batch) {
      this.checkAborted();

      const image = await processImageForProvider(
        screen.filePath,
        'gemini'
      );

      const prompt = buildHotspotPrompt([screen.name]);

      const response = await this.client.models.generateContent({
        model: this.model,
        contents: [
          {
            role: 'user',
            parts: [
              {
                inlineData: {
                  mimeType: image.mimeType,
                  data: image.base64,
                },
              },
              { text: prompt },
            ],
          },
        ],
        config: {
          responseMimeType: 'application/json',
        },
      });

      const text = response.text ?? '';

      try {
        const json = this.extractJson(text);
        const parsed = this.normalizeGeminiResponse(json);
        const { hotspots, errors } = parseHotspotDetectionResponse(parsed);

        if (errors.length > 0) {
          console.warn(
            `Parse errors for screen "${screen.name}":`,
            errors
          );
        }

        results.set(
          screen.id,
          hotspots.map((h) => ({
            label: h.label,
            bbox: h.bbox as [number, number, number, number],
            confidence: h.confidence,
          }))
        );
      } catch (error) {
        console.error(
          `Failed to parse hotspots for screen "${screen.name}":`,
          error
        );
        results.set(screen.id, []);
      }
    }

    return results;
  }

  /**
   * Normalize Gemini's response format.
   * Gemini may return bboxes in [y_min, x_min, y_max, x_max] 0-1000 format (box_2d).
   * Convert to our standard [x1, y1, x2, y2] 0-1 format.
   */
  private normalizeGeminiResponse(raw: unknown): unknown {
    if (!raw || typeof raw !== 'object') return raw;

    const obj = raw as Record<string, unknown>;
    if (!Array.isArray(obj.hotspots)) return raw;

    return {
      ...obj,
      hotspots: (obj.hotspots as unknown[]).map((h) => {
        if (!h || typeof h !== 'object') return h;
        const hotspot = h as Record<string, unknown>;
        const bbox = hotspot.bbox;

        if (!Array.isArray(bbox) || bbox.length !== 4) return h;

        // Detect Gemini's 0-1000 scale: if any value > 1, assume Gemini format
        const isGeminiScale = (bbox as number[]).some((v) => v > 1);

        if (isGeminiScale) {
          return {
            ...hotspot,
            bbox: normalizeGeminiBbox(bbox as [number, number, number, number]),
          };
        }

        return h;
      }),
    };
  }

  /**
   * Split screens into batches of maxSize.
   */
  private batchScreens(
    screens: ScreenData[],
    maxSize: number
  ): ScreenData[][] {
    const batches: ScreenData[][] = [];
    for (let i = 0; i < screens.length; i += maxSize) {
      batches.push(screens.slice(i, i + maxSize));
    }
    return batches;
  }
}
