export const SITE_ORIGIN = 'https://triovu.online';
export const SITE_NAME = 'Triovu';
export const LANG = 'en-US';

export const OG_IMAGE = {
  enabled: true,
  path: '/og.png',
  width: 1200,
  height: 630,
  alt: 'Triovu STL measurement share image',
} as const;

export function absoluteUrl(path: string): string {
  return new URL(path, SITE_ORIGIN).href;
}
