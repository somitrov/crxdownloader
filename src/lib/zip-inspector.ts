import { strFromU8, unzipSync } from 'fflate';

export interface ZipEntrySummary {
  name: string;
  compressedSize: number;
  uncompressedSize: number;
  isDirectory: boolean;
}

export interface ExtensionManifestSummary {
  name: string | null;
  rawName: string | null;
  version: string | null;
  manifestVersion: number | null;
  description: string | null;
  permissionsCount: number;
}

export interface ZipInspectionResult {
  entries: ZipEntrySummary[];
  fileCount: number;
  directoryCount: number;
  totalUncompressedSize: number;
  manifest: ExtensionManifestSummary | null;
  inspectionWarning: string | null;
}

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_DIR_SIGNATURE = 0x02014b50;
const utf8Decoder = new TextDecoder('utf-8', { fatal: false });

/**
 * Reads the ZIP Central Directory directly in pure JS so file listings require zero decompression.
 */
export function parseZipCentralDirectory(zipBuffer: ArrayBuffer): ZipEntrySummary[] {
  const view = new DataView(zipBuffer);
  const length = zipBuffer.byteLength;

  if (length < 22) {
    throw new Error('ZIP buffer is too small to contain an End of Central Directory record.');
  }

  const minOffset = Math.max(0, length - 22 - 65535);
  let eocdOffset = -1;

  for (let offset = length - 22; offset >= minOffset; offset--) {
    if (view.getUint32(offset, true) === EOCD_SIGNATURE) {
      eocdOffset = offset;
      break;
    }
  }

  if (eocdOffset === -1) {
    throw new Error('Could not locate ZIP End of Central Directory record.');
  }

  const entryCount = view.getUint16(eocdOffset + 10, true);
  const centralDirOffset = view.getUint32(eocdOffset + 16, true);

  if (centralDirOffset >= length) {
    throw new Error('Invalid ZIP Central Directory offset.');
  }

  const entries: ZipEntrySummary[] = [];
  let cursor = centralDirOffset;

  for (let i = 0; i < entryCount && cursor + 46 <= length; i++) {
    const signature = view.getUint32(cursor, true);
    if (signature !== CENTRAL_DIR_SIGNATURE) {
      break;
    }

    const compressedSize = view.getUint32(cursor + 20, true);
    const uncompressedSize = view.getUint32(cursor + 24, true);
    const fileNameLength = view.getUint16(cursor + 28, true);
    const extraFieldLength = view.getUint16(cursor + 30, true);
    const commentLength = view.getUint16(cursor + 32, true);

    const nameStart = cursor + 46;
    const nameEnd = nameStart + fileNameLength;
    if (nameEnd > length) {
      break;
    }

    const nameBytes = new Uint8Array(zipBuffer, nameStart, fileNameLength);
    const name = utf8Decoder.decode(nameBytes);
    const isDirectory = name.endsWith('/');

    entries.push({
      name,
      compressedSize,
      uncompressedSize,
      isDirectory,
    });

    cursor = nameEnd + extraFieldLength + commentLength;
  }

  return entries;
}

function resolveLocalizedMessage(
  value: unknown,
  localeMessages: Record<string, { message?: string }> | null
): string | null {
  if (typeof value !== 'string') return null;
  const match = value.match(/^__MSG_([a-zA-Z0-9_@]+)__$/);
  if (!match || !localeMessages) {
    return value;
  }

  const targetKey = match[1];
  // Chrome locale keys are case-insensitive
  for (const [key, entry] of Object.entries(localeMessages)) {
    if (key.toLowerCase() === targetKey.toLowerCase() && typeof entry?.message === 'string') {
      return entry.message;
    }
  }

  return value;
}

/**
 * Inspects a converted ZIP buffer: lists all entries via the Central Directory and
 * selectively inflates manifest.json (plus English locale fallback if needed).
 */
export function inspectZipArchive(zipBuffer: ArrayBuffer): ZipInspectionResult {
  let entries: ZipEntrySummary[] = [];
  let inspectionWarning: string | null = null;

  try {
    entries = parseZipCentralDirectory(zipBuffer);
  } catch (err) {
    inspectionWarning =
      err instanceof Error ? err.message : 'Unable to parse ZIP central directory.';
  }

  let manifest: ExtensionManifestSummary | null = null;

  try {
    const zipBytes = new Uint8Array(zipBuffer);
    const extracted = unzipSync(zipBytes, {
      filter: (file) => {
        const lower = file.name.toLowerCase();
        return (
          lower === 'manifest.json' ||
          lower === '_locales/en/messages.json' ||
          lower === '_locales/en_us/messages.json'
        );
      },
    });

    const manifestKey = Object.keys(extracted).find((k) => k.toLowerCase() === 'manifest.json');
    if (manifestKey) {
      const manifestRaw = JSON.parse(strFromU8(extracted[manifestKey])) as Record<
        string,
        unknown
      >;

      const localeKey = Object.keys(extracted).find(
        (k) =>
          k.toLowerCase() === '_locales/en/messages.json' ||
          k.toLowerCase() === '_locales/en_us/messages.json'
      );

      let localeMessages: Record<string, { message?: string }> | null = null;
      if (localeKey) {
        try {
          localeMessages = JSON.parse(strFromU8(extracted[localeKey])) as Record<
            string,
            { message?: string }
          >;
        } catch {
          localeMessages = null;
        }
      }

      const rawName = typeof manifestRaw.name === 'string' ? manifestRaw.name : null;
      const resolvedName = resolveLocalizedMessage(rawName, localeMessages);
      const resolvedDescription = resolveLocalizedMessage(manifestRaw.description, localeMessages);

      const permissions = Array.isArray(manifestRaw.permissions)
        ? manifestRaw.permissions.length
        : 0;
      const hostPermissions = Array.isArray(manifestRaw.host_permissions)
        ? manifestRaw.host_permissions.length
        : 0;

      manifest = {
        name: resolvedName,
        rawName,
        version: typeof manifestRaw.version === 'string' ? manifestRaw.version : null,
        manifestVersion:
          typeof manifestRaw.manifest_version === 'number' ? manifestRaw.manifest_version : null,
        description: resolvedDescription,
        permissionsCount: permissions + hostPermissions,
      };
    }
  } catch {
    if (!inspectionWarning) {
      inspectionWarning =
        'Archive converted to ZIP, but manifest.json could not be inflated for preview.';
    }
  }

  const fileEntries = entries.filter((e) => !e.isDirectory);
  const directoryCount = entries.length - fileEntries.length;
  const totalUncompressedSize = fileEntries.reduce((acc, item) => acc + item.uncompressedSize, 0);

  // Sort directories/files alphabetically with manifest.json prioritized at top
  const sortedEntries = [...entries].sort((a, b) => {
    if (a.name.toLowerCase() === 'manifest.json') return -1;
    if (b.name.toLowerCase() === 'manifest.json') return 1;
    return a.name.localeCompare(b.name);
  });

  return {
    entries: sortedEntries,
    fileCount: fileEntries.length,
    directoryCount,
    totalUncompressedSize,
    manifest,
    inspectionWarning,
  };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(2)} MB`;
}
