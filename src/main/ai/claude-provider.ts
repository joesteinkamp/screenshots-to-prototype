// =============================================================================
// Claude Provider — Anthropic Claude integration for hotspot detection & flows.
// Uses @anthropic-ai/sdk with base64 image blocks.
// =============================================================================

import Anthropic from '@anthropic-ai/sdk';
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
} from '../../shared/schemas';
import {
  AIProvider,
  type ProgressCallback,
} from './provider';
import { buildHotspotPrompt, buildFlowPrompt } from './prompts';
import type { ScreenHotspotSummary } from './prompts';
import { processImageForProvider } from './image-utils';

const DEFAULT_MODEL = 'claude-sonnet-4-20250514';
const DEFAULT_CONCURRENCY = 3;

export class ClaudeProvider extends AIProvider {
  private client: Anthropic;
  private model: string;

  constructor(config: AIProviderConfig) {
    super(config);
    this.client = new Anthropic({ apiKey: config.apiKey });
    this.model = config.model ?? DEFAULT_MODEL;
  }

  async validateKey(): Promise<boolean> {
    try {
      await this.client.messages.create({
        model: this.model,
        max_tokens: 5,
        messages: [{ role: 'user', content: 'Say "ok"' }],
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
    let completedScreens = 0;

    const tasks = screens.map((screen) =>
      limit(async () => {
        this.checkAborted();

        const hotspots = await this.withRetry(
          () => this.detectHotspotsForScreen(screen),
          signal
        );

        results.set(screen.id, hotspots);
        completedScreens++;
        onProgress({
          screenId: screen.id,
          phase: 'detecting',
          percent: Math.round((completedScreens / screens.length) * 100),
          message: `Detecting elements ${completedScreens}/${screens.length}...`,
        });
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
      const response = await this.client.messages.create({
        model: this.model,
        max_tokens: 4096,
        messages: [{ role: 'user', content: prompt }],
      });

      const textBlock = response.content.find((b) => b.type === 'text');
      if (!textBlock || textBlock.type !== 'text') {
        throw new Error('No text response from Claude');
      }

      const json = this.extractJson(textBlock.text);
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

  private async detectHotspotsForScreen(
    screen: ScreenData
  ): Promise<AIDetectedHotspot[]> {
    const image = await processImageForProvider(screen.filePath, 'claude');
    const prompt = buildHotspotPrompt([screen.name]);

    const response = await this.client.messages.create({
      model: this.model,
      max_tokens: 4096,
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'image',
              source: {
                type: 'base64',
                media_type: image.mimeType,
                data: image.base64,
              },
            },
            { type: 'text', text: prompt },
          ],
        },
      ],
    });

    const textBlock = response.content.find((b) => b.type === 'text');
    if (!textBlock || textBlock.type !== 'text') {
      throw new Error('No text response from Claude');
    }

    try {
      const json = this.extractJson(textBlock.text);
      const { hotspots, errors } = parseHotspotDetectionResponse(json);

      if (errors.length > 0) {
        console.warn(
          `Parse errors for screen "${screen.name}":`,
          errors
        );
      }

      return hotspots.map((h) => ({
        label: h.label,
        bbox: h.bbox as [number, number, number, number],
        confidence: h.confidence,
      }));
    } catch (error) {
      console.error(
        `Failed to parse hotspots for screen "${screen.name}":`,
        error
      );
      return [];
    }
  }
}
