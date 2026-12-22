/** @type {import('next').NextConfig} */
const nextConfig = {
  outputFileTracingIncludes: {
    // The shared shape photos too: a shape with no category-specific photo
    // falls back to its own reference photo (e.g. Moissanite Tapered Baguette).
    // The illustrated G-Series price list prints colour and shape photos.
    '/api/admin/pricing/pdf': ['./public/reference/colors/crushed-ice/*', './public/reference/colors/rose-cut/*', './public/reference/stones/*', './public/moissanite-shapes/*.png', './public/excellent-shapes/*'],
    '/api/categories/*/size-chart': ['./public/moissanite-shapes/*.png', './public/excellent-shapes/*', './public/reference/stones/*'],
    // The order and invoice PDFs print each colour's reference photo.
    '/api/admin/orders/\\[id\\]/{pdf,invoice}': ['./public/reference/colors/**', './public/pearl-colors/*'],
    // assets/fonts is the watermark typeface. It is read from disk at
    // request time by every route that stores a photo, so without this trace they get ENOENT in
    // production while working perfectly here -- the same failure the PDFKit
    // font trace above exists to prevent.
    '/api/**': ['./node_modules/pdfkit/js/standard-fonts/**', './node_modules/pdfkit/js/data/**', './public/brand/yoyo-gems-pdf-wordmark.png', './assets/fonts/*.ttf']
  },
  // Those PDFs read colour photos from public/ by a computed path, which makes
  // the tracer pack the whole 650 MB folder into them; Vercel then gives them
  // functions of their own and the deploy goes over the Hobby plan's 12.
  // Only the folders listed above are kept.
  outputFileTracingExcludes: {
    '/api/admin/orders/\\[id\\]/{pdf,invoice}': ['./public/!(reference|pearl-colors|brand)/**', './public/reference/!(colors)/**', './public/*.*']
  },
  // The catalogue used to live at the site root. Bookmarks, WhatsApp links and
  // order PDFs sent before the move still point at those addresses, so they
  // are forwarded to the same page under /po (query string kept) rather than
  // 404ing. Done here, not in middleware, so they cost no function call; the
  // /po page then asks a signed-out visitor to sign in as before.
  async redirects() {
    return [
      ...['/category', '/cart', '/browse', '/account'].flatMap((p) => [
        { source: p, destination: `/po${p}`, permanent: true },
        { source: `${p}/:path*`, destination: `/po${p}/:path*`, permanent: true }
      ]),
      // The Accessories card on the /po home opens the accessories catalogue:
      // a self-contained page (its own category cards, search and photos)
      // kept in public/po/accessories. Not permanent, so the card can later
      // point at a regular category page again without browsers remembering this.
      { source: '/po/category/accessories', destination: '/po/accessories', permanent: false },
      // The Semi Precious photo page lives at /semiprecious and is public
      // (owner, 2026-12-16: anyone with the link sees the photos without a
      // PIN). It used to be /po/semi-precious behind sign-in; links sent then
      // still work. Redirects run before middleware, so the /po one is not
      // stopped at the sign-in. The query string (?stones=...) is kept.
      { source: '/po/semi-precious', destination: '/semiprecious', permanent: false },
      { source: '/semi-precious', destination: '/semiprecious', permanent: false }
    ];
  },
  // /po/accessories serves that page's index.html. It sits under /po, so the
  // middleware's sign-in gate covers it and its photos like the rest of the
  // catalogue.
  async rewrites() {
    return [
      { source: '/po/accessories', destination: '/po/accessories/index.html' },
      // The public accessories page (app/accessories/route.ts) loads its
      // pictures and data from /accessories/...: the same files as the trade
      // page. The middleware only checks addresses that start with /po, so
      // these are open to everyone while /po/accessories stays signed-in only.
      { source: '/accessories/:path+', destination: '/po/accessories/:path+' }
    ];
  },
  // Filtered category views (?shape=, ?size=, ?colour=, ?grade=) are the
  // plain cached page filtered in the browser: tell search engines not to
  // index them. Their HTML already names the plain URL as canonical, and
  // robots.txt asks crawlers not to fetch them at all. A static header, so it
  // costs no function call.
  async headers() {
    return ['shape', 'size', 'colour', 'grade'].map((key) => ({
      source: '/products/:path*',
      has: [{ type: 'query', key }],
      headers: [{ key: 'X-Robots-Tag', value: 'noindex, follow' }]
    })).concat([
      // Accessories pictures are named by a hash of their bytes (built by
      // final edit/_tools/deploy/fastfiles.py), so a file never changes:
      // let the signed-in browser keep it for a year instead of re-checking.
      // "private" because they sit behind the trade sign-in.
      {
        source: '/po/accessories/:dir(f|t|c)/:file*',
        headers: [{ key: 'Cache-Control', value: 'private, max-age=31536000, immutable' }]
      },
      // The same files on the public accessories page (/accessories): open to
      // everyone, so shared caches may keep them too.
      {
        source: '/accessories/:dir(f|t|c)/:file*',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }]
      },
      // Basic browser protections on every page: no framing by other sites
      // (stops a page tricking the admin into clicking hidden buttons), no
      // content-type guessing, no full addresses leaked to other sites, and
      // only the features the site uses (microphone for voice ordering).
      {
        source: '/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'Content-Security-Policy', value: "frame-ancestors 'self'" },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(self), microphone=(self), geolocation=(), payment=(), usb=()' }
        ]
      }
    ]);
  },
  images: {
    // Website pictures are resized through /_next/image (lib/site/optimize.ts).
    // Uploaded files get new names, so a long cache is safe and keeps the
    // number of re-optimisations low. When replacing a file in /public, give
    // it a new name, or the old picture can be served for up to 31 days.
    minimumCacheTTL: 2678400,
    remotePatterns: [
      { protocol: 'https', hostname: '*.supabase.co' },
      { protocol: 'https', hostname: 'lh3.googleusercontent.com' }
    ]
  }
};

module.exports = nextConfig;
