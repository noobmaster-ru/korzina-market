import type { ContactWarning } from '@tema/contracts';
import { Alert } from 'antd';
import { contactWarningText } from '../lib/labels.ts';

// Предупреждение CatalogWriter (§6.2, правило paywall 4; §9): в названии или описании товара
// или в имени поставщика нашёлся контакт — @username, t.me, tg:// или телефон. Без доступа
// покупатель увидел бы контакт поставщика в обход подписки: товар виден всем, имя поставщика —
// в карточке товара (§19 п. 17). Сохранение не блокируется — решает модератор.

const TEXTS = {
  product: {
    message: 'В тексте товара похоже на контакт поставщика',
    description:
      'Товар видят и пользователи без подписки: уберите контакты из названия и описания — ' +
      'контакты поставщика указываются в его карточке.',
  },
  supplier: {
    message: 'В имени поставщика похоже на контакт',
    description:
      'Имя поставщика видят и пользователи без подписки (в карточке товара): уберите контакты ' +
      'из имени — они указываются в блоке «Контакты».',
  },
} as const;

export function ContactWarnings({
  warnings,
  subject = 'product',
}: {
  warnings: readonly ContactWarning[] | undefined;
  subject?: keyof typeof TEXTS;
}) {
  if (!warnings || warnings.length === 0) {
    return null;
  }
  const text = TEXTS[subject];
  return (
    <Alert
      type="warning"
      showIcon
      style={{ marginBottom: 16 }}
      message={text.message}
      description={
        <>
          {text.description}
          <ul style={{ margin: '8px 0 0', paddingInlineStart: 20 }}>
            {warnings.map((warning) => (
              <li key={`${warning.field}:${warning.kind}:${warning.match}`}>
                {contactWarningText(warning)}
              </li>
            ))}
          </ul>
        </>
      }
    />
  );
}
