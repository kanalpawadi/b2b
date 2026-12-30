import { Navigate, Route, Routes } from 'react-router-dom';
import { Bell, Building2, ClipboardList, Hourglass, LayoutDashboard, Menu, Tags, Users as UsersIcon, Warehouse } from 'lucide-react';
import { AdminShell, type NavItem } from '../../components/Shell';
import { Account } from '../account/Account';
import { Alerts } from '../notifications/Alerts';
import { AddCompany, CompanyDetail, CompanyList } from './Companies';
import { Dashboard } from './Dashboard';
import { More } from './More';
import { ProductFormPage } from './ProductForm';
import { QuickTools } from './QuickTools';
import { Trades } from './Trades';
import { UserDetail, Users } from './Users';
import { OrderBoard } from './office/OrderBoard';
import { EditOrder, NewOrder } from './office/OrderForm';
import { OrderPage } from './office/OrderPage';
import { PendingPage } from './office/PendingPage';
import { StockPage } from './office/StockPage';

const nav: NavItem[] = [
  { to: '/admin', label: 'Today', icon: <LayoutDashboard className="size-5" />, end: true },
  { to: '/admin/orders', label: 'Orders', icon: <ClipboardList className="size-5" /> },
  { to: '/admin/stock', label: 'Stock', icon: <Warehouse className="size-5" /> },
  { to: '/admin/pending', label: 'Pending', icon: <Hourglass className="size-5" /> },
  { to: '/admin/companies', label: 'Companies', icon: <Building2 className="size-5" />, wideOnly: true },
  { to: '/admin/trades', label: 'Categories', icon: <Tags className="size-5" />, wideOnly: true },
  { to: '/admin/users', label: 'People', icon: <UsersIcon className="size-5" />, wideOnly: true },
  { to: '/admin/alerts', label: 'Alerts', icon: <Bell className="size-5" />, wideOnly: true },
  { to: '/admin/more', label: 'More', icon: <Menu className="size-5" />, phoneOnly: true, covers: ['/admin/companies', '/admin/trades', '/admin/users', '/admin/alerts', '/admin/account'] },
];

/** Everything under /admin. Loaded on its own, so a retailer's phone never downloads it. */
export default function AdminApp() {
  return (
    <Routes>
      <Route element={<AdminShell items={nav} tools={<QuickTools />} />}>
        <Route index element={<Dashboard />} />
        <Route path="orders" element={<OrderBoard />} />
        <Route path="orders/new" element={<NewOrder />} />
        <Route path="orders/:id" element={<OrderPage />} />
        <Route path="orders/:id/edit" element={<EditOrder />} />
        <Route path="stock" element={<StockPage />} />
        <Route path="pending" element={<PendingPage />} />
        <Route path="companies" element={<CompanyList />} />
        <Route path="companies/new" element={<AddCompany />} />
        <Route path="companies/:companyId" element={<CompanyDetail />} />
        <Route path="companies/:companyId/products/new" element={<ProductFormPage />} />
        <Route path="companies/:companyId/products/:productId" element={<ProductFormPage />} />
        <Route path="trades" element={<Trades />} />
        {/* Old bookmarks */}
        <Route path="catalogue" element={<Navigate to="/admin/companies" replace />} />
        <Route path="masters" element={<Navigate to="/admin/trades" replace />} />
        <Route path="users" element={<Users />} />
        <Route path="users/:id" element={<UserDetail />} />
        <Route path="alerts" element={<Alerts admin />} />
        <Route path="account" element={<Account />} />
        <Route path="more" element={<More />} />
        <Route path="*" element={<Navigate to="/admin" replace />} />
      </Route>
    </Routes>
  );
}
