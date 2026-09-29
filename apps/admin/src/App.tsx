import {
  ApartmentOutlined,
  AppstoreOutlined,
  HistoryOutlined,
  QuestionCircleOutlined,
  RobotOutlined,
  SettingOutlined,
  ShopOutlined,
  ShoppingOutlined,
  TeamOutlined,
} from '@ant-design/icons';
import { ErrorComponent, RefineThemes, useNotificationProvider } from '@refinedev/antd';
import { Authenticated, CanAccess, Refine, type ResourceProps } from '@refinedev/core';
import routerProvider, {
  CatchAllNavigate,
  DocumentTitleHandler,
  NavigateToResource,
  UnsavedChangesNotifier,
} from '@refinedev/react-router';
import { App as AntdApp, ConfigProvider, Flex, Result, Spin } from 'antd';
import ruRU from 'antd/locale/ru_RU';
import { type ComponentType, lazy, type ReactNode, Suspense } from 'react';
import { BrowserRouter, Outlet, Route, Routes } from 'react-router';
import { createAccessControlProvider } from './api/access-control.ts';
import { createAuthProvider, LOGIN_PATH } from './api/auth-provider.ts';
import { createDataProvider } from './api/data-provider.ts';
import { adminHttp } from './api/http.ts';
import { APP_TITLE, AppLayout } from './components/Layout.tsx';
import { i18nProvider } from './i18n.ts';
import { LoginPage } from './pages/login.tsx';

// Админка (§11, admin.<domain>): Refine v5 + antd 5 + react-router 7. Экраны грузятся лениво —
// на входе только каркас, Uppy и формы подтягиваются при открытии раздела.

const authProvider = createAuthProvider(adminHttp);
const dataProvider = createDataProvider(adminHttp);
const accessControlProvider = createAccessControlProvider(() => authProvider.getRole());

/** Именованный экспорт модуля страницы → компонент для React.lazy. */
function page<M extends Record<string, unknown>>(
  load: () => Promise<M>,
  name: keyof M & string,
): ComponentType {
  return lazy(async () => ({ default: (await load())[name] as ComponentType }));
}

const categories = () => import('./pages/categories.tsx');
const tiles = () => import('./pages/tiles.tsx');
const suppliers = () => import('./pages/suppliers.tsx');
const products = () => import('./pages/products.tsx');
const faq = () => import('./pages/faq.tsx');
const bot = () => import('./pages/bot.tsx');
const settings = () => import('./pages/settings.tsx');
const users = () => import('./pages/users.tsx');

const Pages = {
  CategoryList: page(categories, 'CategoryList'),
  CategoryCreate: page(categories, 'CategoryCreate'),
  CategoryEdit: page(categories, 'CategoryEdit'),
  TileList: page(tiles, 'TileList'),
  TileCreate: page(tiles, 'TileCreate'),
  TileEdit: page(tiles, 'TileEdit'),
  SupplierList: page(suppliers, 'SupplierList'),
  SupplierOrder: page(suppliers, 'SupplierOrder'),
  SupplierCreate: page(suppliers, 'SupplierCreate'),
  SupplierEdit: page(suppliers, 'SupplierEdit'),
  ProductList: page(products, 'ProductList'),
  ProductCreate: page(products, 'ProductCreate'),
  ProductEdit: page(products, 'ProductEdit'),
  FaqList: page(faq, 'FaqList'),
  FaqCreate: page(faq, 'FaqCreate'),
  FaqEdit: page(faq, 'FaqEdit'),
  BotPage: page(bot, 'BotPage'),
  SettingsPage: page(settings, 'SettingsPage'),
  UserList: page(users, 'UserList'),
  UserShow: page(users, 'UserShow'),
  AuditList: page(users, 'AuditList'),
};

const resources: ResourceProps[] = [
  {
    name: 'products',
    list: '/products',
    create: '/products/create',
    edit: '/products/edit/:id',
    meta: { label: 'Товары', icon: <ShoppingOutlined /> },
  },
  {
    name: 'suppliers',
    list: '/suppliers',
    create: '/suppliers/create',
    edit: '/suppliers/edit/:id',
    meta: { label: 'Поставщики', icon: <ShopOutlined /> },
  },
  {
    name: 'categories',
    list: '/categories',
    create: '/categories/create',
    edit: '/categories/edit/:id',
    meta: { label: 'Категории', icon: <ApartmentOutlined /> },
  },
  {
    name: 'tiles',
    list: '/tiles',
    create: '/tiles/create',
    edit: '/tiles/edit/:id',
    meta: { label: 'Плитки', icon: <AppstoreOutlined /> },
  },
  {
    name: 'faq',
    list: '/faq',
    create: '/faq/create',
    edit: '/faq/edit/:id',
    meta: { label: 'FAQ приложения', icon: <QuestionCircleOutlined /> },
  },
  // Тексты и баннеры бота (§11): одна страница, без CRUD-ресурса admin API — свои маршруты
  // `/bot/texts` и `/bot/banners`; роли — как у FAQ (admin и moderator).
  {
    name: 'bot',
    list: '/bot',
    meta: { label: 'Бот', icon: <RobotOutlined /> },
  },
  {
    name: 'users',
    list: '/users',
    show: '/users/show/:id',
    meta: { label: 'Пользователи', icon: <TeamOutlined /> },
  },
  {
    name: 'settings',
    list: '/settings',
    meta: { label: 'Настройки', icon: <SettingOutlined /> },
  },
  {
    name: 'audit',
    list: '/audit',
    meta: { label: 'Журнал действий', icon: <HistoryOutlined /> },
  },
  // Тариф редактируется на странице «Настройки»; своей страницы нет.
  { name: 'plans', meta: { label: 'Тариф', hide: true } },
];

function PageLoading() {
  return (
    <Flex align="center" justify="center" style={{ minHeight: 240 }}>
      <Spin />
    </Flex>
  );
}

/** Раздел только для admin (§11 [уточнить]): модератору — понятный отказ, а не 403 от API. */
function AdminOnly({ children }: { children: ReactNode }) {
  return (
    <CanAccess
      fallback={
        <Result
          status="403"
          title="Нет доступа"
          subTitle="Раздел доступен только администратору."
        />
      }
    >
      {children}
    </CanAccess>
  );
}

function ProtectedLayout() {
  return (
    <Authenticated key="protected" fallback={<CatchAllNavigate to={LOGIN_PATH} />}>
      <AppLayout>
        <Suspense fallback={<PageLoading />}>
          <Outlet />
        </Suspense>
      </AppLayout>
    </Authenticated>
  );
}

export function App({ cspNonce }: { cspNonce?: string | undefined }) {
  return (
    <BrowserRouter>
      <ConfigProvider
        locale={ruRU}
        theme={RefineThemes.Blue}
        csp={cspNonce === undefined ? undefined : { nonce: cspNonce }}
      >
        <AntdApp>
          <Refine
            routerProvider={routerProvider}
            dataProvider={dataProvider}
            authProvider={authProvider}
            accessControlProvider={accessControlProvider}
            i18nProvider={i18nProvider}
            notificationProvider={useNotificationProvider}
            resources={resources}
            options={{
              // Телеметрия Refine шлёт данные на внешний сервер: не нужна и запрещена CSP.
              disableTelemetry: true,
              syncWithLocation: true,
              warnWhenUnsavedChanges: true,
              title: { text: APP_TITLE, icon: null },
            }}
          >
            <Routes>
              <Route element={<ProtectedLayout />}>
                <Route index element={<NavigateToResource resource="products" />} />
                <Route path="/products">
                  <Route index element={<Pages.ProductList />} />
                  <Route path="create" element={<Pages.ProductCreate />} />
                  <Route path="edit/:id" element={<Pages.ProductEdit />} />
                </Route>
                <Route path="/suppliers">
                  <Route index element={<Pages.SupplierList />} />
                  <Route path="order" element={<Pages.SupplierOrder />} />
                  <Route path="create" element={<Pages.SupplierCreate />} />
                  <Route path="edit/:id" element={<Pages.SupplierEdit />} />
                </Route>
                <Route path="/categories">
                  <Route index element={<Pages.CategoryList />} />
                  <Route path="create" element={<Pages.CategoryCreate />} />
                  <Route path="edit/:id" element={<Pages.CategoryEdit />} />
                </Route>
                <Route path="/tiles">
                  <Route index element={<Pages.TileList />} />
                  <Route path="create" element={<Pages.TileCreate />} />
                  <Route path="edit/:id" element={<Pages.TileEdit />} />
                </Route>
                <Route path="/faq">
                  <Route index element={<Pages.FaqList />} />
                  <Route path="create" element={<Pages.FaqCreate />} />
                  <Route path="edit/:id" element={<Pages.FaqEdit />} />
                </Route>
                <Route path="/bot" element={<Pages.BotPage />} />
                <Route path="/users">
                  <Route
                    index
                    element={
                      <AdminOnly>
                        <Pages.UserList />
                      </AdminOnly>
                    }
                  />
                  <Route
                    path="show/:id"
                    element={
                      <AdminOnly>
                        <Pages.UserShow />
                      </AdminOnly>
                    }
                  />
                </Route>
                <Route
                  path="/settings"
                  element={
                    <AdminOnly>
                      <Pages.SettingsPage />
                    </AdminOnly>
                  }
                />
                <Route
                  path="/audit"
                  element={
                    <AdminOnly>
                      <Pages.AuditList />
                    </AdminOnly>
                  }
                />
                <Route path="*" element={<ErrorComponent />} />
              </Route>
              <Route
                element={
                  // loading — тоже форма: после неудачного входа Refine перепроверяет сессию,
                  // и без этого форма размонтировалась бы и потеряла введённые email и пароль.
                  <Authenticated key="auth-pages" fallback={<Outlet />} loading={<Outlet />}>
                    <NavigateToResource resource="products" />
                  </Authenticated>
                }
              >
                <Route path={LOGIN_PATH} element={<LoginPage />} />
              </Route>
            </Routes>
            <UnsavedChangesNotifier />
            <DocumentTitleHandler
              handler={({ resource, action }) => {
                const label = resource?.meta?.label;
                if (!label) {
                  return APP_TITLE;
                }
                const suffix =
                  action === 'create' ? ': создание' : action === 'edit' ? ': правка' : '';
                return `${label}${suffix} | ${APP_TITLE}`;
              }}
            />
          </Refine>
        </AntdApp>
      </ConfigProvider>
    </BrowserRouter>
  );
}
