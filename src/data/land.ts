// What the land adds to the map: the order the journey visits the sections in, short names
// that fit beside a peak, and which peaks open to show how the system works.
import { mappedPassages, themes, type Theme } from './map';

interface Range {
  /** Theme key from themes.json. */
  key: string;
  /** Heading beside the range; the theme's full name is longer than a headline should be. */
  name: string;
}

/** Visiting order. Kept apart from themes.json, whose order feeds the map's layout. */
const ROUTE: Range[] = [
  { key: 'agents', name: 'AI agents' },
  { key: 'nlp', name: 'Retrieval and NLP' },
  { key: 'context', name: 'Context and prompts' },
  { key: 'data', name: 'Data science and ML' },
  { key: 'eng', name: 'Engineering' },
];

export const ranges: { theme: Theme; name: string }[] = ROUTE.map(({ key, name }) => {
  const theme = themes.find((t) => t.key === key);
  if (!theme) throw new Error(`land.ts: themes.json has no section "${key}"`);
  return { theme, name };
});
if (ranges.length !== themes.length) throw new Error('land.ts: every section in themes.json needs a place on the route');

/** Names shortened to fit beside a peak; anything not listed keeps its title. */
const SHORT: Record<string, string> = {
  'Fleet utilisation system': 'Fleet utilisation',
  'MSSQL to PostgreSQL migration': 'Database migration',
  'RAG with Qdrant and Pinecone': 'RAG',
  'MSc Artificial Intelligence & Applications': 'MSc in AI',
  'Guarded financial data writes': 'Guarded data writes',
  'Prompt-assembly visualiser': 'Prompt visualiser',
  'Model routing and failover': 'Model routing',
  'Open-source LLM features': 'Open-source LLMs',
};

/** The peaks that open, by passage title, and the working sketch inside each (see scripts/land/models.ts). */
export const OPENS = {
  'Tool selection step': 'tools',
  'Model routing and failover': 'routing',
  'Agent regression tests': 'tests',
  'Guarded financial data writes': 'writes',
} as const;

export type ModelName = (typeof OPENS)[keyof typeof OPENS];

// Fail the build rather than ship a name or a sketch for a passage that has gone.
const titles = new Set(mappedPassages.map((p) => p.title));
for (const title of [...Object.keys(SHORT), ...Object.keys(OPENS)])
  if (!titles.has(title)) throw new Error(`land.ts: no map passage titled "${title}"`);

export const shortName = (title: string): string => SHORT[title] ?? title;
export const modelFor = (title: string): ModelName | undefined => (OPENS as Record<string, ModelName>)[title];
