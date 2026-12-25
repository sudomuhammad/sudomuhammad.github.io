// Wires the page together. Each piece lives in its own module; this file only
// connects them.
import { yours } from '../data/copy';
import { person } from '../data/cv';
import { mappedPassages } from '../data/map';
import { stepsById } from '../data/story';
import { LandStage } from './land/stage';
import { SearchService } from './search/search-service';
import { StoryController } from './story/controller';
import { AskBar } from './ui/ask-bar';
import { PointableList } from './ui/pointable-list';

const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const all = <T extends HTMLElement>(selector: string, within: ParentNode = document) => [...within.querySelectorAll<T>(selector)];
const root = document.documentElement;
const stepElements = all('[data-step]');

let land: LandStage | null = null;

/** Drop back to the still picture and plain text, keeping the visitor's place in the story. */
function goStill(reason: string): void {
  console.warn(`Showing the still version: ${reason}`);
  land = null;
  const here = stepElements.find((el) => el.getBoundingClientRect().bottom > innerHeight / 2);
  root.classList.remove('land');
  delete root.dataset.tone;
  if (scrollY > 0) here?.scrollIntoView({ behavior: 'instant' });
}

function onDrops(count: number): void {
  $('[data-yours]').textContent = yours.text(count);
  $('[data-made]').textContent = yours.made(count);
}

// html.land is set in <head> when the browser looks able to draw (see Base.astro).
if (root.classList.contains('land'))
  try {
    land = new LandStage({
      canvas: $<HTMLCanvasElement>('#land'),
      passages: mappedPassages,
      steps: stepElements.map((el) => ({
        step: stepsById.get(el.dataset.step!)!,
        el,
        panel: el.querySelector<HTMLElement>('[data-panel]')!,
        peaks: all<HTMLButtonElement>('[data-peak]', el).map((button) => ({ button, passage: Number(button.dataset.peak) })),
      })),
      overlay: $('[data-overlay]'),
      topbar: $('.topbar'),
      onDrops,
      onGiveUp: goStill,
    });
  } catch (error) {
    goStill(String(error));
  }

const story = new StoryController({ light: (ids) => land?.light(ids) }, (step) => {
  root.dataset.stepKind = step.kind;
  lists.forEach((list) => list.reset());
});

// Only one step is active at a time, so every list drives the same emphasis.
const lists = all('[data-pointable]').map((el) => new PointableList(el, (index) => story.emphasise(index)));
story.observe(stepElements);

const search = new SearchService((status) => ask.setStatus(status));
const ask = new AskBar($('[data-ask]'), { land: () => land, search });
const askButton = $('[data-open-ask]');
askButton.addEventListener('click', () => ask.open(askButton));

$('[data-save-print]').addEventListener('click', async () => {
  const initials = person.name.split(' ').map((word) => word[0]).join(''); // prettier-ignore
  const image = await land?.print(initials);
  if (!image) return;
  const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(image), download: 'the-land-print.png' });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 5000);
});
