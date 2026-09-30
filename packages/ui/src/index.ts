// Компоненты дизайн-системы из PLAN §12.7 — этап 2.2. Токены берутся из @tema/ui-tokens,
// стили подключаются через `@tema/ui/tailwind.css` (README пакета). Группы — по папкам src,
// как в README: навигация, контролы, карточки, шторки, мелкие элементы; в конце — утилиты.

// ── cards/ ───────────────────────────────────────────────────────────────────────────────────
export {
  Accordion,
  AccordionItem,
  type AccordionItemProps,
  AccordionItemSkeleton,
  type AccordionItemSkeletonProps,
  type AccordionProps,
  type AccordionVariant,
} from './cards/Accordion.tsx';
export {
  CategoryGrid,
  type CategoryGridProps,
  type CategoryGridVariant,
  CategoryTile,
  type CategoryTileProps,
  CategoryTileSkeleton,
} from './cards/CategoryTile.tsx';
export { CurrencyCard, type CurrencyCardProps } from './cards/CurrencyCard.tsx';
export { FilterCard, type FilterCardProps } from './cards/FilterCard.tsx';
export {
  HomeSection,
  type HomeSectionIcon,
  type HomeSectionProps,
} from './cards/HomeSection.tsx';
export { HotCarousel, type HotCarouselProps } from './cards/HotCarousel.tsx';
export { InfoCard, type InfoCardProps } from './cards/InfoCard.tsx';
export { NoteCard, type NoteCardProps } from './cards/NoteCard.tsx';
export { PhotoDots, type PhotoDotsProps, type PhotoDotsSize } from './cards/PhotoDots.tsx';
export { PriceCard, type PriceCardProps } from './cards/PriceCard.tsx';
export {
  ProductCard,
  type ProductCardProps,
  ProductCardSkeleton,
  type ProductCardSkeletonProps,
} from './cards/ProductCard.tsx';
export {
  ProductCardCompact,
  type ProductCardCompactProps,
  ProductCardCompactSkeleton,
} from './cards/ProductCardCompact.tsx';
export {
  PhotoCarousel,
  type PhotoCarouselProps,
  ProductGallery,
  type ProductGalleryProps,
  ProductGallerySkeleton,
  type ProductGallerySkeletonProps,
} from './cards/ProductGallery.tsx';
export {
  ProductGrid,
  type ProductGridGutter,
  type ProductGridProps,
} from './cards/ProductGrid.tsx';
export {
  ProfileCard,
  type ProfileCardProps,
  ProfileHeading,
  type ProfileHeadingProps,
} from './cards/ProfileCard.tsx';
export {
  SectionCard,
  type SectionCardProps,
  SectionText,
  type SectionTextProps,
} from './cards/SectionCard.tsx';
export {
  SettingsList,
  type SettingsListProps,
  SettingsRow,
  type SettingsRowProps,
} from './cards/SettingsList.tsx';
export {
  SubcategoryList,
  type SubcategoryListProps,
  SubcategoryRow,
  type SubcategoryRowProps,
  SubcategoryRowSkeleton,
  type SubcategoryRowVariant,
} from './cards/SubcategoryList.tsx';
export { SubscribeCard, type SubscribeCardProps } from './cards/SubscribeCard.tsx';
export {
  InfoRow,
  type InfoRowProps,
  SubscriptionCard,
  type SubscriptionCardProps,
} from './cards/SubscriptionCard.tsx';
export {
  SupplierAvatar,
  type SupplierAvatarProps,
  type SupplierAvatarShape,
} from './cards/SupplierAvatar.tsx';
export {
  SupplierAction,
  type SupplierActionProps,
  SupplierActionsCard,
  type SupplierActionsCardProps,
  SupplierBlock,
  type SupplierBlockProps,
} from './cards/SupplierBlock.tsx';
export {
  SupplierHeaderCard,
  type SupplierHeaderCardProps,
  SupplierHeaderCardSkeleton,
  type SupplierHeaderCardSkeletonProps,
} from './cards/SupplierHeaderCard.tsx';
export {
  SupplierList,
  type SupplierListProps,
  SupplierRow,
  type SupplierRowProps,
  SupplierRowSkeleton,
  type SupplierRowSkeletonProps,
} from './cards/SupplierList.tsx';
// ── controls/ ────────────────────────────────────────────────────────────────────────────────
export { Checkbox, type CheckboxProps } from './controls/Checkbox.tsx';
export { ChipButton, type ChipButtonProps } from './controls/ChipButton.tsx';
export {
  FavoriteButton,
  type FavoriteButtonProps,
  type FavoriteButtonVariant,
} from './controls/FavoriteButton.tsx';
export { IconButton, type IconButtonProps, type IconButtonSize } from './controls/IconButton.tsx';
export {
  PrimaryButton,
  type PrimaryButtonProps,
  type PrimaryButtonVariant,
} from './controls/PrimaryButton.tsx';
export { Radio, type RadioProps } from './controls/Radio.tsx';
export {
  SearchField,
  type SearchFieldProps,
  type SearchFieldVariant,
} from './controls/SearchField.tsx';
export {
  SecondaryButton,
  type SecondaryButtonProps,
  type SecondaryButtonVariant,
} from './controls/SecondaryButton.tsx';
export {
  SegmentedControl,
  type SegmentedControlProps,
  type SegmentedOption,
} from './controls/SegmentedControl.tsx';
export {
  type SegmentedTab,
  SegmentedTabs,
  type SegmentedTabsProps,
} from './controls/SegmentedTabs.tsx';
export { TextField, type TextFieldProps, type TextFieldType } from './controls/TextField.tsx';
// ── lib/ ─────────────────────────────────────────────────────────────────────────────────────
export { type ClassValue, cx } from './lib/cx.ts';
export {
  type CarouselPhoto,
  PhotoImage,
  type PhotoImageProps,
  type PhotoSources,
} from './lib/photo.tsx';
// ── misc/ ────────────────────────────────────────────────────────────────────────────────────
export { Badge, type BadgeProps, type BadgeVariant } from './misc/Badge.tsx';
export { Chip, type ChipProps, type ChipVariant } from './misc/Chip.tsx';
export {
  DiscountBadge,
  type DiscountBadgeProps,
  type DiscountTone,
  discountLabel,
  discountTone,
} from './misc/DiscountBadge.tsx';
export { EmptyState, type EmptyStateProps } from './misc/EmptyState.tsx';
export { HotBadge, type HotBadgeProps, type HotBadgeSize } from './misc/HotBadge.tsx';
export { ImportantPill, type ImportantPillProps } from './misc/ImportantPill.tsx';
export { InfoPlaque, type InfoPlaqueProps } from './misc/InfoPlaque.tsx';
export { LabelChip, type LabelChipProps, type LabelChipVariant } from './misc/LabelChip.tsx';
export { OldPrice, type OldPriceProps } from './misc/OldPrice.tsx';
export {
  Skeleton,
  type SkeletonProps,
  type SkeletonShape,
  type SkeletonVariant,
} from './misc/Skeleton.tsx';
export {
  StateDesc,
  type StateDescProps,
  StateTitle,
  type StateTitleProps,
} from './misc/StateText.tsx';
export { StatusChip, type StatusChipProps, type StatusChipVariant } from './misc/StatusChip.tsx';
export { Toast, type ToastProps } from './misc/Toast.tsx';
// ── navigation/ ──────────────────────────────────────────────────────────────────────────────
export {
  AppHeader,
  type AppHeaderProps,
  HeroFavButton,
  type HeroFavButtonProps,
} from './navigation/AppHeader.tsx';
export { BackPill, type BackPillProps } from './navigation/BackPill.tsx';
export { BottomNav, type BottomNavProps, type BottomNavTab } from './navigation/BottomNav.tsx';
export {
  PageSubtitle,
  type PageSubtitleProps,
  ScreenHeader,
  type ScreenHeaderProps,
  type ScreenHeaderVariant,
} from './navigation/ScreenHeader.tsx';
// ── sheets/ ──────────────────────────────────────────────────────────────────────────────────
export {
  BottomSheet,
  type BottomSheetProps,
  type BottomSheetSubtitleVariant,
  type BottomSheetTitleVariant,
} from './sheets/BottomSheet.tsx';
export {
  type CategoryOption,
  CategoryPickerSheet,
  type CategoryPickerSheetProps,
} from './sheets/CategoryPickerSheet.tsx';
export { ConfirmSheet, type ConfirmSheetProps } from './sheets/ConfirmSheet.tsx';
export {
  ContactRow,
  type ContactRowProps,
  type ContactType,
  type SupplierContact,
  SupplierContactsSheet,
  type SupplierContactsSheetProps,
} from './sheets/ContactRow.tsx';
export {
  type CheckoutData,
  type PaymentMethod,
  type PaymentMethods,
  type PaywallCheckoutForm,
  type PaywallConsent,
  type PaywallLink,
  PaywallSheet,
  type PaywallSheetProps,
} from './sheets/PaywallSheet.tsx';
export {
  RadioRow,
  type RadioRowProps,
  type SortOption,
  SortSheet,
  type SortSheetProps,
  type SortValue,
} from './sheets/SortSheet.tsx';
export { SuccessSheet, type SuccessSheetProps } from './sheets/SuccessSheet.tsx';
