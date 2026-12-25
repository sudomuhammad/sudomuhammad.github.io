// Watches the story's steps and tells the page which one is being read. Normal scrolling
// drives everything; nothing is hijacked.
import { stepsById, type Step } from '../../data/story';

interface Land {
  /** Pick these passages out from the rest of the land; null for none in particular. */
  light(passages: number[] | null): void;
}

export class StoryController {
  private current: Step | null = null;
  private readonly observer: IntersectionObserver;

  constructor(
    private readonly land: Land,
    private readonly onStep: (step: Step) => void = () => {},
  ) {
    // A thin band across the middle of the viewport: the step crossing it is the active one.
    this.observer = new IntersectionObserver(
      (entries) => {
        const hit = entries.find((e) => e.isIntersecting);
        if (hit) this.activate((hit.target as HTMLElement).dataset.step!);
      },
      { rootMargin: '-48% 0px -48% 0px' },
    );
  }

  observe(elements: Iterable<HTMLElement>): void {
    for (const el of elements) this.observer.observe(el);
  }

  private activate(id: string): void {
    const step = stepsById.get(id);
    if (!step || step === this.current) return;
    this.current = step;
    this.emphasise(null);
    this.onStep(step);
  }

  /** Light the work behind one item of the active step's list: a principle's evidence, or a role's. */
  emphasise(index: number | null): void {
    this.land.light(index === null ? null : this.evidence(index));
  }

  private evidence(index: number): number[] | null {
    if (this.current?.kind === 'approach') return this.current.principles[index].evidence.map((p) => p.id);
    if (this.current?.kind === 'experience') return this.current.roles[index].passages;
    return null;
  }
}
