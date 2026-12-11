export type Batch = '3a' | '3b' | '3c' | '3d' | '3e';

export interface RouteRecord {
  readonly id: string;
  readonly path: string;
  readonly batch: Batch;
  readonly live: boolean;
  readonly indexable: boolean;
  readonly inSitemap: boolean;
  readonly dateModified: string | null;
  readonly navLabel?: string;
}

export const ROUTES: readonly RouteRecord[] = [
  {
    id: 'home',
    path: '/',
    batch: '3a',
    live: true,
    indexable: true,
    inSitemap: true,
    dateModified: '2026-12-11',
    navLabel: 'STL Viewer',
  },
  {
    id: 'stl-measurement',
    path: '/stl-measurement/',
    batch: '3a',
    live: true,
    indexable: true,
    inSitemap: true,
    dateModified: '2026-12-11',
    navLabel: 'STL Measurement',
  },
  {
    id: 'stl-file-viewer',
    path: '/stl-file-viewer/',
    batch: '3b',
    live: false,
    indexable: false,
    inSitemap: false,
    dateModified: null,
  },
  {
    id: 'gltf-viewer',
    path: '/gltf-viewer/',
    batch: '3b',
    live: false,
    indexable: false,
    inSitemap: false,
    dateModified: null,
  },
  {
    id: '3mf-viewer',
    path: '/3mf-viewer/',
    batch: '3c',
    live: false,
    indexable: false,
    inSitemap: false,
    dateModified: null,
  },
  {
    id: 'fbx-viewer',
    path: '/fbx-viewer/',
    batch: '3d',
    live: false,
    indexable: false,
    inSitemap: false,
    dateModified: null,
  },
  {
    id: 'step-viewer',
    path: '/step-viewer/',
    batch: '3e',
    live: false,
    indexable: false,
    inSitemap: false,
    dateModified: null,
  },
];

export interface SitemapEntry {
  readonly path: string;
  readonly lastmod: string;
}

export const LIVE_ROUTES: readonly RouteRecord[] = ROUTES.filter((route) => route.live);

export const NAV_ROUTES: readonly RouteRecord[] = LIVE_ROUTES.filter(
  (route) => typeof route.navLabel === 'string',
);

export const SITEMAP_ENTRIES: readonly SitemapEntry[] = LIVE_ROUTES.filter(
  (route): route is RouteRecord & { dateModified: string } =>
    route.inSitemap && route.dateModified !== null,
).map((route) => ({ path: route.path, lastmod: route.dateModified }));

export function getRoute(path: string): RouteRecord | undefined {
  return ROUTES.find((route) => route.path === path);
}

export function requireLiveRoute(path: string): RouteRecord {
  const route = getRoute(path);
  if (!route || !route.live) {
    throw new Error(`No live route configured for "${path}"`);
  }
  return route;
}

export function requireDateModified(route: RouteRecord): string {
  if (!route.dateModified) {
    throw new Error(`Route "${route.path}" has no dateModified; refusing to invent one`);
  }
  return route.dateModified;
}
