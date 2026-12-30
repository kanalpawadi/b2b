import { useEffect, useState } from 'react';
import { Bell, Building2, ClipboardList, Home, LayoutGrid, Search, Shirt, ShoppingBag, Tags, UserRound } from 'lucide-react';
import { useCatalogue, useCompanies, useTrades } from '../../lib/queries';
import { matches, Palette, type Command } from '../../components/effects/Palette';
import { catalogueLink } from './links';

const PAGES: Command[] = [
  { id: 'home', label: 'Home', to: '/', icon: <Home /> }, { id: 'cat', label: 'Catalogue', to: '/catalogue', icon: <LayoutGrid /> },
  { id: 'cart', label: 'Cart', to: '/cart', icon: <ShoppingBag /> }, { id: 'orders', label: 'Your orders', to: '/orders', icon: <ClipboardList /> },
  { id: 'alerts', label: 'Alerts', to: '/alerts', icon: <Bell /> }, { id: 'account', label: 'Account', to: '/account', icon: <UserRound /> },
];

function useShopCommands(typed: string): Command[] {
  const [q, setQ] = useState('');
  useEffect(() => { const t = window.setTimeout(() => setQ(typed), 250); return () => window.clearTimeout(t); }, [typed]);
  const brands = useCompanies().data ?? [];
  const trades = useTrades().data ?? [];
  const designs = useCatalogue({ companyId: null, tradeId: null, search: q, sort: 'popular' }).data?.pages[0]?.items ?? [];
  const pages = PAGES.filter((p) => matches(typed, p.label));
  if (!typed) return pages;
  return [
    ...(q === typed ? designs.slice(0, 4).map((d) => ({ id: d.id, label: d.name, hint: d.company?.name, to: catalogueLink({ product: d.id }), icon: <Shirt /> })) : []),
    ...trades.filter((t) => matches(typed, t.name)).slice(0, 2).map((t) => ({ id: t.id, label: t.name, hint: 'Category', to: catalogueLink({ category: t.id }), icon: <Tags /> })),
    ...brands.filter((b) => matches(typed, b.name)).slice(0, 2).map((b) => ({ id: b.id, label: b.name, hint: 'Brand', to: catalogueLink({ brand: b.id }), icon: <Building2 /> })),
    ...pages,
    { id: 'all', label: `See every design for “${typed}”`, to: catalogueLink({ q: typed }), icon: <Search /> },
  ];
}

export const ShopPalette = () => <Palette useCommands={useShopCommands} placeholder="Search designs, brands and pages" />;
