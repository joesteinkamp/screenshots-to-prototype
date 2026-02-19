// =============================================================================
// Image Utilities — Resize and encode screenshots via Electron nativeImage.
// No sharp dependency — nativeImage handles all image processing.
// =============================================================================

import { nativeImage } from 'electron';
import { readFile } from 'fs/promises';

/** Provider-specific maximum image dimensions (longest edge) */
export const PROVIDER_MAX_DIMENSIONS: Record<string, number> = {
  claude: 1568,
  openai: 2048,
  gemini: 3072,
};

/** Thumbnail width for sidebar display */
export const THUMBNAIL_WIDTH = 200;

export interface ProcessedImage {
  base64: string;
  mimeType: 'image/png' | 'image/jpeg';
  width: number;
  height: number;
}

/**
 * Read an image file, resize it to fit within maxDimension, and return base64-encoded data.
 * Uses Electron nativeImage for all processing.
 */
export async function processImageForProvider(
  filePath: string,
  provider: string
): Promise<ProcessedImage> {
  const maxDim = PROVIDER_MAX_DIMENSIONS[provider] ?? 2048;
  const buffer = await readFile(filePath);
  const image = nativeImage.createFromBuffer(buffer);

  if (image.isEmpty()) {
    throw new Error(`Failed to load image: ${filePath}`);
  }

  const { width, height } = image.getSize();
  const resized = resizeToFit(image, maxDim);
  const resizedSize = resized.getSize();

  // Use JPEG for photos (smaller), PNG for screenshots with transparency
  // Default to PNG for quality since these are screenshots
  const base64 = resized.toPNG().toString('base64');

  return {
    base64,
    mimeType: 'image/png',
    width: resizedSize.width,
    height: resizedSize.height,
  };
}

/**
 * Generate a small thumbnail for sidebar display.
 */
export async function generateThumbnail(
  filePath: string
): Promise<{ dataUrl: string; width: number; height: number }> {
  const buffer = await readFile(filePath);
  const image = nativeImage.createFromBuffer(buffer);

  if (image.isEmpty()) {
    throw new Error(`Failed to load image: ${filePath}`);
  }

  const { width, height } = image.getSize();
  const scale = THUMBNAIL_WIDTH / width;
  const thumbHeight = Math.round(height * scale);

  const thumbnail = image.resize({
    width: THUMBNAIL_WIDTH,
    height: thumbHeight,
    quality: 'good',
  });

  return {
    dataUrl: thumbnail.toDataURL(),
    width,
    height,
  };
}

/**
 * Resize a nativeImage so its longest edge fits within maxDimension.
 * Returns the original image if it already fits.
 */
function resizeToFit(
  image: Electron.NativeImage,
  maxDimension: number
): Electron.NativeImage {
  const { width, height } = image.getSize();
  const longestEdge = Math.max(width, height);

  if (longestEdge <= maxDimension) {
    return image;
  }

  const scale = maxDimension / longestEdge;
  const newWidth = Math.round(width * scale);
  const newHeight = Math.round(height * scale);

  return image.resize({
    width: newWidth,
    height: newHeight,
    quality: 'best',
  });
}

/**
 * Re-encode an image as JPEG at the specified quality (for export size reduction).
 */
export async function reencodeAsJpeg(
  filePath: string,
  quality: number
): Promise<{ base64: string; mimeType: 'image/jpeg' }> {
  const buffer = await readFile(filePath);
  const image = nativeImage.createFromBuffer(buffer);

  if (image.isEmpty()) {
    throw new Error(`Failed to load image: ${filePath}`);
  }

  const jpegBuffer = image.toJPEG(Math.round(quality));
  return {
    base64: jpegBuffer.toString('base64'),
    mimeType: 'image/jpeg',
  };
}
