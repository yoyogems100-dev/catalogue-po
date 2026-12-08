import 'server-only';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { mergeIntoDraftLines, type CleanLine } from '@/lib/china-tracking';
import { loadTracking } from '@/lib/china-tracking-server';

// Writes shared by the China order routes. Lines are replaced as a set: the
// editor sends every line it shows; ids it no longer sends are deleted (their
// links go with them by cascade).

const lineRow = (orderId: number, l: CleanLine) => ({
  supplier_order_id: orderId, description: l.description, quantity: l.quantity, unit: l.unit, received_qty: l.received_qty,
  rate: l.rate, notes: l.notes, sort_order: l.sort_order,
  category_id: l.category_id, shape_id: l.shape_id, shape_size_id: l.shape_size_id, color_id: l.color_id
});

export async function replaceLines(orderId: number, lines: CleanLine[]) {
  const { data: current, error } = await supabaseAdmin.from('supplier_order_lines').select('id').eq('supplier_order_id', orderId);
  if (error) throw new Error('Could not read the order lines.');
  const keep = new Set(lines.map((l) => l.id).filter((id): id is number => !!id));
  const drop = (current || []).map((r) => r.id).filter((id) => !keep.has(id));
  if (drop.length) {
    const { error: de } = await supabaseAdmin.from('supplier_order_lines').delete().in('id', drop).eq('supplier_order_id', orderId);
    if (de) throw new Error('Could not remove lines.');
  }
  const owned = new Set((current || []).map((r) => r.id));
  for (const l of lines) {
    let lineId = l.id && owned.has(l.id) ? l.id : null;
    if (lineId) {
      const { error: ue } = await supabaseAdmin.from('supplier_order_lines').update(lineRow(orderId, l)).eq('id', lineId).eq('supplier_order_id', orderId);
      if (ue) throw new Error('Could not save a line.');
    } else {
      const { data, error: ie } = await supabaseAdmin.from('supplier_order_lines').insert(lineRow(orderId, l)).select('id').single();
      if (ie || !data) throw new Error('Could not add a line.');
      lineId = data.id as number;
    }
    if (l.links) await setLinks(lineId, l.links);
  }
}

export async function setLinks(lineId: number, links: { order_item_id: number; qty: number | null }[]) {
  const { error } = await supabaseAdmin.from('supplier_order_links').delete().eq('supplier_order_line_id', lineId);
  if (error) throw new Error('Could not update links.');
  const unique = [...new Map(links.map((k) => [k.order_item_id, k])).values()];
  if (!unique.length) return;
  const { error: ie } = await supabaseAdmin.from('supplier_order_links')
    .insert(unique.map((k) => ({ supplier_order_line_id: lineId, order_item_id: k.order_item_id, qty: k.qty })));
  if (ie) throw new Error('Could not link the customer lines. One of them may have been deleted.');
}

/** China lines (merged by stone) for the chosen open customer lines, with their links. */
export async function draftLinesForItems(itemIds: number[]) {
  if (!itemIds.length) return [];
  const data = await loadTracking();
  const wanted = new Set(itemIds);
  const picked = data.customerLines.filter((l) => wanted.has(l.id));
  return mergeIntoDraftLines(picked.map((l) => ({ id: l.id, description: l.description, left: l.left || l.quantity, category_id: l.category_id, shape_id: l.shape_id, shape_size_id: l.shape_size_id, color_id: l.color_id })));
}

export async function appendDraftLines(orderId: number, itemIds: number[]) {
  const drafts = await draftLinesForItems(itemIds);
  const { count } = await supabaseAdmin.from('supplier_order_lines').select('id', { count: 'exact', head: true }).eq('supplier_order_id', orderId);
  let sort = count || 0;
  for (const d of drafts) {
    const { links, ...rest } = d;
    const { data, error } = await supabaseAdmin.from('supplier_order_lines').insert({ ...rest, supplier_order_id: orderId, sort_order: sort++ }).select('id').single();
    if (error || !data) throw new Error('Could not add the lines.');
    await setLinks(data.id as number, links);
  }
  return drafts.length;
}

export const touch = () => ({ updated_at: new Date().toISOString() });
