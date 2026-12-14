import { supabaseAdmin } from '@/lib/supabase-admin';
import { cleanColorInput } from '@/lib/color-input';
import { looseLike, sameNameKey } from '@/lib/loose-name';

/**
 * The shared colour that already has this name, spacing and capitals aside:
 * "Ruby#5" is "Ruby #5". One with a photo first.
 */
export async function sameNamedColor(name: string, exceptId?: number) {
  const { data } = await supabaseAdmin.from('colors').select('id, name, hex_value, ref_photo_url')
    .is('owner_category_id', null).ilike('name', looseLike(name)).order('id');
  const same = (data || []).filter((c: any) => c.id !== exceptId && sameNameKey(c.name) === sameNameKey(name));
  return same.find((c: any) => c.ref_photo_url) || same[0] || null;
}

// Makes a new shared master colour -- the same row Admin > Colors' "Add"
// makes. Server-only (service role).
//
// `reuseSameName`: the order builder's "+ Add" passes true, so typing "ruby"
// when a shared "Ruby" already exists hands back that colour to link instead
// of failing (or making a near-twin). Admin > Colors gets an "already exists"
// error naming the colour it clashes with.
export async function createSharedColor(rawName: unknown, rawHex: unknown, { reuseSameName = false } = {}):
  Promise<{ id: number; name: string; hex_value: string; ref_photo_url: string | null; created: boolean; row?: any } | { error: string; status: number }> {
  const input = cleanColorInput(rawName, rawHex);
  if ('error' in input) return { error: input.error, status: 400 };

  const same = await sameNamedColor(input.name);
  if (same) {
    if (!reuseSameName) return { error: `This colour already exists as "${same.name}".`, status: 400 };
    return { id: same.id, name: same.name, hex_value: same.hex_value, ref_photo_url: same.ref_photo_url, created: false };
  }

  const { data, error } = await supabaseAdmin.from('colors').insert({ name: input.name, hex_value: input.hex }).select().single();
  if (error || !data) {
    const message = error?.code === '23505' ? 'A color with this name already exists.' : error?.message || 'Could not add the colour.';
    return { error: message, status: 400 };
  }
  return { id: data.id, name: data.name, hex_value: data.hex_value, ref_photo_url: data.ref_photo_url ?? null, created: true, row: data };
}
