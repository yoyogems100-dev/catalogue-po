// The WhatsApp message that gives a buyer their login: the purchase order
// page, their number and PIN. The team can edit the template (saved in
// settings under LOGIN_MESSAGE_SETTING_KEY); it falls back to the default.
// Pure, so the admin button, its API and tests share it.

export const PO_PAGE_URL = 'https://www.yoyogems.co.in/po';
export const PO_LOGIN_URL = 'https://www.yoyogems.co.in/po/account/login';
export const LOGIN_MESSAGE_SETTING_KEY = 'login_message_template';
export const LOGIN_MESSAGE_MAX = 2000;

/** Placeholders the template can use, for the editor's help line. */
export const LOGIN_MESSAGE_PLACEHOLDERS = [
  { token: '{name}', meaning: 'customer name' },
  { token: '{link}', meaning: 'login page link' },
  { token: '{login}', meaning: 'their WhatsApp number' },
  { token: '{pin}', meaning: 'their PIN' }
] as const;

export const DEFAULT_LOGIN_MESSAGE = [
  'Hi[ {name} ji],',
  '',
  'Check out our YOYO GEMS purchase order page. You can browse all our categories, place orders, and see your past orders and their status.',
  '',
  'Open: {link}',
  'Login number: {login}',
  'PIN: {pin}',
  '',
  'Thank you,',
  'YOYO GEMS'
].join('\n');

/** A template as saved: trimmed, capped; blank means "use the default". */
export function cleanLoginTemplate(raw: unknown): string {
  return typeof raw === 'string' ? raw.replace(/\r\n/g, '\n').trim().slice(0, LOGIN_MESSAGE_MAX) : '';
}

/**
 * Fills the template. "[optional text]" keeps its words only when every
 * placeholder inside it has a value ("Hi[ {name} ji]," -> "Hi," with no
 * name); a line whose placeholders are all empty is left out.
 */
export function loginMessage({ name, phone, pin }: { name?: string | null; phone?: string | null; pin?: string | null }, template?: string | null) {
  const map: Record<string, string> = {
    name: (name || '').trim(),
    link: PO_LOGIN_URL,
    login: (phone || '').trim(),
    pin: (pin || '').trim()
  };
  const source = cleanLoginTemplate(template) || DEFAULT_LOGIN_MESSAGE;
  const filled = source.replace(/\[([^\[\]\n]*)\]/g, (whole, inner: string) => {
    const inside = [...inner.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).filter((t) => t in map);
    if (!inside.length) return whole;
    return inside.every((t) => map[t]) ? inner : '';
  });
  return filled.split('\n').flatMap((line) => {
    const tokens = [...line.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).filter((t) => t in map);
    if (tokens.length && tokens.every((t) => !map[t])) return [];
    return [line.replace(/\{(\w+)\}/g, (whole, t) => (t in map ? map[t] : whole)).replace(/\bHi\s+,/, 'Hi,').replace(/[ \t]+$/, '')];
  }).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
