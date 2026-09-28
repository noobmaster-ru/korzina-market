// «Профиль» [9296] (PLAN §2.2, §5.1, §12.5 «Профиль»; этап 3.7): надзаголовок «Личный кабинет»
// и заголовок «Профиль» → ProfileCard (фото, имя, чипы платформы и @username) → CurrencyCard
// (валюта цен RUB / KZT и курс, §8.5) → SettingsList («Настройки», «FAQ»). Шаблон
// презентационный: данные, тексты (TEXTS.md «Профиль») и колбэки — пропсами; иконки строк —
// здесь, как у кнопок других шаблонов. BottomNav — в корневом лэйауте.
import { CircleHelp, Settings } from 'lucide-react';
import type { ReactNode } from 'react';
import { CurrencyCard, type CurrencyCardProps } from '../../cards/CurrencyCard.tsx';
import { ProfileCard, type ProfileCardProps, ProfileHeading } from '../../cards/ProfileCard.tsx';
import { SettingsList, SettingsRow, type SettingsRowProps } from '../../cards/SettingsList.tsx';
import { TabScreen, type TabScreenProps } from '../_layout/TabScreen.tsx';

/** Строка списка: заголовок, подзаголовок и нажатие (иконку ставит шаблон). */
export type ProfileRow = Omit<SettingsRowProps, 'icon'>;

export interface ProfileScreenProps<Currency extends string = string>
  extends Omit<TabScreenProps, 'children' | 'title'> {
  /** Надзаголовок (TEXTS.md «Профиль»): «Личный кабинет». */
  overline: ReactNode;
  /** Заголовок экрана (h1): «Профиль». */
  title: ReactNode;
  /** Карточка пользователя; `loading` — пока нет данных старта. */
  profile: ProfileCardProps;
  /** Валюта цен каталога и строка курса (§8.5). */
  currency: Omit<CurrencyCardProps<Currency>, 'className'>;
  /** Строка «Настройки» (иконка `settings`) — экран «Настройки» [9305]. */
  settings: ProfileRow;
  /** Строка «FAQ» (иконка `circle-help`) — FAQ приложения [9306]. */
  faq: ProfileRow;
}

export function ProfileScreen<Currency extends string = string>({
  overline,
  title,
  profile,
  currency,
  settings,
  faq,
  ...props
}: ProfileScreenProps<Currency>) {
  return (
    <TabScreen {...props}>
      {/* Шапка: cap надзаголовка 26, x 18 (§12.5) — отступ до cap (`trim-cap`). */}
      <ProfileHeading overline={overline} title={title} className="mt-26 px-18" />
      {/* Карточки 16–374 (поля 16), §12.5: 96–190 / 204–297 / 317–463 — от базовой линии
          «Профиль» до первой 24,67, между карточками 14 и 20. */}
      <div className="flex flex-col px-16">
        <ProfileCard {...profile} className="mt-[24.67px]" />
        <CurrencyCard<Currency> {...currency} className="mt-14" />
        <SettingsList className="mt-20">
          <SettingsRow icon={Settings} {...settings} />
          <SettingsRow icon={CircleHelp} {...faq} />
        </SettingsList>
      </div>
    </TabScreen>
  );
}
