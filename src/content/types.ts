export interface TextRun {
  text: string;
  href?: string;
}

export interface Paragraph {
  runs: TextRun[];
  note?: boolean;
}

export interface ContentSection {
  id: string;
  heading: string;
  paragraphs: Paragraph[];
}

export interface FaqItem {
  question: string;
  answer: string;
}

export interface PageContent {
  route: string;
  title: string;
  description: string;
  h1: string;
  lead: string;
  sections: ContentSection[];
  faqHeading: string;
  faq: FaqItem[];
}

export interface ContentFile {
  dateModified: string;
  pages: PageContent[];
}
