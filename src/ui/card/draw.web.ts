import type { Localizer } from '../../i18n';
import type {
  CardMedicine,
  MedicationCard,
} from '../../application/medication-card';
import type { PdfPage } from '../../application/image-pdf';
import { canvasFont, fonts } from '../theme';

// Phone proportions, in CSS pixels and PDF points.
const WIDTH = 390;
const HEIGHT = 844;
const MARGIN = 24;
const FOOTER = 48;
const SCALE = 3;
const INNER = WIDTH - MARGIN * 2;
const AMOUNT_WIDTH = 128;

// The card always uses the light palette, so it reads and prints the same.
const ink = '#203B31';
const muted = '#5B6861';
const line = '#E2E7DE';
const accent = '#315D4A';
const soft = '#EAF0E4';
const warning = '#865326';

interface Block {
  height: number;
  draw(y: number): void;
  /** Draw a line above when the block before it on the page is a row too. */
  row?: boolean;
  /** Never leave this block as the last one on a page. */
  keepWithNext?: boolean;
  /** Always starts a page. */
  newPage?: boolean;
  /** Only separates its neighbors, so a page break replaces it. */
  gap?: boolean;
  /** Headings to repeat when a page starts with this block. */
  repeat?: Block[];
}

export async function drawCard(
  card: MedicationCard,
  i18n: Localizer,
): Promise<PdfPage[]> {
  const { tr } = i18n;
  // A missing font falls back to a system one, as in the rest of the app.
  await Promise.allSettled(
    Object.values(fonts).map((family) =>
      document.fonts.load(`16px "${family}"`),
    ),
  );
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  // i18n-exempt: the page shows its own message
  if (!context) throw new Error('The card could not be drawn.');
  const pages = paginate(layout(card, context, i18n));
  const drawn: PdfPage[] = [];
  for (const [index, blocks] of pages.entries()) {
    const content = blocks.reduce((sum, block) => sum + block.height, 0);
    const height = Math.max(
      index < pages.length - 1 ? HEIGHT : 0,
      Math.ceil(content + MARGIN + FOOTER),
    );
    canvas.width = WIDTH * SCALE;
    canvas.height = height * SCALE;
    context.scale(SCALE, SCALE);
    context.fillStyle = '#FFFFFF';
    context.fillRect(0, 0, WIDTH, height);
    let y = MARGIN;
    for (const [position, block] of blocks.entries()) {
      if (block.row && blocks[position - 1]?.row) {
        context.fillStyle = line;
        context.fillRect(MARGIN, y, INNER, 1);
      }
      block.draw(y);
      y += block.height;
    }
    const footer = textBlock(
      context,
      [
        tr('card.title'),
        tr('card.footerMadeOn', { time: card.madeOn }),
        ...(pages.length > 1
          ? [tr('card.footerPage', { page: index + 1, pages: pages.length })]
          : []),
      ].join(' · '),
      { size: 11, color: muted },
    );
    footer.draw(height - 30);
    drawn.push({
      jpeg: await toJpeg(canvas),
      pixelWidth: canvas.width,
      pixelHeight: canvas.height,
      width: WIDTH,
      height,
    });
  }
  return drawn;
}

function paginate(blocks: Block[]): Block[][] {
  const pages: Block[][] = [[]];
  let y = MARGIN;
  for (let index = 0; index < blocks.length;) {
    let end = index;
    while (blocks[end]!.keepWithNext && end < blocks.length - 1) end++;
    const group = blocks.slice(index, end + 1);
    const height = group.reduce((sum, block) => sum + block.height, 0);
    if (
      (group[0]!.newPage || y + height > HEIGHT - FOOTER) &&
      pages.at(-1)!.length
    ) {
      if (group[0]!.gap) {
        index = end + 1;
        continue;
      }
      const repeated = group[0]!.repeat ?? [];
      pages.push([...repeated]);
      y = MARGIN + repeated.reduce((sum, block) => sum + block.height, 0);
    }
    // A group taller than a page makes its page longer instead of losing text.
    pages.at(-1)!.push(...group);
    y += height;
    index = end + 1;
  }
  return pages;
}

function layout(
  card: MedicationCard,
  context: CanvasRenderingContext2D,
  { tr }: Localizer,
): Block[] {
  const text = (value: string, style: TextStyle) =>
    textBlock(context, value, style);
  const blocks: Block[] = [
    text(tr('card.title'), { size: 30, weight: 'display', after: 6 }),
  ];
  if (card.sample)
    blocks.push(
      text(tr('card.sample'), {
        size: 13,
        weight: 'bold',
        color: warning,
        after: 4,
      }),
    );
  blocks.push(
    text(tr('card.madeOn', { time: card.madeOn }), {
      size: 14,
      weight: 'medium',
      after: 4,
    }),
    text(tr('card.source'), { size: 13, color: muted, after: 4 }),
  );
  if (card.unverified)
    blocks.push(
      text(card.unverified.summary, { size: 13, weight: 'medium', after: 4 }),
    );
  blocks.push(space(16));

  if (card.plan) {
    const { detail, plans } = card.plan;
    const heading = (title: string) =>
      sectionHeading(context, title, detail, 'outline');
    const repeated = heading(tr('card.planContinued'));
    blocks.push(heading(tr('card.plan')));
    if (!plans.length)
      blocks.push(text(tr('card.noPlans'), { size: 14, after: 12 }));
    for (const plan of plans) {
      const small = { size: 13, color: muted, after: 1 };
      blocks.push({
        ...row(context, plan, [{ value: plan.times, color: ink }], {
          labels: plan.labels,
          below: [
            text(plan.instructions, { size: 14, before: 6, after: 3 }),
            ...(plan.dates ? [text(plan.dates, small)] : []),
            text(plan.source, small),
            ...(plan.upcoming
              ? [
                  text(plan.upcoming.plan, {
                    size: 14,
                    weight: 'bold',
                    before: 6,
                    after: 1,
                  }),
                  ...plan.upcoming.details.map((value) =>
                    text(value, { size: 14, after: 1 }),
                  ),
                ]
              : []),
          ],
        }),
        repeat: [repeated],
      });
    }
    blocks.push(space(20));
  }

  if (card.taken) {
    const heading = (title: string) =>
      sectionHeading(context, title, card.taken!.period, 'solid');
    const repeated = heading(tr('card.takenContinued'));
    blocks.push(heading(tr('card.taken')));
    if (!card.taken.days.length)
      blocks.push(text(tr('card.noDoses'), { size: 14, after: 12 }));
    for (const day of card.taken.days) {
      const date = {
        ...text(day.date, {
          size: 13,
          weight: 'bold',
          color: accent,
          before: 6,
          after: 2,
        }),
        keepWithNext: true,
        repeat: [repeated],
      };
      blocks.push(date);
      day.doses.forEach((dose) =>
        blocks.push({
          ...row(context, dose, [{ value: dose.time, color: muted }]),
          repeat: [repeated, date],
        }),
      );
    }
    blocks.push(space(20));
  }

  if (card.home) {
    const heading = (title: string) =>
      sectionHeading(context, title, tr('card.homeDetail'), 'pale');
    const repeated = heading(tr('card.homeContinued'));
    blocks.push(heading(tr('card.home')));
    if (!card.home.length)
      blocks.push(text(tr('card.noStock'), { size: 14, after: 12 }));
    card.home.forEach((item) =>
      blocks.push({
        ...row(
          context,
          item,
          item.warnings.map((value) => ({ value, color: warning })),
        ),
        repeat: [repeated],
      }),
    );
  }

  if (card.unverified?.listed) {
    const heading = (title: string): Block =>
      stack(
        [
          text(title, { size: 22, weight: 'display', after: 4 }),
          text(tr('card.unverifiedDetail'), { size: 14, after: 10 }),
        ],
        { keepWithNext: true },
      );
    const repeated = heading(tr('card.unverifiedContinued'));
    blocks.push({ ...heading(tr('card.unverified')), newPage: true });
    for (const { name, genericName, strengths } of card.unverified.medicines)
      blocks.push(
        stack(
          [
            text(name, { size: 16, weight: 'medium', before: 10, after: 1 }),
            ...(genericName ? [text(genericName, { size: 13, after: 1 })] : []),
            ...strengths.map((strength) =>
              text(strength, { size: 14, after: 1 }),
            ),
            { height: 10, draw() {} },
          ],
          { row: true, repeat: [repeated] },
        ),
      );
  }
  return blocks;
}

function stack(parts: Block[], options: Partial<Block>): Block {
  return {
    ...options,
    height: parts.reduce((sum, part) => sum + part.height, 0),
    draw(y) {
      for (const part of parts) {
        part.draw(y);
        y += part.height;
      }
    },
  };
}

/**
 * Current plan uses an outlined band, Taken a solid one and At home a pale one, so they never
 * look alike, also in black and white.
 */
function sectionHeading(
  context: CanvasRenderingContext2D,
  title: string,
  detail: string,
  band: 'outline' | 'solid' | 'pale',
): Block {
  const color = band === 'solid' ? '#FFFFFF' : ink;
  const width = INNER - 28;
  const parts = [
    textBlock(context, title, {
      size: 18,
      weight: 'bold',
      color,
      width,
      x: MARGIN + 14,
    }),
    textBlock(context, detail, { size: 13, color, width, x: MARGIN + 14 }),
  ];
  const height = parts.reduce((sum, part) => sum + part.height, 0) + 20;
  return {
    height: height + 8,
    keepWithNext: true,
    draw(y) {
      context.beginPath();
      if (band === 'outline') {
        // Half of the stroke falls outside its path.
        context.roundRect(MARGIN + 1, y + 1, INNER - 2, height - 2, 11);
        context.strokeStyle = accent;
        context.lineWidth = 2;
        context.stroke();
      } else {
        context.roundRect(MARGIN, y, INNER, height, 12);
        context.fillStyle = band === 'solid' ? accent : soft;
        context.fill();
      }
      parts[0]!.draw(y + 10);
      parts[1]!.draw(y + 10 + parts[0]!.height);
    },
  };
}

function row(
  context: CanvasRenderingContext2D,
  medicine: CardMedicine,
  details: { value: string; color: string }[],
  /** Labels stand out under the name. Blocks below use the full width of the card. */
  { labels = [], below = [] }: { labels?: string[]; below?: Block[] } = {},
): Block {
  const width = INNER - AMOUNT_WIDTH - 12;
  const left = [
    textBlock(context, medicine.name, {
      size: 16,
      weight: 'medium',
      width,
      after: 1,
    }),
    ...labels.map((label) =>
      textBlock(context, label, {
        size: 14,
        weight: 'bold',
        color: warning,
        width,
        after: 1,
      }),
    ),
    ...(medicine.genericName
      ? [
          textBlock(context, medicine.genericName, {
            size: 13,
            width,
            after: 1,
          }),
        ]
      : []),
    ...medicine.strengths.map((strength) =>
      textBlock(context, strength, { size: 13, color: muted, width, after: 1 }),
    ),
  ];
  const right = [
    textBlock(context, medicine.amount, {
      size: 16,
      weight: 'medium',
      width: AMOUNT_WIDTH,
      right: true,
      after: 1,
    }),
    ...details.map((detail) =>
      textBlock(context, detail.value, {
        size: 13,
        color: detail.color,
        width: AMOUNT_WIDTH,
        right: true,
        after: 1,
      }),
    ),
  ];
  const total = (blocks: Block[]) =>
    blocks.reduce((sum, block) => sum + block.height, 0);
  const columns = Math.max(total(left), total(right));
  return {
    height: columns + total(below) + 20,
    row: true,
    draw(y) {
      for (const [column, top] of [
        [left, 0],
        [right, 0],
        [below, columns],
      ] as const) {
        let position = y + 10 + top;
        for (const block of column) {
          block.draw(position);
          position += block.height;
        }
      }
    },
  };
}

interface TextStyle {
  size: number;
  weight?: keyof typeof fonts;
  color?: string;
  width?: number;
  x?: number;
  right?: boolean;
  before?: number;
  after?: number;
}

function textBlock(
  context: CanvasRenderingContext2D,
  value: string,
  style: TextStyle,
): Block {
  const { size, color = ink, width = INNER, x = MARGIN } = style;
  const font = canvasFont(size, style.weight ?? 'regular', value);
  const lineHeight = Math.round(size * 1.4);
  context.font = font;
  const lines = value
    .split(/[\r\n]+/)
    .flatMap((typed) => wrap(context, typed, width));
  return {
    height:
      lines.length * lineHeight + (style.before ?? 0) + (style.after ?? 0),
    draw(y) {
      context.font = font;
      context.fillStyle = color;
      context.textAlign = style.right ? 'right' : 'left';
      context.textBaseline = 'middle';
      lines.forEach((content, index) =>
        context.fillText(
          content,
          style.right ? WIDTH - MARGIN : x,
          y + (style.before ?? 0) + (index + 0.5) * lineHeight,
        ),
      );
    },
  };
}

function space(height: number): Block {
  return { height, gap: true, draw() {} };
}

/** Breaks at spaces, between Chinese characters and inside overlong words, but not before closing punctuation. */
function wrap(
  context: CanvasRenderingContext2D,
  value: string,
  width: number,
): string[] {
  const parts =
    value.match(
      /\s+|（*[\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF][、。，；：！？）]*|[^\s\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF]+[、。，；：！？）]*/gu,
    ) ?? [];
  const lines: string[] = [];
  let current = '';
  const fits = (candidate: string) =>
    context.measureText(candidate.trimEnd()).width <= width;
  for (const part of parts) {
    if (fits(current + part)) {
      current += part;
      continue;
    }
    if (current.trim()) lines.push(current.trim());
    current = '';
    for (const character of part.trimStart()) {
      if (current && !fits(current + character)) {
        lines.push(current);
        current = '';
      }
      current += character;
    }
  }
  if (current.trim()) lines.push(current.trim());
  return lines;
}

async function toJpeg(
  canvas: HTMLCanvasElement,
): Promise<Uint8Array<ArrayBuffer>> {
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/jpeg', 0.92),
  );
  // i18n-exempt: the page shows its own message
  if (!blob) throw new Error('The card could not be drawn.');
  return new Uint8Array(await blob.arrayBuffer());
}
