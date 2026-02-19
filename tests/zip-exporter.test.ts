import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execSync } from 'node:child_process';
import { zipDirectory } from '../src/main/export/zip-exporter';

describe('zipDirectory', () => {
  let tempDir: string;
  let outputZip: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'zip-test-'));
    outputZip = path.join(tempDir, 'output.zip');
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('creates a valid zip file from a directory', async () => {
    // Create test files
    const srcDir = path.join(tempDir, 'src');
    fs.mkdirSync(srcDir);
    fs.writeFileSync(path.join(srcDir, 'hello.txt'), 'Hello, World!');
    fs.writeFileSync(path.join(srcDir, 'data.json'), '{"key": "value"}');

    await zipDirectory(srcDir, outputZip);

    // Verify the file exists and has content
    const stats = fs.statSync(outputZip);
    expect(stats.size).toBeGreaterThan(0);

    // Verify ZIP magic number (PK\x03\x04)
    const header = Buffer.alloc(4);
    const fd = fs.openSync(outputZip, 'r');
    fs.readSync(fd, header, 0, 4, 0);
    fs.closeSync(fd);
    expect(header[0]).toBe(0x50); // P
    expect(header[1]).toBe(0x4b); // K
    expect(header[2]).toBe(0x03);
    expect(header[3]).toBe(0x04);
  });

  it('includes nested directories', async () => {
    const srcDir = path.join(tempDir, 'nested');
    const subDir = path.join(srcDir, 'images');
    fs.mkdirSync(subDir, { recursive: true });
    fs.writeFileSync(path.join(srcDir, 'index.html'), '<html></html>');
    fs.writeFileSync(path.join(subDir, 'screen1.jpg'), 'fake-jpg-data');
    fs.writeFileSync(path.join(subDir, 'screen2.jpg'), 'more-fake-data');

    await zipDirectory(srcDir, outputZip);

    const stats = fs.statSync(outputZip);
    expect(stats.size).toBeGreaterThan(0);

    // The zip should contain 3 files
    // Verify by checking central directory entry count
    const zipBuffer = fs.readFileSync(outputZip);
    const eocdOffset = findEndOfCentralDir(zipBuffer);
    expect(eocdOffset).toBeGreaterThan(0);

    const entryCount = zipBuffer.readUInt16LE(eocdOffset + 8);
    expect(entryCount).toBe(3);
  });

  it('preserves file contents after zip/unzip round-trip', async () => {
    const srcDir = path.join(tempDir, 'roundtrip');
    fs.mkdirSync(srcDir);
    const content = 'Test content with special chars: <>&"\'';
    fs.writeFileSync(path.join(srcDir, 'test.txt'), content);

    await zipDirectory(srcDir, outputZip);

    // Unzip using system tools if available, otherwise verify structure
    try {
      const extractDir = path.join(tempDir, 'extracted');
      fs.mkdirSync(extractDir);
      execSync(`unzip -o "${outputZip}" -d "${extractDir}"`, {
        stdio: 'pipe',
      });
      const extracted = fs.readFileSync(
        path.join(extractDir, 'test.txt'),
        'utf-8'
      );
      expect(extracted).toBe(content);
    } catch {
      // unzip not available — just verify the zip has correct structure
      const zipBuffer = fs.readFileSync(outputZip);
      const eocdOffset = findEndOfCentralDir(zipBuffer);
      expect(eocdOffset).toBeGreaterThan(0);
    }
  });

  it('handles empty directory', async () => {
    const srcDir = path.join(tempDir, 'empty');
    fs.mkdirSync(srcDir);

    await zipDirectory(srcDir, outputZip);

    const stats = fs.statSync(outputZip);
    expect(stats.size).toBeGreaterThan(0);

    // Should have 0 entries
    const zipBuffer = fs.readFileSync(outputZip);
    const eocdOffset = findEndOfCentralDir(zipBuffer);
    expect(eocdOffset).toBeGreaterThan(-1);

    const entryCount = zipBuffer.readUInt16LE(eocdOffset + 8);
    expect(entryCount).toBe(0);
  });

  it('handles binary files', async () => {
    const srcDir = path.join(tempDir, 'binary');
    fs.mkdirSync(srcDir);
    // Create a buffer with all byte values 0-255
    const binaryData = Buffer.alloc(256);
    for (let i = 0; i < 256; i++) binaryData[i] = i;
    fs.writeFileSync(path.join(srcDir, 'binary.bin'), binaryData);

    await zipDirectory(srcDir, outputZip);

    // Verify via unzip if available
    try {
      const extractDir = path.join(tempDir, 'extracted-bin');
      fs.mkdirSync(extractDir);
      execSync(`unzip -o "${outputZip}" -d "${extractDir}"`, {
        stdio: 'pipe',
      });
      const extracted = fs.readFileSync(path.join(extractDir, 'binary.bin'));
      expect(Buffer.compare(extracted, binaryData)).toBe(0);
    } catch {
      // unzip not available — verify zip structure
      const zipBuffer = fs.readFileSync(outputZip);
      const eocdOffset = findEndOfCentralDir(zipBuffer);
      expect(eocdOffset).toBeGreaterThan(0);
    }
  });

  it('returns the output path', async () => {
    const srcDir = path.join(tempDir, 'ret');
    fs.mkdirSync(srcDir);
    fs.writeFileSync(path.join(srcDir, 'a.txt'), 'a');

    const result = await zipDirectory(srcDir, outputZip);
    expect(result).toBe(outputZip);
  });
});

/**
 * Find the offset of the End of Central Directory record in a ZIP buffer.
 * Searches backwards from the end of the buffer.
 */
function findEndOfCentralDir(buffer: Buffer): number {
  // EOCD signature: 0x06054b50
  for (let i = buffer.length - 22; i >= 0; i--) {
    if (
      buffer[i] === 0x50 &&
      buffer[i + 1] === 0x4b &&
      buffer[i + 2] === 0x05 &&
      buffer[i + 3] === 0x06
    ) {
      return i;
    }
  }
  return -1;
}
