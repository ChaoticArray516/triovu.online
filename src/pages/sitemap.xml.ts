import type { APIRoute } from 'astro';
import { SITEMAP_ENTRIES } from '../data/routes';
import { SITE_ORIGIN } from '../data/site';

export const prerender = true;

export const GET: APIRoute = () => {
  const urls = SITEMAP_ENTRIES.map(
    (entry) =>
      `  <url>\n    <loc>${SITE_ORIGIN}${entry.path}</loc>\n    <lastmod>${entry.lastmod}</lastmod>\n  </url>`,
  ).join('\n');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;

  return new Response(xml, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
    },
  });
};
