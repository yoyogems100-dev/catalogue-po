// The WhatsApp message that gives a buyer their login: the purchase order
// page, their number and PIN. Pure, so the admin button and tests share it.

export const PO_PAGE_URL = 'https://www.yoyogems.co.in/po';
export const PO_LOGIN_URL = 'https://www.yoyogems.co.in/po/account/login';

export function loginMessage({ name, phone, pin }: { name?: string | null; phone?: string | null; pin?: string | null }) {
  const who = (name || '').trim();
  return [
    who ? `Hi ${who} ji,` : 'Hi,',
    '',
    'Check out our YOYO GEMS purchase order page. You can browse all our categories, place orders, and see your past orders and their status.',
    '',
    `Open: ${PO_LOGIN_URL}`,
    `Login number: ${(phone || '').trim()}`,
    `PIN: ${(pin || '').trim()}`,
    '',
    'Thank you,',
    'YOYO GEMS'
  ].join('\n');
}
