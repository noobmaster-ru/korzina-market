// Фикстуры группы «profile» (этап 2.2). Формат и правила — visual/fixtures.manifest.ts.
import type { FixtureEntry } from '../fixtures.manifest.ts';

export const fixtures: FixtureEntry[] = [
  {
    name: 'profile-avatar-9296',
    ref: '9296',
    // Замер 9296: фото 33–93 × 113–173 (60×60), углы r 20 (строка 113,33 — фото с x 48,5,
    // строка 118 — с 39,67: это r 20). Углы вне скругления — фон карточки со свечением,
    // компонент их срезает своим border-radius.
    rect: { x: 33, y: 113, width: 60, height: 60 },
    format: 'webp',
    notes: 'Фото пользователя из Telegram в ProfileCard',
  },
];
