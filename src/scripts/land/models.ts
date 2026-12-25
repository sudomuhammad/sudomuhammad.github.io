// Inside the mountains: small working sketches of four systems, drawn in ink. Each shows
// the idea with made-up messages and numbers, never real data. A model draws itself once,
// adds its controls, and returns a tick that redraws it and says what it now shows.
import type { ModelName } from '../../data/land';
import { clamp, mix, smooth } from './math';

interface Context {
  svg: SVGSVGElement;
  controls: HTMLElement;
  /** Seconds. */
  now: () => number;
  still: boolean;
}

/** Redraws the model; returns its current result in words, for screen readers. */
export type Tick = () => string;

function pen(svg: SVGSVGElement) {
  const add = <K extends 'text' | 'path' | 'circle'>(name: K, attributes: Record<string, string | number>) => {
    const el = document.createElementNS('http://www.w3.org/2000/svg', name) as SVGElementTagNameMap[K];
    for (const [k, v] of Object.entries(attributes)) el.setAttribute(k, String(v));
    svg.append(el);
    return el;
  };
  return {
    text(x: number, y: number, words: string, look = '', anchor = 'middle') {
      const el = add('text', { x, y, class: look, 'text-anchor': anchor });
      el.textContent = words;
      return el;
    },
    line: (d: string, look = 'line') => add('path', { d, class: look }),
    dot: (cx: number, cy: number, r: number, look = '') => add('circle', { cx, cy, r, class: look }),
  };
}

/** Put a dot part-way along a line. */
function along(path: SVGPathElement, dot: SVGCircleElement, t: number) {
  const p = path.getPointAtLength(path.getTotalLength() * clamp(t));
  dot.setAttribute('cx', String(p.x));
  dot.setAttribute('cy', String(p.y));
}

const fade = (el: SVGElement, opacity: number) => (el.style.opacity = String(opacity));

function button(controls: HTMLElement, label: string, press: (b: HTMLButtonElement) => void) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'button primary';
  b.textContent = label;
  b.addEventListener('click', () => press(b));
  controls.append(b);
}

/** Which of the agent's tools the model is shown for a message. */
function tools({ svg, controls, now, still }: Context): Tick {
  const names = ['Accounts', 'Spending', 'Goals', 'Profile', 'Savings', 'Pensions', 'Debts', 'Rates'];
  const messages: [string, number[]][] = [
    ['Can I afford a holiday?', [0, 1, 2]],
    ['I got a pay rise', [3]],
    ['Should I clear my loan first?', [4, 6, 7]],
    ['What did I spend on food?', [1]],
  ];
  const { text, line, dot } = pen(svg);
  const message = text(250, 76, '', 'strong');
  const into = line('M250 94 C247 112 253 124 250 142');
  text(250, 168, 'Choose the tools');
  const spots = names.map((_, i) => [(i < 4 ? 66 : 118) + (i % 4) * 105, i < 4 ? 246 : 318]);
  const lines = spots.map(([x, y]) => line(`M250 180 C250 205 ${x} 196 ${x} ${y - 26}`, 'line thin'));
  const dots = spots.map(([x, y]) => dot(x, y - 14, 7, 'node'));
  const labels = spots.map(([x, y], i) => text(x, y + 14, names[i], 'small'));
  const out = line('M250 346 C247 358 253 370 250 382');
  const result = text(250, 418, '', 'strong');
  const traveller = dot(250, 94, 6, 'red');
  let k = 0;
  let began = now();
  const show = () => {
    message.textContent = `“${messages[k][0]}”`;
    result.textContent = `The model sees ${messages[k][1].length} of ${names.length}`;
    began = now();
  };
  show();
  button(controls, 'Try another message', () => {
    k = (k + 1) % messages.length;
    show();
  });
  return () => {
    const t = still ? 9 : now() - began;
    const chosen = smooth(0.9, 1.5, t);
    if (t < 0.9) along(into, traveller, t / 0.9);
    else along(out, traveller, (t - 1.7) / 0.8);
    fade(traveller, t > 0.9 && t < 1.7 ? 0 : 1);
    names.forEach((_, i) => {
      const yes = messages[k][1].includes(i);
      const strength = yes ? 1 : mix(1, 0.4, chosen);
      fade(lines[i], yes ? chosen : 0.1);
      fade(labels[i], strength);
      fade(dots[i], strength);
      dots[i].classList.toggle('red', yes && chosen > 0.5);
    });
    fade(result, smooth(2.2, 2.7, t));
    return `${message.textContent} ${result.textContent}: ${messages[k][1].map((i) => names[i]).join(', ')}.`;
  };
}

/** Fixed conversations replayed several times after a change, against a pass rate. */
function tests({ svg, controls, now, still }: Context): Tick {
  const changes = ['a prompt', 'a tool', 'the model'];
  const ROWS = 5;
  const RUNS = 6;
  const { text, dot } = pen(svg);
  const heading = text(250, 84, '', 'strong');
  const rows = Array.from({ length: ROWS }, (_, i) => {
    const y = 142 + i * 46;
    text(62, y + 6, `Conversation ${i + 1}`, 'small', 'start');
    return { dots: Array.from({ length: RUNS }, (_, j) => dot(226 + j * 31, y, 9, 'node')), score: text(440, y + 6, '', 'small') };
  });
  const verdict = text(250, 400, '', 'strong');
  const reason = text(250, 428, '', 'small');
  let k = 0;
  let began = now();
  let failing = -1;
  let passed: boolean[][] = [];
  const run = () => {
    began = now();
    heading.textContent = `After changing ${changes[k % changes.length]}`;
    failing = k % 2 ? 1 + Math.floor(Math.random() * (ROWS - 1)) : -1;
    passed = rows.map((_, i) => {
      const misses = i === failing ? 3 : Math.random() < 0.4 ? 1 : 0;
      const runs = Array.from({ length: RUNS }, (_, j) => ({ j, order: Math.random() })).sort((a, b) => a.order - b.order);
      const missed = new Set(runs.slice(0, misses).map((r) => r.j));
      return Array.from({ length: RUNS }, (_, j) => !missed.has(j));
    });
  };
  run();
  button(controls, 'Make another change', () => {
    k++;
    run();
  });
  return () => {
    const t = still ? 99 : now() - began;
    rows.forEach((row, i) => {
      let n = 0;
      row.dots.forEach((d, j) => {
        const done = t > 0.35 + j * 0.34 + i * 0.07;
        d.setAttribute('class', done ? (passed[i][j] ? 'node pass' : 'node miss') : 'node');
        if (done && passed[i][j]) n++;
      });
      row.score.textContent = t > 0.4 ? `${n}/${RUNS}` : '';
    });
    const done = t > 2.9;
    const ok = failing < 0;
    verdict.textContent = !done ? 'Running each one six times' : ok ? 'Every conversation passes' : `Conversation ${failing + 1} falls short`;
    reason.textContent = !done ? '' : ok ? '5 of 6 is enough, so it can go out' : '5 of 6 is needed, so it goes back';
    return done ? `${heading.textContent}: ${verdict.textContent}. ${reason.textContent}.` : '';
  };
}

/** A small model sorts each message, a large one replies, and a backup takes over if it fails. */
function routing({ svg, controls, now, still }: Context): Tick {
  const { text, line, dot } = pen(svg);
  text(250, 72, 'Message', 'strong');
  const a = line('M250 84 C246 102 254 116 250 134');
  text(250, 160, 'Small model', 'strong');
  text(250, 184, 'sorts it and picks tools', 'small');
  const toLarge = line('M238 200 C228 232 162 226 150 262');
  const toBackup = line('M262 200 C272 232 338 226 350 262');
  const large = [text(150, 290, 'Large model', 'strong'), text(150, 314, 'writes the reply', 'small')];
  const backup = [text(350, 290, 'Backup model', 'strong'), text(350, 314, 'waiting', 'small')];
  const fromLarge = line('M150 330 C160 368 240 358 250 394');
  const fromBackup = line('M350 330 C340 368 260 358 250 394');
  text(250, 422, 'Reply', 'strong');
  const cut = line('M92 272 C130 290 170 292 212 312', 'cut');
  const traveller = dot(250, 84, 7, 'red');
  let down = false;
  let began = now();
  button(controls, 'Take the large model down', (b) => {
    down = !down;
    began = now();
    b.textContent = down ? 'Bring it back' : 'Take the large model down';
  });
  return () => {
    const t = still ? 3.9 : (now() - began) % 4.2;
    if (t < 0.8) along(a, traveller, t / 0.8);
    else if (!down) t < 2.1 ? along(toLarge, traveller, (t - 1.1) / 0.9) : along(fromLarge, traveller, (t - 2.5) / 0.9);
    else if (t < 1.7) along(toLarge, traveller, ((t - 1) / 0.7) * 0.8);
    else if (t < 2.6) along(toBackup, traveller, (t - 1.7) / 0.8);
    else along(fromBackup, traveller, (t - 2.8) / 0.9);
    fade(traveller, t > 3.9 ? 0 : 1);
    fade(cut, down ? 1 : 0);
    large.forEach((el) => fade(el, down ? 0.4 : 1));
    backup.forEach((el) => fade(el, down ? 1 : 0.5));
    backup[1].textContent = down ? 'writes the reply' : 'waiting';
    fade(toLarge, down ? 0.25 : 1);
    fade(fromLarge, down ? 0.12 : 1);
    fade(toBackup, down ? 1 : 0.18);
    fade(fromBackup, down ? 1 : 0.18);
    return down ? 'The large model is down, so the backup model writes the reply.' : 'The large model writes the reply; the backup model waits.';
  };
}

/** Facts the model heard are only saved when it is sure enough. */
function writes({ svg, controls, still }: Context): Tick {
  const facts: [string, number][] = [['Rent', 0.94], ['Salary', 0.81], ['Pension', 0.55], ['Car loan', 0.34]]; // prettier-ignore
  const height = (sure: number) => 330 - sure * 200;
  const { text, line } = pen(svg);
  text(250, 82, 'How sure is the model?', 'strong');
  const bars = facts.map(([name, sure], i) => {
    const x = 106 + i * 96;
    const y = height(sure);
    return {
      sure,
      bar: line(
        `M${x - 13} 330 C${x - 15} ${y + 40} ${x - 10} ${y + 10} ${x - 12} ${y} C${x - 3} ${y - 6} ${x + 6} ${y + 4} ${x + 13} ${y - 1} C${x + 11} ${y + 30} ${x + 15} 300 ${x + 12} 330 Z`,
        'bar',
      ),
      name: text(x, 360, name, 'small'),
      state: text(x, 386, '', 'small'),
    };
  });
  line('M52 331 C160 328 330 334 448 330');
  const gate = line('', 'gate');
  const result = text(250, 430, '', 'strong');
  let wanted = 0.7;
  let current = still ? 0.7 : 0.3;
  const label = document.createElement('label');
  label.textContent = 'How sure it must be';
  const input = Object.assign(document.createElement('input'), { type: 'range', min: '10', max: '99', value: '70' });
  input.addEventListener('input', () => (wanted = Number(input.value) / 100));
  label.append(input);
  controls.append(label);
  return () => {
    current += (wanted - current) * (still ? 1 : 0.12);
    const y = height(current);
    gate.setAttribute('d', `M46 ${y + 2} C160 ${y - 3} 320 ${y + 3} 454 ${y - 1}`);
    let saved = 0;
    for (const b of bars) {
      const yes = b.sure >= current;
      if (yes) saved++;
      fade(b.bar, yes ? 0.92 : 0.22);
      fade(b.name, yes ? 1 : 0.6);
      fade(b.state, yes ? 1 : 0.6);
      b.state.textContent = yes ? 'Saved' : 'Not saved';
    }
    result.textContent = saved ? `${saved} of ${facts.length} reach the profile` : 'Nothing is written';
    return `${result.textContent}.`;
  };
}

const MODELS: Record<ModelName, (context: Context) => Tick> = { tools, tests, routing, writes };

export function openModel(name: ModelName, context: Context): Tick {
  context.svg.replaceChildren();
  context.controls.replaceChildren();
  return MODELS[name](context);
}
