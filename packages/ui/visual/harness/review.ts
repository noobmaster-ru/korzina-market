// Сводный лист сверки для просмотра глазами (и агентами через Read): эталон, кадр, оверлей
// и карта границ области сравнения одной картинкой с подписями, без масштабирования —
// расхождение в 1 device px должно оставаться видимым. Широкая область — панели друг под
// другом, узкая и высокая — в ряд.
import sharp, { type OverlayOptions } from 'sharp';
import type { CompareResult } from '../lib/index.ts';

const LINE = 28;
const GAP = 8;
const MIN_WIDTH = 720;
const BACKGROUND = { r: 24, g: 26, b: 32, alpha: 1 };
const LEGEND = 'границы: белые — совпали, красные — только эталон, голубые — только кадр';

function escapeXml(text: string): string {
  return text.replace(/[<>&"]/g, (ch) => `&#${ch.charCodeAt(0)};`);
}

function textBlock(lines: string[], width: number): Buffer {
  const rows = lines
    .map(
      (line, i) =>
        `<text x="8" y="${i * LINE + 20}" font-family="Helvetica, Arial, sans-serif" ` +
        `font-size="16" fill="#E6E8EC">${escapeXml(line)}</text>`,
    )
    .join('');
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${lines.length * LINE}">${rows}</svg>`,
  );
}

/** Пишет лист в `outPath` и возвращает путь. `title` — метрики в шапке, строки через `\n`. */
export async function writeReviewSheet(
  files: CompareResult['files'],
  title: string,
  outPath: string,
): Promise<string> {
  const panels = [
    { path: files.ref, text: 'эталон' },
    { path: files.actual, text: 'кадр' },
    { path: files.overlay, text: 'оверлей 50/50' },
    { path: files.edges, text: 'границы' },
  ];
  const { width = 0, height = 0 } = await sharp(files.ref).metadata();
  const vertical = width >= height * 1.5;
  const columns = vertical ? 1 : panels.length;
  const rows = vertical ? panels.length : 1;
  const cellHeight = LINE + height;
  const sheetWidth = Math.max(columns * width + (columns - 1) * GAP, MIN_WIDTH);
  const header = [...title.split('\n'), LEGEND];
  const headerHeight = header.length * LINE;
  const sheetHeight = headerHeight + rows * cellHeight + (rows - 1) * GAP;

  const layers: OverlayOptions[] = [{ input: textBlock(header, sheetWidth), left: 0, top: 0 }];
  panels.forEach((panel, i) => {
    const left = vertical ? 0 : i * (width + GAP);
    const top = headerHeight + (vertical ? i * (cellHeight + GAP) : 0);
    layers.push({ input: textBlock([panel.text], vertical ? sheetWidth : width), left, top });
    layers.push({ input: panel.path, left, top: top + LINE });
  });

  await sharp({
    create: { width: sheetWidth, height: sheetHeight, channels: 4, background: BACKGROUND },
  })
    .composite(layers)
    .png()
    .toFile(outPath);
  return outPath;
}
