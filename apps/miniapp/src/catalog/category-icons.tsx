// Решение заказчика 01.10.2026 (PLAN §19 п. 58): вместо пустых миниатюр —
// тематические иконки. SVG лежат отдельно от JS, реальные фото имеют приоритет.
const ICONS: Readonly<Record<string, string>> = {
  поставщики: 'store',
  акции: 'sale',
  женщинам: 'dress',
  мужчинам: 'shirt',
  'одежда для детей': 'baby',
  обувь: 'shoe',
  сумки: 'bag',
  'головные уборы': 'hat',
  текстиль: 'textile',
  аксессуары: 'gem',
  игрушки: 'toy',
  'товары для дома': 'home',
  'косметика и парфюмерия': 'perfume',
  канцтовары: 'stationery',
  'новый год': 'tree',
  'блузки и рубашки': 'blouse',
  'большие размеры': 'size',
  'нижнее белье': 'underwear',
  платья: 'dress',
  'пляжная одежда': 'beach',
  'футболки и топы': 'tshirt',
  одежда: 'shirt',
  'шубы и верхняя одежда': 'coat',
  'домашняя одежда': 'pajamas',
  'носки и колготки': 'socks',
  'спецодежда и камуфляж': 'workwear',
  'женская обувь': 'shoe',
  'мужская обувь': 'shoe',
  'детская обувь': 'shoe',
  кроссовки: 'shoe',
  'разная обувь': 'shoe',
  'женские сумки': 'bag',
  'чемоданы и рюкзаки': 'luggage',
  'бижутерия и заколки': 'gem',
  'шарфы и платки': 'scarf',
  'полотенца и текстиль': 'textile',
  'ткани и кружево': 'lace',
  'посуда и кухня': 'kitchen',
  'хозтовары, сад и огород': 'garden',
  'техника и электроника': 'electronics',
  парфюмерия: 'perfume',
  косметика: 'makeup',
  'джемперы и кардиганы': 'coat',
};

export function categoryIconName(title: string): string {
  return ICONS[title.trim().toLowerCase().replaceAll('ё', 'е')] ?? 'bag';
}

export function CategoryIcon({
  title,
  tile = false,
  priority = false,
}: {
  title: string;
  tile?: boolean;
  priority?: boolean;
}) {
  return (
    <img
      src={`/catalog-icons/${categoryIconName(title)}${tile ? '-tile' : ''}.svg`}
      alt=""
      loading={priority ? 'eager' : 'lazy'}
      fetchPriority={priority ? 'high' : 'auto'}
      decoding="async"
    />
  );
}
