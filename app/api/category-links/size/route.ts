import { isAdminAuthed } from '@/lib/auth';
import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { catalogueChanged } from '@/lib/catalogue-cache';
import { ROUND_SIZE_MESSAGE, sizeFitsShape } from '@/lib/shape-size-fit';
import { normalWeight, weightList } from '@/lib/size-weights';

export async function POST(req: NextRequest) {
  if (!(await isAdminAuthed())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  catalogueChanged();
  const { category_id, shape_size_id } = await req.json();
  const { data: size } = await supabaseAdmin.from('shape_sizes').select('size_mm, shapes(name)').eq('id', shape_size_id).maybeSingle();
  if (size && !sizeFitsShape((size as any).shapes?.name, size.size_mm)) return NextResponse.json({ error: ROUND_SIZE_MESSAGE }, { status: 400 });
  const { error } = await supabaseAdmin.from('category_shape_sizes').upsert({ category_id, shape_size_id }, { onConflict: 'category_id,shape_size_id', ignoreDuplicates: true });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest) {
  if (!(await isAdminAuthed())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  catalogueChanged();
  const { category_id, shape_size_id } = await req.json();
  const { error } = await supabaseAdmin.from('category_shape_sizes').delete().eq('category_id', category_id).eq('shape_size_id', shape_size_id);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true });
}

// Weight choices of one size in this category (Swiss HHW): grams per 1000
// pcs, the buyer picks one. An empty list clears them.
export async function PATCH(req: NextRequest) {
  if (!(await isAdminAuthed())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { category_id, shape_size_id, weight_options } = await req.json();
  if (![category_id, shape_size_id].every((n) => Number.isSafeInteger(n) && n > 0) || !Array.isArray(weight_options) || weight_options.length > 50)
    return NextResponse.json({ error: 'Send a category, a size and a list of weights.' }, { status: 400 });
  const weights = weightList(weight_options);
  if (weights.length !== new Set(weight_options.map(normalWeight)).size || weight_options.some((w) => !normalWeight(w)))
    return NextResponse.json({ error: 'Weights must be numbers in grams, e.g. 8.45.' }, { status: 400 });
  catalogueChanged();
  const { data, error } = await supabaseAdmin.from('category_shape_sizes')
    .update({ weight_options: weights.length ? weights.map(Number) : null })
    .eq('category_id', category_id).eq('shape_size_id', shape_size_id).select('shape_size_id');
  if (error) return NextResponse.json({ error: error.code === '42703' ? 'Weights are not set up in the database yet.' : error.message }, { status: 400 });
  if (!data?.length) return NextResponse.json({ error: 'That size is not linked to this category.' }, { status: 404 });
  return NextResponse.json({ ok: true, weight_options: weights });
}
