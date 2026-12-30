import { useMemo, useState, type ReactNode } from 'react';
import clsx from 'clsx';
import { Search, X } from 'lucide-react';
import { toast } from 'sonner';
import { useDirectory } from '../../../lib/queries';
import { useStock, type StockRow, type StockState } from '../../../lib/officeQueries';
import { byProduct, matches, STATE_LABEL } from '../../../lib/stock';
import { friendlyError } from '../../../lib/supabase';
import { num } from '../../../lib/format';
import { Field, Input, Segmented, Select, Skeleton } from '../../../components/ui';
import { ProductImage } from '../../catalogue/Swatch';

// Small pieces shared by the Stock, Pending and Order pages.

/** Runs a change, says how it went, and answers whether it worked. */
export async function attempt<T>(work: Promise<T>, ok?: string | ((r: T) => string)): Promise<boolean> {
  try {
    const r = await work;
    if (ok) toast.success(typeof ok === 'string' ? ok : ok(r));
    return true;
  } catch (e) {
    toast.error(friendlyError(e));
    return false;
  }
}

const TONE: Record<StockState, string> = {
  not_counted: 'bg-paper-2 text-ink-mute', out: 'bg-madder-100 text-madder', low: 'bg-marigold-100 text-[#8a5a10]', ok: 'bg-leaf-100 text-leaf',
};
export const StatePill = ({ state }: { state: StockState }) => <Tag className={TONE[state]}>{STATE_LABEL[state]}</Tag>;

export const Tag = ({ className, children }: { className?: string; children: ReactNode }) => (
  <span className={clsx('inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold whitespace-nowrap', className)}>{children}</span>
);

export function Figure({ label, value, tone }: { label: string; value: number | null; tone?: 'bad' | 'warn' | 'good' }) {
  return (
    <div className="min-w-0">
      <p className="truncate text-[10.5px] font-semibold tracking-[0.1em] text-ink-mute uppercase">{label}</p>
      <p className={clsx('tabular mt-0.5 font-display text-xl leading-tight font-medium', tone === 'bad' && 'text-madder', tone === 'warn' && 'text-[#8a5a10]', tone === 'good' && 'text-leaf')}>{value === null ? '—' : num(value)}</p>
    </div>
  );
}

export function SearchBox({ value, onChange, placeholder, className }: { value: string; onChange: (v: string) => void; placeholder: string; className?: string }) {
  return (
    <label className={clsx('flex h-11 min-w-0 items-center gap-2 rounded-full border border-line bg-card px-4 transition focus-within:border-indigo focus-within:ring-4 focus-within:ring-indigo/10', className)}>
      <Search className="size-4 shrink-0 text-ink-mute" />
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} className="h-full w-full min-w-0 bg-transparent text-sm focus:outline-none" />
      {value && <button type="button" onClick={() => onChange('')} aria-label="Clear search" className="tap grid size-7 shrink-0 place-items-center"><X className="size-4 text-ink-mute" /></button>}
    </label>
  );
}

export function FilterSelect({ label, value, onChange, options, className }: { label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; className?: string }) {
  return (
    <Select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className={clsx('!h-11 !w-auto max-w-[46vw] !rounded-full !text-sm font-semibold sm:max-w-52 pointer-coarse:!text-base', className)}>
      <option value="">{label}</option>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </Select>
  );
}

/** A small box for a number of packs. Kept as text so it can be empty. */
export function PackBox({ value, onChange, label, placeholder, invalid, autoFocus }: { value: string; onChange: (v: string) => void; label: string; placeholder?: string; invalid?: boolean; autoFocus?: boolean }) {
  return (
    <input value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 5))} onFocus={(e) => e.target.select()} inputMode="numeric" autoComplete="off" autoFocus={autoFocus}
      aria-label={label} placeholder={placeholder} aria-invalid={invalid}
      className={clsx('tabular h-11 w-20 shrink-0 rounded-xl border bg-card text-center text-[15px] font-bold placeholder:font-normal placeholder:text-ink-mute/60 focus:border-indigo focus:ring-4 focus:ring-indigo/10 focus:outline-none', invalid ? 'border-madder' : 'border-line-strong')} />
  );
}

export function ReasonField({ value, onChange, required, ideas, label = 'Reason' }: { value: string; onChange: (v: string) => void; required?: boolean; ideas: string[]; label?: string }) {
  return (
    <Field label={required ? label : `${label} (optional)`} htmlFor="reason">
      <Input id="reason" value={value} onChange={(e) => onChange(e.target.value)} maxLength={300} placeholder="Say why, or choose one below" />
      <div className="mt-2 flex flex-wrap gap-1.5">
        {ideas.map((i) => <button key={i} type="button" onClick={() => onChange(i)} className="rounded-full border border-line bg-card px-3 py-1 text-xs font-semibold text-ink-soft pointer-coarse:px-3.5 pointer-coarse:py-2.5 hover:border-indigo hover:text-indigo">{i}</button>)}
      </div>
    </Field>
  );
}

// ---------- choosing a shop ----------

export interface ShopChoice { mode: 'registered' | 'typed' | 'office'; retailerId: string | null; shop_name: string; name: string; phone: string; city: string }
export const NO_SHOP: ShopChoice = { mode: 'registered', retailerId: null, shop_name: '', name: '', phone: '', city: '' };

/** A registered shop, one without an account (typed in), or for pending entries the office itself. */
export function ShopPicker({ value, onChange, office, details = true }: { value: ShopChoice; onChange: (v: ShopChoice) => void; office?: boolean; details?: boolean }) {
  const dir = useDirectory();
  const [search, setSearch] = useState('');
  const shops = useMemo(() => (dir.data ?? []).filter((u) => u.role === 'retailer' && u.status === 'active' && u.shop_name).sort((a, b) => a.shop_name!.localeCompare(b.shop_name!)), [dir.data]);
  const chosen = dir.data?.find((s) => s.id === value.retailerId);
  const found = shops.filter((s) => matches(search, s.shop_name, s.full_name, s.city, s.phone));
  const set = (patch: Partial<ShopChoice>) => onChange({ ...value, ...patch });

  return (
    <div className="space-y-3">
      <Segmented id="shop-mode" value={value.mode} onChange={(mode) => set({ mode })} options={[
        { value: 'registered', label: 'Registered shop' }, { value: 'typed', label: 'Not on the app' }, ...(office ? [{ value: 'office' as const, label: 'Office' }] : []),
      ]} />
      {value.mode === 'office' && <p className="text-sm text-ink-mute">Packs the office wants to buy, for no shop in particular.</p>}
      {value.mode === 'typed' && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Shop name" htmlFor="ps-shop"><Input id="ps-shop" value={value.shop_name} maxLength={120} onChange={(e) => set({ shop_name: e.target.value })} /></Field>
          {details && (
            <>
              <Field label="Contact name (optional)" htmlFor="ps-name"><Input id="ps-name" value={value.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} /></Field>
              <Field label="Mobile (optional)" htmlFor="ps-phone"><Input id="ps-phone" value={value.phone} inputMode="tel" maxLength={16} onChange={(e) => set({ phone: e.target.value })} /></Field>
              <Field label="City (optional)" htmlFor="ps-city"><Input id="ps-city" value={value.city} maxLength={60} onChange={(e) => set({ city: e.target.value })} /></Field>
            </>
          )}
        </div>
      )}
      {value.mode === 'registered' && (chosen ? (
        <div className="flex items-center gap-3 rounded-2xl border border-indigo bg-indigo-100/50 p-3">
          <div className="min-w-0 flex-1">
            <p className="truncate font-semibold">{chosen.shop_name ?? chosen.full_name}</p>
            <p className="truncate text-sm text-ink-soft">{[chosen.full_name, chosen.city].filter(Boolean).join(' · ')}</p>
          </div>
          <button type="button" onClick={() => set({ retailerId: null })} className="shrink-0 text-sm font-semibold text-indigo hover:underline">Change</button>
        </div>
      ) : (
        <>
          <SearchBox value={search} onChange={setSearch} placeholder="Search shop, owner or city" />
          {dir.isPending ? <Skeleton className="h-28" /> : (
            <ul className="max-h-56 divide-y divide-line overflow-y-auto rounded-2xl border border-line bg-card">
              {found.slice(0, 50).map((s) => (
                <li key={s.id}>
                  <button type="button" onClick={() => set({ retailerId: s.id })} className="flex w-full items-baseline justify-between gap-3 px-4 py-2.5 text-left text-sm hover:bg-paper-2/60">
                    <span className="min-w-0 truncate font-semibold">{s.shop_name}</span>
                    <span className="shrink-0 text-xs text-ink-mute">{s.city}</span>
                  </button>
                </li>
              ))}
              {!found.length && <li className="px-4 py-5 text-center text-sm text-ink-mute">No shop matches. Use “Not on the app” to type one in.</li>}
            </ul>
          )}
        </>
      ))}
    </div>
  );
}

/** The problem with a choice, in words, or null when it can be saved. */
export const shopProblem = (v: ShopChoice) =>
  v.mode === 'registered' && !v.retailerId ? 'Choose a shop' : v.mode === 'typed' && !v.shop_name.trim() ? 'Enter the shop’s name' : null;

// ---------- choosing a product ----------

/** Search across everything that can be ordered. */
export function ProductPicker({ onPick, placeholder = 'Search product, company or category' }: { onPick: (sizes: StockRow[]) => void; placeholder?: string }) {
  const stock = useStock(null);
  const [search, setSearch] = useState('');
  const products = useMemo(() => byProduct((stock.data ?? []).filter((r) => r.live)), [stock.data]);
  const found = search.trim() ? products.filter((p) => matches(search, p.name, p.company, p.trade)) : [];
  return (
    <div className="space-y-2">
      <SearchBox value={search} onChange={setSearch} placeholder={placeholder} />
      {search.trim() && (stock.isPending ? <Skeleton className="h-24" /> : (
        <ul className="max-h-72 divide-y divide-line overflow-y-auto rounded-2xl border border-line bg-card">
          {found.slice(0, 40).map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => { onPick(p.sizes); setSearch(''); }} className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-paper-2/60">
                <ProductImage path={p.image} name={p.name} category={p.trade} className="size-11 shrink-0" rounded="rounded-lg" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">{p.name}</span>
                  <span className="block truncate text-xs text-ink-mute">{p.company} · {p.trade}</span>
                </span>
                <span className="tabular shrink-0 text-xs text-ink-mute">{p.notCounted === p.sizes.length ? 'Not counted' : `${num(p.free)} free`}</span>
              </button>
            </li>
          ))}
          {!found.length && <li className="px-4 py-5 text-center text-sm text-ink-mute">No product matches.</li>}
        </ul>
      ))}
    </div>
  );
}
