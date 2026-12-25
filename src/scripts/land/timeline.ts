// Scroll position to story time. Step i holds from 2i to 2i + 1 while its text is pinned,
// and the camera travels to the next from 2i + 1 to 2i + 2. Times come from where the
// steps really are on the page, so editing the text or the spacing can't put them out of step.
import { clamp } from './math';

export interface Span {
  /** Scroll position at which the step's text is in place. */
  top: number;
  /** How far the page scrolls while it stays there. */
  hold: number;
}

export function storyTime(scroll: number, spans: Span[]): number {
  for (let i = 0; i < spans.length; i++) {
    const { top, hold } = spans[i];
    if (scroll < top) {
      if (i === 0) return 0;
      const left = spans[i - 1].top + spans[i - 1].hold;
      return 2 * i - 1 + clamp((scroll - left) / Math.max(1, top - left));
    }
    if (scroll <= top + hold) return 2 * i + (hold ? (scroll - top) / hold : 0);
  }
  return 2 * spans.length - 1;
}

/** The nearest moment at which a step is held: where reduced motion cuts to instead of travelling. */
export const heldTime = (time: number) => {
  const span = Math.floor(time);
  return span % 2 === 0 ? span + 0.5 : time - span < 0.5 ? span - 0.5 : span + 1.5;
};
