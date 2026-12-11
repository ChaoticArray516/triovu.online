import { absoluteUrl, LANG, SITE_NAME, SITE_ORIGIN } from '../../data/site';
import type { FaqItem, PageContent } from '../../content/types';

export type JsonLdNode = Record<string, unknown>;

const WEBSITE_ID = `${SITE_ORIGIN}/#website`;
const APP_ID = `${SITE_ORIGIN}/#app`;

export interface SchemaInput {
  readonly path: string;
  readonly dateModified: string;
  readonly page: PageContent;
  readonly includeSiteEntities: boolean;
}

function websiteNode(): JsonLdNode {
  return {
    '@type': 'WebSite',
    '@id': WEBSITE_ID,
    url: absoluteUrl('/'),
    name: SITE_NAME,
    inLanguage: LANG,
  };
}

function applicationNode(): JsonLdNode {
  return {
    '@type': 'SoftwareApplication',
    '@id': APP_ID,
    name: `${SITE_NAME} STL Viewer`,
    url: absoluteUrl('/'),
    applicationCategory: 'DesignApplication',
    operatingSystem: 'Any',
    isAccessibleForFree: true,
    offers: {
      '@type': 'Offer',
      price: 0,
      priceCurrency: 'USD',
    },
  };
}

function webPageNode(canonical: string, page: PageContent, dateModified: string): JsonLdNode {
  return {
    '@type': 'WebPage',
    '@id': `${canonical}#webpage`,
    url: canonical,
    name: page.title,
    isPartOf: { '@id': WEBSITE_ID },
    mainEntity: { '@id': APP_ID },
    inLanguage: LANG,
    dateModified,
  };
}

function faqPageNode(canonical: string, faq: readonly FaqItem[]): JsonLdNode {
  if (faq.length === 0) {
    throw new Error('Refusing to emit an empty FAQPage');
  }
  return {
    '@type': 'FAQPage',
    '@id': `${canonical}#faq`,
    mainEntity: faq.map((item) => ({
      '@type': 'Question',
      name: item.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: item.answer,
      },
    })),
  };
}

export function buildGraph({ path, dateModified, page, includeSiteEntities }: SchemaInput): JsonLdNode {
  const canonical = absoluteUrl(path);
  const graph: JsonLdNode[] = [];

  if (includeSiteEntities) {
    graph.push(websiteNode(), applicationNode());
  }

  graph.push(webPageNode(canonical, page, dateModified));
  graph.push(faqPageNode(canonical, page.faq));

  return {
    '@context': 'https://schema.org',
    '@graph': graph,
  };
}
