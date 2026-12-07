// The public accessories page (/accessories) needs the owner's edits too, so a
// hidden or deleted style stays hidden there. /api/site/* is outside the
// sign-in gate; the edits themselves are only what the page already shows.
export { GET } from '../../../accessories/overrides/route';
export const dynamic = 'force-dynamic';
