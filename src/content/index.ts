import raw from './3a-pages.json';
import { LIVE_ROUTES } from '../data/routes';
import type { ContentFile, FaqItem, PageContent, Paragraph } from './types';

const content = raw as ContentFile;

export type { ContentFile, ContentSection, FaqItem, PageContent, Paragraph, TextRun } from './types';

export const CONTENT_DATE_MODIFIED: string = content.dateModified;
export const PAGES: readonly PageContent[] = content.pages;

export function getPage(route: string): PageContent {
  const page = PAGES.find((candidate) => candidate.route === route);
  if (!page) {
    throw new Error(`Missing page content for route "${route}"`);
  }
  return page;
}

function assertRouteLinks(paragraph: Paragraph): void {
  for (const run of paragraph.runs) {
    if (run.href === undefined) continue;
    const target = LIVE_ROUTES.find((route) => route.path === run.href);
    if (!target) {
      throw new Error(`Content link "${run.text}" points at a route that is not live: ${run.href}`);
    }
  }
}

function assertConsistentContent(): void {
  const livePaths = [...LIVE_ROUTES.map((route) => route.path)].sort();
  const pagePaths = [...PAGES.map((page) => page.route)].sort();
  if (livePaths.join('|') !== pagePaths.join('|')) {
    throw new Error(
      `Live routes (${livePaths.join(', ')}) and content pages (${pagePaths.join(', ')}) must match`,
    );
  }

  for (const page of PAGES) {
    if (!page.lead || !page.h1 || !page.title || !page.description) {
      throw new Error(`Page "${page.route}" is missing required text fields`);
    }
    if (page.sections.length === 0) {
      throw new Error(`Page "${page.route}" has no prose sections`);
    }
    if (page.faq.length === 0) {
      throw new Error(`Page "${page.route}" has an empty FAQ list`);
    }
    for (const section of page.sections) {
      if (section.paragraphs.length === 0) {
        throw new Error(`Section "${section.id}" on "${page.route}" has no paragraphs`);
      }
      for (const paragraph of section.paragraphs) {
        if (paragraph.runs.length === 0) {
          throw new Error(`Section "${section.id}" on "${page.route}" has an empty paragraph`);
        }
        assertRouteLinks(paragraph);
      }
    }
    for (const item of page.faq) {
      if (!item.question.trim() || !item.answer.trim()) {
        throw new Error(`Page "${page.route}" has an empty FAQ entry`);
      }
    }
  }
}

assertConsistentContent();

export function getFaq(route: string): readonly FaqItem[] {
  return getPage(route).faq;
}
