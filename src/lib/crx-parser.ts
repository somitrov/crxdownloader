export type CrxFormat = 'crx3' | 'crx2' | 'zip';

export interface CrxConversionResult {
  format: CrxFormat;
  version: number | null;
  headerBytesStripped: number;
  originalSize: number;
  zipSize: number;
  zipBuffer: ArrayBuffer;
}

export class CrxParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CrxParseError';
  }
}

const CRX_MAGIC = [0x43, 0x72, 0x32, 0x34] as const; // "Cr24"
const ZIP_LOCAL_HEADER_MAGIC = [0x50, 0x4b, 0x03, 0x04] as const; // "PK\x03\x04"
const ZIP_EMPTY_EOCD_MAGIC = [0x50, 0x4b, 0x05, 0x06] as const; // "PK\x05\x06"

function matchesMagic(bytes: Uint8Array, magic: readonly [number, number, number, number]): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === magic[0] &&
    bytes[1] === magic[1] &&
    bytes[2] === magic[2] &&
    bytes[3] === magic[3]
  );
}

/**
 * Strips the CRX2 or CRX3 binary header from an ArrayBuffer and returns a clean ZIP ArrayBuffer.
 * If the input is already a standard ZIP archive, passes it through directly.
 */
export function convertCrxToZip(buffer: ArrayBuffer): CrxConversionResult {
  if (buffer.byteLength < 4) {
    throw new CrxParseError(
      'File is too small to be a valid CRX or ZIP archive (fewer than 4 bytes).'
    );
  }

  const bytes = new Uint8Array(buffer);

  // Passthrough if already a standard ZIP archive
  if (matchesMagic(bytes, ZIP_LOCAL_HEADER_MAGIC)) {
    return {
      format: 'zip',
      version: null,
      headerBytesStripped: 0,
      originalSize: buffer.byteLength,
      zipSize: buffer.byteLength,
      zipBuffer: buffer,
    };
  }

  // Verify "Cr24" magic bytes
  if (!matchesMagic(bytes, CRX_MAGIC)) {
    const previewHex = Array.from(bytes.slice(0, 4))
      .map((b) => `0x${b.toString(16).padStart(2, '0').toUpperCase()}`)
      .join(' ');
    throw new CrxParseError(
      `Invalid file header (${previewHex}). Expected a Chrome Extension (.crx) starting with "Cr24" or a .zip archive.`
    );
  }

  if (buffer.byteLength < 12) {
    throw new CrxParseError('Corrupt CRX file: header is truncated before version metadata.');
  }

  const view = new DataView(buffer);
  const version = view.getUint32(4, true);

  let zipStart = 0;

  if (version === 3) {
    const headerSize = view.getUint32(8, true);
    zipStart = 12 + headerSize;
  } else if (version === 2) {
    if (buffer.byteLength < 16) {
      throw new CrxParseError('Corrupt CRX2 file: header is truncated before key/signature lengths.');
    }
    const publicKeyLength = view.getUint32(8, true);
    const signatureLength = view.getUint32(12, true);
    zipStart = 16 + publicKeyLength + signatureLength;
  } else {
    throw new CrxParseError(
      `Unsupported CRX format version (${version}). Only CRX2 and CRX3 archives are supported.`
    );
  }

  if (!Number.isSafeInteger(zipStart) || zipStart >= buffer.byteLength) {
    throw new CrxParseError(
      `Corrupt CRX${version} header: computed ZIP offset (${zipStart} bytes) exceeds file size (${buffer.byteLength} bytes).`
    );
  }

  const zipBuffer = buffer.slice(zipStart);
  const zipHead = new Uint8Array(zipBuffer, 0, Math.min(4, zipBuffer.byteLength));

  if (!matchesMagic(zipHead, ZIP_LOCAL_HEADER_MAGIC) && !matchesMagic(zipHead, ZIP_EMPTY_EOCD_MAGIC)) {
    throw new CrxParseError(
      'Stripped the CRX header, but the embedded payload does not start with a valid ZIP signature.'
    );
  }

  return {
    format: version === 3 ? 'crx3' : 'crx2',
    version,
    headerBytesStripped: zipStart,
    originalSize: buffer.byteLength,
    zipSize: zipBuffer.byteLength,
    zipBuffer,
  };
}
