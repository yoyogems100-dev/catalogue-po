'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import IconSelect from '@/components/IconSelect';
import ColorSwatch from '@/components/ColorSwatch';
import { colorButtonFamilies, colorFamilyId, colorSearchText, namedFamilies, type ColorNames } from '@/lib/color-family';
import { QUICK_ORDER_COLOR_EVENT } from '@/components/QuickOrderButton';
import { VOICE_ORDER_OPEN_EVENT } from '@/components/VoiceOrderButton';
import { useColorButtons, useColorNames } from '@/components/useOrderPreferences';
import { layoutHomeSections, menuGroups, type HomeSections } from '@/lib/home-sections';
import { nameMatchScore, nameWordScore } from '@/lib/name-match';
import { splitWordNumber } from '@/lib/loose-name';
import { categoryIconUrl } from '@/lib/category-icons';
import CategoryMenu from '@/components/CategoryMenu';
import { FOR_YOU_TITLE, MAX_INTERESTS, toggleInterest, withInterests } from '@/lib/customer-interests';
import CategoryLink from '@/components/CategoryLink';

// Covers hosted on Google Drive (photos.drive_id) are hotlinked from
// lh3.googleusercontent.com, which starts returning 429 when a page asks for
// too many at once. Asking for all 42 covers on load reliably tripped that
// limit and left ~17 cards showing a broken-image icon.
//
// Only the first row or two is on screen at 390px, so those load eagerly and
// the rest wait until they are scrolled to -- same split the reference
// carousel uses. That keeps the opening burst small enough to stay under the
// limit without making the visible cards wait for an observer to fire.
//
// A cover that fails anyway unmounts rather than rendering torn alt text:
// .cat-thumb already paints a neutral grey box and the category name sits
// directly below it.
const EAGER_COVERS = 6;

function CategoryThumb({ src, alt, index }: { src: string; alt: string; index: number }) {
  const [failed, setFailed] = useState(false);
  const img = useRef<HTMLImageElement>(null);

  // onError alone misses the fastest failures: a 429 can come back while the
  // browser is still parsing the server-rendered HTML, which is before React
  // hydrates and attaches the handler, so the event is simply never seen. An
  // <img> in that state reports complete with a naturalWidth of 0 -- check for
  // it once on mount so those covers fall back too.
  useEffect(() => {
    const el = img.current;
    if (el?.complete && el.naturalWidth === 0) setFailed(true);
  }, []);

  if (failed) return null;
  return (
    <img
      ref={img}
      src={src}
      alt={alt}
      loading={index < EAGER_COVERS ? 'eager' : 'lazy'}
      decoding="async"
      onError={() => setFailed(true)}
    />
  );
}

type Ref = { id: number; name: string; iconKey?: string | null; hex?: string | null; refPhotoUrl?: string | null };
type Category = {
  id: number;
  num: number;
  name: string;
  slug: string;
  description?: string | null;
  thumb: string | null;
  shapeIds: number[];
  colorIds: number[];
  shapeCount: number;
  colorCount: number;
  sizeCount: number;
  badgeTypes: ('shapes' | 'colors' | 'sizes')[];
};

// Names buyers use that aren't in the category name itself. Matched as extra
// words on the category, so "zircon" finds every CZ grade and "pureform" finds
// Lab Grown (the owner's trade name for it).
function categoryAliases(name: string): string {
  const n = name.toLowerCase();
  const extra: string[] = [];
  if (/\bcz\b/.test(n)) extra.push('cubic zirconia zircon');
  if (n.includes('swiz')) extra.push('swiss');
  if (n.includes('crushed ice')) extra.push('ice crush');
  if (n.includes('hole punched')) extra.push('hole punch drilled drill');
  if (n.includes('lab grown')) extra.push('pureform pure form');
  if (n.includes('corundum')) extra.push('corondum');
  if (n.includes('turkey')) extra.push('turkish');
  return extra.join(' ');
}

export default function HomeCatalogue({
  categories,
  allShapes,
  allColors,
  sections,
  colorButtonIds,
  colorNames: shopColorNames = {},
  interests = null,
  signedIn = false
}: {
  categories: Category[];
  allShapes: Ref[];
  allColors: Ref[];
  sections: HomeSections;
  colorButtonIds: number[];
  /** The shop's names for colour buttons, as rendered. */
  colorNames?: ColorNames;
  /** This buyer's "Curated for you" shelf, if signed in. */
  interests?: { ids: number[]; show: boolean } | null;
  signedIn?: boolean;
}) {
  const colorNames = useColorNames() ?? shopColorNames;
  const [query, setQuery] = useState('');
  const [shapeFilter, setShapeFilter] = useState<number | 'all'>('all');
  const [familyFilter, setFamilyFilter] = useState<number | 'all'>('all');

  const familyByColorId = useMemo(() => {
    const map = new Map<number, number | null>();
    allColors.forEach((c) => map.set(c.id, colorFamilyId(c.name, c.hex)));
    return map;
  }, [allColors]);

  // Only offer families some category actually carries.
  const familyOptions = useMemo(() => {
    const present = new Set<number>();
    categories.forEach((c) => c.colorIds.forEach((id) => { const f = familyByColorId.get(id); if (f) present.add(f); }));
    return namedFamilies(colorNames).filter((f) => present.has(f.id));
  }, [categories, familyByColorId, colorNames]);

  // "Order by colour" buttons: the shop's list as rendered, swapped for this
  // buyer's own list once it has loaded.
  const buyerButtonIds = useColorButtons();
  const colorButtons = useMemo(() => {
    const present = new Set(familyOptions.map((f) => f.id));
    return colorButtonFamilies(buyerButtonIds ?? colorButtonIds, colorNames).filter((f) => present.has(f.id));
  }, [buyerButtonIds, colorButtonIds, familyOptions, colorNames]);

  // Everything a buyer might type about a category, lower-cased once.
  const searchIndex = useMemo(() => {
    const shapeName = new Map(allShapes.map((s) => [s.id, s.name.toLowerCase()]));
    const colorText = new Map(allColors.map((c) => [c.id, colorSearchText(c.name, c.hex, colorNames)]));
    // Words, not one long string: "red" should match "Ruby Red" but not the
    // middle of "Coloured".
    const words = (text: string) => text.split(/[^a-z0-9]+/).filter(Boolean);
    const index = new Map<number, { name: string[]; rest: string[] }>();
    categories.forEach((c) => {
      const name = words(`${c.name.toLowerCase()} ${categoryAliases(c.name)}`);
      const rest = words([...c.shapeIds.map((id) => shapeName.get(id) || ''), ...c.colorIds.map((id) => colorText.get(id) || '')].join(' '));
      index.set(c.id, { name, rest });
    });
    return index;
  }, [categories, allShapes, allColors, colorNames]);

  // Starred cards: the buyer's shelf, kept here so a star shows up (or drops
  // off) the shelf at once while the save happens in the background.
  const [forYou, setForYou] = useState(() => interests ?? { ids: [], show: true });
  const starred = useMemo(() => new Set(forYou.ids), [forYou.ids]);
  const [starError, setStarError] = useState('');
  const saving = useRef(Promise.resolve());
  const toggleStar = (categoryId: number) => {
    const add = !starred.has(categoryId);
    const next = toggleInterest(forYou.ids, categoryId, add);
    if (!next) { setStarError(`You can star up to ${MAX_INTERESTS} categories. Un-star one to add another.`); return; }
    setStarError('');
    setForYou({ ids: next, show: add ? true : forYou.show });
    // One save at a time, in tap order, so quick taps can't land out of order.
    saving.current = saving.current.then(async () => {
      try {
        const res = await fetch('/api/account/interests', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ categoryId, starred: add })
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) throw new Error(data?.error || 'Could not save');
        if (Array.isArray(data?.ids)) setForYou((s) => ({ ...s, ids: data.ids }));
      } catch (e) {
        // Undo just this tap; later taps keep their own outcome.
        setForYou((s) => ({ ...s, ids: toggleInterest(s.ids, categoryId, !add) ?? s.ids }));
        setStarError(e instanceof Error ? e.message : 'Could not save');
      }
    });
  };
  const star = { signedIn, starred, onToggle: toggleStar };

  const allSections = useMemo(() => withInterests(sections, forYou), [sections, forYou]);
  const { shelves, rest: restList, tags } = useMemo(() => layoutHomeSections(allSections, categories), [allSections, categories]);
  const groups = useMemo(() => menuGroups(sections, categories, (c) => !!categoryIconUrl(c.slug)), [sections, categories]);

  // Search results: categories on a shelf rank first, in shelf order. Each
  // keeps the card tag of the first shelf it sits on that has one.
  const { rank, cardLabel } = useMemo(() => {
    const rank = new Map<number, number>();
    const cardLabel = new Map<number, string>();
    shelves.flatMap((s) => s.categories.map((c) => ({ id: c.id, label: s.cardLabel }))).forEach(({ id, label }, i) => {
      if (!rank.has(id)) rank.set(id, i);
      if (label && !cardLabel.has(id)) cardLabel.set(id, label);
    });
    return { rank, cardLabel };
  }, [shelves]);

  const filtered = useMemo(() => {
    const tokens = query.trim().toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    const matches = categories.filter((c) => {
      if (shapeFilter !== 'all' && !c.shapeIds.includes(shapeFilter)) return false;
      if (familyFilter !== 'all' && !c.colorIds.some((id) => familyByColorId.get(id) === familyFilter)) return false;
      if (tokens.length === 0) return true;
      // The name matches inside a word or with a slip ("tcf" finds YOTCF);
      // shapes and colours only from a word's start.
      const { name, rest } = searchIndex.get(c.id)!;
      // "ruby5" without the space counts as "ruby 5".
      const hit = (t: string): boolean => name.some((w) => nameWordScore(t, w) > 0) || rest.some((w) => w.startsWith(t)) || (splitWordNumber(t)?.every(hit) ?? false);
      return tokens.every(hit);
    });
    // A category named for the search comes before one that only carries a
    // matching shape or colour -- a name's start before a near miss; within
    // each, most-ordered first, then catalogue order.
    const nameHit = (c: Category) => nameMatchScore(tokens, searchIndex.get(c.id)!.name);
    return matches
      .map((c, i) => ({ c, i }))
      .sort((a, b) =>
        nameHit(b.c) - nameHit(a.c) ||
        (rank.get(a.c.id) ?? 1e6) - (rank.get(b.c.id) ?? 1e6) ||
        a.i - b.i)
      .map(({ c }) => c);
  }, [categories, query, shapeFilter, familyFilter, familyByColorId, searchIndex, rank]);

  const hasActiveFilter = query.trim() !== '' || shapeFilter !== 'all' || familyFilter !== 'all';
  const clearAll = () => { setQuery(''); setShapeFilter('all'); setFamilyFilter('all'); };

  const visibleShelves = hasActiveFilter ? [] : shelves;
  const rest = hasActiveFilter ? filtered : restList;
  const shelvedCards = visibleShelves.reduce((n, s) => n + s.categories.length, 0);

  // A tag-only section's tag ("Most ordered") shows on its cards everywhere.
  // A shelf's own tag needs no showing on its cards -- the heading already
  // says it -- so those only show in search results, where the heading is gone.
  const renderGrid = (list: Category[], offset: number, tagged: boolean) => (
    <div className="grid-cats">
      {list.map((cat, i) => (
        <CategoryCard key={cat.id} cat={cat} cardIndex={offset + i} label={tags.get(cat.id) ?? (tagged ? cardLabel.get(cat.id) : undefined)} star={star} />
      ))}
    </div>
  );
  let offset = 0;

  return (
    <>
      <div className="home-search-bar">
        <div className="home-search-top">
          <CategoryMenu groups={groups} all={categories} />
          <div className="home-search-input">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#3A3F44" strokeWidth="2"><circle cx="11" cy="11" r="7" /><line x1="21" y1="21" x2="16.65" y2="16.65" /></svg>
            <input type="search" enterKeyHint="search" aria-label="Search stones, shapes or colours" placeholder="Search stones, shapes, colours..." value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
        </div>
        <div className="home-filter-row">
          <IconSelect options={allShapes} value={shapeFilter} onChange={setShapeFilter} allLabel="All shapes" leading="icon" />
          <IconSelect options={familyOptions} value={familyFilter} onChange={setFamilyFilter} allLabel="All colours" leading="swatch" />
          {hasActiveFilter && (
            <button className="btn-ghost" style={{ borderRadius: 20 }} onClick={clearAll}>
              Clear
            </button>
          )}
        </div>
      </div>

      {/* Speak and colour start side by side on wider screens. */}
      {!hasActiveFilter && <div className="home-quick-start">
        <button type="button" className="home-voice-start" onClick={() => window.dispatchEvent(new CustomEvent(VOICE_ORDER_OPEN_EVENT))}>
          <span className="home-voice-icon" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="2" width="6" height="12" rx="3" /><path d="M5 10v1a7 7 0 0 0 14 0v-1M12 18v4M8 22h8" /></svg>
          </span>
          <span className="home-voice-text">
            <strong>Speak your order</strong>
            <small>English or Hindi</small>
          </span>
          <span className="home-voice-go" aria-hidden="true">→</span>
        </button>

      {colorButtons.length > 0 && (
        <div className="home-color-start">
          <span className="home-color-start-label">Order by colour</span>
          <div className="home-color-chips">
            {colorButtons.map((f) => (
              <button
                key={f.id}
                type="button"
                className="qo-family-chip"
                onClick={() => window.dispatchEvent(new CustomEvent(QUICK_ORDER_COLOR_EVENT, { detail: { familyId: f.id } }))}
              >
                <ColorSwatch hex={f.hex} refPhotoUrl={f.refPhotoUrl} size={22} />
                {f.name}
              </button>
            ))}
          </div>
        </div>
      )}
      </div>}

      {starError && <p className="cat-star-error" role="alert">{starError}</p>}

      {visibleShelves.map((shelf, i) => {
        const grid = renderGrid(shelf.categories, offset, false);
        offset += shelf.categories.length;
        return (
          <section key={shelf.key} aria-label={shelf.title}>
            <div className="section-head" style={i > 0 ? { marginTop: 36 } : undefined}>
              <h2>{shelf.title}</h2>
              {shelf.subtitle && <span className="count">{shelf.subtitle}</span>}
            </div>
            {grid}
            {shelf.key === 'for-you' && <p className="cat-star-hint">Tap the diamond on any category to add it here.</p>}
          </section>
        );
      })}

      <div className="section-head" style={visibleShelves.length > 0 ? { marginTop: 36 } : undefined}>
        <h2>{hasActiveFilter ? 'Results' : sections.restTitle}</h2>
        <span className="count mono">{hasActiveFilter ? `${filtered.length} of ${categories.length} categories` : `${rest.length} categories`}</span>
      </div>

      {rest.length === 0 ? (
        <div className="home-empty">
          <p>Nothing matches {query.trim() ? <>&ldquo;{query.trim()}&rdquo;</> : 'those filters'}.</p>
          <p className="home-empty-hint">Try a stone (ruby, CZ), a shape (oval, pear) or a colour (blue, pink).</p>
          <button type="button" className="btn-ghost" onClick={clearAll}>Show all categories</button>
        </div>
      ) : renderGrid(rest, shelvedCards, hasActiveFilter)}
    </>
  );
}

type StarProps = { signedIn: boolean; starred: Set<number>; onToggle: (categoryId: number) => void };

function CategoryCard({ cat, cardIndex, label, star }: { cat: Category; cardIndex: number; label?: string; star: StarProps }) {
  // One tag, not the same counts twice. The card used to badge
  // counts over the thumbnail AND repeat all three as text under the
  // name. Worse, a count of 1 tells a buyer nothing -- "1 shape" on a
  // round-only category is noise where "24 colours" is the reason to
  // open it.
  //
  // Admin's explicit choice wins where it says something (count > 1);
  // otherwise the card shows whichever dimension this category has
  // most of.
  const dimensions = [
    { type: 'shapes' as const, count: cat.shapeCount, one: 'shape', many: 'shapes' },
    { type: 'sizes' as const, count: cat.sizeCount, one: 'size', many: 'sizes' },
    { type: 'colors' as const, count: cat.colorCount, one: 'colour', many: 'colours' }
  ];
  const informative = dimensions.filter((d) => d.count > 1);
  const chosen = informative.filter((d) => cat.badgeTypes.includes(d.type));
  const best = (chosen.length ? chosen : informative)
    .slice()
    .sort((a, b) => b.count - a.count)
    .slice(0, chosen.length ? chosen.length : 1);
  const badges = best.map((d) => `${d.count} ${d.count === 1 ? d.one : d.many}`);
  const isStarred = star.starred.has(cat.id);
  const starLabel = isStarred ? `Remove ${cat.name} from ${FOR_YOU_TITLE}` : `Add ${cat.name} to ${FOR_YOU_TITLE}`;
  const starIcon = (
    <svg width="18" height="18" viewBox="0 0 24 24" fill={isStarred ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
      <path d="M7 4h10l4 5-9 11L3 9z" /><path d="M3 9h18M9.5 4L12 9l2.5-5M12 9v11" fill="none" stroke={isStarred ? '#fff' : 'currentColor'} strokeWidth="1.2" />
    </svg>
  );
  // A sibling of the card's link, not inside it: a button nested in a link
  // would also open the category on tap.
  return (
    <div className="cat-card-wrap">
      {star.signedIn ? (
        <button type="button" className={`cat-star${isStarred ? ' on' : ''}`} aria-pressed={isStarred} aria-label={starLabel} title={starLabel} onClick={() => star.onToggle(cat.id)}>
          {starIcon}
        </button>
      ) : (
        <Link className="cat-star" href="/po/account/login?next=/po" aria-label={`Sign in to add ${cat.name} to ${FOR_YOU_TITLE}`} title={`Sign in to add to ${FOR_YOU_TITLE}`}>
          {starIcon}
        </Link>
      )}
    <CategoryLink slug={cat.slug}>
      <div className="cat-card">
        <div className="cat-thumb">
          {/* Painted under the cover, so a missing or failed photo still shows something. */}
          <span className="cat-thumb-initial" aria-hidden="true">{cat.name.charAt(0)}</span>
          {cat.thumb ? <CategoryThumb src={cat.thumb} alt={cat.name} index={cardIndex} /> : null}
          {label && <span className="cat-most-ordered">{label}</span>}
          {badges.length > 0 && (
            <div className="cat-badge-stack">
              {badges.map((b) => <span key={b} className="cat-badge">{b}</span>)}
            </div>
          )}
        </div>
        <div className="cat-info">
          <h3>{cat.name}</h3>
          {cat.description && <p className="cat-desc">{cat.description}</p>}
        </div>
      </div>
    </CategoryLink>
    </div>
  );
}
