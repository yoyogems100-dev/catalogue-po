'use client';

import { useState } from 'react';
import type { QuantityField } from '@/lib/quantity-field';
import type { FormFields } from '@/lib/form-fields';
import POSelector from '@/components/POSelector';
import CategoryClient from './CategoryClient';
import type { ExploreFilter } from '@/lib/explore-filter';
import type { CategoryPricing } from '@/lib/pricing-calc';

type Ref = { id: number; name: string; iconKey?: string | null; hex?: string | null; refPhotoUrl?: string | null };
type Size = { id: number; shape_id: number; size_mm: string };
type Photo = {
  id: number;
  url: string | null;
  /** Set when this photo is another angle of a grouped stone. */
  parentId?: number | null;
  productCode?: string | null;
  notes?: string | null;
  shapeIds: number[];
  sizeIds: number[];
  colorIds: number[];
  tag_ids: number[];
};

type Palette = { id: number; name: string; memberIds: number[] };

export default function CategoryTabs({
  categoryId,
  categoryName,
  whatsappNumber,
  shapes,
  colors,
  tags,
  sizes,
  photos,
  colorChartUrl,
  colorPalettes,
  loggedIn,
  pricing,
  priceUnit,
  optionLabel,
  sizeColors,
  quantityField,
  qualities,
  formFields,
  shapeQualities,
  types,
  exploreDefault
}: {
  categoryId: number;
  categoryName: string;
  whatsappNumber?: string;
  shapes: Ref[];
  colors: Ref[];
  tags: Ref[];
  sizes: Size[];
  photos: Photo[];
  colorChartUrl?: string | null;
  colorPalettes?: Palette[];
  loggedIn?: boolean;
  pricing?: CategoryPricing;
  /** What one unit of price buys in this category -- "piece" unless the
      category says otherwise (Rainbow Corundum is priced per strip). */
  priceUnit?: string | null;
  /** What the "Color" field is called here ("Material" for Semi Precious Beads). */
  optionLabel?: string | null;
  /** [shape_size_id, color_id] pairs this category offers; empty = any with any. */
  sizeColors?: [number, number][];
  quantityField?: QuantityField;
  /** The qualities this category's order form offers. */
  qualities?: string[];
  formFields?: FormFields;
  /** Shapes/cuts with their own qualities, replacing the category's. */
  shapeQualities?: Record<number, string[]>;
  /** Types within the category (Ruby: TSP, OSP...), default first. */
  types?: string[];
  /** The filter Explore Photos opens with, chosen in the admin. */
  exploreDefault?: ExploreFilter;
}) {
  const [tab, setTab] = useState<'order' | 'photos'>('order');

  return (
    <>
      <div className="cat-tabs" role="tablist" aria-label="Category actions">
        <button
          id="cat-tab-order"
          role="tab"
          aria-selected={tab === 'order'}
          aria-controls="cat-tabpanel-order"
          className={`cat-tab ${tab === 'order' ? 'active' : ''}`}
          onClick={() => setTab('order')}
        >
          Raise Purchase Order
        </button>
        <button
          id="cat-tab-photos"
          role="tab"
          aria-selected={tab === 'photos'}
          aria-controls="cat-tabpanel-photos"
          className={`cat-tab ${tab === 'photos' ? 'active' : ''}`}
          onClick={() => setTab('photos')}
        >
          Explore Photos {photos.length > 0 ? `(${photos.length})` : ''}
        </button>
      </div>

        <div hidden={tab !== 'order'} id="cat-tabpanel-order" role="tabpanel" aria-labelledby="cat-tab-order">
        <POSelector
          categoryId={categoryId}
          categoryName={categoryName}
          whatsappNumber={whatsappNumber}
          shapes={shapes}
          colors={colors}
          sizes={sizes}
          colorPalettes={colorPalettes}
          pricing={pricing}
          priceUnit={priceUnit}
          photos={photos}
          colorChartUrl={colorChartUrl}
          loggedIn={loggedIn}
          active={tab === 'order'}
          optionLabel={optionLabel}
          sizeColors={sizeColors}
          quantityField={quantityField}
          qualities={qualities}
          formFields={formFields}
          shapeQualities={shapeQualities}
          types={types}
        />
        </div>
      {tab === 'photos' && (
        <div id="cat-tabpanel-photos" role="tabpanel" aria-labelledby="cat-tab-photos">
        <CategoryClient
          categoryId={categoryId}
          categoryName={categoryName}
          shapes={shapes}
          colors={colors}
          tags={tags}
          sizes={sizes}
          photos={photos}
          pricing={pricing}
          priceUnit={priceUnit}
          optionLabel={optionLabel}
          sizeColors={sizeColors}
          exploreDefault={exploreDefault}
          onRaiseOrder={() => setTab('order')}
        />
        </div>
      )}
    </>
  );
}
