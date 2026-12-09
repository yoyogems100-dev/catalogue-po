'use client';

import { useDropdownBounds } from './useDropdownBounds';

import { Fragment, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { HotMark, useHotSelling } from './HotSelling';
import { isHot, type OptionKind } from '@/lib/hot-selling';
import { leadTier, panelOrder } from '@/lib/usual-picks';
import { sizeSearchScore } from '@/lib/size-options';
import { searchOptions } from '@/lib/option-search';
import ShapeIcon from './ShapeIcon';
import ColorSwatch from './ColorSwatch';
import { hasFinePointer } from '@/lib/pointer';

type Option = { hotIds?: number[]; id: number; name: string; hex?: string | null; iconKey?: string | null; refPhotoUrl?: string | null };
type Palette = { id: number; name: string; memberIds: number[] };

type CommonProps = {
  categoryId?: number;
  locked?: boolean;
  optionKind?: OptionKind;
  options: Option[];
  leading?: 'swatch' | 'icon' | 'photo' | 'none';
  /** Show a filter box inside the panel once there are more than a few options. */
  searchable?: boolean;
  /**
   * Options that cannot be combined with what is already selected -- shown,
   * greyed out and unclickable, rather than hidden, so the buyer can still see
   * the option exists and understand why it is unavailable.
   */
  disabledIds?: number[];
  /** Tooltip/aria hint explaining why a disabled option is unavailable. */
  disabledReason?: string;
  /**
   * Two or three words printed on the row itself for a disabled option. A
   * title attribute never appears on a touchscreen, so without this the only
   * signal is a slight fade -- which is how a buyer ends up selecting two
   * shapes that share no size and only finding out at the size picker.
   */
  disabledNote?: string;
  /**
   * Options that go with the buyer's other picks. When given, these are listed
   * first and the rest follow under `otherLabel` -- still pickable, so a
   * buyer can switch to a shape that comes in different sizes.
   */
  fitIds?: number[];
  otherLabel?: string;
  /**
   * This buyer's usual options (lib/usual-picks): listed first under a small
   * `usualLabel` heading, ahead of hot-selling and the rest. Empty or absent
   * leaves the order exactly as it was.
   */
  usualIds?: number[];
  usualLabel?: string;
  /** Options from the buyer's last order: listed next under `recentLabel`. */
  recentIds?: number[];
  recentLabel?: string;
  /**
   * Admin only: a "+ Add" row at the foot of the open list for a shape,
   * colour or size the category doesn't list yet. Called with what was typed
   * in the search box ("2.5"), so the add dialog can start from it.
   */
  onAddNew?: (typed: string) => void;
  /** The thing being added, for the row's text: "shape", "color", "size". */
  addNewNoun?: string;
  /** Pin the open list to the screen, for a picker inside a scrolling table that would clip it. */
  fixedPanel?: boolean;
};

type SingleProps = CommonProps & {
  multiple?: false;
  value: number | 'all';
  onChange: (v: number | 'all') => void;
  allLabel: string;
  /** Leave the "all" row out of the list, for a picker that always has a real value. */
  hideAllOption?: boolean;
};

type MultiProps = CommonProps & {
  multiple: true;
  values: number[];
  onChange: (v: number[]) => void;
  placeholder: string;
  /** Quick-select groups (e.g. a color/size palette) shown above the option list. */
  palettes?: Palette[];
  /**
   * Close after the first pick from an empty selection -- most buyers want
   * one shape, and a panel left open hides the fields below it. Reopening
   * then works as a normal multi-select that stays open for more picks.
   */
  closeOnFirstPick?: boolean;
  /** A "Done" bar at the foot of the open list, for lists meant to take many picks. */
  doneBar?: boolean;
  /** What the Done bar does instead of only closing the list (the cart's line editor applies). */
  onDone?: () => void;
  /** Start with the list open -- the cart opens its line editor on a tap of the colour itself. */
  defaultOpen?: boolean;
  /**
   * The next pick replaces what's selected instead of adding to it, then the
   * list closes -- after a line is added, picking Star swaps out Round.
   */
  replaceOnPick?: boolean;
  /**
   * Opening the list clears what's selected here, so a fresh pick can be made
   * (owner, 2026-11-23: after a line is added, "whichever dropdown they click
   * clear previous data of it and rest keep all same").
   */
  clearOnOpen?: boolean;
};

type Props = SingleProps | MultiProps;

// Dropdown with a shape icon / color swatch next to each option -- same visual
// language as the admin MultiSelect/ShapeSizeSelect pickers. Supports either a
// single-select "filter" mode (value + allLabel, used for the shape/color
// filters on category listing pages) or a checkbox multi-select mode (values +
// placeholder, used by POSelector so one order line can cover several
// shapes/colors at once).
//
// Branches on props.multiple with explicit casts rather than relying on
// automatic discriminated-union narrowing -- TS doesn't narrow reliably here
// because the discriminant (`multiple`) is optional on one side of the union.
export default function IconSelect(props: Props) {
  const { options, leading = 'none', searchable = options.length > 5 || !!props.onAddNew } = props;
  const { flags, ready } = useHotSelling();
  const kind = props.optionKind || (leading === 'swatch' ? 'color' : leading === 'icon' ? 'shape' : undefined);
  const hot = (o: Option) => isHot(flags, props.categoryId, kind, o.hotIds || [o.id]);
  const isMulti = props.multiple === true;
  const single = props as SingleProps;
  const multi = props as MultiProps;

  useEffect(() => {
    if (!props.locked || options.length !== 1) return;
    const id = options[0].id;
    if (isMulti) { if (multi.values.length !== 1 || multi.values[0] !== id) multi.onChange([id]); }
    else if (single.value !== id) single.onChange(id);
  }, [props.locked, options, isMulti, multi.values, single.value]);

  const [open, setOpen] = useState(isMulti && !!multi.defaultOpen);
  const [search, setSearch] = useState('');
  const [orderSnapshot, setOrderSnapshot] = useState<number[] | null>(null);
  const openedRef = useRef(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelStyle = useDropdownBounds(open, rootRef, !!props.fixedPanel);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listboxRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  // Focus the search box on open only where that doesn't summon a keyboard.
  // See lib/pointer.ts for why this is an effect and not a render-time branch.
  useEffect(() => {
    if (open && hasFinePointer()) searchRef.current?.focus();
  }, [open]);

  function closeAndRefocus() {
    setOpen(false);
    triggerRef.current?.focus();
  }

  // UI/UX audit C-02: arrow-key roving focus within the open option list --
  // Up/Down moves between rows, Home/End jump to the ends. Each row is its
  // own tabIndex=0 role="option", so this is deliberately simple "move focus
  // to the next/prev DOM option" rather than a full aria-activedescendant
  // roving-tabindex pattern -- less ARIA-orthodox, but robust and testable.
  function handleListKeyDown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      closeAndRefocus();
      return;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      const active = document.activeElement as HTMLElement | null;
      if (active && active.getAttribute('role') === 'option') {
        e.preventDefault();
        active.click();
      }
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return;
    const list = listboxRef.current;
    if (!list) return;
    const items = Array.from(list.querySelectorAll<HTMLElement>('[role="option"]'));
    if (items.length === 0) return;
    const currentIndex = items.indexOf(document.activeElement as HTMLElement);
    e.preventDefault();
    let nextIndex: number;
    if (e.key === 'Home') nextIndex = 0;
    else if (e.key === 'End') nextIndex = items.length - 1;
    else if (e.key === 'ArrowDown') nextIndex = currentIndex < 0 ? 0 : Math.min(currentIndex + 1, items.length - 1);
    else nextIndex = currentIndex < 0 ? items.length - 1 : Math.max(currentIndex - 1, 0);
    items[nextIndex]?.focus();
  }

  useEffect(() => {
    if (!open) return;
    function onDocMouseDown(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', onDocMouseDown);
    return () => document.removeEventListener('mousedown', onDocMouseDown);
  }, [open]);

  useEffect(() => {
    if (!open) {
      openedRef.current = false;
      setSearch('');
      return;
    }
    // Snapshot the selected-first order once when the panel opens, rather than
    // re-sorting on every click -- otherwise a row jumps to the top the moment
    // you check it, right out from under the cursor mid multi-select.
    // Only on the click that opens the list, not when hot-selling data arrives
    // while it is already open and the buyer has picked again.
    const justOpened = !openedRef.current;
    openedRef.current = true;
    const clearing = justOpened && isMulti && !!multi.clearOnOpen && multi.values.length > 0;
    if (clearing) multi.onChange([]);
    const selectedIds = new Set(clearing ? [] : isMulti ? multi.values : (single.value !== 'all' ? [single.value] : []));
    const ranked = panelOrder(options, { selected: selectedIds, hot, fitIds: props.fitIds, usualIds: props.usualIds, recentIds: props.recentIds });
    setOrderSnapshot(ranked.map((o) => o.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, ready]);

  // orderSnapshot only changes when the panel opens, but without memoizing
  // this against it, the O(n²) rebuild below (a .find() inside a .map()) was
  // redone on every render -- including every keystroke in the search box.
  const orderedOptions = useMemo(
    () =>
      orderSnapshot
        ? [
            ...orderSnapshot.map((id) => options.find((o) => o.id === id)).filter((o): o is Option => !!o),
            ...options.filter((o) => !orderSnapshot.includes(o.id))
          ]
        : options,
    [orderSnapshot, options]
  );

  function Leading({ o }: { o: Option | null }) {
    if (!o) return null;
    if (leading === 'swatch') return <ColorSwatch hex={o.hex} refPhotoUrl={o.refPhotoUrl} name={o.name} size={16} />;
    if (leading === 'icon') return <span className="shape-vector-icon" aria-hidden="true"><ShapeIcon iconKey={o.iconKey} size={28} /></span>;
    // Category rows: a transparent gemstone cut-out, shown at its natural
    // aspect ratio inside a fixed square so every row's name still starts at
    // the same x. Categories whose reference photo the owner hasn't supplied
    // keep the square as empty space rather than collapsing, so a list that is
    // only partly illustrated doesn't come out ragged.
    if (leading === 'photo') return (
      <span className="icon-select-photo" aria-hidden="true">
        {o.refPhotoUrl ? <img src={o.refPhotoUrl} alt="" loading="lazy" /> : null}
      </span>
    );
    return null;
  }

  // Sizes match by meaning ("5mm" finds 5.0 mm, "5/5" finds 5x5), the same
  // size first, then sizes that start with what was typed.
  const filtered = useMemo(() => {
    const q = search.trim();
    if (!q) return orderedOptions;
    if (kind === 'size') {
      return orderedOptions
        .map((o, i) => ({ o, i, score: sizeSearchScore(q, o.name) }))
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score || a.i - b.i)
        .map((x) => x.o);
    }
    // Shapes and colours forgive shorthand and typos ("m pink", "pnik").
    return searchOptions(orderedOptions, q, kind === 'color');
  }, [orderedOptions, search, kind]);

  // A closed multi-select colour picker shows the stones it holds (up to
  // three), the same gem thumbnails as in its list -- it used to show the
  // name alone, so "Ruby Red" read as plain text once chosen.
  const chosenSwatches: Option[] = isMulti && leading === 'swatch'
    ? multi.values.slice(0, 3).map((id) => options.find((o) => o.id === id)).filter((o): o is Option => !!o)
    : [];

  let triggerLabel: string;
  let selected: Option | null = null;
  if (isMulti) {
    if (multi.values.length === 0) triggerLabel = multi.placeholder;
    else if (multi.values.length === 1) triggerLabel = options.find((o) => o.id === multi.values[0])?.name || multi.placeholder;
    else triggerLabel = `${multi.values.length} selected`;
  } else {
    selected = single.value === 'all' ? null : options.find((o) => o.id === single.value) || null;
    triggerLabel = selected ? selected.name : single.allLabel;
  }

  function toggleValue(id: number) {
    if (!isMulti) return;
    const firstPick = multi.values.length === 0;
    if (multi.replaceOnPick && !multi.values.includes(id)) {
      multi.onChange([id]);
      setSearch('');
      closeAndRefocus();
      return;
    }
    const next = multi.values.includes(id) ? multi.values.filter((v) => v !== id) : [...multi.values, id];
    multi.onChange(next);
    if (multi.closeOnFirstPick && firstPick) { closeAndRefocus(); return; }
    // Picking from a search ("30" -> G-30 Shaded) empties the box and keeps
    // the cursor in it, so the next name can be typed without backspacing.
    if (search) {
      setSearch('');
      searchRef.current?.focus();
    }
  }

  function applyPalette(palette: Palette) {
    if (!isMulti) return;
    const blocked = new Set(props.disabledIds || []);
    const members = palette.memberIds.filter((id) => !blocked.has(id) || multi.values.includes(id));
    const fullySelected = members.length > 0 && members.every((id) => multi.values.includes(id));
    const next = fullySelected
      ? multi.values.filter((v) => !members.includes(v))
      : [...new Set([...multi.values, ...members])];
    multi.onChange(next);
  }

  // Select/clear only the currently-filtered (search-matching) options.
  //
  // Disabled options are skipped. "Select all" used to take them too, which
  // walked straight past the very constraint the disabling exists to enforce:
  // on a category where no single size spans every shape, one click selected
  // all of them and the size picker went dead with "No common size for these
  // shapes" and no way to tell which pick caused it.
  function selectAllFiltered() {
    if (!isMulti) return;
    const blocked = new Set(props.disabledIds || []);
    const selectable = filtered.filter((o) => !blocked.has(o.id) || multi.values.includes(o.id));
    multi.onChange([...new Set([...multi.values, ...selectable.map((o) => o.id)])]);
  }
  function clearAllFiltered() {
    if (!isMulti) return;
    const filteredIds = new Set(filtered.map((o) => o.id));
    multi.onChange(multi.values.filter((v) => !filteredIds.has(v)));
  }

  function pickSingle(id: number) {
    single.onChange(id);
    setSearch('');
    setOpen(false);
  }

  const ariaLabel = isMulti ? multi.placeholder : single.allLabel;

  if (props.locked) return <div className="icon-select-fixed" role="textbox" aria-readonly="true" aria-label={leading === 'swatch' ? 'Color' : ariaLabel}><Leading o={options[0] || null} /><span>{options[0]?.name || triggerLabel}</span></div>;

  return (
    <div className="icon-select" ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className="icon-select-trigger"
        disabled={props.locked}
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onKeyDown={(e) => { if (e.key === 'Escape' && open) closeAndRefocus(); }}
      >
        {selected ? <Leading o={selected} /> : chosenSwatches.length > 0 && (
          <span className="icon-select-swatch-stack" aria-hidden="true">
            {chosenSwatches.map((o) => <Leading key={o.id} o={o} />)}
          </span>
        )}
        <span className="icon-select-label">{props.locked ? options[0]?.name || triggerLabel : triggerLabel}{(selected ? hot(selected) : isMulti && multi.values.length === 1 && options.some(o => o.id === multi.values[0] && hot(o))) && <span role="img" aria-label="Hot selling"> 🔥</span>}</span>
        {!props.locked && <span className="icon-select-caret">{open ? '▲' : '▼'}</span>}
      </button>

      {open && (
        <div className="icon-select-panel" style={panelStyle}>
          {searchable && (
            <input
              ref={searchRef}
              type="text"
              className="icon-select-search"
              placeholder="Search..."
              aria-label={`Search ${ariaLabel}`}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => { if (e.key === 'Escape') closeAndRefocus(); }}
            />
          )}

          {isMulti && (
            <div className="ms-select-all-row">
              <button type="button" className="ms-select-all-btn" onClick={selectAllFiltered}>Select all{search.trim() ? ` (${filtered.length})` : ''}</button>
              <span>·</span>
              <button type="button" className="ms-select-all-btn" onClick={clearAllFiltered}>Clear all</button>
            </div>
          )}

          {isMulti && multi.palettes && multi.palettes.length > 0 && (
            <div className="icon-select-palette-section" role="listbox" aria-label={`${ariaLabel} palettes`} aria-multiselectable="true" onKeyDown={handleListKeyDown}>
              {multi.palettes.map((p) => {
                const fullySelected = p.memberIds.length > 0 && p.memberIds.every((id) => multi.values.includes(id));
                return (
                  <div
                    key={p.id}
                    role="option"
                    aria-selected={fullySelected}
                    tabIndex={0}
                    className={`icon-select-row icon-select-palette-row ${fullySelected ? 'active' : ''}`}
                    onClick={() => applyPalette(p)}
                  >
                    <input type="checkbox" checked={fullySelected} readOnly aria-hidden="true" tabIndex={-1} className="icon-select-checkbox" />
                    <strong>{p.name}</strong>
                    <span className="icon-select-palette-count">{p.memberIds.length}</span>
                  </div>
                );
              })}
            </div>
          )}

          <div className="icon-select-listbox" role="listbox" aria-label={ariaLabel} aria-multiselectable={isMulti} ref={listboxRef} onKeyDown={handleListKeyDown}>
            {!isMulti && !single.hideAllOption && (
              <div
                role="option"
                aria-selected={single.value === 'all'}
                tabIndex={0}
                className={`icon-select-row ${single.value === 'all' ? 'active' : ''}`}
                onClick={() => { single.onChange('all'); setOpen(false); }}
              >
                {single.allLabel}
              </div>
            )}

            {filtered.map((o, index) => {
              const isActive = isMulti ? multi.values.includes(o.id) : single.value === o.id;
              // Where the options that go with the other picks end.
              const fits = (x: Option) => !props.fitIds || props.fitIds.includes(x.id) || (isMulti && multi.values.includes(x.id));
              const firstOther = !!props.fitIds && !fits(o) && (index === 0 || fits(filtered[index - 1]));
              // A selected option is never disabled -- the buyer must always be
              // able to deselect their way out of a combination.
              const isDisabled = !isActive && (props.disabledIds || []).includes(o.id);
              // The buyer's usual options lead the list under a small heading;
              // a search reorders by match, so the heading only shows unsearched.
              // Then the options from their last order under a heading of its own.
              const tier = (x: Option | undefined) => (x ? leadTier(x.id, props.usualIds, props.recentIds) : 0);
              const grouped = !search.trim();
              const prevTier = index > 0 ? tier(filtered[index - 1]) : 0;
              const usualHead = grouped && tier(o) === 2 && prevTier !== 2;
              const recentHead = grouped && tier(o) === 1 && prevTier !== 1;
              const usualEnd = grouped && !firstOther && index > 0 && tier(o) === 0 && prevTier > 0;
              return (
                <Fragment key={o.id}>
                {firstOther && props.otherLabel && <div className="icon-select-divider" role="presentation">{props.otherLabel}</div>}
                {usualEnd && <div className="icon-select-divider" role="presentation">More</div>}
                {usualHead && <div className="icon-select-divider icon-select-usual-head" role="presentation">{props.usualLabel || 'Your usual'}</div>}
                {recentHead && <div className={`icon-select-divider icon-select-usual-head${index > 0 && !firstOther ? ' icon-select-usual-next' : ''}`} role="presentation">{props.recentLabel || 'Your last order'}</div>}
                <div
                  role="option"
                  aria-selected={isActive}
                  aria-disabled={isDisabled || undefined}
                  title={isDisabled ? props.disabledReason : undefined}
                  tabIndex={isDisabled ? -1 : 0}
                  className={`icon-select-row ${isActive ? 'active' : ''}${isDisabled ? ' icon-select-row--disabled' : ''}`}
                  onClick={() => {
                    if (isDisabled) return;
                    return isMulti ? toggleValue(o.id) : pickSingle(o.id);
                  }}
                >
                  {isMulti && (
                    <input type="checkbox" checked={isActive} readOnly aria-hidden="true" tabIndex={-1} className="icon-select-checkbox" />
                  )}
                  <Leading o={o} />
                  {o.name}<HotMark categoryId={props.categoryId} kind={kind} ids={o.hotIds || [o.id]} name={o.name} />
                  {isDisabled && props.disabledNote && <span className="icon-select-row-note">{props.disabledNote}</span>}
                </div>
                </Fragment>
              );
            })}

            {filtered.length === 0 && <div className="icon-select-empty">No matches{props.onAddNew && search.trim() ? ` for “${search.trim()}”${props.addNewNoun === 'category' || props.addNewNoun === 'supplier' ? '' : ' in this category'}` : ''}.</div>}
          </div>
          {props.onAddNew && (
            <button
              type="button"
              className="icon-select-add-new"
              onClick={() => { const typed = search.trim(); setOpen(false); setSearch(''); props.onAddNew!(typed); }}
            >
              <span aria-hidden="true">+</span> Add {search.trim() ? `“${search.trim()}”` : `a ${props.addNewNoun || 'new option'}`}
              <small>{search.trim() ? `as a ${props.addNewNoun || 'new option'}` : 'not in this list'}</small>
            </button>
          )}
          {isMulti && multi.doneBar && (
            <div className="icon-select-done">
              <span>{multi.values.length ? `${multi.values.length} selected` : 'Pick as many as you need'}</span>
              <button type="button" onClick={multi.onDone || closeAndRefocus}>Done</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
