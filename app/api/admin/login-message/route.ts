import { NextRequest, NextResponse } from 'next/server';
import { isAdminAuthed } from '@/lib/auth';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { catalogueChanged } from '@/lib/catalogue-cache';
import { DEFAULT_LOGIN_MESSAGE, LOGIN_MESSAGE_SETTING_KEY, cleanLoginTemplate } from '@/lib/login-message';

/** The saved Share login template (or the default). */
export async function GET() {
  if (!(await isAdminAuthed())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { data } = await supabaseAdmin.from('settings').select('value').eq('key', LOGIN_MESSAGE_SETTING_KEY).maybeSingle();
  const saved = cleanLoginTemplate(data?.value);
  return NextResponse.json({ template: saved || DEFAULT_LOGIN_MESSAGE, isDefault: !saved, defaultTemplate: DEFAULT_LOGIN_MESSAGE });
}

/** Save the template. Body { template }; blank goes back to the default. */
export async function PUT(req: NextRequest) {
  if (!(await isAdminAuthed())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  catalogueChanged();
  const body = await req.json().catch(() => ({}));
  const template = cleanLoginTemplate(body?.template);
  const { error } = template && template !== DEFAULT_LOGIN_MESSAGE
    ? await supabaseAdmin.from('settings').upsert({ key: LOGIN_MESSAGE_SETTING_KEY, value: template }, { onConflict: 'key' })
    : await supabaseAdmin.from('settings').delete().eq('key', LOGIN_MESSAGE_SETTING_KEY);
  if (error) return NextResponse.json({ error: 'Could not save the template. Please try again.' }, { status: 400 });
  return NextResponse.json({ ok: true, template: template || DEFAULT_LOGIN_MESSAGE, isDefault: !template || template === DEFAULT_LOGIN_MESSAGE });
}
