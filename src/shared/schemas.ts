// =============================================================================
// Zod Schemas — Runtime validation for AI responses and project files.
// These must stay in sync with the types in types.ts.
// =============================================================================

import { z } from 'zod';

// -----------------------------------------------------------------------------
// Primitives
// -----------------------------------------------------------------------------

/** Bounding box: [x1, y1, x2, y2] normalized 0-1 with x1<x2, y1<y2 */
export const bboxSchema = z
  .tuple([z.number(), z.number(), z.number(), z.number()])
  .refine(([x1, y1, x2, y2]) => x1 >= 0 && y1 >= 0 && x2 <= 1 && y2 <= 1, {
    message: 'Bbox values must be in range [0, 1]',
  })
  .refine(([x1, _y1, x2]) => x1 < x2, {
    message: 'Bbox x1 must be less than x2',
  })
  .refine(([_x1, y1, _x2, y2]) => y1 < y2, {
    message: 'Bbox y1 must be less than y2',
  });

export const aiProviderTypeSchema = z.enum(['claude', 'openai', 'gemini']);

/** Minimum confidence threshold — detections below this are dropped */
export const CONFIDENCE_THRESHOLD = 0.3;

// -----------------------------------------------------------------------------
// AI Hotspot Detection Response
// -----------------------------------------------------------------------------

export const aiDetectedHotspotSchema = z.object({
  label: z.string().min(1),
  bbox: bboxSchema,
  confidence: z.number().min(0).max(1),
});

export const aiHotspotDetectionResponseSchema = z.object({
  hotspots: z.array(aiDetectedHotspotSchema),
});

/**
 * Parse and validate an AI hotspot detection response.
 * Filters out hotspots below the confidence threshold.
 * Returns validated hotspots and any parsing errors.
 */
export function parseHotspotDetectionResponse(raw: unknown): {
  hotspots: z.infer<typeof aiDetectedHotspotSchema>[];
  errors: string[];
} {
  const errors: string[] = [];

  // First, try parsing the entire response
  const parsed = aiHotspotDetectionResponseSchema.safeParse(raw);
  if (parsed.success) {
    return {
      hotspots: parsed.data.hotspots.filter(
        (h) => h.confidence >= CONFIDENCE_THRESHOLD
      ),
      errors,
    };
  }

  // If full parse failed, try to salvage individual hotspots
  // (graceful degradation: show what we can)
  if (
    raw &&
    typeof raw === 'object' &&
    'hotspots' in raw &&
    Array.isArray((raw as Record<string, unknown>).hotspots)
  ) {
    const validHotspots: z.infer<typeof aiDetectedHotspotSchema>[] = [];
    for (const item of (raw as Record<string, unknown>).hotspots as unknown[]) {
      const result = aiDetectedHotspotSchema.safeParse(item);
      if (result.success) {
        if (result.data.confidence >= CONFIDENCE_THRESHOLD) {
          validHotspots.push(result.data);
        }
      } else {
        errors.push(
          `Invalid hotspot: ${result.error.issues.map((i) => i.message).join(', ')}`
        );
      }
    }
    return { hotspots: validHotspots, errors };
  }

  errors.push(`Failed to parse hotspot response: ${parsed.error.message}`);
  return { hotspots: [], errors };
}

// -----------------------------------------------------------------------------
// AI Flow Mapping Response
// -----------------------------------------------------------------------------

export const aiFlowMappingSchema = z.object({
  hotspotLabel: z.string().min(1),
  sourceScreenName: z.string().min(1),
  targetScreenName: z.string().min(1),
  confidence: z.number().min(0).max(1),
  reasoning: z.string().optional(),
});

export const aiFlowMappingResponseSchema = z.object({
  flows: z.array(aiFlowMappingSchema),
});

/**
 * Parse and validate an AI flow mapping response.
 * Filters out flows below the confidence threshold.
 * Returns validated flows and any parsing errors.
 */
export function parseFlowMappingResponse(raw: unknown): {
  flows: z.infer<typeof aiFlowMappingSchema>[];
  errors: string[];
} {
  const errors: string[] = [];

  const parsed = aiFlowMappingResponseSchema.safeParse(raw);
  if (parsed.success) {
    return {
      flows: parsed.data.flows.filter(
        (f) => f.confidence >= CONFIDENCE_THRESHOLD
      ),
      errors,
    };
  }

  // Graceful degradation: salvage individual flow mappings
  if (
    raw &&
    typeof raw === 'object' &&
    'flows' in raw &&
    Array.isArray((raw as Record<string, unknown>).flows)
  ) {
    const validFlows: z.infer<typeof aiFlowMappingSchema>[] = [];
    for (const item of (raw as Record<string, unknown>).flows as unknown[]) {
      const result = aiFlowMappingSchema.safeParse(item);
      if (result.success) {
        if (result.data.confidence >= CONFIDENCE_THRESHOLD) {
          validFlows.push(result.data);
        }
      } else {
        errors.push(
          `Invalid flow: ${result.error.issues.map((i) => i.message).join(', ')}`
        );
      }
    }
    return { flows: validFlows, errors };
  }

  errors.push(`Failed to parse flow response: ${parsed.error.message}`);
  return { flows: [], errors };
}

// -----------------------------------------------------------------------------
// Gemini Bbox Normalization
// -----------------------------------------------------------------------------

/**
 * Convert Gemini's [y_min, x_min, y_max, x_max] (0-1000 scale)
 * to our standard [x1, y1, x2, y2] (0-1 scale).
 */
export function normalizeGeminiBbox(
  geminiBbox: [number, number, number, number]
): [number, number, number, number] {
  const [yMin, xMin, yMax, xMax] = geminiBbox;
  return [xMin / 1000, yMin / 1000, xMax / 1000, yMax / 1000];
}

// -----------------------------------------------------------------------------
// Project File Validation
// -----------------------------------------------------------------------------

export const screenDataSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  filePath: z.string().min(1),
  width: z.number().positive(),
  height: z.number().positive(),
  order: z.number().int().min(0),
  thumbnailDataUrl: z.string().optional(),
});

export const hotspotSchema = z.object({
  id: z.string().min(1),
  screenId: z.string().min(1),
  label: z.string().min(1),
  bbox: bboxSchema,
  targetScreenId: z.string().nullable(),
  confidence: z.number().min(0).max(1),
  source: z.enum(['ai', 'manual']),
});

export const projectSettingsSchema = z.object({
  provider: aiProviderTypeSchema,
});

export const prototypeProjectSchema = z.object({
  version: z.literal(1),
  screens: z.array(screenDataSchema),
  hotspots: z.array(hotspotSchema),
  startScreenId: z.string(),
  settings: projectSettingsSchema,
});
