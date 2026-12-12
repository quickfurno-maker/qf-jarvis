/** Only a complete, standalone HTTPS Maps link is accepted. Never resolve,
 * expand, fetch or interpret its coordinates here. The original inbound is
 * retained by Core and is the source of truth for validation. */
export function isProjectMapsLink(value: string): boolean {
  if (
    value.length < 1 ||
    value.length > 2048 ||
    value !== value.trim() ||
    /[\s\\\p{Cc}\p{Cf}]/u.test(value)
  )
    return false;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hash)
      return false;
    if (url.hostname === 'maps.app.goo.gl') return /^\/[A-Za-z0-9_-]+\/?$/u.test(url.pathname);
    if (url.hostname === 'goo.gl') return /^\/maps\/[A-Za-z0-9_-]+\/?$/u.test(url.pathname);
    if (
      ![
        'www.google.com',
        'google.com',
        'maps.google.com',
        'www.google.co.in',
        'maps.google.co.in',
      ].includes(url.hostname)
    )
      return false;
    return url.hostname.startsWith('maps.')
      ? url.pathname === '/' || /^\/maps(?:\/|$)/u.test(url.pathname)
      : /^\/maps(?:\/|$)/u.test(url.pathname);
  } catch {
    return false;
  }
}
export const RIYA_EXACT_LOCATION_QUESTION =
  'Please share your project location: tap + then Location, or send the Google Maps link of your building.';
export const RIYA_AREA_LIST_QUESTION = 'No problem. Please select your project area from the list.';
export const RIYA_MAP_LINK_ACK =
  'Thanks for sharing the map link. Our team will check the project location.';
