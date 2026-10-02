import { createFileRoute } from '@tanstack/react-router';
import { validateQuerySearch } from '../../navigation/search.ts';
import { WBGuidePage } from '../../screens/catalog/WBGuidePage.tsx';

export const Route = createFileRoute('/catalog/wb-basket')({
  validateSearch: validateQuerySearch,
  component: () => <WBGuidePage mode="basket" />,
});
