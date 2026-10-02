import { createFileRoute } from '@tanstack/react-router';
import { validateQuerySearch } from '../../navigation/search.ts';
import { WBGuidePage } from '../../screens/catalog/WBGuidePage.tsx';

export const Route = createFileRoute('/catalog/wb-product')({
  validateSearch: validateQuerySearch,
  component: () => <WBGuidePage mode="product" />,
});
