import { describe, expect, it } from 'vitest';
import { mappedPassages } from './map';
import { chapters } from './story';

const steps = chapters.flatMap((c) => c.steps);

describe('the journey', () => {
  it('visits agents first, then the rest of the agreed route', () => {
    expect(steps.flatMap((s) => (s.kind === 'section' ? [s.theme.key] : []))).toEqual(['agents', 'nlp', 'context', 'data', 'eng']);
  });

  it('steps back to the artist just before the last page', () => {
    expect(steps.slice(-3).map((s) => s.kind)).toEqual(['yours', 'painter', 'contact']);
  });

  it('gives every CV point and degree on the map exactly one peak to choose', () => {
    const shown = steps.flatMap((s) => (s.kind === 'section' ? s.evidence.map((p) => p.id) : []));
    const expected = mappedPassages.filter((p) => p.kind !== 'context').map((p) => p.id);
    expect(shown.sort((a, b) => a - b)).toEqual(expected.sort((a, b) => a - b));
  });
});
