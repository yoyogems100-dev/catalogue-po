import { readFile } from 'node:fs/promises';
import path from 'node:path';

export const PDF_BRAND_TAGLINE = 'Premium Synthetic Gemstones. Infinite Choices. One Trusted Name.';

/** On every page of every price list. E. & O.E.: errors and omissions excepted. */
export const PRICE_LIST_STATEMENT = 'All price lists are computer generated. E. & O.E. (errors and omissions excepted).';

let cachedLogo: string | null = null;

export async function getPdfLogoDataUrl() {
  if (cachedLogo) return cachedLogo;
  const file = await readFile(path.join(process.cwd(), 'public', 'brand', 'yoyo-gems-pdf-wordmark.png'));
  cachedLogo = `data:image/png;base64,${file.toString('base64')}`;
  return cachedLogo;
}
