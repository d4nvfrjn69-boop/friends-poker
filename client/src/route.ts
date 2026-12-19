// URL routes of the app. Moved unchanged from store.ts in the cleanup round.
export type Route =
  | { name: 'home' }
  | { name: 'table'; id: string }
  | { name: 'invite'; token: string }
  | { name: 'shop' }
  | { name: 'avatar' }
  | { name: 'legal'; page: 'privacy' | 'terms' | 'refunds' };

export function parseRoute(path: string): Route {
  let m = path.match(/^\/t\/([A-Z2-9]{16})\/?$/);
  if (m) return { name: 'table', id: m[1] };
  m = path.match(/^\/j\/([A-Za-z0-9_-]{22})\/?$/);
  if (m) return { name: 'invite', token: m[1] };
  if (path === '/shop') return { name: 'shop' };
  if (path === '/avatar') return { name: 'avatar' };
  if (path === '/privacy' || path === '/terms' || path === '/refunds') return { name: 'legal', page: path.slice(1) as any };
  return { name: 'home' };
}

