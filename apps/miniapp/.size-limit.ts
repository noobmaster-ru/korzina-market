// Бюджеты PLAN §5.3 по готовой сборке: `pnpm build`, затем `pnpm size` (tooling/size-budgets.ts).
import { sizeChecksFromDist } from './tooling/size-budgets.ts';

export default sizeChecksFromDist(import.meta.dirname);
