'use client';

import { useEffect, useId, useRef, useState } from 'react';

export type PdfPreviewFile = {
  /** A blob: URL of the PDF, made with `URL.createObjectURL`. */
  url: string;
  fileName: string;
  title: string;
};

/** Saves a blob: URL under a file name (the `download` attribute needs a same-origin URL). */
export function saveBlobUrl(url: string, fileName: string) {
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/**
 * A typed file name made safe to save: characters phones and Windows refuse
 * are dropped, and it always ends in .pdf. Empty falls back to `fallback`.
 */
export function cleanPdfName(typed: string, fallback: string): string {
  const base = typed
    .replace(/\.pdf$/i, '')
    .replace(/[\u0000-\u001f\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .slice(0, 120);
  return base ? `${base}.pdf` : fallback;
}

/** Fetches a PDF into a blob: URL, with the file name from Content-Disposition (else the URL). */
export async function fetchPdf(input: string, init?: RequestInit): Promise<{ url: string; fileName: string; res: Response }> {
  const res = await fetch(input, init);
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'The PDF could not be made. Please retry.');
  // A signed-out session is sent to a login page, which is not a PDF.
  if ((res.headers.get('Content-Type') || '').includes('text/html')) throw new Error('The PDF could not be opened. Please retry.');
  const blob = await res.blob();
  const fromHeader = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '')?.[1];
  const finalUrl = new URL(res.url || input, window.location.href);
  // Charts redirect to storage, which hides that header but keeps ?download=name.
  const fromStorage = finalUrl.searchParams.get('download');
  const fromUrl = decodeURIComponent(finalUrl.pathname.split('/').pop() || '');
  const fileName = fromHeader || fromStorage || (fromUrl.toLowerCase().endsWith('.pdf') ? fromUrl : 'document.pdf');
  return { url: URL.createObjectURL(new Blob([blob], { type: 'application/pdf' })), fileName, res };
}

/**
 * A full-screen look at a PDF before it is downloaded. Desktop and iPhone
 * browsers show it inline; Android Chrome can't show a PDF inside a page, so
 * there it offers to open it in the phone's own viewer instead.
 *
 * The file name can be changed before saving.
 *
 * `onDownload` replaces the plain save, for a download that does more (the
 * price list can also save a customer's prices); it gets the chosen name.
 */
export default function PdfPreviewDialog({ file, onClose, onDownload, downloading = false }: {
  file: PdfPreviewFile | null;
  onClose: () => void;
  onDownload?: (fileName: string) => void;
  downloading?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const nameId = useId();
  const [inline, setInline] = useState(true);
  const [name, setName] = useState('');

  // Each new PDF starts with its own suggested name.
  useEffect(() => { setName((file?.fileName || '').replace(/\.pdf$/i, '')); }, [file?.url, file?.fileName]);

  function download() {
    if (!file) return;
    const fileName = cleanPdfName(name, file.fileName);
    if (onDownload) onDownload(fileName); else saveBlobUrl(file.url, fileName);
  }

  useEffect(() => {
    // Only known after mount (no `navigator` on the server).
    setInline((navigator as Navigator & { pdfViewerEnabled?: boolean }).pdfViewerEnabled !== false);
  }, []);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (file && !dialog.open) dialog.showModal();
    if (!file && dialog.open) dialog.close();
  }, [file]);

  return (
    <dialog ref={ref} className="pdf-preview-dialog" aria-labelledby={titleId} onClose={onClose}>
      <header className="price-list-dialog-head">
        <h2 id={titleId}>{file?.title || 'Preview'}</h2>
        <button type="button" aria-label="Close preview" onClick={() => ref.current?.close()}>×</button>
      </header>
      <div className="pdf-preview-body">
        {file && (inline
          ? <iframe src={`${file.url}#view=FitH`} title={file.title} />
          : (
            <div className="pdf-preview-fallback">
              <p>This phone can’t show a PDF inside the page.</p>
              <a className="btn" href={file.url} target="_blank" rel="noopener noreferrer">Open preview</a>
            </div>
          ))}
      </div>
      <footer className="price-list-dialog-foot">
        <form className="pdf-preview-name" onSubmit={(e) => { e.preventDefault(); if (!downloading) download(); }}>
          <label htmlFor={nameId}>File name</label>
          <span className="pdf-preview-name-field">
            <input
              id={nameId}
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onFocus={(e) => e.currentTarget.select()}
              placeholder={(file?.fileName || '').replace(/\.pdf$/i, '')}
              maxLength={124}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              enterKeyHint="done"
            />
            <span aria-hidden="true">.pdf</span>
          </span>
        </form>
        <button type="button" className="btn-ghost" onClick={() => ref.current?.close()}>Close</button>
        <button type="button" className="btn" disabled={!file || downloading} onClick={download}>
          {downloading ? 'Downloading…' : 'Download'}
        </button>
      </footer>
    </dialog>
  );
}

/**
 * A GET link to a PDF (e.g. the shape & size chart) that shows it first.
 * Falls back to the plain link if it can't be fetched.
 */
export function PdfPreviewLink({ href, title, className = 'btn-ghost', ariaLabel, tooltip, busyContent = 'Opening…', children }: {
  href: string;
  title: string;
  className?: string;
  ariaLabel?: string;
  tooltip?: string;
  /** Shown while the PDF loads (an icon button keeps its icon). */
  busyContent?: React.ReactNode;
  children: React.ReactNode;
}) {
  const [file, setFile] = useState<PdfPreviewFile | null>(null);
  const [busy, setBusy] = useState(false);

  async function open(e: React.MouseEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const { url, fileName } = await fetchPdf(href);
      setFile({ url, fileName, title });
    } catch {
      window.location.href = href;
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <a className={className} href={href} onClick={open} aria-label={ariaLabel} title={tooltip} aria-busy={busy}>{busy ? busyContent : children}</a>
      <PdfPreviewDialog file={file} onClose={() => { if (file) { const url = file.url; setTimeout(() => URL.revokeObjectURL(url), 10_000); } setFile(null); }} />
    </>
  );
}
