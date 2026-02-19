// =============================================================================
// ZIP Exporter — Creates .zip archives using Node's built-in zlib.
// No external dependencies. Implements the ZIP file format directly.
// =============================================================================

import { deflateRawSync } from 'node:zlib';
import fs from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

// -----------------------------------------------------------------------------
// ZIP format constants
// -----------------------------------------------------------------------------

const LOCAL_FILE_HEADER_SIG = 0x04034b50;
const CENTRAL_DIR_HEADER_SIG = 0x02014b50;
const END_OF_CENTRAL_DIR_SIG = 0x06054b50;
const COMPRESSION_DEFLATE = 8;
const VERSION_NEEDED = 20; // 2.0 — minimum for deflate
const VERSION_MADE_BY = 20;

// -----------------------------------------------------------------------------
// CRC-32 (used for ZIP file integrity)
// -----------------------------------------------------------------------------

const crc32Table = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let j = 0; j < 8; j++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  crc32Table[i] = c;
}

function crc32(data: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    crc = crc32Table[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

// -----------------------------------------------------------------------------
// ZIP entry
// -----------------------------------------------------------------------------

interface ZipEntry {
  /** Path within the archive (forward slashes, no leading /) */
  name: string;
  /** Uncompressed file data */
  data: Buffer;
  /** CRC-32 of uncompressed data */
  crc: number;
  /** Compressed data (deflate raw) */
  compressed: Buffer;
  /** Offset of local file header in the archive */
  headerOffset: number;
}

function createEntry(name: string, data: Buffer): Omit<ZipEntry, 'headerOffset'> {
  const crc = crc32(data);
  const compressed = deflateRawSync(data, { level: 6 });
  return { name, data, crc, compressed };
}

// -----------------------------------------------------------------------------
// ZIP archive builder
// -----------------------------------------------------------------------------

function buildLocalFileHeader(entry: ZipEntry): Buffer {
  const nameBytes = Buffer.from(entry.name, 'utf-8');
  const header = Buffer.alloc(30 + nameBytes.length);

  header.writeUInt32LE(LOCAL_FILE_HEADER_SIG, 0);
  header.writeUInt16LE(VERSION_NEEDED, 4);
  header.writeUInt16LE(0, 6); // general purpose flags
  header.writeUInt16LE(COMPRESSION_DEFLATE, 8);
  header.writeUInt16LE(0, 10); // mod time
  header.writeUInt16LE(0, 12); // mod date
  header.writeUInt32LE(entry.crc, 14);
  header.writeUInt32LE(entry.compressed.length, 18); // compressed size
  header.writeUInt32LE(entry.data.length, 22); // uncompressed size
  header.writeUInt16LE(nameBytes.length, 26);
  header.writeUInt16LE(0, 28); // extra field length
  nameBytes.copy(header, 30);

  return header;
}

function buildCentralDirHeader(entry: ZipEntry): Buffer {
  const nameBytes = Buffer.from(entry.name, 'utf-8');
  const header = Buffer.alloc(46 + nameBytes.length);

  header.writeUInt32LE(CENTRAL_DIR_HEADER_SIG, 0);
  header.writeUInt16LE(VERSION_MADE_BY, 4);
  header.writeUInt16LE(VERSION_NEEDED, 6);
  header.writeUInt16LE(0, 8); // general purpose flags
  header.writeUInt16LE(COMPRESSION_DEFLATE, 10);
  header.writeUInt16LE(0, 12); // mod time
  header.writeUInt16LE(0, 14); // mod date
  header.writeUInt32LE(entry.crc, 16);
  header.writeUInt32LE(entry.compressed.length, 20); // compressed size
  header.writeUInt32LE(entry.data.length, 24); // uncompressed size
  header.writeUInt16LE(nameBytes.length, 28);
  header.writeUInt16LE(0, 30); // extra field length
  header.writeUInt16LE(0, 32); // comment length
  header.writeUInt16LE(0, 34); // disk number start
  header.writeUInt16LE(0, 36); // internal file attributes
  header.writeUInt32LE(0, 38); // external file attributes
  header.writeUInt32LE(entry.headerOffset, 42);
  nameBytes.copy(header, 46);

  return header;
}

function buildEndOfCentralDir(
  entryCount: number,
  centralDirSize: number,
  centralDirOffset: number
): Buffer {
  const record = Buffer.alloc(22);

  record.writeUInt32LE(END_OF_CENTRAL_DIR_SIG, 0);
  record.writeUInt16LE(0, 4); // disk number
  record.writeUInt16LE(0, 6); // disk with central dir
  record.writeUInt16LE(entryCount, 8); // entries on this disk
  record.writeUInt16LE(entryCount, 10); // total entries
  record.writeUInt32LE(centralDirSize, 12);
  record.writeUInt32LE(centralDirOffset, 16);
  record.writeUInt16LE(0, 20); // comment length

  return record;
}

// -----------------------------------------------------------------------------
// Public API
// -----------------------------------------------------------------------------

/**
 * Create a .zip archive from a directory.
 * Recursively includes all files, preserving relative paths.
 *
 * @param dirPath - Source directory to zip
 * @param outputPath - Path for the output .zip file
 * @returns The output .zip file path
 */
export async function zipDirectory(
  dirPath: string,
  outputPath: string
): Promise<string> {
  // Collect all files recursively
  const filePaths = await collectFiles(dirPath);

  // Build zip entries
  const entries: ZipEntry[] = [];
  let offset = 0;

  for (const filePath of filePaths) {
    const relativePath = path.relative(dirPath, filePath).split(path.sep).join('/');
    const data = await readFile(filePath);
    const partial = createEntry(relativePath, data);
    const entry: ZipEntry = { ...partial, headerOffset: offset };

    const localHeader = buildLocalFileHeader(entry);
    offset += localHeader.length + entry.compressed.length;

    entries.push(entry);
  }

  // Build the archive buffer
  const parts: Buffer[] = [];

  // Local file headers + compressed data
  for (const entry of entries) {
    parts.push(buildLocalFileHeader(entry));
    parts.push(entry.compressed);
  }

  // Central directory
  const centralDirOffset = offset;
  let centralDirSize = 0;

  for (const entry of entries) {
    const cdHeader = buildCentralDirHeader(entry);
    parts.push(cdHeader);
    centralDirSize += cdHeader.length;
  }

  // End of central directory
  parts.push(buildEndOfCentralDir(entries.length, centralDirSize, centralDirOffset));

  // Write to file
  const archive = Buffer.concat(parts);
  await fs.promises.writeFile(outputPath, archive);

  return outputPath;
}

/**
 * Recursively collect all file paths in a directory.
 */
async function collectFiles(dirPath: string): Promise<string[]> {
  const results: string[] = [];
  const entries = await fs.promises.readdir(dirPath, { withFileTypes: true });

  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      results.push(...(await collectFiles(fullPath)));
    } else if (entry.isFile()) {
      results.push(fullPath);
    }
  }

  return results;
}
