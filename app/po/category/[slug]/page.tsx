import { photoUrl, photoVideoUrl } from '@/lib/photos';
import { weightList } from '@/lib/size-weights';
import { orderCategoryColors } from '@/lib/category-color-order';
import { supabasePublic } from '@/lib/supabase-public';
import { cachedCatalogue } from '@/lib/catalogue-cache';
import { holePhotos } from '@/lib/drill-data';
import { fetchAllRows } from '@/lib/fetch-all-rows';
import { getSettings } from '@/lib/settings';
import { getAccountState } from '@/lib/account-state';
import { getCategoryPricing } from '@/lib/pricing';
import CategoryTabs from './CategoryTabs';
import SizeChartPreview from '@/components/SizeChartPreview';
import ColorChartPreview from '@/components/ColorChartPreview';
import { sizeChartSections } from '@/lib/size-chart';
import Footer from '@/components/Footer';
import HeaderLogo from '@/components/HeaderLogo';
import AccountMenu from '@/components/AccountMenu';
import CartBag from '@/components/CartBag';
import HomeButton from '@/components/HomeButton';
import VoiceOrderButton from '@/components/VoiceOrderButton';
import Link from 'next/link';
import { parseExploreFilter } from '@/lib/explore-filter';
import { parseQuantityFields, quantityFieldFor, QUANTITY_FIELDS_SETTING_KEY } from '@/lib/quantity-field';
import { parseCategoryQualities, parseCategoryTypes, parseShapeQualities, qualitiesFor, typesFor, QUALITIES_SETTING_KEY, SHAPE_QUALITIES_SETTING_KEY, TYPES_SETTING_KEY } from '@/lib/qualities';
import { FORM_FIELDS_SETTING_KEY, formFieldsFor, parseFormFields } from '@/lib/form-fields';
import { fittingSizes } from '@/lib/shape-size-fit';

export const revalidate = 30;

// Every category tab used to read "YOYO GEMS — Collection Catalogue", so a
// buyer with several open, or a link shared on WhatsApp, couldn't tell them apart.
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const name = (await getCategoryData(slug))?.category.name;
  return name ? { title: `${name} — YOYO GEMS` } : {};
}

async function loadCategoryData(slug: string) {
  const { data: category } = await supabasePublic
    .from('categories')
    .select('id, num, name, slug, description, color_chart_url, price_unit, option_label, explore_default_filter')
    .eq('slug', slug)
    .single();

  if (!category) return null;

  const [{ data: linkedShapeIds }, { data: linkedColorIds }, { data: linkedTagIds }, { data: linkedSizeIds }, { data: sizeColorRows }, { data: weightRows }] = await Promise.all([
    supabasePublic.from('category_shapes').select('*').eq('category_id', category.id),
    supabasePublic.from('category_colors').select('color_id').eq('category_id', category.id),
    supabasePublic.from('category_tags').select('tag_id').eq('category_id', category.id),
    supabasePublic.from('category_shape_sizes').select('shape_size_id, pcs_per_ct, diamond_equivalent_ct').eq('category_id', category.id),
    // Which colours/materials each shape+size carries -- only set for
    // categories like Semi Precious Beads; empty means any with any.
    fetchAllRows<{ shape_size_id: number; color_id: number }>((from, to) =>
      supabasePublic.from('category_size_colors').select('shape_size_id, color_id', { count: 'exact' }).eq('category_id', category.id).range(from, to)),
    // Weight choices per size (Swiss HHW). Read on its own so a database
    // without the column yet still renders the page, just without weights.
    supabasePublic.from('category_shape_sizes').select('shape_size_id, weight_options').eq('category_id', category.id).not('weight_options', 'is', null)
      .then((r) => (r.error ? { data: [] as { shape_size_id: number; weight_options: unknown }[] } : r))
  ]);

  const shapeIds = (linkedShapeIds || []).map((r: any) => r.shape_id);
  const colorIds = (linkedColorIds || []).map((r: any) => r.color_id);
  const tagIds = (linkedTagIds || []).map((r: any) => r.tag_id);
  const sizeIds = (linkedSizeIds || []).map((r: any) => r.shape_size_id);
  // Sizes sold by carat (Moissanite melee): pieces in one carat.
  const pcsPerCt = new Map<number, number>((linkedSizeIds || []).filter((r: any) => r.pcs_per_ct).map((r: any) => [r.shape_size_id, r.pcs_per_ct]));
  const weightsBySize = new Map<number, string[]>((weightRows || []).map((r: any) => [r.shape_size_id, weightList(r.weight_options)] as [number, string[]]).filter(([, w]) => w.length > 0));
  // Diamond-equivalent weight per size, for the on-page shape & size chart.
  const dewBySize = new Map<number, number>((linkedSizeIds || []).filter((r: any) => r.diamond_equivalent_ct !== null && r.diamond_equivalent_ct !== undefined).map((r: any) => [r.shape_size_id, Number(r.diamond_equivalent_ct)]));

  const [{ data: shapes }, { data: colors }, { data: tags }, { data: sizes }] = await Promise.all([
    shapeIds.length ? supabasePublic.from('shapes').select('id, name, icon_key, ref_photo_url, short_code').in('id', shapeIds).order('sort_order').order('name') : { data: [] },
    colorIds.length ? supabasePublic.from('colors').select('id, name, hex_value, ref_photo_url, owner_category_id').in('id', colorIds).order('sort_order').order('name') : { data: [] },
    tagIds.length ? supabasePublic.from('tags').select('id, name').in('id', tagIds) : { data: [] },
    sizeIds.length ? supabasePublic.from('shape_sizes').select('id, shape_id, size_mm').in('id', sizeIds) : { data: [] }
  ]);

  // is_cover_only excludes dedicated cover-photo uploads -- they're not
  // catalogue stones, so they never belong in Explore Photos.
  const { data: photos } = await supabasePublic
    .from('photos')
    .select(
      '*, photo_tags(tag_id), photo_shapes(shape_id), photo_sizes(shape_size_id), photo_colors(color_id)'
    )
    .eq('category_id', category.id)
    .eq('is_cover_only', false)
    .order('sort_order');

  const photosWithUrl = (photos || []).map((p: any) => ({
    id: p.id,
    url: photoUrl(p, 800),
    videoUrl: photoVideoUrl(p),
    // Set when this photo is another angle of a grouped stone -- the grid
    // shows one card per group and swipes through the angles inside it.
    parentId: p.parent_photo_id ?? null,
    productCode: p.product_code ?? null,
    notes: p.notes ?? null,
    uploadedAt: p.created_at ?? null,
    shapeIds: (p.photo_shapes || []).map((r: any) => r.shape_id),
    sizeIds: (p.photo_sizes || []).map((r: any) => r.shape_size_id),
    colorIds: (p.photo_colors || []).map((r: any) => r.color_id),
    tag_ids: (p.photo_tags || []).map((t: any) => t.tag_id)
  }));

  const shapesFormatted = (shapes || []).map((s: any) => {
    const link: any = linkedShapeIds?.find(link => link.shape_id === s.id);
    // A real photo -- this category's own upload, or the shared default for this shape
    // (e.g. the Moissanite gemstone photos, close enough across categories that a
    // dedicated photo per category isn't needed) -- is shown automatically whenever
    // one is available; every category_shapes row defaults to reference_style='vector'
    // at creation regardless of whether anyone ever chose it, so it's not a signal of
    // deliberate intent and isn't used to suppress an available photo.
    const photoUrl = link?.ref_photo_url || s.ref_photo_url || null;
    // Hole Punched: the stone drilled with 1, 2 or 3 holes, for the hole count chosen.
    return { id: s.id, name: s.name, iconKey: s.icon_key, shortCode: s.short_code ?? null, refPhotoUrl: photoUrl, holePhotos: holePhotos(link?.drill, link?.ref_photo_url || null) };
  });
  const colorsFormatted = orderCategoryColors((colors || []) as any[], category.id).map((c: any) => ({ id: c.id, name: c.name, hex: c.hex_value, refPhotoUrl: c.ref_photo_url }));

  // Palettes: only ones with at least one member actually offered in this
  // category, and only those members -- a palette listing a color this
  // category doesn't carry would just add a phantom selection.
  const [{ data: colorPalettesRaw }, { data: colorPaletteItems }] = await Promise.all([
    supabasePublic.from('color_palettes').select('id, name').order('sort_order').order('name'),
    supabasePublic.from('color_palette_items').select('palette_id, color_id')
  ]);
  const colorIdSet = new Set(colorIds);
  const colorPalettes = (colorPalettesRaw || [])
    .map((p: any) => ({
      id: p.id,
      name: p.name,
      memberIds: (colorPaletteItems || []).filter((i: any) => i.palette_id === p.id && colorIdSet.has(i.color_id)).map((i: any) => i.color_id)
    }))
    .filter((p) => p.memberIds.length > 0);

  const pricing = await getCategoryPricing(category.id);

  return {
    category,
    shapes: shapesFormatted,
    colors: colorsFormatted,
    tags: tags || [],
    // A 6x9 linked under Square or 3x4 under Round is left out (lib/shape-size-fit).
    sizes: fittingSizes((sizes || []) as any[], (shapes || []) as any[]).map((z: any) => ({ ...z, pcs_per_ct: pcsPerCt.get(z.id) ?? null, ...(weightsBySize.has(z.id) ? { weight_options: weightsBySize.get(z.id) } : {}) })),
    // The shape & size chart shown on the page (Moissanite): same content as the PDF.
    sizeChart: category.id === 34 ? sizeChartSections(shapesFormatted, sizes || [], pcsPerCt, dewBySize) : null,
    photos: photosWithUrl,
    colorPalettes,
    pricing,
    sizeColors: (sizeColorRows || []).map((r) => [r.shape_size_id, r.color_id] as [number, number])
  };
}

// The same for every buyer: cached per category until the next admin save.
const getCategoryData = cachedCatalogue(loadCategoryData, ['po-category-data']);

export default async function CategoryPage({ params: paramsPromise }: { params: Promise<{ slug: string }> }) {
  const params = await paramsPromise;
  const [data, settings, account] = await Promise.all([getCategoryData(params.slug), getSettings(), getAccountState()]);

  if (!data) {
    return (
      <div className="container" style={{ padding: 60 }}>
        <p>Category not found.</p>
        <Link href="/po">&larr; Back</Link>
      </div>
    );
  }

  return (
    <>
      <div className="topbar">
        <Link href="/po"><HeaderLogo height={28} /></Link>
        <div className="topbar-actions">
          <HomeButton />
          <VoiceOrderButton categoryId={data.category.id} listenForOpen />
          <CartBag />
          <AccountMenu {...account} />
        </div>
      </div>
      <div className="container" style={{ padding: '28px 20px 80px' }}>
        <Link href="/po" className="back-link">&larr; All categories</Link>
        <div className="category-title-row">
          <h1 style={{ fontSize: 28, color: 'var(--ink)', margin: '10px 0 4px' }}>{data.category.name}</h1>
          {(data.sizeChart || data.category.color_chart_url) && <div className="category-chart-buttons">
            {data.sizeChart && <SizeChartPreview categoryName={data.category.name} sections={data.sizeChart} pdfUrl={`/api/categories/${data.category.id}/size-chart`} />}
            {data.category.color_chart_url && <ColorChartPreview categoryName={data.category.name} chartUrl={data.category.color_chart_url} colors={data.colors} />}
          </div>}
        </div>
        {data.category.description && <p className="category-desc">{data.category.description}</p>}
        <CategoryTabs
          categoryId={data.category.id}
          categoryName={data.category.name}
          whatsappNumber={settings.whatsapp_number}
          shapes={data.shapes}
          colors={data.colors}
          tags={data.tags}
          sizes={data.sizes}
          photos={data.photos}
          colorChartUrl={data.category.color_chart_url}
          priceUnit={(data.category as any).price_unit ?? null}
          colorPalettes={data.colorPalettes}
          loggedIn={account.loggedIn}
          pricing={data.pricing}
          optionLabel={(data.category as any).option_label ?? null}
          sizeColors={data.sizeColors}
          quantityField={quantityFieldFor(parseQuantityFields(settings[QUANTITY_FIELDS_SETTING_KEY]), data.category.id)}
          qualities={qualitiesFor(parseCategoryQualities(settings[QUALITIES_SETTING_KEY]), data.category.id)}
          formFields={formFieldsFor(parseFormFields(settings[FORM_FIELDS_SETTING_KEY]), data.category.id)}
          shapeQualities={parseShapeQualities(settings[SHAPE_QUALITIES_SETTING_KEY])[data.category.id]}
          types={typesFor(parseCategoryTypes(settings[TYPES_SETTING_KEY]), data.category.id)}
          exploreDefault={parseExploreFilter((data.category as any).explore_default_filter)}
        />
      </div>
      <Footer settings={settings} />
    </>
  );
}
