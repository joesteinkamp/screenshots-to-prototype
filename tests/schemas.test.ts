import { describe, it, expect } from 'vitest';
import {
  bboxSchema,
  aiDetectedHotspotSchema,
  aiHotspotDetectionResponseSchema,
  aiFlowMappingSchema,
  aiFlowMappingResponseSchema,
  parseHotspotDetectionResponse,
  parseFlowMappingResponse,
  normalizeGeminiBbox,
  prototypeProjectSchema,
  CONFIDENCE_THRESHOLD,
} from '../src/shared/schemas';

// =============================================================================
// Bbox Schema
// =============================================================================

describe('bboxSchema', () => {
  it('accepts a valid bbox', () => {
    const result = bboxSchema.safeParse([0.1, 0.2, 0.5, 0.8]);
    expect(result.success).toBe(true);
  });

  it('accepts boundary values [0, 0, 1, 1]', () => {
    const result = bboxSchema.safeParse([0, 0, 1, 1]);
    expect(result.success).toBe(true);
  });

  it('accepts very small bbox', () => {
    const result = bboxSchema.safeParse([0.001, 0.001, 0.002, 0.002]);
    expect(result.success).toBe(true);
  });

  it('rejects bbox where x1 >= x2', () => {
    const result = bboxSchema.safeParse([0.5, 0.2, 0.3, 0.8]);
    expect(result.success).toBe(false);
  });

  it('rejects bbox where x1 == x2', () => {
    const result = bboxSchema.safeParse([0.5, 0.2, 0.5, 0.8]);
    expect(result.success).toBe(false);
  });

  it('rejects bbox where y1 >= y2', () => {
    const result = bboxSchema.safeParse([0.1, 0.8, 0.5, 0.2]);
    expect(result.success).toBe(false);
  });

  it('rejects bbox where y1 == y2', () => {
    const result = bboxSchema.safeParse([0.1, 0.5, 0.5, 0.5]);
    expect(result.success).toBe(false);
  });

  it('rejects negative values', () => {
    const result = bboxSchema.safeParse([-0.1, 0.2, 0.5, 0.8]);
    expect(result.success).toBe(false);
  });

  it('rejects values greater than 1', () => {
    const result = bboxSchema.safeParse([0.1, 0.2, 1.1, 0.8]);
    expect(result.success).toBe(false);
  });

  it('rejects non-4-tuple', () => {
    const result = bboxSchema.safeParse([0.1, 0.2, 0.5]);
    expect(result.success).toBe(false);
  });

  it('rejects non-numeric values', () => {
    const result = bboxSchema.safeParse(['a', 'b', 'c', 'd']);
    expect(result.success).toBe(false);
  });

  it('rejects all zeros (x1 == x2)', () => {
    const result = bboxSchema.safeParse([0, 0, 0, 0]);
    expect(result.success).toBe(false);
  });
});

// =============================================================================
// AI Hotspot Detection Response
// =============================================================================

describe('aiDetectedHotspotSchema', () => {
  it('accepts a valid hotspot', () => {
    const result = aiDetectedHotspotSchema.safeParse({
      label: 'Settings button',
      bbox: [0.1, 0.2, 0.3, 0.4],
      confidence: 0.95,
    });
    expect(result.success).toBe(true);
  });

  it('rejects empty label', () => {
    const result = aiDetectedHotspotSchema.safeParse({
      label: '',
      bbox: [0.1, 0.2, 0.3, 0.4],
      confidence: 0.95,
    });
    expect(result.success).toBe(false);
  });

  it('rejects confidence > 1', () => {
    const result = aiDetectedHotspotSchema.safeParse({
      label: 'Button',
      bbox: [0.1, 0.2, 0.3, 0.4],
      confidence: 1.5,
    });
    expect(result.success).toBe(false);
  });

  it('rejects confidence < 0', () => {
    const result = aiDetectedHotspotSchema.safeParse({
      label: 'Button',
      bbox: [0.1, 0.2, 0.3, 0.4],
      confidence: -0.1,
    });
    expect(result.success).toBe(false);
  });

  it('accepts confidence exactly 0', () => {
    const result = aiDetectedHotspotSchema.safeParse({
      label: 'Button',
      bbox: [0.1, 0.2, 0.3, 0.4],
      confidence: 0,
    });
    expect(result.success).toBe(true);
  });

  it('accepts confidence exactly 1', () => {
    const result = aiDetectedHotspotSchema.safeParse({
      label: 'Button',
      bbox: [0.1, 0.2, 0.3, 0.4],
      confidence: 1,
    });
    expect(result.success).toBe(true);
  });
});

// =============================================================================
// parseHotspotDetectionResponse
// =============================================================================

describe('parseHotspotDetectionResponse', () => {
  it('parses a valid response with multiple hotspots', () => {
    const { hotspots, errors } = parseHotspotDetectionResponse({
      hotspots: [
        { label: 'Button A', bbox: [0.1, 0.2, 0.3, 0.4], confidence: 0.9 },
        { label: 'Button B', bbox: [0.5, 0.6, 0.7, 0.8], confidence: 0.8 },
      ],
    });
    expect(hotspots).toHaveLength(2);
    expect(errors).toHaveLength(0);
  });

  it('filters out hotspots below confidence threshold', () => {
    const { hotspots, errors } = parseHotspotDetectionResponse({
      hotspots: [
        { label: 'High', bbox: [0.1, 0.2, 0.3, 0.4], confidence: 0.9 },
        { label: 'Low', bbox: [0.5, 0.6, 0.7, 0.8], confidence: 0.1 },
        { label: 'Borderline below', bbox: [0.1, 0.1, 0.2, 0.2], confidence: 0.29 },
      ],
    });
    expect(hotspots).toHaveLength(1);
    expect(hotspots[0].label).toBe('High');
    expect(errors).toHaveLength(0);
  });

  it('keeps hotspot at exactly the confidence threshold', () => {
    const { hotspots } = parseHotspotDetectionResponse({
      hotspots: [
        { label: 'Exact threshold', bbox: [0.1, 0.2, 0.3, 0.4], confidence: CONFIDENCE_THRESHOLD },
      ],
    });
    expect(hotspots).toHaveLength(1);
  });

  it('returns empty array for empty hotspots list', () => {
    const { hotspots, errors } = parseHotspotDetectionResponse({
      hotspots: [],
    });
    expect(hotspots).toHaveLength(0);
    expect(errors).toHaveLength(0);
  });

  // Graceful degradation tests

  it('salvages valid hotspots from a partially invalid response', () => {
    const { hotspots, errors } = parseHotspotDetectionResponse({
      hotspots: [
        { label: 'Valid', bbox: [0.1, 0.2, 0.3, 0.4], confidence: 0.9 },
        { label: '', bbox: [0.5, 0.6, 0.7, 0.8], confidence: 0.8 }, // invalid: empty label
        { label: 'Also valid', bbox: [0.2, 0.3, 0.4, 0.5], confidence: 0.7 },
      ],
    });
    expect(hotspots).toHaveLength(2);
    expect(hotspots[0].label).toBe('Valid');
    expect(hotspots[1].label).toBe('Also valid');
    expect(errors.length).toBeGreaterThan(0);
  });

  it('salvages valid hotspots when one has an invalid bbox', () => {
    const { hotspots, errors } = parseHotspotDetectionResponse({
      hotspots: [
        { label: 'Good', bbox: [0.1, 0.2, 0.3, 0.4], confidence: 0.9 },
        { label: 'Bad bbox', bbox: [0.9, 0.2, 0.1, 0.4], confidence: 0.9 }, // x1 > x2
      ],
    });
    expect(hotspots).toHaveLength(1);
    expect(hotspots[0].label).toBe('Good');
    expect(errors.length).toBeGreaterThan(0);
  });

  it('returns empty with errors for completely invalid input', () => {
    const { hotspots, errors } = parseHotspotDetectionResponse('not an object');
    expect(hotspots).toHaveLength(0);
    expect(errors.length).toBeGreaterThan(0);
  });

  it('returns empty with errors for null input', () => {
    const { hotspots, errors } = parseHotspotDetectionResponse(null);
    expect(hotspots).toHaveLength(0);
    expect(errors.length).toBeGreaterThan(0);
  });

  it('returns empty with errors for missing hotspots key', () => {
    const { hotspots, errors } = parseHotspotDetectionResponse({ elements: [] });
    expect(hotspots).toHaveLength(0);
    expect(errors.length).toBeGreaterThan(0);
  });

  it('handles hotspots array with non-object items during salvage', () => {
    const { hotspots, errors } = parseHotspotDetectionResponse({
      hotspots: [
        'not an object',
        42,
        { label: 'Survivor', bbox: [0.1, 0.2, 0.3, 0.4], confidence: 0.9 },
      ],
    });
    expect(hotspots).toHaveLength(1);
    expect(hotspots[0].label).toBe('Survivor');
    expect(errors.length).toBe(2);
  });

  it('filters low-confidence during salvage mode too', () => {
    const { hotspots } = parseHotspotDetectionResponse({
      hotspots: [
        { label: 'Low during salvage', bbox: [0.1, 0.2, 0.3, 0.4], confidence: 0.1 },
        null, // triggers salvage mode
      ],
    });
    expect(hotspots).toHaveLength(0);
  });
});

// =============================================================================
// parseFlowMappingResponse
// =============================================================================

describe('parseFlowMappingResponse', () => {
  it('parses a valid flow mapping response', () => {
    const { flows, errors } = parseFlowMappingResponse({
      flows: [
        {
          hotspotLabel: 'Settings button',
          sourceScreenName: 'Home',
          targetScreenName: 'Settings',
          confidence: 0.9,
          reasoning: 'Button labeled Settings navigates to Settings screen',
        },
      ],
    });
    expect(flows).toHaveLength(1);
    expect(errors).toHaveLength(0);
  });

  it('filters low-confidence flows', () => {
    const { flows } = parseFlowMappingResponse({
      flows: [
        {
          hotspotLabel: 'High',
          sourceScreenName: 'A',
          targetScreenName: 'B',
          confidence: 0.8,
        },
        {
          hotspotLabel: 'Low',
          sourceScreenName: 'A',
          targetScreenName: 'C',
          confidence: 0.1,
        },
      ],
    });
    expect(flows).toHaveLength(1);
    expect(flows[0].hotspotLabel).toBe('High');
  });

  it('accepts flows without optional reasoning', () => {
    const { flows, errors } = parseFlowMappingResponse({
      flows: [
        {
          hotspotLabel: 'Button',
          sourceScreenName: 'A',
          targetScreenName: 'B',
          confidence: 0.9,
        },
      ],
    });
    expect(flows).toHaveLength(1);
    expect(errors).toHaveLength(0);
  });

  it('salvages valid flows from partially invalid response', () => {
    const { flows, errors } = parseFlowMappingResponse({
      flows: [
        {
          hotspotLabel: 'Valid',
          sourceScreenName: 'A',
          targetScreenName: 'B',
          confidence: 0.9,
        },
        {
          hotspotLabel: '', // invalid: empty
          sourceScreenName: 'A',
          targetScreenName: 'B',
          confidence: 0.9,
        },
      ],
    });
    expect(flows).toHaveLength(1);
    expect(flows[0].hotspotLabel).toBe('Valid');
    expect(errors.length).toBeGreaterThan(0);
  });

  it('returns empty with errors for completely invalid input', () => {
    const { flows, errors } = parseFlowMappingResponse(42);
    expect(flows).toHaveLength(0);
    expect(errors.length).toBeGreaterThan(0);
  });
});

// =============================================================================
// Gemini Bbox Normalization
// =============================================================================

describe('normalizeGeminiBbox', () => {
  it('converts Gemini [yMin, xMin, yMax, xMax] 0-1000 to [x1, y1, x2, y2] 0-1', () => {
    // Gemini: [yMin=100, xMin=200, yMax=500, xMax=800]
    // Our:    [x1=200/1000, y1=100/1000, x2=800/1000, y2=500/1000]
    //       = [0.2, 0.1, 0.8, 0.5]
    const result = normalizeGeminiBbox([100, 200, 500, 800]);
    expect(result).toEqual([0.2, 0.1, 0.8, 0.5]);
  });

  it('handles origin corner [0, 0, 1000, 1000]', () => {
    const result = normalizeGeminiBbox([0, 0, 1000, 1000]);
    expect(result).toEqual([0, 0, 1, 1]);
  });

  it('handles zeros', () => {
    const result = normalizeGeminiBbox([0, 0, 0, 0]);
    expect(result).toEqual([0, 0, 0, 0]);
  });

  it('correctly swaps x and y axes', () => {
    // This is the critical axis-swap test:
    // Gemini format is [y_min, x_min, y_max, x_max]
    // Our format is [x1, y1, x2, y2]
    // So y_min becomes y1, x_min becomes x1, etc.
    const gemini: [number, number, number, number] = [300, 100, 700, 500];
    const [x1, y1, x2, y2] = normalizeGeminiBbox(gemini);

    // x values come from positions 1,3 (xMin=100, xMax=500)
    expect(x1).toBeCloseTo(0.1);
    expect(x2).toBeCloseTo(0.5);
    // y values come from positions 0,2 (yMin=300, yMax=700)
    expect(y1).toBeCloseTo(0.3);
    expect(y2).toBeCloseTo(0.7);
  });

  it('produces valid bbox output (x1 < x2, y1 < y2) for valid Gemini input', () => {
    // Gemini guarantees yMin < yMax and xMin < xMax
    const result = normalizeGeminiBbox([100, 200, 600, 900]);
    const [x1, y1, x2, y2] = result;
    expect(x1).toBeLessThan(x2);
    expect(y1).toBeLessThan(y2);
  });

  it('handles small precision values', () => {
    const result = normalizeGeminiBbox([1, 1, 2, 2]);
    expect(result).toEqual([0.001, 0.001, 0.002, 0.002]);
  });

  it('result passes bboxSchema validation for valid input', () => {
    const result = normalizeGeminiBbox([100, 200, 500, 800]);
    const validation = bboxSchema.safeParse(result);
    expect(validation.success).toBe(true);
  });
});

// =============================================================================
// Project Schema
// =============================================================================

describe('prototypeProjectSchema', () => {
  const validProject = {
    version: 1,
    screens: [
      {
        id: 'screen-1',
        name: 'Home',
        filePath: '/path/to/home.png',
        width: 1920,
        height: 1080,
        order: 0,
      },
    ],
    hotspots: [
      {
        id: 'hotspot-1',
        screenId: 'screen-1',
        label: 'Settings',
        bbox: [0.1, 0.2, 0.3, 0.4] as [number, number, number, number],
        targetScreenId: null,
        confidence: 0.9,
        source: 'ai' as const,
      },
    ],
    startScreenId: 'screen-1',
    settings: { provider: 'gemini' as const },
  };

  it('accepts a valid project', () => {
    const result = prototypeProjectSchema.safeParse(validProject);
    expect(result.success).toBe(true);
  });

  it('rejects wrong version number', () => {
    const result = prototypeProjectSchema.safeParse({ ...validProject, version: 2 });
    expect(result.success).toBe(false);
  });

  it('rejects invalid provider', () => {
    const result = prototypeProjectSchema.safeParse({
      ...validProject,
      settings: { provider: 'dalle' },
    });
    expect(result.success).toBe(false);
  });

  it('accepts project with empty screens and hotspots', () => {
    const result = prototypeProjectSchema.safeParse({
      ...validProject,
      screens: [],
      hotspots: [],
    });
    expect(result.success).toBe(true);
  });

  it('rejects screen with negative width', () => {
    const result = prototypeProjectSchema.safeParse({
      ...validProject,
      screens: [{ ...validProject.screens[0], width: -100 }],
    });
    expect(result.success).toBe(false);
  });

  it('accepts hotspot with null targetScreenId', () => {
    const result = prototypeProjectSchema.safeParse(validProject);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.hotspots[0].targetScreenId).toBeNull();
    }
  });

  it('accepts hotspot with string targetScreenId', () => {
    const result = prototypeProjectSchema.safeParse({
      ...validProject,
      hotspots: [{ ...validProject.hotspots[0], targetScreenId: 'screen-2' }],
    });
    expect(result.success).toBe(true);
  });
});
