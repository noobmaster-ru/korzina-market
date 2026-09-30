// Градиенты и составные рецепты PLAN §12.1: фон со всеми слоями (блики), ободки, кольца,
// свечения. В CSS градиент — `--gradient-<имя>` и утилита `bg-<имя>` (только фон, все слои),
// рецепт — утилита `recipe-<имя>` (фон + рамка + inset-ободки + кольцо + тень + цвет текста).
//
// Имя = токен PLAN без префикса `gradient-` и суффикса `-bg`: `gradient-primary` → `primary`,
// `nav-bg` → `nav`, `note-bg` → `note`. Точное имя в PLAN — поле `plan`.
//
// Где замер разошёлся с PLAN, значение — по замеру (sRGB-эталоны, подбор угла и стопов
// наименьшими квадратами по точкам вне текста и ободков), в JSDoc — скрины, rmse и значение
// PLAN, пометка [уточнить]: PLAN §12.1 требует правки. Стопы подобраны на углах бокса, поэтому
// у круглых и пилюльных элементов они чуть выходят за видимые цвета. Стеклянные элементы
// конкурента (таб, круг нав-бара, бейдж, кнопки, InfoCard) идут под ≈145deg, а не 90/180deg.

import type { Color, ColorToken } from './colors.ts';
import type { ShadowToken } from './shadows.ts';

export interface GradientToken {
  /** Имя токена в PLAN §12.1. */
  readonly plan: string;
  /** Основной градиент — нижний слой. */
  readonly base: string;
  /** Блик — слой (или слои через запятую) поверх основного градиента. */
  readonly highlight?: string;
  readonly where: string;
}

// Строки записаны целиком, без вызовов на верхнем уровне модуля: так бандлер выбрасывает
// неиспользуемые токены (`sideEffects` пакета — только *.css).

export const gradients = {
  primary: {
    plan: 'gradient-primary',
    /**
     * Замер 9295 (на 9321 и 9322 таб тот же): подбор по 52 тыс. device-пикселей таба вне текста,
     * счётчика и 2,5 px у края (МНК по стопам + симплекс по бликам, затем поправка стопов по
     * остатку кадра) — база в пять стопов и два белых пятна; в кадре rmse 2,7 уровня, p95 6.
     * Три стопа PLAN `linear-gradient(90deg, #3AA2FD, #2A8FF9 50%, #157DF8)` справа от середины
     * темнее эталона на 7–13 уровней (140; 84: #2A91FB против #2185F6). Остаток: у эталона верхние
     * 10 px синее на 3–6 по G/B, нижние темнее на 2–4, «стеклянная» полоса блика наклонена —
     * слоями пятен это не передать. [уточнить] PLAN §12.1.
     */
    base: 'linear-gradient(90deg, #2A9AFD, #3A9DFE 25%, #248FFD 50%, #2E92FA 75%, #147DFA)',
    /**
     * Блик — пятно сверху и под ним вертикальная полоса, чуть смещённая вправо (на эталоне —
     * косая полоса: пик белого α≈0,59 у x≈54 вверху и α≈0,29 у x≈64 внизу). Блик PLAN
     * `radial-gradient(40% 80% at 22% 15%, rgba(255,255,255,.55), transparent 70%)` давал rmse
     * 15,2, max 75. [уточнить] PLAN §12.1.
     */
    highlight:
      'radial-gradient(33.5% 79.6% at 26.1% 11%, rgba(255, 255, 255, 0.557), transparent), radial-gradient(18.1% 181.5% at 31.1% 78.1%, rgba(255, 255, 255, 0.24), transparent)',
    where: 'активный таб SegmentedTabs (ободки, свечение, тень текста — recipe-primary)',
  },
  'nav-active': {
    plan: 'gradient-nav-active',
    /**
     * Замер 9294 и 9296 (круг «Каталог» и «Профиль»): rmse 0,5, max 2. PLAN
     * `linear-gradient(180deg, #3795FD, #1D7FF6)` — rmse 3,5, max 9: слева и справа на одной
     * высоте цвет разный. [уточнить] PLAN §12.1.
     */
    base: 'linear-gradient(145deg, #3E9CFE, #1476F3)',
    where: 'активный круг нав-бара (ободки — recipe-nav-active)',
  },
  badge: {
    plan: 'gradient-badge',
    /**
     * Замер 9294 и 9305 (бейдж пиксель в пиксель одинаковый): rmse 0,75, max 3. PLAN
     * `linear-gradient(180deg, #2C90FD, #197BF6)` — rmse 3,9, max 9. [уточнить] PLAN §12.1.
     */
    base: 'linear-gradient(145deg, #389EFF, #0E6EF3)',
    where: 'бейдж-счётчик (кольцо — recipe-badge), цифра белая',
  },
  hot: {
    plan: 'gradient-hot',
    /**
     * Замер 9300 и 9318: rmse 1,0 и 1,4; тот же токен на малом бейдже карусели 9326 — 3,5.
     * PLAN `linear-gradient(135deg, #FDB041, #FC7D38 50%, #F35B47)` + пятно `#FDE198` —
     * rmse 7,3, max 36; вариант PLAN для карусели `linear-gradient(90deg, #F9B242, #F25E3F)`
     * на 9326 — 11,0: один токен на оба размера. `#FDE198` из PLAN — это ободок (recipe-hot).
     * [уточнить] PLAN §12.1.
     */
    base: 'linear-gradient(135deg, #FDD649, #FD7636 50%, #ED4A51)',
    /** Пятно слева сверху — та же геометрия, что у бейджей скидки (замер 9300, 9318). */
    highlight: 'radial-gradient(22% 50% at 28% 17%, rgba(255, 255, 255, 0.62), transparent)',
    where: 'бейдж Hot ≈61×25 и малый ≈50×20 в карусели [9326]',
  },
  notice: {
    plan: 'gradient-notice',
    /**
     * Замер 9294 (InfoCard) и 9326 (SubscribeCard), точки вне текста и кнопки: rmse 0,7 и 0,8,
     * max 2. PLAN `linear-gradient(135deg, #FEF9CF, #FEF5BB 35%, #FEEB87)` — 2,5 и 2,0, max 11.
     * [уточнить] PLAN §12.1.
     */
    base: 'linear-gradient(145deg, #FFFAD2, #FEF4B6 35%, #FFEA84)',
    where: 'InfoCard «ВАЖНО!», SubscribeCard [9326]',
  },
  page: {
    plan: 'gradient-page',
    base: 'linear-gradient(180deg, #F8FAFE, #F3F6FB 30%, #F1F4FA 45%, #EEF2F8 70%, #EDF1F7)',
    where: 'фон экрана, прокручивается вместе с контентом',
  },
  'surface-tint': {
    plan: 'gradient-surface-tint',
    base: 'linear-gradient(135deg, #FEFFFF, #F0F8FE)',
    where: 'профиль, валюта',
  },
  'surface-button': {
    plan: 'gradient-surface-button',
    base: 'linear-gradient(135deg, #F9FBFD, #EDF2F9)',
    where: 'кнопки поставщика',
  },
  'contact-row': {
    plan: 'gradient-contact-row',
    base: 'linear-gradient(135deg, #F6F8FD, #EDF2F9)',
    where: 'строка контакта в шторке',
  },
  'tab-inactive': {
    plan: 'gradient-tab-inactive',
    /**
     * Замер 9295 и 9321 (таб «Поставщики»), точки вне текста и свечения счётчика: rmse 1,2,
     * max 4. PLAN `linear-gradient(180deg, #FFFFFF, #F3F8FE)` — 4,4, max 17: от белого слева
     * сверху к голубому справа снизу. Голубое свечение вокруг счётчика — отдельный слой
     * компонента. [уточнить] PLAN §12.1.
     */
    base: 'linear-gradient(145deg, #FFFFFE, #E2F0FD)',
    where: 'неактивный таб',
  },
  'counter-tab-active': {
    plan: '— (замер вне PLAN)',
    /**
     * Счётчик на активном табе SegmentedTabs [9295 «Товары», 9321, 9322]: от #F8FBFE слева сверху
     * к #ECF5FE справа снизу, под рамкой — строка белого (inset в recipe-counter-tab-active).
     * В §12.1 заливки счётчика нет — [уточнить].
     */
    base: 'linear-gradient(145deg, #F9FCFE, #ECF5FE)',
    where: 'Badge tab на активном табе (recipe-counter-tab-active)',
  },
  'counter-tab-inactive': {
    plan: '— (замер вне PLAN)',
    /** Счётчик на неактивном табе [9295/9321 «Поставщики», 9322 «Товары»]: #FAFCFE → #F4F9FE. [уточнить] */
    base: 'linear-gradient(145deg, #FBFDFE, #F3F8FE)',
    where: 'Badge tab на неактивном табе (recipe-counter-tab-inactive)',
  },
  'label-chip': {
    plan: 'gradient-label-chip',
    /**
     * Замер 9302 («ОПИСАНИЕ» 31–139,67, строки 270 и 292 над и под текстом): x 56 — #F9FAFD /
     * #F7F9FC, x 116 — #F3F6FA / #F2F5FA; линейно до краёв чипа — #FAFBFD → #F0F3FA. PLAN
     * `linear-gradient(90deg, #FDFEFD, #F1F4FA)` светлее в левой трети на 3–4 уровня по R (ревью
     * этапа 2.2). [уточнить] PLAN §12.1.
     */
    base: 'linear-gradient(90deg, #FAFBFD, #F0F3FA)',
    where: 'LabelChip («ОПИСАНИЕ»)',
  },
  sheet: {
    plan: 'gradient-sheet',
    /**
     * Шторка полупрозрачная: сквозь неё просвечивает экран. На 9315 под шторкой незатемнённый
     * список поставщиков читается (текст #202A36 на белом даёт на шторке перепад 6–8 уровней —
     * пропускание ≈3 %), на 9320 видны розовые пятна размытого экрана (±2 уровня). Одна заливка
     * сходится на всех трёх: над затемнённой подложкой (#70767F–#727A85 на эталонах) она даёт
     * непрозрачный градиент PLAN `linear-gradient(180deg, #F5F5F6, #ECEEEF 45%, #E5E8EC)`
     * (9303 — #F4F4F5 → #E6E9ED, 9320 — #F5F5F6 … #E4E7EB), над белым списком 9315 — #F8F8F9 под
     * верхом, #F1F3F5 к 420, #ECEEF3 к 610 (±2). Стопы — PLAN, пересчитанный на α 0,97…0,95:
     * (замер − (1 − α) · подложка) / α. [уточнить] PLAN §12.1 (там непрозрачный).
     */
    base: 'linear-gradient(180deg, rgba(248, 248, 249, 0.97), rgba(245, 246, 246, 0.955) 26%, rgba(241, 243, 243, 0.95) 45%, rgba(234, 237, 240, 0.95))',
    where: 'шторка BottomSheet (рамка — sheet-border, блик — inset-shadow-sheet)',
  },
  'sheet-confirm': {
    plan: '— (замер вне PLAN)',
    /**
     * Шторки отмены подписки [9441, 9443] — светлее и голубее `sheet`, непрозрачные (под верхом
     * #FFFFFE над подложкой #747B87): по вертикали от верха шторки до края вьюпорта R 255 → 241,
     * G 255 → 246, B 254 → 252 линейно (9441: #FBFDFE на 400, #F8FAFE на 500, #F3F7FD на 660;
     * 9443: #FCFDFE на 420, #F8FAFD на 540 — тот же градиент по своей высоте). Рамка и блик — как
     * у `sheet`. В PLAN нет — [уточнить].
     */
    base: 'linear-gradient(180deg, #FFFFFE, #F1F6FC)',
    where: 'шторки отмены подписки: BottomSheet `confirm` (ConfirmSheet, SuccessSheet)',
  },
  nav: {
    plan: 'nav-bg',
    /**
     * Замер 9295, 9296, 9321, 9322 (под баром пустая страница): заливка идёт по диагонали —
     * вверху слева #FEFEFE, внизу справа #F7FAFE, углы вверху справа и внизу слева одинаковые
     * (#FBFDFE), то есть `to bottom right`; за вычетом просвечивающей страницы — белый →
     * rgb(248, 251, 255). PLAN `linear-gradient(180deg, rgba(253,253,254,.95),
     * rgba(246,248,253,.95))` — вертикальный. [уточнить] PLAN §12.1.
     *
     * α 0,975, а не 0,95 PLAN (замер этапа 3): над пустой страницей α почти не видна (перепад
     * страницы к белому — 10–15 уровней), её видно по тексту под баром. Строки подкатегорий
     * `text-primary` на белой карточке [9299 «Футболки и топы», 9298 «Толстовки, свитшоты, худи»,
     * две строки]: глиф под баром темнее фона бара на 4–6 уровней (при α 0,95 — на 11), то есть
     * бар пропускает 2,1–2,8 %. Штрих под баром той же ширины, что над ним: blur нет. Цвета
     * стопов при α 0,975 над страницей #EDF1F7 те же (пересчёт — ±0,3 уровня).
     * По высоте пропускание у эталона не ровное: у верхнего края бар почти непрозрачный (цена
     * «250 ₽» под баром на 629–634 [9300] не видна, < 1 %), к низу прозрачнее — подпись плитки
     * «Головные уборы» на 676–693 [9294] ≈3,5 %, фото третьего ряда на 696–700 [9300] — 5–7 %
     * (оценка: фото под баром не видно). Ровная α 0,975 — середина бара; с ней сверка 9294
     * (подпись под низом бара) — 96,7 % против 97,9 % при 0,95, остальные экраны не хуже.
     * [уточнить] Профиль α по высоте (≈1 → ≈0,95) — по видео или исходникам.
     */
    base: 'linear-gradient(to bottom right, rgba(255, 255, 255, 0.975), rgba(248, 251, 255, 0.975))',
    where: 'BottomNav, без blur: текст под баром резкий, пропускает ≈2,5%',
  },
  'favorite-btn-active': {
    plan: 'favorite-btn-active',
    /**
     * Замер 9322 (оба сердца списка, точки круга вне глифа и обода, ≈9,9 тыс. device px): заливка
     * светлеет к левому верхнему краю и розовеет к правому нижнему — на одной высоте слева и справа
     * разница до 25 уровней по G (строка 205: #FEF4F6 у x 326 → #FEDDE3 у x 356). Подбор «белый
     * до 20 %, дальше линейно» с перебором угла: 155deg, rmse 3,4 уровня; вертикальный градиент
     * PLAN `linear-gradient(180deg, #FEFCFC, #FED6DF)` — 5,7 (ревью этапа 2.2). [уточнить] PLAN §12.1.
     */
    base: 'linear-gradient(155deg, #FFFFFF 20%, #FDCAD5)',
    where:
      'активная кнопка-сердце в списке поставщиков [9322] (кайма, кольцо, свечение — recipe-favorite-btn-active)',
  },
  'favorite-btn-active-photo': {
    plan: '— (замер вне PLAN)',
    /**
     * Активное сердце на фото [9321]: подложка полупрозрачная — сквозь низ круга видно фото
     * (тёмное — #E0B0B4, светлое — #F9CCCE), верх белый и непрозрачный. Подбор по обоим сердцам
     * 9321 (≈4,5 тыс. device px круга вне глифа и обода; фон — фикстура со стёртым кругом):
     * out = стекло + фото · (1 − α), угол — перебором: 170deg, rmse 9 уровней (остаток — фактура
     * фото). В §12.1 «на фото меняется только заливка» без значения — [уточнить].
     */
    base: 'linear-gradient(170deg, #FFFFFF, rgba(253, 196, 198, 0.8))',
    where: 'FavoriteButton photo/glass в избранном: подменяет `--gradient-favorite-btn-active`',
  },
  'heart-btn-glass': {
    plan: 'heart-btn-bg / fav-glass-bg',
    /**
     * Подложка ♡ на фото и в карусели — не ровная, как в §12.1 (`heart-btn-bg` белый α 0,9,
     * `fav-glass-bg` белый α 0,72 + blur), а «стекло»: вверху белое и непрозрачное (9300, 9326:
     * #FBFBFA…#FEFEFE над любым фото), книзу — голубое и полупрозрачное: сквозь него видно фото.
     * Подбор по 14 кругам 9300, 9317, 9318, 9319, 9326 (≈30 тыс. device px круга вне глифа
     * и обода; фон — фикстуры со стёртым кругом): out = стекло + фото · (1 − α), P и α линейны по
     * градиенту (premultiplied, как в CSS), угол и стоп белого — перебором: rmse 7,7 уровня
     * (остаток — фактура фото сквозь стекло). Размытия не видно: фото сквозь круг резкое.
     * [уточнить] PLAN §12.1.
     */
    base: 'linear-gradient(160deg, #FFFFFF 10%, rgba(228, 243, 255, 0.56))',
    where: 'FavoriteButton photo (Ø35,67 на фото товара) и glass (Ø30 в карусели «Горячих»)',
  },
  note: {
    plan: 'note-bg',
    base: 'linear-gradient(180deg, #F2F4F7, #F7F9FB)',
    where: 'NoteCard (рамка — note-border)',
  },
  'subscription-card': {
    plan: 'gradient-subscription-card',
    /** ≈ по PLAN. */
    base: 'linear-gradient(160deg, #FEFEFE, #ECF5FE)',
    where: 'SubscriptionCard [9305]',
  },
  'filter-card': {
    plan: 'gradient-filter-card',
    /**
     * Замер 9314, точки вне текста, чипа и свечения кнопки (то есть поля карточки): rmse 1,4,
     * max 7; PLAN `linear-gradient(180deg, #FAFBFE, #F1F5FA)` — 2,8, max 9: левый край светлее.
     * Карточка одна, правая половина под свечением «Фильтров», угол 150–170deg определён
     * слабо. [уточнить] PLAN §12.1.
     */
    base: 'linear-gradient(165deg, #FDFEFF, #F0F4F9)',
    where: 'FilterCard [9314]',
  },
  'button-primary': {
    plan: 'gradient-button-primary',
    /**
     * Замер 9314, точки вне текста и иконки: rmse 0,8, max 3. PLAN `linear-gradient(90deg,
     * #2391FE, #127CF9)` + «блик сверху до #3A99FC» (слой на всю высоту) — rmse 11,7, max 31:
     * блик — одна строка 1px под рамкой (inset в recipe-button-primary), заливка почти ровная.
     * Тот же градиент у cta. [уточнить] PLAN §12.1.
     */
    base: 'linear-gradient(145deg, #2593FE, #1179F8)',
    where: '«Фильтры» [9314] (ободок, блик и свечение — recipe-button-primary)',
  },
  'choice-chip': {
    plan: 'gradient-choice-chip',
    /**
     * Замер 9315: заливка темнеет и слева направо, и сверху вниз (R: 251 → 243 по верху чипа,
     * 247 → 240 по низу). Подбор плоскостью по 10 точкам чипа «Новый Год» — 147deg; PLAN
     * `linear-gradient(90deg, #FAFCFE, #EFF4FB)` — горизонтальный. [уточнить] PLAN §12.1.
     */
    base: 'linear-gradient(147deg, #FCFDFE, #EEF4FB)',
    where: 'чипы шторки категорий [9315] (кайма — recipe-choice-chip)',
  },
  'choice-chip-selected': {
    plan: '— (замер вне PLAN)',
    /**
     * Выбранный чип шторки «Категории» [9445]: темнеет от верха-лева к низу-праву — #339BFE
     * (30; 300), #3197FB (60; 305), #2D94FC (100; 284), #228AFB (100; 333), #1A82F8 (185; 310),
     * #1981FA (170; 325). Строка под каймой светлее — inset в recipe-choice-chip-selected.
     * В PLAN нет — [уточнить].
     */
    base: 'linear-gradient(145deg, #38A0FE, #1880F8)',
    where: 'ChipButton выбранный (recipe-choice-chip-selected)',
  },
  'scroll-track': {
    plan: '— (замер вне PLAN)',
    /**
     * Дорожка полосы прокрутки карусели «ТОП товары недели» [9451]: 29,33–360 × 409–414, слева
     * светлее — #F8FAFD у 40, #F0F5FA у 155, #EBF0F8 у 350. В PLAN нет — [уточнить].
     */
    base: 'linear-gradient(90deg, #F8FAFD, #EAF0F8)',
    where: 'HotCarousel: дорожка полосы прокрутки [9451]',
  },
  'scroll-thumb': {
    plan: '— (замер вне PLAN)',
    /**
     * Бегунок полосы прокрутки [9451]: 66,33–151 × 409,33–413, от лайма к синему по своей
     * ширине — #AFF670 у левого края, #73C9A8 в середине, #1885FD у правого. [уточнить]
     */
    base: 'linear-gradient(90deg, #B0F76F, #1784FD)',
    where: 'HotCarousel: бегунок полосы прокрутки [9451]',
  },
  'avatar-placeholder': {
    plan: 'avatar-placeholder',
    /**
     * Замер 9316 (7-я строка, x 36): #F1F1F4 держится до 600 (фото с 587,67), дальше #F0F0F3 на
     * 605–610, #EFEFF2 на 615, #EEEFF2 на 625 — первый стоп на 20 %. PLAN
     * `linear-gradient(180deg, #F1F1F4, #EDEEF1)` темнеет от верха, и край рамки по бокам
     * становится границей, которой у эталона нет. [уточнить] PLAN §12.1.
     */
    base: 'linear-gradient(180deg, #F1F1F4 20%, #EDEEF1)',
    where: 'поставщик без аватара (иконка store — text-primary)',
  },
  'discount-lime': {
    plan: 'gradient-discount-lime',
    /**
     * Замер 9318 (−33%): rmse 1,0, max 8. PLAN `linear-gradient(90deg, #F0F57D, #D0F471 50%,
     * #B2F36D)` + пятно `#FBFDEA` — 6,4, max 41. `#FBFDEA` — пик пятна; строки 1px под
     * ободком — inset в recipe-discount-lime. [уточнить] PLAN §12.1.
     */
    base: 'linear-gradient(135deg, #FCF57A, #CFF471 50%, #A1F369)',
    highlight: 'radial-gradient(22% 50% at 28% 17%, rgba(255, 255, 255, 0.85), transparent)',
    where: 'бейдж −33% [9318]',
  },
  'discount-red': {
    plan: 'gradient-discount-red',
    /**
     * Замер 9318 (−60%, −87%, −80%): rmse 1,2–1,6. PLAN `linear-gradient(90deg, #FA6A55,
     * #F2544D 50%, #EA3B45)` + пятно `#FDDEDA` — 12,3, max 59. `#FDDEDA` — верхняя строка
     * 1px под ободком (inset в recipe-discount-red). [уточнить] PLAN §12.1.
     */
    base: 'linear-gradient(135deg, #FE7558, #F2524C 50%, #E63041)',
    highlight: 'radial-gradient(22% 50% at 28% 17%, rgba(255, 255, 255, 0.62), transparent)',
    where:
      'бейдж −60…−87% [9318]; порог цвета [уточнить], по умолчанию 50% (`discountRedThreshold`)',
  },
  cta: {
    plan: 'gradient-cta',
    /**
     * Замер 9326, точки вне текста: rmse 0,7, max 3 — тот же градиент, что у «Фильтров».
     * PLAN `linear-gradient(90deg, #2492FE, #137CF9)` — 1,7, max 6. [уточнить] PLAN §12.1.
     */
    base: 'linear-gradient(145deg, #2693FE, #1179F8)',
    where: 'кнопка «Оформить подписку» [9326]; ≈ gradient-button-primary',
  },
  'hot-card': {
    plan: 'hot-card-bg',
    /**
     * PLAN: «`#FDFDFE`, сверху лёгкое затемнение `#F7F6F3`». Длина затемнения — замер 9326
     * (столбец x = 330): к `#FDFDFE` выходит через ≈27px от верха карточки.
     */
    base: 'linear-gradient(180deg, #F7F6F3, #FDFDFE 27px)',
    where: 'карточка «Горячие предложения» [9326]',
  },
  'hot-badge-lg': {
    plan: 'gradient-hot-badge-lg',
    /**
     * Замер 9326 (пилюля 21–58 × 403,33–433,33): rmse 0,5, max 2; PLAN `linear-gradient(90deg,
     * #FECD3A, #FE4321)` — 1,5, max 5. [уточнить] PLAN §12.1.
     */
    base: 'linear-gradient(90deg, #FED13B, #FE3F21)',
    where: 'пилюля с пламенем в заголовке «Горячих» [9326], иконка flame белая',
  },
  'price-card': {
    plan: 'price-card-bg',
    /**
     * Карточка цены [9302] — не ровная `price-card-bg` (≈#F7F8F9, §12.1), а сверху вниз: с тенью
     * галереи сверху так выходит #E3E5E8 (эталон #E3E5E8, с ровным токеном — #E1E4E8, и верхний
     * край теряется), ниже хвоста тени (y 232) — #F2F3F5 (эталон #F2F3F5, с токеном — #F6F7F8).
     * `price-card-bg` — середина градиента. Утилита `bg-price-card` (цвет — `bg-price-card-bg`).
     * [уточнить] PLAN §12.1.
     */
    base: 'linear-gradient(180deg, #F9FAFB, #F2F4F5)',
    where: 'PriceCard [9302]',
  },
  'section-card': {
    plan: '— (замер вне PLAN)',
    /**
     * Карточки страницы товара [9302, 9317]: почти белая заливка с лёгким затемнением сверху
     * и заметнее снизу — замер 9302 по x 300 в «Описании»: 254 #FAFBFC, 272–295 #FDFDFE,
     * 325 #FCFDFD, 350 #F8FAFA, 362 #F6F8F9 (в «Поставщике» так же). [уточнить] PLAN §12.1.
     */
    base: 'linear-gradient(180deg, #FBFCFC, #FDFDFE 20%, #FCFDFD 70%, #F6F8F9)',
    where: 'SectionCard, SupplierBlock, SupplierActionsCard (SECTION_SURFACE)',
  },
  'supplier-header': {
    plan: '— (замер вне PLAN)',
    /**
     * Шапка страницы поставщика [9317] (x 300/365): #FEFEFE сверху, #FDFEFE–#FDFDFE до 200,
     * #FCFDFD на 210–215, дальше темнеет — #FBFCFC на 220, #F8F9FB на 230, ровный #F7F8FA на
     * 231,67–237. У `surface` → `surface-soft` низ светлее на 4–5 уровней. Стопы — от верха рамки
     * (высота 217,33): #FCFDFD на 89 % (215), #F7F8FA на 96,5 % (231,4). [уточнить] PLAN §12.1.
     */
    base: 'linear-gradient(180deg, #FEFEFE, #FCFDFD 89%, #F7F8FA 96.5%)',
    where: 'SupplierHeaderCard [9317]',
  },
  'info-plaque': {
    plan: 'gradient-info-plaque',
    base: 'linear-gradient(90deg, #E8EEF6, #E3EBF5)',
    where: 'неактивная плашка «Автопродление выключено…» [9327]',
  },
  shimmer: {
    plan: 'skeleton',
    base: 'linear-gradient(90deg, #DCE1E8, #E6EAF0 50%, #DCE1E8)',
    where: 'шиммер скелетона `#DCE1E8→#E6EAF0` (утилита skeleton)',
  },
} as const satisfies Record<string, GradientToken>;

export type GradientName = keyof typeof gradients;

/** Слои `background-image` градиента: блик сверху, основной градиент снизу. */
export function gradientLayers(token: GradientToken): string[] {
  return token.highlight ? [token.highlight, token.base] : [token.base];
}

/** Порог скидки, с которого бейдж красный (`discount-red`), %; ниже — лаймовый [уточнить]. */
export const discountRedThreshold = 50;

export interface Recipe {
  /** Строка PLAN §12.1, из которой собран рецепт. */
  readonly plan: string;
  readonly gradient: GradientName;
  /**
   * Рамка 1px по периметру («ободок», «кайма», «рамка»). Фон заходит под неё
   * (`background-origin: border-box`), поэтому габарит элемента равен замеру.
   */
  readonly border?: Color;
  /**
   * Рамка 1px с разным цветом по сторонам (верх, право, низ, лево) — кайма «от света»:
   * чипы шторки и строка контакта [9315, 9303]. Вместо `border`.
   */
  readonly borderSides?: {
    readonly top: Color;
    readonly right: Color;
    readonly bottom: Color;
    readonly left: Color;
  };
  /** Внутренние ободки и кольца — `box-shadow: inset …` (слот `inset-shadow-*` Tailwind). */
  readonly inset?: readonly string[];
  /** Кольцо снаружи элемента (слот `ring-*` Tailwind). */
  readonly ring?: { readonly width: number; readonly color: Color };
  /** Свечение (слот `shadow-*` Tailwind): имя из shadows.ts. */
  readonly shadow?: ShadowToken;
  /** Цвет текста и иконки (`currentColor`). */
  readonly color?: ColorToken;
  /** Тень текста (`text-shadow`): у белого текста бейджей — тёмная строка 1px под глифом. */
  readonly textShadow?: string;
  readonly where: string;
}

/**
 * Строки 1px под ободком бейджей Hot и скидки — одинаковые у всех трёх (замер 9300, 9318):
 * сверху белый α 0,62 (над #FD8D3B → #FDD4B5, над #C8F470 → #EBFAC9, над #F4564E → #F9BEBB),
 * снизу тёмный α 0,1 (над #FA6B3C → #E4653E, над #CDF371 → #BBE06E, над #F1544D → #DD524D).
 * В PLAN их нет [уточнить].
 */
const BADGE_INSET = ['0 1px 0 rgba(255, 255, 255, 0.62)', '0 -1px 0 rgba(40, 50, 70, 0.1)'];

/**
 * Тень белого текста Hot и красного бейджа: строка 1px сразу под глифом, без размытия
 * (замер 9300: под «H» #E4662D над #FC7136; 9318: под «−» #DF5D53 над #F66A5E). [уточнить]
 */
const BADGE_TEXT_SHADOW = '0 1px 0 rgba(120, 45, 25, 0.2)';

/**
 * Рецепты — всё, что строка PLAN §12.1 говорит об элементе, кроме формы и размеров.
 * Тени идут через слоты Tailwind, поэтому `shadow-none` или `ring-0` снимают свою часть,
 * а `bevel` / `inset-shadow-*` рядом с рецептом перетирают его inset-ободки.
 */
export const recipes = {
  primary: {
    plan: 'gradient-primary + glow-tab',
    gradient: 'primary',
    /**
     * Верхний ободок — белый α 0,5, а не сплошной `#BDE0FE` из PLAN: на 9295 под ним то фон
     * блика, то база (x 30 → #B9DEFF, x 100 → #A8D3FE, x 150 → #95C8FD). Нижний — полупрозрачный,
     * а не ровный `#3C93EC`: на эталоне он на (+16…+18; −1…+2; −15) уровней от заливки над ним
     * в синей части (x 100: #3288EB на #2189FB, x 150: #3B8EEA на #298CF9); rgba(100,140,195,.25)
     * точен там в ±2, слева на блике R на ≈8 ниже. [уточнить] PLAN §12.1.
     */
    inset: ['0 1px 0 rgba(255, 255, 255, 0.5)', '0 -1px 0 rgba(100, 140, 195, 0.25)'],
    shadow: 'glow-tab',
    color: 'on-accent',
    /**
     * У подписи тень 1 px вниз без размытия: под глифами строка #65A8EE на заливке #7ABBFD
     * [9295] — как у цифры активного счётчика. В PLAN её нет — [уточнить].
     */
    textShadow: '0 1px 0 rgba(15, 85, 180, 0.2)',
    where: 'активный таб SegmentedTabs',
  },
  'nav-active': {
    plan: 'gradient-nav-active + glow-nav',
    gradient: 'nav-active',
    /**
     * Сверху — светлый ободок 1px, белый α 0,42 (9294, 9296: #89C1FD над #3493FC); в PLAN
     * только нижний `#166FE4`. [уточнить] PLAN §12.1.
     */
    inset: ['0 1px 0 rgba(255, 255, 255, 0.42)', '0 -1px 0 #166FE4'],
    shadow: 'glow-nav',
    where: 'активный круг нав-бара Ø44; «подъём» даёт только свечение, круг центрирован',
  },
  badge: {
    plan: 'gradient-badge + glow-badge',
    gradient: 'badge',
    /**
     * Кольцо светлее `#B6D6FD` из PLAN: верх #BFDAFD, низ #C4E1FE, лево #C0DBFC, право
     * #C4E0FD (9294, 9305). Под кольцом сверху — строка 1px белого α 0,43 (#85C0FD над
     * #2C90FC): полоса 2px, первая строка которой под кольцом. [уточнить] PLAN §12.1.
     */
    inset: ['0 0 0 1px #C2DDFD', '0 2px 0 rgba(255, 255, 255, 0.43)'],
    shadow: 'glow-badge',
    color: 'white',
    where: 'бейдж-счётчик нав-бара Ø19',
  },
  hot: {
    plan: 'gradient-hot',
    gradient: 'hot',
    /**
     * Ободок 1px — «#FDE198» из PLAN: по замеру 9300 он неровный (сверху #FDCA94…#FED294,
     * слева #FBC598, справа #FEDC95, снизу #FED495…#FEE4A5), здесь — среднее. [уточнить]
     */
    border: '#FDD096',
    inset: BADGE_INSET,
    color: 'white',
    textShadow: BADGE_TEXT_SHADOW,
    where: 'бейдж Hot ≈61×25 (в карусели ≈50×20)',
  },
  'button-primary': {
    plan: 'gradient-button-primary',
    gradient: 'button-primary',
    border: '#BBDAFE',
    /**
     * «Блик сверху» PLAN — одна строка 1px под рамкой: белый α 0,38 (9314: #74B7FD над
     * #1E8AFC). [уточнить] PLAN §12.1.
     */
    inset: ['0 1px 0 rgba(255, 255, 255, 0.38)'],
    /** PLAN: «свечение ≈ glow-tab»; по замеру 9314 слабее — своё `glow-button-primary`. */
    shadow: 'glow-button-primary',
    color: 'white',
    where: '«Фильтры» 125×48 [9314]',
  },
  cta: {
    plan: 'gradient-cta',
    gradient: 'cta',
    border: 'rgba(255, 255, 255, 0.7)',
    inset: ['0 1px 0 rgba(255, 255, 255, 0.35)'],
    shadow: 'glow-cta',
    color: 'white',
    where: '«Оформить подписку» 203×44 [9326]',
  },
  'discount-lime': {
    plan: 'gradient-discount-lime',
    gradient: 'discount-lime',
    border: '#DFFC92',
    inset: BADGE_INSET,
    color: 'discount-lime-fg',
    where: 'бейдж −33% [9318]',
  },
  'discount-red': {
    plan: 'gradient-discount-red',
    gradient: 'discount-red',
    /**
     * Ободок темнее `#FDBFBA` из PLAN: 9318 сверху #FAB3B3…#FBB6B4, слева #F9AFB1, справа
     * #FDBCB6, снизу #FBB6B4…#FDCFCC — здесь среднее. [уточнить] PLAN §12.1.
     */
    border: '#FAB5B4',
    inset: BADGE_INSET,
    color: 'discount-red-fg',
    textShadow: BADGE_TEXT_SHADOW,
    where: 'бейдж −60…−87% [9318]',
  },
  'favorite-btn-active': {
    plan: 'favorite-btn-active',
    gradient: 'favorite-btn-active',
    border: '#FFFFFF',
    /**
     * Снизу внутри круга — розовая линия 1px, «фаска» (9322: 221–222 #FEC7D2 над белой рамкой;
     * 9321: #FFC6D0). В PLAN её нет — [уточнить].
     */
    inset: ['0 -1px 0 #FEC7D2'],
    ring: { width: 4, color: 'rgba(254, 79, 120, 0.14)' },
    shadow: 'glow-favorite',
    color: 'favorite',
    where: 'FavoriteButton Ø42 в списке поставщиков [9322]',
  },
  'choice-chip': {
    plan: 'gradient-choice-chip',
    gradient: 'choice-chip',
    /**
     * Кайма по замеру 9315 светлее справа и снизу, как от света сверху-слева: сверху #FAFBFD,
     * справа #FEFEFF (369,67–371 — FB → FE), снизу #FCFCFD, слева #FAFCFD (сливается с заливкой).
     * В PLAN одна ≈#FDFEFE — [уточнить].
     */
    borderSides: { top: '#FAFBFD', right: '#FEFEFF', bottom: '#FCFCFD', left: '#FAFCFD' },
    /** Под каймой сверху — блик 1px (320,67 #FDFEFE, дальше заливка #F5F8FC); в PLAN нет — [уточнить]. */
    inset: ['0 1px 0 rgba(255, 255, 255, 0.8)'],
    shadow: 'choice-chip',
    color: 'choice-chip-fg',
    where: 'ChipButton шторки категорий [9315]',
  },
  'choice-chip-selected': {
    plan: '— (замер вне PLAN)',
    gradient: 'choice-chip-selected',
    /** Кайма светло-голубая [9445: #D6E8FD слева, #D8EBFD справа, #D7EBFE сверху]. */
    border: '#D7EAFE',
    /** Под каймой сверху — светлая строка 1px: #89C5FE над #339BFE — белый α ≈0,42. */
    inset: ['0 1px 0 rgba(255, 255, 255, 0.42)'],
    /**
     * Голубое свечение вниз и в стороны: под чипом #C6DDF8 у края, #CEE1F6 через 8 (под
     * невыбранным — #E6EBF0), слева от чипа #E3EDF8 против #EDF2F7 у края шторки — как у
     * «Фильтров» [9314].
     */
    shadow: 'glow-button-primary',
    color: 'white',
    where: 'ChipButton выбранный: шторка «Категории» [9445]',
  },
  'contact-row': {
    plan: 'gradient-contact-row',
    gradient: 'contact-row',
    /**
     * Рамка 1px светлая, по сторонам разная, как от света снизу справа [9303]: сверху #FAFCFE,
     * справа #FDFDFE, снизу #FCFDFE, слева сливается с заливкой (#F8F9FC). В PLAN рамки нет —
     * [уточнить].
     */
    borderSides: { top: '#FAFCFE', right: '#FDFDFE', bottom: '#FCFDFE', left: '#F8F9FC' },
    /** Под рамкой сверху — светлая строка (#FCFDFE над #F4F6FA). [уточнить] */
    inset: ['0 1px 0 rgba(255, 255, 255, 0.6)'],
    /**
     * Под строкой сразу под рамкой темнее шторки на ≈12 уровней (#DDE0E5 на #E9ECEF), сбоку —
     * на 3–4: ближе всего `shadow-card`. В §12.2 тени у строки нет — [уточнить].
     */
    shadow: 'card',
    where: 'ContactRow в шторке контактов [9303]',
  },
  'counter-tab-active': {
    plan: '— (замер вне PLAN)',
    gradient: 'counter-tab-active',
    /** Под белой рамкой сверху — ещё строка белого (замер #FEFEFF на 91,33–93,33) [9295]. */
    inset: ['0 1px 0 #FFFFFF'],
    color: 'accent',
    /** Цифра с тенью 1px вниз (#C8D8ED под штрихом на фоне #F3F8FE) [9295]. [уточнить] */
    textShadow: '0 1px 0 rgba(30, 80, 150, 0.2)',
    where: 'Badge tab на активном табе SegmentedTabs (рамка 1px белая — у Badge)',
  },
  'counter-tab-inactive': {
    plan: '— (замер вне PLAN)',
    gradient: 'counter-tab-inactive',
    color: 'counter-tab-fg',
    /**
     * Вокруг — голубое свечение: под счётчиком #DBEDFE при фоне таба #E6F2FE, по бокам
     * −3 уровня [9295, 9321]. [уточнить]
     */
    shadow: 'glow-counter-tab',
    where: 'Badge tab на неактивном табе SegmentedTabs',
  },
  'hot-badge-lg': {
    plan: 'gradient-hot-badge-lg',
    gradient: 'hot-badge-lg',
    color: 'white',
    where: 'пилюля-пламя 37×30 [9326]',
  },
} as const satisfies Record<string, Recipe>;

export type RecipeName = keyof typeof recipes;
