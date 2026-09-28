// Истории SectionCard: «ОПИСАНИЕ» на прокрученной странице товара [9302]. «ПОСТАВЩИК» —
// SupplierBlock (своя история), вместе на своих местах — Page9302 в ProductGallery.stories.
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { VisualParams } from '../../visual/harness/shared.ts';
import { SectionCard, SectionText } from './SectionCard.tsx';

const meta = {
  title: 'Cards/SectionCard',
  component: SectionCard,
  args: { label: 'Описание', children: null },
  argTypes: { children: { control: false } },
} satisfies Meta<typeof SectionCard>;

export default meta;
type Story = StoryObj<typeof meta>;

/** «ОПИСАНИЕ» [9302]: 358×116 на 16 × 249,33, текст в 1 строку; область — ± 4. */
export const Description9302: Story = {
  name: '«Описание» (9302)',
  tags: ['visual'],
  args: { children: <SectionText>Единый размер 48-50-52-54-56</SectionText> },
  parameters: {
    visual: {
      ref: '9302',
      place: { x: 16, y: 249.33, width: 358 },
      region: { x: 12, y: 245.33, width: 366, height: 124 },
    } satisfies VisualParams,
  },
};

/**
 * Длинное описание в несколько строк и с переводами строк из админки — переносится целиком.
 * [уточнить] Скриншота нет.
 */
export const LongDescription: Story = {
  name: 'Длинное описание',
  args: {
    children: (
      <SectionText>
        {
          'Единый размер 48-50-52-54-56\nТкань: шерсть 30 %, акрил 70 %. Застёжка — молния, два накладных кармана.'
        }
      </SectionText>
    ),
  },
  parameters: { visual: { place: { x: 16, y: 249.33, width: 358 } } satisfies VisualParams },
};
