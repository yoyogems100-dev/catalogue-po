import { SITE_URL } from '@/lib/site/page-meta';

// The public accessories catalogue (/accessories) is the trade page in
// public/po/accessories/index.html with a few addresses swapped, so there is
// one page to rebuild and both copies always show the same styles and photos.
// Its pictures and data are served from the same files by the /accessories/*
// rewrite in next.config.js, which the sign-in middleware never sees.
//
// Every swap must find its target: if a rebuilt page changes one of these
// lines, the build fails here instead of quietly shipping a public page that
// points back into the signed-in catalogue.
const SWAPS: [RegExp, string, string][] = [
  [/<base href="\/po\/accessories\/">/, '<base href="/accessories/">', 'base address'],
  [/<script src="\/api\/accessories\/overrides"><\/script>/, '<script src="/api/site/accessories/overrides"></script>', 'admin edits script'],
  [/<a href="\/po" aria-label="YOYO GEMS catalogue home">/, '<a href="/" aria-label="YOYO GEMS home">', 'logo link'],
  [/<a class="home" href="\/po"><span>&larr; All categories<\/span><\/a>/, '<a class="home" href="/products"><span>&larr; All products</span></a>', 'All categories link'],
  [/location\.href = "\/po"/, 'location.href = "/products"', 'Back button']
];

const DESCRIPTION =
  'YOYO GEMS bracelet and necklace collection: leather, braided, mesh, charm-ready, slider and cord styles in every colour. Search by name, colour or code and enquire on WhatsApp.';

export function publicAccessoriesPage(html: string): string {
  let out = html;
  for (const [find, replace, what] of SWAPS) {
    if (!find.test(out)) throw new Error(`Public accessories page: could not find the ${what} in public/po/accessories/index.html`);
    out = out.replace(find, replace);
  }
  if (/["'(]\/po[/"']/.test(out.replace(/\/po\/accessories\//g, ''))) throw new Error('Public accessories page: a link into /po is left');
  const meta = `<meta name="description" content="${DESCRIPTION}">\n<link rel="canonical" href="${SITE_URL}/accessories">\n`;
  return out.replace(/<title>/, `${meta}<title>`);
}
