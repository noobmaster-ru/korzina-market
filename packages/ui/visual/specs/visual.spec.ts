// Визуальная сверка всех историй с тегом `visual` (PLAN §18 п.3, критерий этапа 2):
// кадр истории против эталона `parameters.visual.ref` — p95 расстояния между границами
// ≤ допуска и доля граничных точек в допуске ≥ minWithinTol, в обе стороны.
// Истории читаем из index.json стенда: webServer Playwright поднимается до загрузки спеков.
import { expect, test } from '@playwright/test';
import { captureStory } from '../harness/capture.ts';
import {
  fetchVisualStories,
  playwrightStorybook,
  type StoryIndexEntry,
} from '../harness/storybook.ts';
import { summarize, verifyCapture } from '../harness/verify.ts';

const storybook = playwrightStorybook();

let stories: StoryIndexEntry[] = [];
let indexError: unknown;
try {
  stories = await fetchVisualStories(storybook.url);
} catch (error) {
  indexError = error;
}

if (indexError !== undefined) {
  // Например, `playwright test --list`: webServer в этом режиме не поднимается.
  test('истории с тегом visual', () => {
    throw new Error(`Storybook ${storybook.url} недоступен: ${String(indexError)}`);
  });
}

for (const story of stories) {
  test(`${story.title} / ${story.name} [${story.id}]`, async ({ page, baseURL }, testInfo) => {
    const capture = await captureStory(page, baseURL ?? storybook.url, story.id);
    test.skip(!capture.visual?.ref, 'у истории нет parameters.visual.ref');

    const verification = await verifyCapture(capture, { outDir: testInfo.outputPath() });
    const { verdict, result } = verification;

    // Сводный лист первым: в HTML-отчёте его видно сразу.
    const { review, ...files } = verification.files;
    for (const [name, path] of Object.entries({ review, ...files })) {
      if (path) await testInfo.attach(name, { path, contentType: 'image/png' });
    }
    await testInfo.attach('metrics', {
      body: JSON.stringify(
        { ref: verification.ref, scrollTop: verification.scrollTop, verdict, ...result },
        null,
        2,
      ),
      contentType: 'application/json',
    });
    testInfo.annotations.push({ type: 'metrics', description: summarize(verification) });

    // Область целиком под масками — ошибка параметров истории, а не совпадение (см. judge).
    expect(result.comparedPixels, 'пикселей вне масок в области сравнения').toBeGreaterThan(0);
    // Ровный фон без границ на обеих картинках — по границам сравнивать нечего (см. judge).
    const { edge } = result;
    if (edge.refEdges === 0 && edge.actualEdges === 0) return;
    expect.soft(edge.p95Css, 'p95 эталон→кадр, CSS px').toBeLessThanOrEqual(verdict.tolCss);
    expect.soft(edge.reverseP95Css, 'p95 кадр→эталон, CSS px').toBeLessThanOrEqual(verdict.tolCss);
    expect
      .soft(edge.withinTolRatio, 'доля в допуске эталон→кадр')
      .toBeGreaterThanOrEqual(verdict.minWithinTol);
    expect
      .soft(edge.reverseWithinTolRatio, 'доля в допуске кадр→эталон')
      .toBeGreaterThanOrEqual(verdict.minWithinTol);
  });
}
