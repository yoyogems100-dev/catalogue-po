// "Don't know your PIN? Request PIN on WhatsApp" (owner, 2026-12-16): PIN
// requests go to this number, not the general contact number in settings.
export const PIN_REQUEST_WHATSAPP = '916376512595';

/** The ready-made WhatsApp message a buyer sends to ask for a PIN. */
export function pinRequestText(phone?: string): string {
  const p = (phone || '').trim();
  return [
    'Hi YOYO GEMS, I would like a PIN to see your complete catalogue and place orders.',
    '',
    'Name: ',
    'Business name & city: ',
    `WhatsApp number: ${p}`
  ].join('\n');
}

export function pinRequestUrl(phone?: string, number: string = PIN_REQUEST_WHATSAPP): string {
  return `https://wa.me/${number}?text=${encodeURIComponent(pinRequestText(phone))}`;
}
