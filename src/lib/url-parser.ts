export interface ParsedExtensionResult {
  status: 'empty' | 'valid' | 'invalid';
  extensionId?: string;
  slug?: string | null;
  source?: 'id' | 'url';
  downloadUrl?: string;
  error?: string;
}

const EXTENSION_ID_REGEX = /^[a-p]{32}$/i;
const PARTIAL_OR_BAD_ID_REGEX = /^[a-z0-9]{32}$/i;

/**
 * Generates the official Google Chrome Web Store CRX3 download URL.
 */
export function buildCrxDownloadUrl(extensionId: string): string {
  const normalizedId = extensionId.toLowerCase();
  return `https://clients2.google.com/service/update2/crx?response=redirect&prodversion=131.0.0.0&acceptformat=crx3&x=id%3D${normalizedId}%26uc`;
}

/**
 * Sanitizes an optional URL slug or extension name for safe file naming.
 */
export function sanitizeArchiveBaseName(rawName: string): string {
  const cleaned = rawName
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return cleaned || 'chrome-extension';
}

function tryNormalizeStoreUrl(input: string): URL | null {
  let candidate = input.trim();
  if (!candidate) return null;

  if (
    !candidate.startsWith('http://') &&
    !candidate.startsWith('https://') &&
    (candidate.startsWith('chromewebstore.google.com') ||
      candidate.startsWith('chrome.google.com'))
  ) {
    candidate = `https://${candidate}`;
  }

  try {
    return new URL(candidate);
  } catch {
    return null;
  }
}

/**
 * Parses either a Chrome Web Store URL (modern or legacy) or a raw 32-char Extension ID.
 */
export function parseExtensionInput(rawInput: string): ParsedExtensionResult {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { status: 'empty' };
  }

  // Case 1: Raw 32-character Extension ID ([a-p]{32})
  if (EXTENSION_ID_REGEX.test(trimmed)) {
    const extensionId = trimmed.toLowerCase();
    return {
      status: 'valid',
      extensionId,
      slug: null,
      source: 'id',
      downloadUrl: buildCrxDownloadUrl(extensionId),
    };
  }

  // Helpful hint if user typed a 32-char ID with invalid letters (Chrome IDs only use a-p)
  if (!trimmed.includes('/') && !trimmed.includes('.') && PARTIAL_OR_BAD_ID_REGEX.test(trimmed)) {
    return {
      status: 'invalid',
      error:
        'Invalid Extension ID: Chrome extension IDs are 32 characters using only letters a–p.',
    };
  }

  // Case 2: Full or protocol-less Chrome Web Store URL
  const parsedUrl = tryNormalizeStoreUrl(trimmed);
  if (!parsedUrl) {
    return {
      status: 'invalid',
      error:
        'Enter a valid Chrome Web Store URL (e.g. https://chromewebstore.google.com/detail/...) or a 32-character Extension ID.',
    };
  }

  const host = parsedUrl.hostname.toLowerCase();
  const isNewStore = host === 'chromewebstore.google.com';
  const isLegacyStore = host === 'chrome.google.com';

  if (!isNewStore && !isLegacyStore) {
    return {
      status: 'invalid',
      error:
        'URL must point to chromewebstore.google.com or chrome.google.com/webstore.',
    };
  }

  const segments = parsedUrl.pathname
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);

  if (isLegacyStore && segments[0]?.toLowerCase() !== 'webstore') {
    return {
      status: 'invalid',
      error: 'Legacy Chrome Web Store URLs must start with chrome.google.com/webstore/...',
    };
  }

  const idIndex = segments.findIndex((seg) => EXTENSION_ID_REGEX.test(seg));
  if (idIndex === -1) {
    return {
      status: 'invalid',
      error:
        'Could not find a valid 32-character Extension ID ([a-p]{32}) in that Web Store URL.',
    };
  }

  const extensionId = segments[idIndex].toLowerCase();
  const detailIndex = segments.findIndex((seg) => seg.toLowerCase() === 'detail');
  let slug: string | null = null;

  if (detailIndex !== -1 && idIndex > detailIndex + 1) {
    try {
      slug = decodeURIComponent(segments[detailIndex + 1]);
    } catch {
      slug = segments[detailIndex + 1];
    }
  } else if (idIndex > 0 && segments[idIndex - 1].toLowerCase() !== 'detail') {
    try {
      slug = decodeURIComponent(segments[idIndex - 1]);
    } catch {
      slug = segments[idIndex - 1];
    }
  }

  return {
    status: 'valid',
    extensionId,
    slug,
    source: 'url',
    downloadUrl: buildCrxDownloadUrl(extensionId),
  };
}
