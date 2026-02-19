// =============================================================================
// OpenAI Provider — GPT-4o integration for hotspot detection & flows.
// Uses openai SDK with structured output (json_schema).
// =============================================================================

import OpenAI from 'openai';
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

const DEFAULT_MODEL = 'gpt-4o';
const DEFAULT_CONCURRENCY = 3;

/** JSON schema for structured output — hotspot detection */
const HOTSPOT_JSON_SCHEMA = {
  name: 'hotspot_detection',
  strict: true,
  schema: {
    type: 'object',
    properties: {
      hotspots: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            label: { type: 'string' },
            bbox: {
              type: 'array',
              items: { type: 'number' },
              minItems: 4,
              maxItems: 4,
            },
            confidence: { type: 'number' },
          },
          required: ['label', 'bbox', 'confidence'],
          additionalProperties: false,
        },
      },
    },
    required: ['hotspots'],
    additionalProperties: false,
  },
} as const;

/** JSON schema for structured output — flow mapping */
const FLOW_JSON_SCHEMA = {
  name: 'flow_mapping',
  strict: true,
  schema: {
    type: 'object',
    properties: {
      flows: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            hotspotLabel: { type: 'string' },
            sourceScreenName: { type: 'string' },
            targetScreenName: { type: 'string' },
            confidence: { type: 'number' },
            reasoning: { type: 'string' },
          },
          required: [
            'hotspotLabel',
            'sourceScreenName',
            'targetScreenName',
            'confidence',
            'reasoning',
          ],
          additionalProperties: false,
        },
      },
    },
    required: ['flows'],
    additionalProperties: false,
  },
} as const;

export class OpenAIProvider extends AIProvider {
  private client: OpenAI;
  private model: string;

  constructor(config: AIProviderConfig) {
    super(config);
    this.client = new OpenAI({ apiKey: config.apiKey });
    this.model = config.model ?? DEFAULT_MODEL;
  }

  async validateKey(): Promise<boolean> {
    try {
      await this.client.chat.completions.create({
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
      const response = await this.client.chat.completions.create({
        model: this.model,
        messages: [{ role: 'user', content: prompt }],
        response_format: {
          type: 'json_schema',
          json_schema: FLOW_JSON_SCHEMA,
        },
      });

      const text = response.choices[0]?.message?.content ?? '';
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

  private async detectHotspotsForScreen(
    screen: ScreenData
  ): Promise<AIDetectedHotspot[]> {
    const image = await processImageForProvider(screen.filePath, 'openai');
    const prompt = buildHotspotPrompt([screen.name]);
    const dataUri = `data:${image.mimeType};base64,${image.base64}`;

    const response = await this.client.chat.completions.create({
      model: this.model,
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'image_url',
              image_url: { url: dataUri },
            },
            { type: 'text', text: prompt },
          ],
        },
      ],
      response_format: {
        type: 'json_schema',
        json_schema: HOTSPOT_JSON_SCHEMA,
      },
    });

    const text = response.choices[0]?.message?.content ?? '';

    try {
      const json = this.extractJson(text);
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
