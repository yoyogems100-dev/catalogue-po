'use client';

import { useId, useRef, useState } from 'react';
import { CUSTOMER_NAME_MAX, todayIso } from '@/lib/price-list-options';
import { SHAPE_GROUP_LABEL, shapeGroupsFor, type ShapeGroup } from '@/lib/shape-groups';
import { ROUNDING_OPTIONS, type PriceRounding } from '@/lib/price-adjust';
import PdfPreviewDialog, { fetchPdf, saveBlobUrl, type PdfPreviewFile } from '@/components/admin/PdfPreview';

type SavedList = { id: number; customerName: string; priceDate: string };

/**
 * "Download price list". First asks who the copy is for (a saved customer,
 * any buyer account, or a typed name; optional) and the date to print, and
 * can keep those prices as that customer's saved copy for next time.
 *
 * On the Pricing page it is handed what is on screen (`current`). Elsewhere
 * it prints the saved prices: the customer's own when their name matches a
 * saved copy, else the defaults. Moissanite downloads its own chart.
 */
export default function PriceListDownloadButton({ categoryId, className = 'btn-ghost', disabled = false, current, onSaved, rmbAvailable = false, defaultGroup }: {
  categoryId: number;
  className?: string;
  disabled?: boolean;
  /** What is on screen: which list it came from, the grid's prices (Crushed
      Ice only) and who it's for. */
  current?: { sourceListId: number | null; prices?: (number | null)[][]; customerName: string; date: string };
  /** Called with the saved list's id after a download that saved the customer's prices. */
  onSaved?: (listId: number) => void;
  /** The category is priced in RMB: ask whether to print ₹ or ¥ prices. */
  rmbAvailable?: boolean;
  /** Which of the category's two lists to start on (the shape on screen). */
  defaultGroup?: ShapeGroup | null;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const nameListId = useId();
  const [lists, setLists] = useState<SavedList[]>([]);
  // Buyer account names, offered alongside the customers with saved prices.
  const [buyers, setBuyers] = useState<string[]>([]);
  const [name, setName] = useState('');
  const [date, setDate] = useState('');
  const [save, setSave] = useState(true);
  const [opening, setOpening] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [currency, setCurrency] = useState<'INR' | 'RMB'>('INR');
  // Excellent and Coloured CZ are two separate lists each.
  const groups = shapeGroupsFor(categoryId);
  const [group, setGroup] = useState<ShapeGroup>(groups[0] ?? 'fancy');
  const inRmb = rmbAvailable && currency === 'RMB';
  // Prices print rounded UP (21.25 → 21.3); rupees only.
  const [rounding, setRounding] = useState<PriceRounding>('exact');
  const [preview, setPreview] = useState<PdfPreviewFile | null>(null);
  const [previewing, setPreviewing] = useState(false);

  const plainUrl = `/api/admin/pricing/pdf?category_id=${categoryId}`;
  const match = lists.find((l) => l.customerName.trim().toLowerCase() === name.trim().toLowerCase()) || null;

  async function open() {
    setOpening(true);
    setError('');
    try {
      const res = await fetch(`/api/admin/pricing/grid?category_id=${categoryId}`);
      if (!res.ok) throw new Error();
      let data = await res.json();
      // Crushed Ice prints 1 decimal by default (owner's choice); small prices elsewhere
      // (Swiss at ₹0.75) would be distorted, so they default to as saved.
      const roundByDefault = Boolean(data.grid);
      // Every other category: its saved customers and the buyer accounts.
      if (!data.grid) {
        const plain = await fetch(`/api/admin/pricing/customer?category_id=${categoryId}`);
        if (!plain.ok) throw new Error();
        data = await plain.json();
      }
      setLists(data.lists || []);
      setBuyers(data.buyers || []);
      setName(current?.customerName || '');
      setDate(current?.date || todayIso());
      setSave(true);
      setCurrency('INR');
      setGroup(defaultGroup || groups[0] || 'fancy');
      setRounding(roundByDefault ? 'tenth' : 'exact');
      dialogRef.current?.showModal();
    } catch {
      // The dialog is a convenience; the saved list must still be one click away.
      window.location.href = plainUrl;
    } finally {
      setOpening(false);
    }
  }

  // Saves the customer's prices only when asked to and a name is given.
  // RMB prints the default supplier prices: customer prices are rupees, so
  // nothing is saved for a customer from an RMB copy.
  const willSave = save && name.trim() !== '' && !inRmb;

  function requestPdf(saveForCustomer: boolean) {
    // Off the Pricing page, a known customer's copy prints their own saved prices.
    const body = inRmb
      ? { source_list_id: null }
      : current
      ? { source_list_id: current.sourceListId, ...(current.prices ? { prices: current.prices } : {}) }
      : { source_list_id: match?.id ?? null };
    return fetchPdf('/api/admin/pricing/pdf', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category_id: categoryId, customer_name: name, date, save_for_customer: saveForCustomer && !inRmb, currency: inRmb ? 'RMB' : 'INR', round: inRmb ? 'exact' : rounding, ...(groups.length ? { shape_group: group } : {}), ...body })
    });
  }

  function closePreview() {
    // Later, so a download started from it isn't cut off.
    if (preview) { const url = preview.url; setTimeout(() => URL.revokeObjectURL(url), 10_000); }
    setPreview(null);
  }

  // A look at the PDF first. Never saves anything; saving happens on Download.
  async function showPreview() {
    setPreviewing(true);
    setError('');
    try {
      const { url, fileName } = await requestPdf(false);
      setPreview({ url, fileName, title: 'Price list preview' });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPreviewing(false);
    }
  }

  // Runs from the preview's Download, with the file name chosen there.
  async function download(chosenName?: string) {
    // From the preview, with nothing to save: the PDF on screen is the download.
    if (preview && !willSave) {
      saveBlobUrl(preview.url, chosenName || preview.fileName);
      closePreview();
      dialogRef.current?.close();
      return;
    }
    setBusy(true);
    setError('');
    try {
      const { url, fileName, res } = await requestPdf(willSave);
      saveBlobUrl(url, chosenName || fileName);
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      const savedId = Number(res.headers.get('X-Price-List-Id'));
      if (savedId) onSaved?.(savedId);
      closePreview();
      dialogRef.current?.close();
    } catch (e) {
      setError((e as Error).message);
      closePreview();
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" className={className} onClick={open} disabled={disabled || opening}>
        {opening ? 'Opening…' : 'Download price list'}
      </button>
      <dialog ref={dialogRef} className="price-list-dialog" aria-labelledby={`${nameListId}-title`}>
        <header className="price-list-dialog-head">
          <h2 id={`${nameListId}-title`}>Download price list</h2>
          <button type="button" aria-label="Close" onClick={() => dialogRef.current?.close()}>×</button>
        </header>
        <div className="price-list-dialog-body">
          {groups.length > 0 && (
            <fieldset className="price-list-group">
              <legend>Which list?</legend>
              {groups.map((g) => (
                <label key={g}><input type="radio" name={`${nameListId}-group`} checked={group === g} onChange={() => { setGroup(g); setError(''); }} /> {SHAPE_GROUP_LABEL[g]}</label>
              ))}
            </fieldset>
          )}
          <div className="price-list-fields">
            <label>
              <span>Customer name <em>optional</em></span>
              <input value={name} maxLength={CUSTOMER_NAME_MAX} placeholder="e.g. Sharma Jewellers" list={`${nameListId}-names`}
                onChange={(e) => setName(e.target.value)} autoComplete="off" />
              <datalist id={`${nameListId}-names`}>
                {lists.map((l) => <option key={l.id} value={l.customerName} />)}
                {buyers.filter((b) => !lists.some((l) => l.customerName.trim().toLowerCase() === b.toLowerCase())).map((b) => <option key={`b-${b}`} value={b} />)}
              </datalist>
            </label>
            <label>
              <span>Date</span>
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
            </label>
          </div>
          {rmbAvailable && (
            <fieldset className="price-list-currency">
              <legend>Prices in</legend>
              <label><input type="radio" name={`${nameListId}-cur`} checked={currency === 'INR'} onChange={() => setCurrency('INR')} /> ₹ Rupees</label>
              <label><input type="radio" name={`${nameListId}-cur`} checked={currency === 'RMB'} onChange={() => setCurrency('RMB')} /> ¥ RMB</label>
            </fieldset>
          )}
          {!inRmb && (
            <label className="price-list-round">
              <span>Round prices</span>
              <select value={rounding} onChange={(e) => setRounding(e.target.value as PriceRounding)}>
                {ROUNDING_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </label>
          )}
          <p className="price-list-note">
            {inRmb
              ? 'Prints the supplier RMB prices.'
              : current?.prices
              ? 'The PDF uses the prices on screen, including changes you haven’t saved.'
              : current?.sourceListId
                ? 'The PDF uses the saved prices on screen.'
              : match
                ? `Uses ${match.customerName}’s saved prices (last updated ${new Date(match.priceDate + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}).`
                : 'Uses the default prices. To change prices first, open Pricing.'}
            {!inRmb && rounding !== 'exact' && ' Prices are rounded up; if you save them for the customer, the rounded prices are saved.'}
          </p>
          {name.trim() !== '' && !inRmb && (
            <label className="price-list-save">
              <input type="checkbox" checked={save} onChange={(e) => setSave(e.target.checked)} />
              <span>Save {groups.length ? 'both lists’' : 'these'} prices as <b>{name.trim()}</b>’s prices, so they open next time</span>
            </label>
          )}
          {error && <p className="price-list-error" role="alert">{error}</p>}
        </div>
        <footer className="price-list-dialog-foot">
          <button type="button" className="btn-ghost" onClick={() => dialogRef.current?.close()}>Cancel</button>
          {/* The PDF always opens in a preview first, where its file name can be changed. */}
          <button type="button" className="btn" onClick={showPreview} disabled={previewing || busy || !date}>{previewing ? 'Making PDF…' : 'Preview & download'}</button>
        </footer>
      </dialog>
      <PdfPreviewDialog file={preview} onClose={closePreview} onDownload={download} downloading={busy} />
    </>
  );
}
