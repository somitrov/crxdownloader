'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardPaste,
  Copy,
  Download,
  FileArchive,
  FileCode2,
  Folder,
  Info,
  Lock,
  Moon,
  PackageOpen,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Sun,
  UploadCloud,
} from 'lucide-react';
import { convertCrxToZip, CrxConversionResult, CrxParseError } from '@/lib/crx-parser';
import { parseExtensionInput, sanitizeArchiveBaseName } from '@/lib/url-parser';
import {
  formatBytes,
  inspectZipArchive,
  ZipInspectionResult,
} from '@/lib/zip-inspector';

interface ProcessedArchive {
  sourceFileName: string;
  outputFileName: string;
  blobUrl: string;
  conversion: CrxConversionResult;
  inspection: ZipInspectionResult;
}

const SAMPLE_STORE_URL =
  'https://chromewebstore.google.com/detail/ublock-origin/cjpalhdlnbpafiamejdnhcphjbkeiagm';

function triggerBrowserDownload(blobUrl: string, fileName: string): void {
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = fileName;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export default function CrxExtractorApp() {
  const [isDark, setIsDark] = useState(true);
  const [storeInput, setStoreInput] = useState('');
  const [copiedUrl, setCopiedUrl] = useState(false);

  const [isDragging, setIsDragging] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [processed, setProcessed] = useState<ProcessedArchive | null>(null);

  const [isFileListOpen, setIsFileListOpen] = useState(true);
  const [fileFilter, setFileFilter] = useState('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const activeBlobUrlRef = useRef<string | null>(null);

  // Sync theme state from DOM on mount
  useEffect(() => {
    setIsDark(document.documentElement.classList.contains('dark'));
  }, []);

  // Revoke any active Object URL on unmount
  useEffect(() => {
    return () => {
      if (activeBlobUrlRef.current) {
        URL.revokeObjectURL(activeBlobUrlRef.current);
      }
    };
  }, []);

  const toggleTheme = () => {
    const next = !isDark;
    setIsDark(next);
    document.documentElement.classList.toggle('dark', next);
    try {
      localStorage.setItem('crx2zip-theme', next ? 'dark' : 'light');
    } catch {
      // Ignore storage failures in restricted contexts
    }
  };

  const parsedInput = useMemo(() => parseExtensionInput(storeInput), [storeInput]);

  const handleCopyDownloadUrl = async () => {
    if (parsedInput.status !== 'valid' || !parsedInput.downloadUrl) return;
    try {
      await navigator.clipboard.writeText(parsedInput.downloadUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      // Clipboard API unavailable
    }
  };

  const processCrxFile = useCallback(
    async (file: File) => {
      setIsProcessing(true);
      setErrorMessage(null);

      try {
        const buffer = await file.arrayBuffer();
        const conversion = convertCrxToZip(buffer);
        const inspection = inspectZipArchive(conversion.zipBuffer);

        // Determine clean output filename: {extensionName_or_ID}.zip
        const manifestName = inspection.manifest?.name;
        const hasResolvedManifestName =
          typeof manifestName === 'string' &&
          manifestName.trim().length > 0 &&
          !manifestName.startsWith('__MSG_');

        const baseNameFromFile = file.name.replace(/\.(crx|zip)$/i, '');

        let chosenBase: string;
        if (hasResolvedManifestName) {
          chosenBase = sanitizeArchiveBaseName(manifestName);
        } else if (parsedInput.status === 'valid' && parsedInput.slug) {
          chosenBase = sanitizeArchiveBaseName(parsedInput.slug);
        } else if (parsedInput.status === 'valid' && parsedInput.extensionId) {
          chosenBase = parsedInput.extensionId;
        } else {
          chosenBase = sanitizeArchiveBaseName(baseNameFromFile);
        }

        const outputFileName = `${chosenBase}.zip`;
        const zipBlob = new Blob([conversion.zipBuffer], { type: 'application/zip' });
        const blobUrl = URL.createObjectURL(zipBlob);

        if (activeBlobUrlRef.current) {
          URL.revokeObjectURL(activeBlobUrlRef.current);
        }
        activeBlobUrlRef.current = blobUrl;

        setProcessed({
          sourceFileName: file.name,
          outputFileName,
          blobUrl,
          conversion,
          inspection,
        });
        setFileFilter('');
        setIsFileListOpen(true);

        // Automatically trigger browser download immediately upon conversion
        triggerBrowserDownload(blobUrl, outputFileName);
      } catch (err) {
        if (err instanceof CrxParseError) {
          setErrorMessage(err.message);
        } else if (err instanceof Error) {
          setErrorMessage(`Could not process "${file.name}": ${err.message}`);
        } else {
          setErrorMessage('An unexpected error occurred while reading the file.');
        }
        setProcessed(null);
      } finally {
        setIsProcessing(false);
      }
    },
    [parsedInput]
  );

  // Global Ctrl+V paste handler for .crx / .zip files from clipboard
  useEffect(() => {
    const handlePaste = (event: ClipboardEvent) => {
      const files = event.clipboardData?.files;
      if (files && files.length > 0) {
        event.preventDefault();
        void processCrxFile(files[0]);
      }
    };

    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [processCrxFile]);

  const handleFileInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      void processCrxFile(file);
    }
    event.target.value = '';
  };

  const handleDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (event.currentTarget.contains(event.relatedTarget as Node)) return;
    setIsDragging(false);
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) {
      void processCrxFile(file);
    }
  };

  const handleResetConversion = () => {
    if (activeBlobUrlRef.current) {
      URL.revokeObjectURL(activeBlobUrlRef.current);
      activeBlobUrlRef.current = null;
    }
    setProcessed(null);
    setErrorMessage(null);
    setFileFilter('');
  };

  const filteredEntries = useMemo(() => {
    if (!processed) return [];
    const query = fileFilter.trim().toLowerCase();
    if (!query) return processed.inspection.entries;
    return processed.inspection.entries.filter((entry) =>
      entry.name.toLowerCase().includes(query)
    );
  }, [processed, fileFilter]);

  return (
    <div className="relative min-h-screen overflow-x-hidden bg-zinc-50 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">
      {/* Subtle developer grid + radial glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(16,185,129,0.10),transparent_55%)] dark:bg-[radial-gradient(ellipse_at_top,rgba(16,185,129,0.13),transparent_55%)]"
      />

      <div className="relative mx-auto flex min-h-screen max-w-4xl flex-col px-4 py-6 sm:px-6 lg:px-8">
        {/* Top Bar */}
        <header className="flex flex-wrap items-center justify-between gap-4 pb-8">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-600 shadow-sm dark:text-emerald-400">
              <FileArchive className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
                  CRX2ZIP
                </h1>
                <span className="rounded-full border border-blue-500/30 bg-blue-500/10 px-2 py-0.5 text-[11px] font-semibold tracking-wide text-blue-600 uppercase dark:text-blue-400">
                  Zero-Server
                </span>
              </div>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Chrome Extension Extractor &amp; Binary Unpacker
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <div className="hidden items-center gap-1.5 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-700 sm:inline-flex dark:text-emerald-300">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
              <span>100% Client-Side Processing</span>
            </div>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-200 bg-white text-zinc-700 shadow-xs transition hover:border-zinc-300 hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-zinc-700 dark:hover:bg-zinc-800"
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </header>

        {/* Hero Heading + Mobile Privacy Trust Badge */}
        <section className="mb-8 text-center">
          <h2 className="text-2xl font-bold tracking-tight text-zinc-900 sm:text-3xl dark:text-zinc-50">
            Extract Any Chrome Extension to{' '}
            <span className="bg-gradient-to-r from-emerald-500 to-blue-500 bg-clip-text text-transparent">
              .ZIP
            </span>
          </h2>
          <p className="mx-auto mt-2 max-w-2xl text-sm text-zinc-600 dark:text-zinc-400">
            Fetch the official CRX3 package directly from Google&apos;s CDN, then strip the CRX2/CRX3
            binary header locally in your browser to inspect and download clean source archives.
          </p>

          <div className="mt-4 inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
            <Lock className="h-3.5 w-3.5 shrink-0" />
            <span>
              100% Client-Side Processing — Your files never leave your computer.
            </span>
          </div>
        </section>

        {/* Main Two-Step Pipeline */}
        <main className="flex flex-1 flex-col items-stretch">
          {/* STEP 1 CARD */}
          <section
            aria-labelledby="step-1-heading"
            className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm sm:p-6 dark:border-zinc-800 dark:bg-zinc-900/80"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <span className="inline-flex h-7 items-center rounded-full bg-blue-600 px-3 text-xs font-bold tracking-wide text-white uppercase dark:bg-blue-500">
                  Step 1
                </span>
                <h3
                  id="step-1-heading"
                  className="text-base font-semibold text-zinc-900 sm:text-lg dark:text-zinc-50"
                >
                  Get .CRX from Store URL
                </h3>
              </div>

              <button
                type="button"
                onClick={() => setStoreInput(SAMPLE_STORE_URL)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-xs font-medium text-zinc-600 transition hover:border-blue-500/40 hover:text-blue-600 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400 dark:hover:border-blue-500/40 dark:hover:text-blue-400"
              >
                <Sparkles className="h-3 w-3" />
                <span>Try sample URL</span>
              </button>
            </div>

            <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">
              Paste a Chrome Web Store link (<code className="font-mono">chromewebstore.google.com</code> or{' '}
              <code className="font-mono">chrome.google.com/webstore</code>) or a 32-character Extension ID.
            </p>

            {/* URL / Extension ID Input */}
            <div className="mt-4">
              <div className="relative">
                <input
                  id="store-url-input"
                  type="text"
                  value={storeInput}
                  onChange={(e) => setStoreInput(e.target.value)}
                  placeholder="https://chromewebstore.google.com/detail/extension-name/gilmhnfniipoefkgfaoociaehdcmdcgk"
                  aria-label="Chrome Web Store URL or Extension ID"
                  spellCheck={false}
                  autoComplete="off"
                  className={`w-full rounded-xl border bg-zinc-50 py-3 pr-20 pl-4 font-mono text-sm text-zinc-900 placeholder-zinc-400 transition outline-none dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder-zinc-600 ${
                    parsedInput.status === 'invalid'
                      ? 'border-rose-500/60 focus:border-rose-500 focus:ring-2 focus:ring-rose-500/20'
                      : parsedInput.status === 'valid'
                      ? 'border-emerald-500/60 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20'
                      : 'border-zinc-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-zinc-700'
                  }`}
                />

                {storeInput && (
                  <button
                    type="button"
                    onClick={() => setStoreInput('')}
                    className="absolute top-1/2 right-3 -translate-y-1/2 rounded-md border border-zinc-200 bg-white px-2 py-1 text-xs font-medium text-zinc-500 transition hover:text-zinc-800 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
                  >
                    Clear
                  </button>
                )}
              </div>

              {/* Inline Validation Badge / Error */}
              {parsedInput.status === 'valid' && parsedInput.extensionId && (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    <span>Extension ID:</span>
                    <code className="font-mono font-semibold">{parsedInput.extensionId}</code>
                  </span>

                  {parsedInput.slug && (
                    <span className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-100 px-2.5 py-1 text-xs text-zinc-700 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300">
                      <span>Slug:</span>
                      <code className="font-mono">{parsedInput.slug}</code>
                    </span>
                  )}
                </div>
              )}

              {parsedInput.status === 'invalid' && parsedInput.error && (
                <div
                  role="alert"
                  className="mt-3 flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{parsedInput.error}</span>
                </div>
              )}
            </div>

            {/* Step 1 Download Button + Micro-Hint */}
            <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center">
              {parsedInput.status === 'valid' && parsedInput.downloadUrl ? (
                <a
                  href={parsedInput.downloadUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-500 active:scale-[0.99] dark:bg-blue-500 dark:hover:bg-blue-400 dark:text-zinc-950"
                >
                  <Download className="h-4 w-4" />
                  <span>Step 1: Download .CRX File</span>
                </a>
              ) : (
                <button
                  type="button"
                  disabled
                  className="inline-flex cursor-not-allowed items-center justify-center gap-2 rounded-xl border border-zinc-200 bg-zinc-100 px-5 py-3 text-sm font-semibold text-zinc-400 dark:border-zinc-800 dark:bg-zinc-800/60 dark:text-zinc-500"
                >
                  <Download className="h-4 w-4" />
                  <span>Step 1: Download .CRX File</span>
                </button>
              )}

              {parsedInput.status === 'valid' && parsedInput.downloadUrl && (
                <button
                  type="button"
                  onClick={handleCopyDownloadUrl}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-zinc-200 bg-zinc-50 px-3.5 py-3 text-xs font-medium text-zinc-700 transition hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300 dark:hover:bg-zinc-800"
                >
                  {copiedUrl ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-500" />
                      <span>Copied CDN URL</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copy CDN Link</span>
                    </>
                  )}
                </button>
              )}
            </div>

            <p className="mt-3 flex items-start gap-1.5 text-xs text-zinc-500 dark:text-zinc-400">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-500" />
              <span>
                Your browser will save an unrecognized <code className="font-mono">.crx</code> file—drop
                it right below to unpack it into a clean <code className="font-mono">.zip</code>!
              </span>
            </p>
          </section>

          {/* VISUAL CONNECTOR ARROW */}
          <div className="relative flex items-center justify-center py-4" aria-hidden="true">
            <div className="h-10 w-px bg-gradient-to-b from-blue-500/50 via-zinc-400/40 to-emerald-500/60 dark:from-blue-400/50 dark:via-zinc-700 dark:to-emerald-400/60" />
            <div className="absolute flex h-8 w-8 items-center justify-center rounded-full border border-zinc-200 bg-white text-emerald-600 shadow-sm dark:border-zinc-700 dark:bg-zinc-900 dark:text-emerald-400">
              <ArrowDown className="h-4 w-4" />
            </div>
          </div>

          {/* STEP 2 CARD */}
          <section
            aria-labelledby="step-2-heading"
            className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm sm:p-6 dark:border-zinc-800 dark:bg-zinc-900/80"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <span className="inline-flex h-7 items-center rounded-full bg-emerald-600 px-3 text-xs font-bold tracking-wide text-white uppercase dark:bg-emerald-500 dark:text-zinc-950">
                  Step 2
                </span>
                <h3
                  id="step-2-heading"
                  className="text-base font-semibold text-zinc-900 sm:text-lg dark:text-zinc-50"
                >
                  Convert .CRX to .ZIP
                </h3>
              </div>

              <span className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-[11px] font-medium text-zinc-500 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400">
                <ClipboardPaste className="h-3 w-3" />
                <span>Supports Ctrl+V paste</span>
              </span>
            </div>

            {/* Interactive Dropzone */}
            <div
              role="button"
              tabIndex={0}
              aria-label="Drop .crx file here, click to browse, or press Ctrl+V to paste"
              onClick={() => fileInputRef.current?.click()}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
              onDragEnter={handleDragOver}
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              className={`mt-4 flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-10 text-center transition outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                isDragging
                  ? 'border-emerald-500 bg-emerald-500/10'
                  : 'border-zinc-300 bg-zinc-50/70 hover:border-emerald-500/60 hover:bg-emerald-500/5 dark:border-zinc-700 dark:bg-zinc-950/60 dark:hover:border-emerald-500/50 dark:hover:bg-emerald-500/5'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".crx,.zip,application/x-chrome-extension,application/zip"
                onChange={handleFileInputChange}
                className="hidden"
              />

              <div
                className={`mb-3 flex h-12 w-12 items-center justify-center rounded-2xl transition ${
                  isDragging
                    ? 'bg-emerald-500 text-white dark:text-zinc-950'
                    : 'border border-zinc-200 bg-white text-emerald-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-emerald-400'
                }`}
              >
                <UploadCloud className="h-6 w-6" />
              </div>

              <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                {isProcessing
                  ? 'Stripping CRX header & inspecting archive...'
                  : isDragging
                  ? 'Drop your .crx file to convert immediately'
                  : 'Drop your .crx file here, or click to browse'}
              </p>
              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                Supports CRX3, CRX2, and standard ZIP archives · Instant local conversion
              </p>
            </div>

            {/* Error State */}
            {errorMessage && (
              <div
                role="alert"
                className="mt-4 flex items-start justify-between gap-3 rounded-xl border border-rose-500/35 bg-rose-500/10 p-4 text-sm text-rose-700 dark:text-rose-300"
              >
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
                  <div>
                    <p className="font-semibold">Conversion Failed</p>
                    <p className="mt-0.5 text-xs opacity-90">{errorMessage}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setErrorMessage(null)}
                  className="shrink-0 rounded-lg border border-rose-500/30 px-2.5 py-1 text-xs font-medium hover:bg-rose-500/10"
                >
                  Dismiss
                </button>
              </div>
            )}

            {/* Conversion Output & ZIP Inspector */}
            {processed && (
              <div className="mt-5 space-y-4">
                {/* Success & Manual Re-download Card */}
                <div className="flex flex-col justify-between gap-4 rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-4 sm:flex-row sm:items-center">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                      <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                        {processed.outputFileName}
                      </span>
                      <span className="rounded-md border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                        {formatBytes(processed.conversion.zipSize)}
                      </span>
                      <span className="rounded-md border border-blue-500/30 bg-blue-500/10 px-2 py-0.5 text-[11px] font-semibold text-blue-700 uppercase dark:text-blue-300">
                        {processed.conversion.format === 'zip'
                          ? 'ZIP Passthrough'
                          : `${processed.conversion.format.toUpperCase()} → ZIP`}
                      </span>
                    </div>
                    <p className="truncate text-xs text-zinc-600 dark:text-zinc-400">
                      Source: <code className="font-mono">{processed.sourceFileName}</code>
                      {processed.conversion.headerBytesStripped > 0 && (
                        <span>
                          {' '}
                          · Stripped {processed.conversion.headerBytesStripped.toLocaleString()} header
                          bytes
                        </span>
                      )}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        triggerBrowserDownload(processed.blobUrl, processed.outputFileName)
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-500 dark:bg-emerald-500 dark:text-zinc-950 dark:hover:bg-emerald-400"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Download .ZIP Again</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleResetConversion}
                      title="Clear result"
                      aria-label="Clear conversion result"
                      className="inline-flex items-center justify-center rounded-xl border border-zinc-300 bg-white p-2.5 text-zinc-600 transition hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* Manifest Metadata Card */}
                {processed.inspection.manifest && (
                  <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-4 dark:border-zinc-800 dark:bg-zinc-950/70">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <PackageOpen className="h-4 w-4 text-blue-500" />
                          <h4 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                            {processed.inspection.manifest.name || 'Chrome Extension'}
                          </h4>
                          {processed.inspection.manifest.version && (
                            <span className="rounded-md border border-zinc-200 bg-white px-2 py-0.5 font-mono text-[11px] font-medium text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300">
                              v{processed.inspection.manifest.version}
                            </span>
                          )}
                          {processed.inspection.manifest.manifestVersion !== null && (
                            <span className="rounded-md border border-blue-500/30 bg-blue-500/10 px-2 py-0.5 font-mono text-[11px] font-medium text-blue-700 dark:text-blue-300">
                              MV{processed.inspection.manifest.manifestVersion}
                            </span>
                          )}
                        </div>
                        {processed.inspection.manifest.description && (
                          <p className="mt-1.5 text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
                            {processed.inspection.manifest.description}
                          </p>
                        )}
                      </div>

                      <div className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-[11px] font-medium text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
                        {processed.inspection.manifest.permissionsCount} permission
                        {processed.inspection.manifest.permissionsCount === 1 ? '' : 's'}
                      </div>
                    </div>
                  </div>
                )}

                {processed.inspection.inspectionWarning && (
                  <div className="flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    <span>{processed.inspection.inspectionWarning}</span>
                  </div>
                )}

                {/* Collapsible Archive File Inspector */}
                {processed.inspection.entries.length > 0 && (
                  <div className="overflow-hidden rounded-xl border border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-950/70">
                    <button
                      type="button"
                      onClick={() => setIsFileListOpen((open) => !open)}
                      aria-expanded={isFileListOpen}
                      className="flex w-full items-center justify-between px-4 py-3 text-left transition hover:bg-zinc-100/80 dark:hover:bg-zinc-900/70"
                    >
                      <div className="flex items-center gap-2">
                        {isFileListOpen ? (
                          <ChevronDown className="h-4 w-4 text-zinc-500" />
                        ) : (
                          <ChevronRight className="h-4 w-4 text-zinc-500" />
                        )}
                        <span className="text-xs font-semibold tracking-wide text-zinc-800 uppercase dark:text-zinc-200">
                          Archive Contents
                        </span>
                        <span className="rounded-full bg-zinc-200 px-2 py-0.5 font-mono text-[11px] text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                          {processed.inspection.fileCount} files
                        </span>
                      </div>

                      <span className="font-mono text-xs text-zinc-500 dark:text-zinc-400">
                        {formatBytes(processed.inspection.totalUncompressedSize)} uncompressed
                      </span>
                    </button>

                    {isFileListOpen && (
                      <div className="border-t border-zinc-200 dark:border-zinc-800">
                        {processed.inspection.entries.length > 8 && (
                          <div className="border-b border-zinc-200 px-3 py-2 dark:border-zinc-800">
                            <div className="relative">
                              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
                              <input
                                type="text"
                                value={fileFilter}
                                onChange={(e) => setFileFilter(e.target.value)}
                                placeholder="Filter files (e.g. manifest.json, .js, .html)..."
                                aria-label="Filter archive files"
                                className="w-full rounded-lg border border-zinc-200 bg-white py-1.5 pr-3 pl-8 font-mono text-xs text-zinc-800 placeholder-zinc-400 outline-none focus:border-emerald-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:placeholder-zinc-600"
                              />
                            </div>
                          </div>
                        )}

                        <ul className="max-h-64 divide-y divide-zinc-200/70 overflow-y-auto dark:divide-zinc-800/70">
                          {filteredEntries.map((entry) => {
                            const isManifest = entry.name.toLowerCase() === 'manifest.json';
                            return (
                              <li
                                key={entry.name}
                                className="flex items-center justify-between gap-3 px-4 py-2 text-xs hover:bg-zinc-100/60 dark:hover:bg-zinc-900/50"
                              >
                                <div className="flex min-w-0 items-center gap-2">
                                  {entry.isDirectory ? (
                                    <Folder className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                                  ) : (
                                    <FileCode2
                                      className={`h-3.5 w-3.5 shrink-0 ${
                                        isManifest ? 'text-emerald-500' : 'text-zinc-400'
                                      }`}
                                    />
                                  )}
                                  <span
                                    className={`truncate font-mono ${
                                      isManifest
                                        ? 'font-semibold text-emerald-700 dark:text-emerald-300'
                                        : 'text-zinc-700 dark:text-zinc-300'
                                    }`}
                                  >
                                    {entry.name}
                                  </span>
                                </div>

                                {!entry.isDirectory && (
                                  <span className="shrink-0 font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                                    {formatBytes(entry.uncompressedSize)}
                                  </span>
                                )}
                              </li>
                            );
                          })}

                          {filteredEntries.length === 0 && (
                            <li className="px-4 py-4 text-center text-xs text-zinc-500">
                              No files match &ldquo;{fileFilter}&rdquo;.
                            </li>
                          )}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </section>
        </main>

        {/* Footer */}
        <footer className="mt-8 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200 pt-5 text-xs text-zinc-500 dark:border-zinc-800/80 dark:text-zinc-500">
          <span>CRX2ZIP · Static Export · Zero Backend Requests</span>
          <span>Pure Browser ArrayBuffer &amp; DataView Unpacker</span>
        </footer>
      </div>
    </div>
  );
}
