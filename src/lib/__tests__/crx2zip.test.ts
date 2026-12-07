import assert from 'node:assert/strict';
import test from 'node:test';
import { strToU8, zipSync } from 'fflate';
import { convertCrxToZip, CrxParseError } from '../crx-parser';
import { parseExtensionInput } from '../url-parser';
import { inspectZipArchive } from '../zip-inspector';

function makeSampleZipBuffer(localized = false): ArrayBuffer {
  const files: Record<string, Uint8Array> = {
    'manifest.json': strToU8(
      JSON.stringify({
        manifest_version: 3,
        name: localized ? '__MSG_appName__' : 'Test Extension',
        version: '2.4.1',
        description: localized ? '__MSG_appDesc__' : 'A test Chrome extension',
        permissions: ['storage', 'tabs'],
        host_permissions: ['https://*/*'],
      })
    ),
    'background.js': strToU8('console.log("background");'),
    'popup.html': strToU8('<!doctype html><html><body>Popup</body></html>'),
  };

  if (localized) {
    files['_locales/en/messages.json'] = strToU8(
      JSON.stringify({
        appName: { message: 'Localized Extension Name' },
        appDesc: { message: 'Localized description text' },
      })
    );
  }

  const zipped = zipSync(files);
  return zipped.buffer.slice(zipped.byteOffset, zipped.byteOffset + zipped.byteLength) as ArrayBuffer;
}

function buildCrx3Buffer(headerBytes: Uint8Array, zipBuffer: ArrayBuffer): ArrayBuffer {
  const zipBytes = new Uint8Array(zipBuffer);
  const out = new Uint8Array(12 + headerBytes.length + zipBytes.length);
  const view = new DataView(out.buffer);
  out.set([0x43, 0x72, 0x32, 0x34], 0); // "Cr24"
  view.setUint32(4, 3, true); // version 3
  view.setUint32(8, headerBytes.length, true); // header size
  out.set(headerBytes, 12);
  out.set(zipBytes, 12 + headerBytes.length);
  return out.buffer;
}

function buildCrx2Buffer(
  pubKeyBytes: Uint8Array,
  sigBytes: Uint8Array,
  zipBuffer: ArrayBuffer
): ArrayBuffer {
  const zipBytes = new Uint8Array(zipBuffer);
  const out = new Uint8Array(16 + pubKeyBytes.length + sigBytes.length + zipBytes.length);
  const view = new DataView(out.buffer);
  out.set([0x43, 0x72, 0x32, 0x34], 0); // "Cr24"
  view.setUint32(4, 2, true); // version 2
  view.setUint32(8, pubKeyBytes.length, true);
  view.setUint32(12, sigBytes.length, true);
  out.set(pubKeyBytes, 16);
  out.set(sigBytes, 16 + pubKeyBytes.length);
  out.set(zipBytes, 16 + pubKeyBytes.length + sigBytes.length);
  return out.buffer;
}

test('parseExtensionInput handles modern, legacy, protocol-less URLs and raw IDs', () => {
  const id = 'gilmhnfniipoefkgfaoociaehdcmdcgk';
  const expectedUrl =
    'https://clients2.google.com/service/update2/crx?response=redirect&prodversion=131.0.0.0&acceptformat=crx3&x=id%3Dgilmhnfniipoefkgfaoociaehdcmdcgk%26uc';

  const modern = parseExtensionInput(
    `https://chromewebstore.google.com/detail/extension-name/${id}?hl=en`
  );
  assert.equal(modern.status, 'valid');
  assert.equal(modern.extensionId, id);
  assert.equal(modern.slug, 'extension-name');
  assert.equal(modern.downloadUrl, expectedUrl);

  const legacy = parseExtensionInput(
    `https://chrome.google.com/webstore/detail/my-ext/${id}`
  );
  assert.equal(legacy.status, 'valid');
  assert.equal(legacy.extensionId, id);
  assert.equal(legacy.slug, 'my-ext');
  assert.equal(legacy.downloadUrl, expectedUrl);

  const noProto = parseExtensionInput(`chromewebstore.google.com/detail/${id}`);
  assert.equal(noProto.status, 'valid');
  assert.equal(noProto.extensionId, id);
  assert.equal(noProto.slug, null);

  const rawId = parseExtensionInput(id.toUpperCase());
  assert.equal(rawId.status, 'valid');
  assert.equal(rawId.extensionId, id);
  assert.equal(rawId.downloadUrl, expectedUrl);
});

test('parseExtensionInput rejects invalid IDs and non-Web-Store URLs', () => {
  const badChars = parseExtensionInput('zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz');
  assert.equal(badChars.status, 'invalid');
  assert.match(badChars.error ?? '', /a–p/);

  const wrongHost = parseExtensionInput(
    'https://example.com/detail/gilmhnfniipoefkgfaoociaehdcmdcgk'
  );
  assert.equal(wrongHost.status, 'invalid');

  const empty = parseExtensionInput('   ');
  assert.equal(empty.status, 'empty');
});

test('convertCrxToZip strips CRX3 and CRX2 headers and passes through ZIP', () => {
  const zipBuf = makeSampleZipBuffer(false);

  const crx3Buf = buildCrx3Buffer(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]), zipBuf);
  const crx3Result = convertCrxToZip(crx3Buf);
  assert.equal(crx3Result.format, 'crx3');
  assert.equal(crx3Result.version, 3);
  assert.equal(crx3Result.headerBytesStripped, 20);
  assert.equal(crx3Result.zipSize, zipBuf.byteLength);

  const crx2Buf = buildCrx2Buffer(new Uint8Array(10), new Uint8Array(14), zipBuf);
  const crx2Result = convertCrxToZip(crx2Buf);
  assert.equal(crx2Result.format, 'crx2');
  assert.equal(crx2Result.version, 2);
  assert.equal(crx2Result.headerBytesStripped, 40);
  assert.equal(crx2Result.zipSize, zipBuf.byteLength);

  const zipPassResult = convertCrxToZip(zipBuf);
  assert.equal(zipPassResult.format, 'zip');
  assert.equal(zipPassResult.headerBytesStripped, 0);
  assert.equal(zipPassResult.zipSize, zipBuf.byteLength);
});

test('convertCrxToZip throws CrxParseError on invalid or corrupt files', () => {
  const badMagic = new Uint8Array([0x01, 0x02, 0x03, 0x04, 0x05]).buffer;
  assert.throws(() => convertCrxToZip(badMagic), CrxParseError);

  const truncatedHeader = new Uint8Array([0x43, 0x72, 0x32, 0x34, 3, 0, 0, 0, 200, 0, 0, 0]).buffer;
  assert.throws(() => convertCrxToZip(truncatedHeader), CrxParseError);
});

test('inspectZipArchive lists central directory entries and resolves localized manifest', () => {
  const zipBuf = makeSampleZipBuffer(true);
  const inspection = inspectZipArchive(zipBuf);

  assert.equal(inspection.fileCount, 4);
  assert.equal(inspection.entries[0]?.name, 'manifest.json');
  assert.ok(inspection.entries.some((e) => e.name === 'background.js'));
  assert.ok(inspection.entries.some((e) => e.name === 'popup.html'));
  assert.equal(inspection.manifest?.name, 'Localized Extension Name');
  assert.equal(inspection.manifest?.version, '2.4.1');
  assert.equal(inspection.manifest?.manifestVersion, 3);
  assert.equal(inspection.manifest?.permissionsCount, 3);
  assert.equal(inspection.inspectionWarning, null);
});
