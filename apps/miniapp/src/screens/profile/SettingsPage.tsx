import { ScreenHeader } from '@tema/ui';
import { TabScreen } from '@tema/ui/screens';
import { useScreen } from '../../shell/screen-context.tsx';
import { useShell } from '../../shell/shell-context.ts';
import { BACK_LABEL, SETTINGS_TEXTS } from '../../texts.ts';

// «Настройки» (PLAN §2.2) [9305, 9327]: пока только шапка с «назад» — решение заказчика
// 28.09.2026, чтобы с экрана можно было вернуться. Подписка и автопродление — этап 5.6.

export function SettingsPage() {
  const screen = useScreen('/profile/settings');
  const { back } = useShell();
  return (
    <TabScreen ref={screen.scrollRef}>
      {/* Шапка C: круг 42 в (16; 20), заголовок по центру (§12.5 «Настройки»). */}
      <ScreenHeader
        variant="C"
        title={SETTINGS_TEXTS.title}
        backLabel={BACK_LABEL}
        onBack={back}
        className="mt-20"
      />
    </TabScreen>
  );
}
