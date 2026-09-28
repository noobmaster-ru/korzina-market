import { useNavigate } from '@tanstack/react-router';
import type { Currency } from '@tema/contracts';
import { type SegmentedOption, Skeleton, Toast } from '@tema/ui';
import { ProfileScreen } from '@tema/ui/screens';
import { useBootstrap } from '../../api/bootstrap.ts';
import { formatRate } from '../../format.ts';
import { useCurrencySetting } from '../../profile/currency.ts';
import { useScreen } from '../../shell/screen-context.tsx';
import { PROFILE_TEXTS } from '../../texts.ts';
import { photoSources } from '../../ui/Picture.tsx';

// «Профиль» (PLAN §2.2, этап 3.7) [9296]: пользователь из данных старта (фото, имя, @username,
// чип платформы), валюта цен RUB / KZT и курс (§8.5), строки «Настройки» (`/profile/settings`,
// экран — этап 5.6) и «FAQ» (`/profile/faq`). Фото — из нашего S3: его загружает worker
// (`avatars.fetch`, §5.4); нет фото — пустая заглушка (решение заказчика 28.09.2026).

/** Сегменты валюты (TEXTS.md «Профиль»): подписи и знаки ₽, ₸. */
const CURRENCY_OPTIONS = [
  { value: 'RUB', label: PROFILE_TEXTS.currency.labels.RUB, symbol: '₽' },
  { value: 'KZT', label: PROFILE_TEXTS.currency.labels.KZT, symbol: '₸' },
] as const satisfies readonly [SegmentedOption<Currency>, SegmentedOption<Currency>];

export function ProfilePage() {
  const screen = useScreen('/profile/');
  const navigate = useNavigate();
  const boot = useBootstrap().data;
  const currency = useCurrencySetting();
  const identity = boot?.user.identity;
  const fx = boot?.fx ?? null;

  return (
    <>
      <ProfileScreen<Currency>
        ref={screen.scrollRef}
        overline={PROFILE_TEXTS.overline}
        title={PROFILE_TEXTS.title}
        profile={
          identity === undefined
            ? { loading: true }
            : {
                name: [identity.first_name, identity.last_name].filter(Boolean).join(' '),
                platformLabel: PROFILE_TEXTS.platforms[identity.platform],
                username: identity.username ? `@${identity.username}` : undefined,
                avatarSrc: identity.avatar ? photoSources(identity.avatar) : undefined,
              }
        }
        currency={{
          title: PROFILE_TEXTS.currency.title,
          caption: PROFILE_TEXTS.currency.caption,
          rate:
            boot === undefined ? (
              <Skeleton className="h-8 w-63 rounded-pill" />
            ) : fx === null ? (
              PROFILE_TEXTS.currency.rateUnavailable
            ) : (
              formatRate(fx)
            ),
          options: CURRENCY_OPTIONS,
          // Рубль — валюта по умолчанию (решение заказчика 28.09.2026): без курса цены в рублях
          // (formatPrice), и переключатель показывает рубль, даже если сохранён тенге.
          value: fx === null ? 'RUB' : currency.currency,
          onValueChange: currency.setCurrency,
          // Без курса тенге не посчитать (§8.5): переключатель недоступен.
          disabled: boot === undefined || fx === null,
        }}
        settings={{
          ...PROFILE_TEXTS.settings,
          onClick: () => void navigate({ to: '/profile/settings' }),
        }}
        faq={{ ...PROFILE_TEXTS.faq, onClick: () => void navigate({ to: '/profile/faq' }) }}
      />
      <Toast
        // Только у видимого экрана.
        open={screen.active && currency.failed}
        onDismiss={currency.dismissFailure}
      >
        {PROFILE_TEXTS.currency.saveError}
      </Toast>
    </>
  );
}
