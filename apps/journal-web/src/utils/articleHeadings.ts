import type { JournalRichDocument, JournalRichNode } from '../types';

interface Heading {
  id: string;
  level: 1 | 2 | 3 | 4 | 5 | 6;
  text: string;
}

export interface ArticleHeading extends Heading {
  depth: number;
  sectionId: string;
}

export interface ArticleTocSection {
  heading: ArticleHeading;
  children: ArticleHeading[];
}

interface ArticleOutline {
  headings: ArticleHeading[];
  sections: ArticleTocSection[];
}

function nodeText(node: JournalRichNode): string {
  if (node.type === 'hardBreak') return ' ';
  if (node.text) return node.text;
  return node.content?.map(nodeText).join('') ?? '';
}

function headingNodes(nodes: readonly JournalRichNode[]): JournalRichNode[] {
  return nodes.flatMap(node => node.type === 'heading' ? [node] : headingNodes(node.content ?? []));
}

function normalizeTitle(text: string): string {
  return text.normalize('NFKC').toLowerCase().replace(/\s+/gu, '').replace(/^\p{P}+|\p{P}+$/gu, '');
}

function isRepeatedTitle(heading: string, articleTitle: string): boolean {
  const a = normalizeTitle(heading);
  const b = normalizeTitle(articleTitle);
  if (!a || !b) return false;
  if (a === b) return true;

  const [shorter, longer] = a.length <= b.length ? [a, b] : [b, a];
  return shorter.length >= 8 && shorter.length / longer.length >= 0.7 && longer.includes(shorter);
}

export function extractArticleHeadings(
  document: JournalRichDocument | null,
  articleTitle: string | null,
): ArticleOutline {
  const nodes = headingNodes(document?.content ?? []);
  const first = nodes[0];
  const repeat = first?.attrs?.level === 1 && articleTitle
    && nodes.filter(node => node.attrs?.level === 1).length === 1
    && isRepeatedTitle(nodeText(first), articleTitle);

  const headings = (repeat ? nodes.slice(1) : nodes).flatMap<Heading>((node) => {
    const level = node.attrs?.level;
    const id = node.attrs?.anchorId;
    const text = nodeText(node).trim();
    if (typeof level !== 'number' || level < 1 || level > 6 || typeof id !== 'string' || !id || !text) return [];
    return [{ id, level: level as Heading['level'], text }];
  });

  const minLevel = headings.reduce((minimum, heading) => Math.min(minimum, heading.level), 6);
  const sections: ArticleTocSection[] = [];
  let section: ArticleTocSection | undefined;

  const normalized = headings.map((heading): ArticleHeading => {
    const depth = Math.min(heading.level - minLevel, 2);
    if (!section || depth === 0) {
      const main = { ...heading, depth, sectionId: heading.id };
      section = { heading: main, children: [] };
      sections.push(section);
      return main;
    }

    const child = { ...heading, depth, sectionId: section.heading.id };
    section.children.push(child);
    return child;
  });

  return { headings: normalized, sections };
}
