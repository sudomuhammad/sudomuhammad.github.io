// The page's own words: everything a visitor reads that isn't taken from the CV.
// CV facts live in cv.json, the "How I work" principles in approach.ts, and each
// control's labels in its component.
import { approach } from './approach';
import { mappedPassages } from './map';

export const meta = {
  title: 'Muhammad Uzair, AI Engineer',
  description:
    'Muhammad Uzair builds language-model agents for real products. Five years in AI and machine learning, most recently AI Engineer on Aida at Money Means. Available now.',
};

export const intro = {
  /** Before the most recent employer, e.g. "AI Engineer, most recently at Money Means". */
  recently: 'most recently at',
  touch: 'Every ring here is a piece of my work. Touch the water to add a drop of your own.',
  hint: 'Scroll to see it rise',
};

/** Chapter headings, in page order. `nav` is the short name for the menu. */
export const chapterCopy = {
  work: {
    nav: 'Work',
    title: 'The land I’ve built',
    lede: `${mappedPassages.length} passages from my CV, placed by meaning, so work that is alike stands close together.`,
    /** Only where the land is drawn. */
    landLede: 'Choose a peak to read about it. Those marked in red open up. Brush the mist to clear it.',
  },
  approach: { nav: approach.title, title: approach.title, lede: '' },
  experience: {
    nav: 'Experience',
    title: 'Experience',
    lede: '',
    landLede: 'Point at a role to see which peaks came from it.',
  },
  method: { nav: 'How it’s made', title: 'How this land is made', lede: '' },
  contact: {
    nav: 'Contact',
    title: 'Let’s talk',
    lede: 'Hiring for an AI engineer? Email is quickest.',
  },
};

/** The visitor's own hill, near the end. `drops` is how many they added at the start. */
export const yours = {
  title: 'This one is yours',
  text: (drops: number) =>
    drops
      ? 'You raised it when you touched the water. It has no name yet. Tell me what you want to build here.'
      : 'There is open ground in the middle of my map. Tell me what you want to build here.',
  made: (drops: number) =>
    drops
      ? `My work in black, your ${drops === 1 ? 'drop' : `${drops} drops`} in red. Nobody else has this map.`
      : 'My work in black, and in red the open ground kept for yours. Go back to the start to raise your own hill.',
};

/** The step back, just before the end. */
export const painter = {
  title: 'All this time, ink on paper',
  text: 'Five ranges in black, and one red hill still wet. The last stroke is yours.',
};

/** The "How this land is made" card. Counts come from map.json; the evaluation figures from ml/eval/results.md. */
export const method = {
  steps: ({ passages, dims }: { passages: number; dims: number }) => [
    {
      title: 'Embedded',
      text: `${passages} passages from my CV, each turned into a list of ${dims} numbers by a small sentence model (MiniLM) that also runs in your browser.`,
    },
    {
      title: 'Laid out',
      text: 'I filed each point under a section by hand, because clustering grouped short sentences by shared words rather than by the work. UMAP then lays the points out, nudged by those sections so each gathers in its own region. Regions that read alike sit nearer each other, and within a region, similar work sits close together.',
    },
    {
      title: 'Raised',
      text: 'Each passage lifts the ground where it landed, and where work gathers the ground becomes a range. From above, its contour lines are the ink rings you started on.',
    },
    {
      title: 'Searched',
      text: 'Ask combines keyword search with the same model, on your device. A question my CV can’t answer gets no answer, not the nearest wrong one.',
    },
    {
      title: 'Measured',
      text: 'I tested five small models on 62 recruiter-style questions. Newer ones found more answers but also “answered” things my CV doesn’t say, like Kubernetes, so I kept this one.',
    },
  ],
  source: { label: 'Read the code and the evaluation', href: 'https://github.com/sudomuhammad/sudomuhammad.github.io' },
};

export const notFound = {
  title: 'Page not found',
  text: 'There’s nothing at this address. Everything is on one page.',
  back: 'Back to the start',
};

/** Questions offered in the ask bar. */
export const askSuggestions = [
  'Have you shipped RAG to production?',
  'Which agent frameworks do you use?',
  'Can you deploy on AWS?',
  'When can you start?',
];
