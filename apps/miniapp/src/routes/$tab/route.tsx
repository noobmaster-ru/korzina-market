import { createFileRoute } from '@tanstack/react-router';
import { parseTabParams } from '../../navigation/tabs.ts';

// Стеки экранов внутри таба (§5.1): /$tab/… — только для четырёх табов, иначе «не найдено».
export const Route = createFileRoute('/$tab')({
  params: { parse: parseTabParams },
});
