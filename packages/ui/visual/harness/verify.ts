// Сверка снятого кадра с эталоном и вердикт по критерию этапа 2 (PLAN §18 п.3):
// «оверлей расходится не больше чем на 1–2 px» ⇔ p95 расстояния между границами ≤ допуска
// и почти все граничные точки в пределах допуска — в обе стороны (эталон → кадр и обратно).
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { type CompareResult, compareImages, OUTPUT_DIR } from '../lib/index.ts';
import type { Capture } from './capture.ts';
import { writeReviewSheet } from './review.ts';
import {
  DEFAULT_MIN_WITHIN_TOL,
  DEFAULT_TOL_CSS,
  type RectCss,
  type VisualParams,
} from './shared.ts';

export function outputDirFor(storyId: string): string {
  return join(OUTPUT_DIR, storyId.replace(/[^\w.-]+/g, '_'));
}

export interface VerifyOptions {
  /** Эталон вместо `visual.ref`. */
  ref?: string;
  /** Область вместо `visual.region`. */
  region?: RectCss;
  /** Допуск вместо `visual.tolCss`, CSS px. */
  tolCss?: number;
  /** Доля вместо `visual.minWithinTol`. */
  minWithinTol?: number;
  /** Маски манифеста эталона (по умолчанию да). */
  useManifestMasks?: boolean;
  /** Порог pixelmatch (по умолчанию — как в visual/lib). */
  threshold?: number;
  /** Куда писать overlay/edges/diff/sideBySide; по умолчанию visual/.output/<storyId>. */
  outDir?: string;
}

export interface Criteria {
  tolCss: number;
  minWithinTol: number;
}

export interface Verdict extends Criteria {
  pass: boolean;
  /** Что именно не прошло — по-человечески, для отчёта и assert. */
  failures: string[];
}

export interface Verification {
  storyId: string;
  ref: string;
  scrollTop: number;
  verdict: Verdict;
  result: CompareResult;
  /**
   * Картинки visual/lib (overlay, edges, diff, sideBySide, actual, ref) плюс `frame` — кадр
   * целиком и `review` — сводный лист (эталон, кадр, оверлей, границы с подписями).
   */
  files: CompareResult['files'] & { frame: string; review: string };
}

export function criteriaFor(
  visual: VisualParams | undefined,
  options: VerifyOptions = {},
): Criteria {
  return {
    tolCss: options.tolCss ?? visual?.tolCss ?? DEFAULT_TOL_CSS,
    minWithinTol: options.minWithinTol ?? visual?.minWithinTol ?? DEFAULT_MIN_WITHIN_TOL,
  };
}

const fmt = (value: number, digits = 2) =>
  Number.isFinite(value) ? value.toFixed(digits) : String(value);
const pct = (value: number) =>
  Number.isFinite(value) ? `${(value * 100).toFixed(1)}%` : String(value);

export function judge(result: CompareResult, criteria: Criteria): Verdict {
  const { edge } = result;
  const failures: string[] = [];
  // Область целиком под масками (compareOnly манифеста, маски бренда): сравнивать нечего,
  // и кадр с любым содержимым прошёл бы. Это ошибка в параметрах истории, а не «совпало».
  if (result.comparedPixels === 0) {
    failures.push('область сравнения целиком под масками или вне compareOnly эталона');
    return { ...criteria, pass: false, failures };
  }
  // В области нет границ ни на эталоне, ни на кадре (ровный фон) — по границам сравнивать нечего.
  if (edge.refEdges === 0 && edge.actualEdges === 0) {
    return { ...criteria, pass: true, failures };
  }
  const check = (ok: boolean, message: string) => {
    if (!ok) failures.push(message);
  };
  check(
    edge.p95Css <= criteria.tolCss,
    `p95 эталон→кадр ${fmt(edge.p95Css)} px > ${criteria.tolCss} px`,
  );
  check(
    edge.reverseP95Css <= criteria.tolCss,
    `p95 кадр→эталон ${fmt(edge.reverseP95Css)} px > ${criteria.tolCss} px`,
  );
  check(
    edge.withinTolRatio >= criteria.minWithinTol,
    `в допуске эталон→кадр ${pct(edge.withinTolRatio)} < ${pct(criteria.minWithinTol)}`,
  );
  check(
    edge.reverseWithinTolRatio >= criteria.minWithinTol,
    `в допуске кадр→эталон ${pct(edge.reverseWithinTolRatio)} < ${pct(criteria.minWithinTol)}`,
  );
  return { ...criteria, pass: failures.length === 0, failures };
}

/** Сравнивает кадр с эталоном (маски манифеста + `visual.masks`) и выносит вердикт. */
export async function verifyCapture(
  capture: Capture,
  options: VerifyOptions = {},
): Promise<Verification> {
  const { visual } = capture;
  const ref = options.ref ?? visual?.ref;
  if (!ref) {
    throw new Error(
      `У истории ${capture.storyId} нет parameters.visual.ref — укажи эталон (--ref <id>)`,
    );
  }
  const criteria = criteriaFor(visual, options);
  const outDir = options.outDir ?? outputDirFor(capture.storyId);
  const result = await compareImages(
    capture.image,
    { refId: ref },
    {
      region: options.region ?? visual?.region,
      masks: visual?.masks,
      useManifestMasks: options.useManifestMasks ?? true,
      threshold: options.threshold,
      tolCss: criteria.tolCss,
      outDir,
      name: capture.storyId,
    },
  );
  const verdict = judge(result, criteria);
  // Кадр целиком и сводный лист — рядом с картинками visual/lib.
  const frame = join(outDir, 'frame.png');
  await writeFile(frame, capture.png);
  const title = [
    `${verdict.pass ? 'OK' : 'FAIL'} ${capture.storyId} ↔ ${ref}`,
    ...summaryLines({ result }),
    ...verdict.failures,
  ].join('\n');
  const review = await writeReviewSheet(result.files, title, join(outDir, 'review.png'));
  return {
    storyId: capture.storyId,
    ref,
    scrollTop: capture.scrollTop,
    verdict,
    result,
    files: { ...result.files, frame, review },
  };
}

/** Метрики двумя строками: границы; цвет и diff — для шапки сводного листа. */
function summaryLines(verification: Pick<Verification, 'result'>): [string, string] {
  const { edge, color, diffRatio } = verification.result;
  return [
    [
      `p95 ${fmt(edge.p95Css)} / ${fmt(edge.reverseP95Css)} px`,
      `max ${fmt(edge.maxCss)} px`,
      `в допуске ${pct(edge.withinTolRatio)} / ${pct(edge.reverseWithinTolRatio)}`,
      `границ ${edge.refEdges} / ${edge.actualEdges}`,
    ].join(', '),
    [`цвет p99 ${color.p99} / max ${color.max} уровней`, `diff ${pct(diffRatio)}`].join(', '),
  ];
}

/** Короткая строка метрик для консоли и аннотаций отчёта. */
export function summarize(verification: Pick<Verification, 'result'>): string {
  return summaryLines(verification).join(', ');
}
