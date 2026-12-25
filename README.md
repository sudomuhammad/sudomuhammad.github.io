# sudomuhammad.github.io

My portfolio as an AI engineer: https://sudomuhammad.github.io/

![An ink-brushed artist, seen from behind, painting a range of mountains](public/og.jpg)

The page is an ink landscape grown from my CV. Each passage is a sentence embedding, laid out so that
similar work stands together. It starts as ink rings on water, seen from above; as you scroll, the rings
rise into five mountain ranges, one for each area of work. Peaks open to read, and four of them hold a
small working sketch of the system they describe. Touch the water at the start and you raise a hill of
your own. You can also ask questions: answers are quoted from the CV and searched entirely in your browser.

## How it works

```mermaid
flowchart LR
  cv[cv.json<br/>roles, bullets, skills] --> passages[41 passages]
  passages --> embed[MiniLM embeddings<br/>quantised ONNX, 384-d]
  embed --> umap[UMAP to 2D<br/>26 drawn passages]
  cv --> tags[hand-tagged sections]
  tags --> umap
  umap --> map[map.json]
  embed --> map
  map --> land[The land<br/>WebGL 2 height field]
  map --> ask[Ask my CV<br/>BM25 + same model, RRF]
```

- **Build time (Python, `ml/build_map.py`).** The CV is flattened into short passages, embedded with
  `all-MiniLM-L6-v2`, and placed with UMAP, lightly supervised by the hand-tagged sections so each gets its own
  region. The output, `src/data/map.json`, is committed; CI fails if it's stale.
- **From map to mountains.** Each drawn passage lifts the ground where it landed, and all of them together
  make one height field on the GPU. The ink rings are its contour lines and the mountains are the same
  field seen from the side, so the first screen really does become the rest. A small fluid simulation
  bends the field while you're on the water, so stirring the rings moves the mountains they become.
- **The scroll is the camera.** Each step of the story holds a shot while its text is up, then the camera
  travels to the next. The page scrolls normally; nothing is hijacked. For each range the camera looks
  for the angle that shows the most of its peaks.
- **One model, two places.** The browser loads the *same* quantised ONNX file at the same pinned commit
  through Transformers.js, so a visitor's question lands in the same vector space as the passages. It's
  fetched only when someone opens the ask panel; the first page load is about 150 KB.
- **Search is hybrid.** BM25 handles exact terms (a tool name), the embedding handles paraphrase
  ("how does the assistant remember earlier conversations?" finds the two bullets about memory and
  per-turn context, though neither says "remember"), and reciprocal-rank fusion merges them. A similarity
  floor means questions the CV can't answer get no answer rather than the nearest wrong one.
- **The page** is Astro with no UI framework, and the drawing is TypeScript and WebGL 2 with no graphics
  library. Without WebGL 2, or on a machine too slow to draw it, the page is a still picture and plain
  text. Reduced motion cuts between held shots instead of travelling. Every peak is a real button, and its
  text is on the page for screen readers and search engines.

The sketches inside the peaks use made-up messages and numbers. They show the idea, not real data.

## Decisions, and the evidence for them

**Sections are tagged by hand, not clustered.** The first version of the map used HDBSCAN
clusters named from their top terms. With about 40 one-sentence passages it grouped them by shared
wording rather than by the work: a fleet-reporting system ended up under prompt engineering, and my
electrical engineering degree under data science. A quick check with larger embedding models didn't
recover sensible sections either. How the work should be filed is a judgement, so I make it in
`cv.json`. The tags also steer the layout: UMAP gets them as a weak target, so each section gathers in
its own region. Which region a point is in is my call; where it sits within that region, and which
points sit side by side, comes from the embeddings. Gathering the sections cuts most links between
them, which left the regions' placement to chance (prompt engineering ended up across the map from
agents, its closest section), so each region starts where its section sits on a small MDS map of how
alike the sections' mean embeddings are. Left unsupervised, half the points' nearest
neighbours belonged to another section. A zero-shot check (each passage
against each section's description) agrees with my tags about 80% of the time with MiniLM, and its
disagreements were worth a second look.

**I kept the small model after measuring bigger ones.** I scored five small embedding models on this
CV exactly as the browser would run them (`npm run eval`), on 53 recruiter-style questions and 9 the CV
couldn't answer, written before any model was measured:

| Model | Download | Recall@3 | MRR | Separation |
|---|---|---|---|---|
| **MiniLM-L6 (in use)** | 23 MB | 0.77 | 0.71 | **0.97** |
| bge-small-en-v1.5 | 34 MB | 0.85 | 0.75 | 0.94 |
| gte-small | 34 MB | 0.83 | 0.75 | 0.94 |
| e5-small-v2 | 34 MB | **0.87** | 0.75 | 0.92 |

Newer models find the right passage more often, but they also confidently "answer" questions like
*Does he know Kubernetes?* or *Has he got a PhD?* from unrelated passages. On a page that promises
answers quoted from my CV, a confident wrong answer costs more than a missed paraphrase, and keyword
search recovers many of MiniLM's misses. Full results: [ml/eval/results.md](ml/eval/results.md).

**Lists are searchable, not drawn.** A role's full tool list and the skills lists can be found by asking,
but they raise no peak: lists of names pull the layout towards shared tools rather than shared work.

## Run it

```sh
npm install
npm run dev        # http://localhost:4321
npm run build      # type-check and build the static site into dist/
npm test           # site tests (vitest)
```

The map and evaluation need [uv](https://docs.astral.sh/uv/) and Python 3.12:

```sh
npm run map        # rebuild src/data/map.json after editing cv.json or themes.json
npm run test:ml    # pipeline tests and lint
npm run eval       # compare embedding models; writes ml/eval/results.md
```

## Layout

| Path | What's there |
|---|---|
| `src/data/cv.json` | Everything on the CV. Edit here, then `npm run map`. |
| `src/data/themes.json` | The five sections: name and summary. |
| `src/data/land.ts` | The order the ranges are visited in, short peak names, and which peaks open. |
| `src/data/copy.ts` | The page's own words (headings, intro, ask suggestions). |
| `src/data/story.ts` | The scroll story, derived once and shared by markup and scripts. |
| `src/scripts/land/` | The drawn land: water, terrain, camera, painter, peak names, the sketches, the artist. |
| `src/scripts/story/` | The camera shot for each step, and which step is being read. |
| `src/scripts/search/` | BM25, embeddings, fusion, and their tests. |
| `ml/` | The map pipeline, the model evaluation, and their tests. |

Pushing to `main` runs the checks and deploys to GitHub Pages (`.github/workflows/deploy.yml`).
