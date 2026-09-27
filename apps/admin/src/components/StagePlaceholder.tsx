import { Card, Empty } from 'antd';

// Раздел, который появится на следующих этапах (CLAUDE.md, чек-лист). Данных не выдумываем —
// только пустое состояние с пояснением.

export function StagePlaceholder({ title, stage }: { title: string; stage: number }) {
  return (
    <Card title={title} size="small">
      <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={`Появится на этапе ${stage}`} />
    </Card>
  );
}
