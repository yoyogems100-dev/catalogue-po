'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  EMPTY_STATE, activeStoneIds, effectiveView, enquiryText, groupPhotos, photoEnquiryText, photosForStones,
  readState, shapeCountByStone, sizeText, stonesMatching, visiblePhotos, writeState,
  type GalleryPhoto, type GalleryShape, type GalleryState, type GalleryStone, type ViewMode
} from '@/lib/semi-precious-gallery';
import { pinRequestUrl } from '@/lib/pin-request';

// The full catalogue and order form are behind the trade sign-in.
const CATALOGUE_SIGN_IN = '/po/account/login?next=%2Fpo';

// Photos only (owner, 2026-12-16): stone patterns at the top, pick any number
// of them and the photos narrow to those stones; shapes filter too. Public: no PIN needed
// (the full catalogue and order form still are). Buyers ask about a stone on
// WhatsApp; there is no purchase form here. The filters live
// in the address, so a refresh, the back button or a shared link keeps them.
export default function Gallery({ shapes, stones, photos, whatsapp, pdf }: {
  shapes: GalleryShape[]; stones: GalleryStone[]; photos: GalleryPhoto[]; whatsapp: string | null;
  /** The ready-made PDF catalogue (public storage), if there is one. */
  pdf?: string | null;
}) {
  const [state, setState] = useState<GalleryState>(EMPTY_STATE);
  const [ready, setReady] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const resultsTop = useRef<HTMLDivElement>(null);

  // The page is pre-rendered, so the address is read after it mounts.
  useEffect(() => {
    setState(readState(window.location.search, stones, shapes));
    setReady(true);
  }, [stones, shapes]);
  useEffect(() => {
    if (!ready) return;
    const next = `${window.location.pathname}${writeState(state)}`;
    if (next !== `${window.location.pathname}${window.location.search}`) window.history.replaceState(null, '', next);
  }, [state, ready]);

  const stoneById = useMemo(() => new Map(stones.map((s) => [s.id, s])), [stones]);
  const shapeById = useMemo(() => new Map(shapes.map((s) => [s.id, s])), [shapes]);
  const counts = useMemo(() => shapeCountByStone(photos), [photos]);
  const byStone = useMemo(() => photosForStones(photos, activeStoneIds(state, stones)), [photos, state, stones]);
  const visible = useMemo(() => visiblePhotos(photos, state, stones), [photos, state, stones]);
  const view = effectiveView(state);
  const groups = useMemo(() => groupPhotos(visible, view, shapes, stones, state.stones), [visible, view, shapes, stones, state.stones]);
  const ordered = useMemo(() => groups.flatMap((g) => g.items), [groups]);
  const index = open === null ? -1 : ordered.findIndex((p) => p.id === open);
  const current = index >= 0 ? ordered[index] : null;
  const picked = state.stones.map((id) => stoneById.get(id)).filter((s): s is GalleryStone => !!s);
  const filtered = state.stones.length > 0 || !!state.q.trim() || state.shape !== null;

  const update = (patch: Partial<GalleryState>) => setState((s) => ({ ...s, ...patch }));
  const toggleStone = (id: number) =>
    setState((s) => ({ ...s, stones: s.stones.includes(id) ? s.stones.filter((x) => x !== id) : [...s.stones, id] }));
  const clearAll = () => setState(EMPTY_STATE);
  // Picked stones beat the search, so a leftover search word only confuses.
  const closeSheet = () => {
    setSheetOpen(false);
    setState((s) => (s.stones.length && s.q ? { ...s, q: '' } : s));
  };
  const showResults = () => resultsTop.current?.scrollIntoView({ behavior: prefersMotion() ? 'smooth' : 'auto', block: 'start' });

  const openPhoto = (id: number, el: HTMLElement) => { opener.current = el; setOpen(id); };
  const closePhoto = useCallback(() => { setOpen(null); opener.current?.focus(); }, []);
  const step = useCallback((d: number) => {
    if (!ordered.length || index < 0) return;
    setOpen(ordered[(index + d + ordered.length) % ordered.length].id);
  }, [ordered, index]);

  const ask = (msg: string) => (whatsapp ? `https://wa.me/${whatsapp}?text=${encodeURIComponent(msg)}` : null);
  const generalAsk = ask(enquiryText(picked));

  return (
    <div className="spg">
      <header className="spg-hero">
        <div className="spg-wrap spg-top-row">
          <a href="/" aria-label="YOYO GEMS home"><img src="/brand/yoyo-logo-horizontal-white.png" alt="YOYO GEMS" /></a>
          <a className="spg-signin" href={CATALOGUE_SIGN_IN}>Sign in to order</a>
        </div>
        <div className="spg-wrap spg-hero-body">
          <div className="spg-hero-text">
            <p className="spg-eyebrow">Semi Precious Beads</p>
            <h1>Find your stone</h1>
            <p>{stones.length} natural stones in {shapes.length} shapes. Choose the patterns you like to see them in every shape.</p>
            <button type="button" className="spg-hero-cta" onClick={() => setSheetOpen(true)} aria-haspopup="dialog">
              <span className="spg-stack" aria-hidden="true">
                {(picked.length ? picked : stones).slice(0, 3).map((s) => s.swatch && <img key={s.id} src={s.swatch} alt="" />)}
              </span>
              {picked.length ? `${picked.length} ${picked.length === 1 ? 'stone' : 'stones'} chosen · Change` : 'Choose your stones'}
            </button>
            {pdf && (
              <a className="spg-pdf" href={pdf} target="_blank" rel="noopener noreferrer">
                <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M12 3v12m0 0l-5-5m5 5l5-5M5 21h14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
                Download PDF catalogue
              </a>
            )}
          </div>
          <div className="spg-hero-art" aria-hidden="true">
            {stones.slice(0, 7).map((s, i) => s.swatch && <img key={s.id} src={s.swatch} alt="" style={{ ['--i' as string]: i }} />)}
          </div>
        </div>
      </header>

      <div className="spg-bar" ref={resultsTop}>
        <div className="spg-wrap spg-bar-inner">
          <div className="spg-bar-row">
            <button type="button" className={`spg-stones-btn${picked.length ? ' on' : ''}`} onClick={() => setSheetOpen(true)} aria-haspopup="dialog">
              <span className="spg-stack" aria-hidden="true">
                {(picked.length ? picked : stones).slice(0, 3).map((s) => s.swatch && <img key={s.id} src={s.swatch} alt="" />)}
              </span>
              {picked.length ? `${picked.length} ${picked.length === 1 ? 'stone' : 'stones'}` : 'Stones'}
              <span className="spg-caret" aria-hidden="true">▾</span>
            </button>
            <div className="spg-seg" role="group" aria-label="Group photos">
              {(['shape', 'stone'] as ViewMode[]).map((v) => (
                <button key={v} type="button" aria-pressed={view === v} onClick={() => update({ view: v })}>By {v}</button>
              ))}
            </div>
          </div>
          <div className="spg-pills" role="group" aria-label="Shape">
            <button type="button" className="spg-pill" aria-pressed={state.shape === null} onClick={() => update({ shape: null })}>All shapes <b>{byStone.length}</b></button>
            {shapes.map((s) => {
              const n = byStone.filter((p) => p.shapeId === s.id).length;
              const on = state.shape === s.id;
              return (
                <button key={s.id} type="button" className="spg-pill" aria-pressed={on} disabled={!n && !on} onClick={() => update({ shape: on ? null : s.id })}>
                  <ShapeGlyph icon={s.icon} />{s.name} <b>{n}</b>
                </button>
              );
            })}
          </div>
          {picked.length > 0 && (
            <div className="spg-chips">
              {picked.map((s) => (
                <button key={s.id} type="button" className="spg-chip" onClick={() => toggleStone(s.id)} aria-label={`Remove ${s.name}`}>
                  {s.swatch && <img src={s.swatch} alt="" />}{s.name}<span aria-hidden="true">×</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <main className="spg-wrap spg-main">
        <div className="spg-result">
          <p aria-live="polite">
            <strong>{visible.length}</strong> {visible.length === 1 ? 'photo' : 'photos'}
            {state.shape !== null && <> in {shapeById.get(state.shape)?.name}</>}
            {!state.stones.length && state.q.trim() && <> for “{state.q.trim()}”</>}
          </p>
          {filtered && <button type="button" className="spg-text-btn" onClick={clearAll}>Show everything</button>}
        </div>

        {!groups.length && (
          <div className="spg-empty">
            <div className="spg-empty-art" aria-hidden="true">{picked.slice(0, 3).map((s) => s.swatch && <img key={s.id} src={s.swatch} alt="" />)}</div>
            <p>{picked.length && state.shape !== null
              ? `${picked.map((s) => s.name).join(', ')} ${picked.length === 1 ? 'does' : 'do'} not come in ${shapeById.get(state.shape)?.name}.`
              : 'Nothing matches yet.'}</p>
            <button type="button" className="spg-primary" onClick={() => update({ shape: null })}>See all shapes</button>
          </div>
        )}

        {groups.map((g) => {
          const shape = g.kind === 'shape' ? shapeById.get(g.id) : undefined;
          const stone = g.kind === 'stone' ? stoneById.get(g.id) : undefined;
          return (
            <section key={`${g.kind}-${g.id}`} className="spg-group" aria-label={shape?.name || stone?.name}>
              <div className="spg-group-head">
                {shape && <span className="spg-group-icon"><ShapeGlyph icon={shape.icon} size={22} /></span>}
                {stone?.swatch && <img className="spg-group-swatch" src={stone.swatch} alt="" />}
                <div>
                  <h2>{shape?.name || stone?.name}</h2>
                  <p>
                    {shape && <>{g.items.length} {g.items.length === 1 ? 'stone' : 'stones'}{shape.sizes.length ? ` · ${sizeText(shape.sizes)}` : ''}</>}
                    {stone && <>In {g.items.length} {g.items.length === 1 ? 'shape' : 'shapes'}</>}
                  </p>
                </div>
              </div>
              <div className="spg-grid">
                {g.items.map((p) => {
                  const st = stoneById.get(p.stoneId);
                  const sh = shapeById.get(p.shapeId);
                  return (
                    <button key={p.id} type="button" className="spg-card" onClick={(e) => openPhoto(p.id, e.currentTarget)}
                      aria-label={`${st?.name}, ${sh?.name}. Open photo`}>
                      <Thumb src={p.thumb} full={p.url} />
                      <span className="spg-card-foot">
                        {g.kind === 'shape'
                          ? <>{st?.swatch && <img className="spg-dot" src={st.swatch} alt="" loading="lazy" />}<span className="spg-name">{st?.name}</span></>
                          : <><span className="spg-dot spg-dot-shape"><ShapeGlyph icon={sh?.icon ?? null} /></span>
                            <span className="spg-name">{sh?.name}{sh?.sizes.length ? <small>{sizeText(sh.sizes)}</small> : null}</span></>}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          );
        })}
      </main>

      <section className="spg-wrap spg-access" aria-labelledby="spg-access-title">
        <div>
          <h2 id="spg-access-title">See the complete catalogue and place orders</h2>
          <p>Every category, every shape and size, and the order form. Sign in with your WhatsApp number and PIN.</p>
        </div>
        <div className="spg-access-actions">
          <a className="spg-primary" href={CATALOGUE_SIGN_IN}>Sign in with PIN</a>
          <a className="spg-pin-link" href={pinRequestUrl()} target="_blank" rel="noopener noreferrer">
            Don&rsquo;t know your PIN? <strong>Request PIN on WhatsApp</strong>
          </a>
        </div>
      </section>

      <footer className="spg-foot">
        <div className="spg-wrap">
          <p>Prices and availability are confirmed by the YOYO GEMS team.</p>
          {generalAsk && (
            <a className="spg-wa" href={generalAsk} target="_blank" rel="noopener noreferrer">
              <WhatsAppGlyph />{picked.length ? `Ask about ${picked.length === 1 ? picked[0].name : `these ${picked.length} stones`}` : 'Message us on WhatsApp'}
            </a>
          )}
        </div>
      </footer>

      {sheetOpen && (
        <StoneSheet stones={stones} picked={state.stones} counts={counts} resultCount={visible.length}
          q={state.q} onQuery={(q) => update({ q })} onToggle={toggleStone} onClear={() => update({ stones: [], q: '' })}
          onClose={closeSheet} onDone={() => { closeSheet(); showResults(); }} />
      )}

      {current && (
        <Viewer photo={current} index={index} total={ordered.length} stone={stoneById.get(current.stoneId)} shape={shapeById.get(current.shapeId)}
          next={ordered[(index + 1) % ordered.length]} prev={ordered[(index - 1 + ordered.length) % ordered.length]}
          ask={ask(photoEnquiryText(stoneById.get(current.stoneId)?.name ?? '', shapeById.get(current.shapeId), current.id))}
          onStep={step} onClose={closePhoto} />
      )}
    </div>
  );
}

function prefersMotion() {
  return typeof window !== 'undefined' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function StoneGrid({ stones, picked, counts, onToggle }: {
  stones: GalleryStone[]; picked: number[]; counts: Map<number, number>; onToggle: (id: number) => void;
}) {
  return (
    <div className="spg-swatches" role="group" aria-label="Stones">
      {stones.map((s) => {
        const on = picked.includes(s.id);
        const n = counts.get(s.id) || 0;
        return (
          <button key={s.id} type="button" className={`spg-swatch${on ? ' on' : ''}`} aria-pressed={on} onClick={() => onToggle(s.id)} title={`${s.name} · ${n} ${n === 1 ? 'shape' : 'shapes'}`}>
            <span className="spg-swatch-img">
              {s.swatch ? <img src={s.swatch} alt="" loading="lazy" /> : null}
              <span className="spg-check" aria-hidden="true">✓</span>
            </span>
            <span className="spg-swatch-name">{s.name}</span>
            <span className="spg-swatch-count">{n} {n === 1 ? 'shape' : 'shapes'}</span>
          </button>
        );
      })}
    </div>
  );
}

function StoneSheet({ stones, picked, counts, resultCount, q, onQuery, onToggle, onClear, onClose, onDone }: {
  stones: GalleryStone[]; picked: number[]; counts: Map<number, number>; resultCount: number; q: string;
  onQuery: (q: string) => void; onToggle: (id: number) => void; onClear: () => void; onClose: () => void; onDone: () => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const matching = stonesMatching(stones, q);
  useModal(panel, onClose);
  return (
    <div className="spg-sheet-backdrop" onClick={onClose}>
      <div className="spg-sheet" role="dialog" aria-modal="true" aria-labelledby="spg-sheet-title" ref={panel} onClick={(e) => e.stopPropagation()}>
        <div className="spg-sheet-grip" aria-hidden="true" />
        <div className="spg-sheet-head">
          <h2 id="spg-sheet-title">Choose stones</h2>
          <button type="button" className="spg-icon-btn" aria-label="Close" onClick={onClose}>×</button>
        </div>
        <input type="search" className="spg-search" placeholder={`Search ${stones.length} stones`} value={q} onChange={(e) => onQuery(e.target.value)} aria-label="Search stones" />
        <div className="spg-sheet-body">
          {matching.length
            ? <StoneGrid stones={matching} picked={picked} counts={counts} onToggle={onToggle} />
            : <p className="spg-empty-inline">No stone called “{q}”.</p>}
        </div>
        <div className="spg-sheet-foot">
          <button type="button" className="spg-text-btn" onClick={onClear} disabled={!picked.length && !q}>Clear</button>
          <button type="button" className="spg-primary" onClick={onDone}>
            Show {resultCount} {resultCount === 1 ? 'photo' : 'photos'}
          </button>
        </div>
      </div>
    </div>
  );
}

function Viewer({ photo, index, total, stone, shape, next, prev, ask, onStep, onClose }: {
  photo: GalleryPhoto; index: number; total: number; stone?: GalleryStone; shape?: GalleryShape;
  next: GalleryPhoto; prev: GalleryPhoto; ask: string | null; onStep: (d: number) => void; onClose: () => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const touchX = useRef<number | null>(null);
  const [loaded, setLoaded] = useState(false);
  useModal(panel, onClose);
  useEffect(() => { setLoaded(false); }, [photo.id]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') onStep(1);
      else if (e.key === 'ArrowLeft') onStep(-1);
    };
    document.addEventListener('keydown', onKey);
    // Fetch the neighbours now so stepping feels instant.
    for (const p of [next, prev]) { const i = new Image(); i.src = p.url; }
    return () => document.removeEventListener('keydown', onKey);
  }, [onStep, next, prev]);

  return (
    <div className="spg-view" role="dialog" aria-modal="true" aria-label={`${stone?.name}, ${shape?.name}`} ref={panel} onClick={onClose}
      onTouchStart={(e) => { touchX.current = e.touches[0].clientX; }}
      onTouchEnd={(e) => {
        if (touchX.current === null) return;
        const dx = e.changedTouches[0].clientX - touchX.current;
        touchX.current = null;
        if (Math.abs(dx) > 50) onStep(dx < 0 ? 1 : -1);
      }}>
      <button type="button" className="spg-close" aria-label="Close photo" onClick={onClose}>×</button>
      {total > 1 && <button type="button" className="spg-nav spg-prev" aria-label="Previous photo" onClick={(e) => { e.stopPropagation(); onStep(-1); }}>‹</button>}
      {total > 1 && <button type="button" className="spg-nav spg-next" aria-label="Next photo" onClick={(e) => { e.stopPropagation(); onStep(1); }}>›</button>}
      <figure onClick={(e) => e.stopPropagation()}>
        <div className={`spg-view-frame${loaded ? ' loaded' : ''}`}>
          <img key={photo.id} src={photo.url} alt={`${stone?.name}, ${shape?.name}`} onLoad={() => setLoaded(true)} />
        </div>
        <figcaption>
          <span className="spg-view-stone">
            {stone?.swatch && <img className="spg-dot" src={stone.swatch} alt="" />}
            <strong>{stone?.name}</strong>
          </span>
          <span className="spg-view-shape"><ShapeGlyph icon={shape?.icon ?? null} />{shape?.name}{shape?.sizes.length ? ` · ${sizeText(shape.sizes)}` : ''}</span>
          <span className="spg-count">{index + 1} of {total}</span>
          {ask && <a className="spg-wa" target="_blank" rel="noopener noreferrer" href={ask}><WhatsAppGlyph />Ask on WhatsApp</a>}
        </figcaption>
      </figure>
    </div>
  );
}

/** Escape closes, Tab stays inside, focus starts inside, the page behind stops scrolling. */
function useModal(panel: React.RefObject<HTMLDivElement | null>, onClose: () => void) {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const el = panel.current;
    const focusables = () => [...(el?.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input') || [])];
    focusables()[0]?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); close.current(); return; }
      if (e.key !== 'Tab') return;
      const f = focusables();
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = overflow; };
  }, [panel]);
}

/** A grid photo: a soft shimmer until it arrives, then a fade in. Falls back
 *  to the full photo if the small copy cannot be made. */
function Thumb({ src, full }: { src: string; full: string }) {
  const [state, setState] = useState<'loading' | 'done'>('loading');
  const img = useRef<HTMLImageElement>(null);
  useEffect(() => { if (img.current?.complete && img.current.naturalWidth) setState('done'); }, []);
  return (
    <span className={`spg-img${state === 'done' ? ' loaded' : ''}`}>
      <img ref={img} src={src} alt="" loading="lazy" decoding="async" onLoad={() => setState('done')}
        onError={(e) => { if (e.currentTarget.src !== full) e.currentTarget.src = full; else setState('done'); }} />
    </span>
  );
}

/** Small outline drawings of the bead shapes, keyed by the shape's icon_key. */
function ShapeGlyph({ icon, size = 16 }: { icon: string | null; size?: number }) {
  const common = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.4, strokeLinejoin: 'round' as const };
  let body: React.ReactNode;
  switch (icon) {
    case 'star':
      body = <path {...common} d="M12 3.2l2.6 5.6 6.1.7-4.5 4.2 1.2 6-5.4-3-5.4 3 1.2-6-4.5-4.2 6.1-.7z" />;
      break;
    case 'clover':
      body = <g {...common}><circle cx="12" cy="7.6" r="4.2" /><circle cx="12" cy="16.4" r="4.2" /><circle cx="7.6" cy="12" r="4.2" /><circle cx="16.4" cy="12" r="4.2" /></g>;
      break;
    case 'heart':
      body = <path {...common} d="M12 20s-7.5-4.6-7.5-10A4.2 4.2 0 0 1 12 7.6 4.2 4.2 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z" />;
      break;
    case 'oval':
      body = <ellipse {...common} cx="12" cy="12" rx="6" ry="8.4" />;
      break;
    case 'lily':
      body = <g {...common}>{[0, 72, 144, 216, 288].map((a) => <circle key={a} cx={12 + 4.6 * Math.sin((a * Math.PI) / 180)} cy={12 - 4.6 * Math.cos((a * Math.PI) / 180)} r="3.4" />)}<circle cx="12" cy="12" r="1.4" /></g>;
      break;
    default:
      body = <circle {...common} cx="12" cy="12" r="7.5" />;
  }
  return <svg className="spg-glyph" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">{body}</svg>;
}

function WhatsAppGlyph() {
  return (
    <svg className="spg-wa-icon" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.2.1-.1 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5c-.2 0-.4.1-.6.3-.2.2-.8.8-.8 2s.8 2.3.9 2.5c.1.2 1.6 2.5 4 3.5 1.5.6 2 .7 2.8.6.4-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.1-1.2l-.4-.2z" />
    </svg>
  );
}
