'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import PdfPreviewDialog, { fetchPdf, saveBlobUrl, type PdfPreviewFile } from '@/components/admin/PdfPreview';
import { cutsPdfItems, fillColours, groupByCut, matchColorCode, notesWithCut, repeatedColours } from '@/lib/cuts-pdf';

type Photo = { id: number; url: string | null; notes: string | null; shapeIds: number[]; colorIds: number[]; isCoverOnly: boolean; parentPhotoId: number | null };
type Row = { photoId: number; url: string | null; notes: string | null; cut: string; savedCut: string; code: string; savedCode: string; include: boolean };

/**
 * "Cuts & colours PDF": every stone photo under its cut, with the colour code
 * that will be printed. Codes and cut names can be corrected here; by default
 * a correction is also saved to the photo, so Explore Photos and the next PDF
 * have it too.
 */
export default function CutsPdfButton({ categoryId, photos, shapes, colors, onSaved }: {
  categoryId: number;
  photos: Photo[];
  shapes: { id: number; name: string }[];
  colors: { id: number; name: string }[];
  onSaved: (count: number) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [rows, setRows] = useState<Row[]>([]);
  // The one cut to download, by its saved name; null is every cut.
  const [only, setOnly] = useState<string | null>(null);
  const [save, setSave] = useState(true);
  const [busy, setBusy] = useState<'' | 'preview' | 'download'>('');
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<PdfPreviewFile | null>(null);

  // Grouped by the saved cut, so a heading doesn't move while it is retyped.
  const groups = useMemo(() => {
    const bySaved = groupByCut(rows.map((r) => ({ photoId: r.photoId, cut: r.savedCut, code: r.savedCode })));
    const byId = new Map(rows.map((r) => [r.photoId, r]));
    return bySaved.map((g) => ({ savedCut: g.cut, rows: g.items.map((i) => byId.get(i.photoId)!) }));
  }, [rows]);
  const onlyCut = groups.some((g) => g.savedCut === only) ? only : null;
  const shown = onlyCut === null ? rows : rows.filter((r) => r.savedCut === onlyCut);
  const chosen = shown.filter((r) => r.include);
  const missing = chosen.filter((r) => !r.code.trim() || !r.cut.trim()).length;
  const changed = shown.filter((r) => r.cut.trim() !== r.savedCut || printed(r.code) !== r.savedCode);
  // A code outside the category's colours can only be printed, not saved.
  const savable = changed.filter((r) => r.cut.trim() && matchColorCode(r.code, colors));
  const unknown = changed.filter((r) => r.code.trim() && !matchColorCode(r.code, colors));

  function printed(code: string) { return matchColorCode(code, colors)?.name || code.trim(); }
  const patch = (ids: number[], next: Partial<Row>) => setRows((all) => all.map((r) => (ids.includes(r.photoId) ? { ...r, ...next } : r)));

  function open() {
    const byId = new Map(photos.map((p) => [p.id, p]));
    const items = cutsPdfItems(photos, shapes, colors);
    const repeats = repeatedColours(items);
    setRows(items.map((i) => {
      const p = byId.get(i.photoId)!;
      return { photoId: i.photoId, url: p.url, notes: p.notes, cut: i.cut, savedCut: i.cut, code: i.code, savedCode: i.code, include: !repeats.has(i.photoId) };
    }));
    setOnly(null);
    setSave(true);
    setError('');
    if (!ref.current?.open) ref.current?.showModal();
  }

  // The button at the top of the category page links here with ?cuts=1.
  const router = useRouter();
  const asked = useSearchParams().get('cuts') === '1';
  useEffect(() => {
    if (!asked) return;
    open();
    router.replace(`/admin/categories/${categoryId}?tab=photos`, { scroll: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked]);

  const makePdf = () => {
    const send = (r: Row) => ({ photo_id: r.photoId, cut: r.cut, code: printed(r.code) });
    const items = chosen.map(send);
    // One cut still shows every colour: those it has no photo of come from another cut.
    const fill = onlyCut === null ? [] : fillColours(shown.map((r) => printed(r.code)),
      rows.filter((r) => r.savedCut !== onlyCut && r.include && r.cut.trim() && r.code.trim()).map(send));
    return fetchPdf(`/api/admin/categories/${categoryId}/photos-zip`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items, single_cut: onlyCut !== null, fill })
    });
  };

  /** Corrections go on the photos themselves: the colour tag and the note. */
  async function saveChanges() {
    const results = await Promise.all(savable.map(async (r) => {
      const color = matchColorCode(r.code, colors)!;
      const notes = notesWithCut(r.notes, r.cut.trim(), r.savedCode, color.name);
      const res = await fetch('/api/photos/update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: r.photoId, notes, ...(color.name !== r.savedCode ? { color_ids: [color.id] } : {}) })
      }).catch(() => null);
      if (!res?.ok) return false;
      patch([r.photoId], { notes, savedCut: r.cut.trim(), cut: r.cut.trim(), savedCode: color.name, code: color.name });
      return true;
    }));
    const done = results.filter(Boolean).length;
    if (done) onSaved(done);
    if (done < results.length) throw new Error(`${results.length - done} correction${results.length - done === 1 ? '' : 's'} could not be saved, so nothing was downloaded. Please retry.`);
  }

  function closePreview() {
    if (preview) { const { url } = preview; setTimeout(() => URL.revokeObjectURL(url), 10_000); }
    setPreview(null);
  }

  async function run(kind: 'preview' | 'download', chosenName?: string) {
    setBusy(kind);
    setError('');
    try {
      if (kind === 'preview') {
        const { url, fileName } = await makePdf();
        setPreview({ url, fileName, title: onlyCut === null ? 'Cuts & colours preview' : `${shown[0].cut} preview` });
      } else {
        if (save) await saveChanges();
        // The PDF on screen is the same one, so it isn't made twice.
        const file = preview || await makePdf();
        saveBlobUrl(file.url, chosenName || file.fileName);
        if (!preview) setTimeout(() => URL.revokeObjectURL(file.url), 10_000);
        closePreview();
        ref.current?.close();
      }
    } catch (e) {
      closePreview();
      setError((e as Error).message);
    } finally {
      setBusy('');
    }
  }

  return (
    <>
      <button type="button" className="btn-ghost" style={{ fontSize: 12 }} onClick={open}>Cuts &amp; colours PDF</button>
      <dialog ref={ref} className="price-list-dialog cuts-pdf-dialog" aria-labelledby={`${id}-title`}>
        <header className="price-list-dialog-head">
          <h2 id={`${id}-title`}>Cuts &amp; colours PDF</h2>
          <button type="button" aria-label="Close" onClick={() => ref.current?.close()}>×</button>
        </header>
        <div className="price-list-dialog-body">
          {groups.length > 1 && (
            <div className="cuts-pdf-pick" role="group" aria-label="Which cut to download">
              {[null, ...groups.map((g) => g.savedCut)].map((c) => (
                <button key={c ?? ''} type="button" className={`tag-chip ${onlyCut === c ? 'active' : ''}`} aria-pressed={onlyCut === c} onClick={() => setOnly(c)}>{c ?? 'All cuts'}</button>
              ))}
            </div>
          )}
          <p className="price-list-note">Untick anything to leave out. If a colour code or cut name is wrong, type the right one.</p>
          <datalist id={`${id}-codes`}>{colors.map((c) => <option key={c.id} value={c.name} />)}</datalist>
          {rows.length === 0 && <p className="price-list-note">No photos have a single colour chosen yet. Choose each photo’s colour below first.</p>}
          {groups.filter((g) => onlyCut === null || g.savedCut === onlyCut).map((g) => {
            const ids = g.rows.map((r) => r.photoId);
            const on = g.rows.filter((r) => r.include).length;
            return (
              <section key={g.savedCut} className="cuts-pdf-cut">
                <div className="cuts-pdf-cut-head">
                  <input type="checkbox" aria-label={`Include all ${g.savedCut}`} checked={on === ids.length}
                    ref={(el) => { if (el) el.indeterminate = on > 0 && on < ids.length; }} onChange={(e) => patch(ids, { include: e.target.checked })} />
                  <input type="text" aria-label={`Cut name for ${g.savedCut}`} maxLength={40} value={g.rows[0].cut} onChange={(e) => patch(ids, { cut: e.target.value })} />
                  <span>{on} of {ids.length}</span>
                </div>
                <div className="cuts-pdf-grid">
                  {g.rows.map((r) => (
                    <div key={r.photoId} className={`cuts-pdf-stone${r.include ? '' : ' is-off'}`}>
                      <label>
                        {r.url && <img src={r.url} alt={`${r.cut} ${r.code}`} loading="lazy" />}
                        <input type="checkbox" aria-label={`Include ${r.savedCut} ${r.savedCode}`} checked={r.include} onChange={(e) => patch([r.photoId], { include: e.target.checked })} />
                      </label>
                      <input type="text" aria-label={`Colour code for ${r.savedCut} ${r.savedCode}`} list={`${id}-codes`} maxLength={40} autoComplete="off"
                        className={printed(r.code) !== r.savedCode ? 'is-changed' : undefined}
                        value={r.code} onChange={(e) => patch([r.photoId], { code: e.target.value })} onBlur={() => patch([r.photoId], { code: printed(r.code) })} />
                    </div>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
        <div className="cuts-pdf-status">
          {savable.length > 0 && (
            <label className="price-list-save">
              <input type="checkbox" checked={save} onChange={(e) => setSave(e.target.checked)} />
              <span>Also save {savable.length === 1 ? 'this correction' : `these ${savable.length} corrections`} to the photos when I download</span>
            </label>
          )}
          {unknown.length > 0 && <p className="price-list-note">{unknown.map((r) => r.code.trim()).join(', ')} {unknown.length === 1 ? 'is' : 'are'} not in this category’s colours, so {unknown.length === 1 ? 'it prints' : 'they print'} on this PDF only.</p>}
          {missing > 0 && <p className="price-list-error">{missing} chosen photo{missing === 1 ? ' needs' : 's need'} a colour code and cut name.</p>}
          {error && <p className="price-list-error" role="alert">{error}</p>}
        </div>
        <footer className="price-list-dialog-foot">
          <button type="button" className="btn-ghost" onClick={() => ref.current?.close()}>Cancel</button>
          {/* The PDF always opens in a preview first, where its file name can be changed. */}
          <button type="button" className="btn" disabled={!chosen.length || missing > 0 || busy !== ''} onClick={() => run('preview')}>{busy === 'preview' ? 'Making PDF…' : 'Preview & download'}</button>
        </footer>
      </dialog>
      <PdfPreviewDialog file={preview} onClose={closePreview} onDownload={(name) => run('download', name)} downloading={busy === 'download'} />
    </>
  );
}
