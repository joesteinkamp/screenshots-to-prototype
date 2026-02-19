import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock electron nativeImage before importing the module under test
const mockResize = vi.fn();
const mockGetSize = vi.fn();
const mockToPNG = vi.fn();
const mockToJPEG = vi.fn();
const mockToDataURL = vi.fn();
const mockIsEmpty = vi.fn();

const mockImage = {
  getSize: mockGetSize,
  resize: mockResize,
  toPNG: mockToPNG,
  toJPEG: mockToJPEG,
  toDataURL: mockToDataURL,
  isEmpty: mockIsEmpty,
};

vi.mock('electron', () => ({
  nativeImage: {
    createFromBuffer: vi.fn(() => mockImage),
    createFromPath: vi.fn(() => mockImage),
  },
}));

vi.mock('fs/promises', () => ({
  readFile: vi.fn(() => Promise.resolve(Buffer.from('fake-image-data'))),
}));

import { PROVIDER_MAX_DIMENSIONS, THUMBNAIL_WIDTH } from '../src/main/ai/image-utils';

describe('PROVIDER_MAX_DIMENSIONS', () => {
  it('has correct max dimension for Claude (1568)', () => {
    expect(PROVIDER_MAX_DIMENSIONS.claude).toBe(1568);
  });

  it('has correct max dimension for OpenAI (2048)', () => {
    expect(PROVIDER_MAX_DIMENSIONS.openai).toBe(2048);
  });

  it('has correct max dimension for Gemini (3072)', () => {
    expect(PROVIDER_MAX_DIMENSIONS.gemini).toBe(3072);
  });

  it('Claude has the smallest max dimension', () => {
    expect(PROVIDER_MAX_DIMENSIONS.claude).toBeLessThan(PROVIDER_MAX_DIMENSIONS.openai);
    expect(PROVIDER_MAX_DIMENSIONS.openai).toBeLessThan(PROVIDER_MAX_DIMENSIONS.gemini);
  });
});

describe('THUMBNAIL_WIDTH', () => {
  it('is 200px', () => {
    expect(THUMBNAIL_WIDTH).toBe(200);
  });
});

describe('processImageForProvider', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsEmpty.mockReturnValue(false);
    mockGetSize.mockReturnValue({ width: 3000, height: 2000 });
    mockToPNG.mockReturnValue(Buffer.from('png-data'));
    // Make resize return a new mock image with correct chain
    mockResize.mockReturnValue({
      getSize: vi.fn(() => ({ width: 1568, height: 1045 })),
      toPNG: vi.fn(() => Buffer.from('resized-png-data')),
      isEmpty: vi.fn(() => false),
    });
  });

  it('resizes a large image down for Claude (1568px max)', async () => {
    const { processImageForProvider } = await import('../src/main/ai/image-utils');

    const result = await processImageForProvider('/path/to/image.png', 'claude');

    // Should have called resize since 3000 > 1568
    expect(mockResize).toHaveBeenCalled();
    const resizeArgs = mockResize.mock.calls[0][0];
    // Longest edge (3000) should be scaled to 1568
    // Scale = 1568/3000 = 0.5227
    // Width: round(3000 * 0.5227) = 1568
    // Height: round(2000 * 0.5227) = 1045
    expect(resizeArgs.width).toBe(1568);
    expect(resizeArgs.height).toBe(1045);
    expect(result.mimeType).toBe('image/png');
  });

  it('does not resize if image fits within max dimension', async () => {
    mockGetSize.mockReturnValue({ width: 1000, height: 800 });
    // When no resize needed, toPNG is called on original image
    const { processImageForProvider } = await import('../src/main/ai/image-utils');

    await processImageForProvider('/path/to/small.png', 'gemini');

    // Should NOT have called resize since 1000 < 3072
    expect(mockResize).not.toHaveBeenCalled();
  });

  it('throws on empty/corrupt image', async () => {
    mockIsEmpty.mockReturnValue(true);
    const { processImageForProvider } = await import('../src/main/ai/image-utils');

    await expect(
      processImageForProvider('/path/to/corrupt.png', 'gemini')
    ).rejects.toThrow('Failed to load image');
  });

  it('uses 2048 as default for unknown provider', async () => {
    mockGetSize.mockReturnValue({ width: 4000, height: 3000 });
    const resizedMock = {
      getSize: vi.fn(() => ({ width: 2048, height: 1536 })),
      toPNG: vi.fn(() => Buffer.from('resized')),
      isEmpty: vi.fn(() => false),
    };
    mockResize.mockReturnValue(resizedMock);
    const { processImageForProvider } = await import('../src/main/ai/image-utils');

    await processImageForProvider('/path/to/image.png', 'unknown-provider');

    // Should use 2048 default
    const resizeArgs = mockResize.mock.calls[0][0];
    expect(resizeArgs.width).toBe(2048);
  });

  it('handles portrait orientation (height is longest edge)', async () => {
    mockGetSize.mockReturnValue({ width: 1080, height: 3000 });
    const resizedMock = {
      getSize: vi.fn(() => ({ width: 564, height: 1568 })),
      toPNG: vi.fn(() => Buffer.from('resized')),
      isEmpty: vi.fn(() => false),
    };
    mockResize.mockReturnValue(resizedMock);
    const { processImageForProvider } = await import('../src/main/ai/image-utils');

    await processImageForProvider('/path/to/portrait.png', 'claude');

    // Height (3000) is longest edge, should scale to 1568
    // Scale = 1568/3000 = 0.52266...
    // Width: round(1080 * 0.52266) = 564
    // Height: round(3000 * 0.52266) = 1568
    const resizeArgs = mockResize.mock.calls[0][0];
    expect(resizeArgs.height).toBe(1568);
    expect(resizeArgs.width).toBe(564);
  });
});

describe('generateThumbnail', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsEmpty.mockReturnValue(false);
    mockGetSize.mockReturnValue({ width: 1920, height: 1080 });
    mockToDataURL.mockReturnValue('data:image/png;base64,abc123');
    mockResize.mockReturnValue({
      toDataURL: mockToDataURL,
    });
  });

  it('generates thumbnail at 200px width preserving aspect ratio', async () => {
    const { generateThumbnail } = await import('../src/main/ai/image-utils');

    const result = await generateThumbnail('/path/to/screen.png');

    expect(mockResize).toHaveBeenCalled();
    const resizeArgs = mockResize.mock.calls[0][0];
    expect(resizeArgs.width).toBe(200);
    // 1080/1920 * 200 = 112.5 → round = 113
    expect(resizeArgs.height).toBe(113);
    // Returns original dimensions, not thumbnail dimensions
    expect(result.width).toBe(1920);
    expect(result.height).toBe(1080);
    expect(result.dataUrl).toContain('data:image/png');
  });

  it('throws on empty/corrupt image', async () => {
    mockIsEmpty.mockReturnValue(true);
    const { generateThumbnail } = await import('../src/main/ai/image-utils');

    await expect(generateThumbnail('/path/to/corrupt.png')).rejects.toThrow(
      'Failed to load image'
    );
  });
});

describe('reencodeAsJpeg', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsEmpty.mockReturnValue(false);
    mockToJPEG.mockReturnValue(Buffer.from('jpeg-data'));
  });

  it('encodes image as JPEG with specified quality', async () => {
    const { reencodeAsJpeg } = await import('../src/main/ai/image-utils');

    const result = await reencodeAsJpeg('/path/to/image.png', 85);

    expect(mockToJPEG).toHaveBeenCalledWith(85);
    expect(result.mimeType).toBe('image/jpeg');
    expect(result.base64).toBeTruthy();
  });

  it('rounds quality to integer', async () => {
    const { reencodeAsJpeg } = await import('../src/main/ai/image-utils');

    await reencodeAsJpeg('/path/to/image.png', 85.7);

    expect(mockToJPEG).toHaveBeenCalledWith(86);
  });

  it('throws on empty/corrupt image', async () => {
    mockIsEmpty.mockReturnValue(true);
    const { reencodeAsJpeg } = await import('../src/main/ai/image-utils');

    await expect(reencodeAsJpeg('/path/to/corrupt.png', 85)).rejects.toThrow(
      'Failed to load image'
    );
  });
});
