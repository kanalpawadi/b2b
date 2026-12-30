import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { motion } from 'motion/react';
import { ArrowLeft, Ban, Check, ChevronRight, MailPlus, Pencil, Phone, Search, ShieldCheck, Trash2, Users as UsersIcon, X } from 'lucide-react';
import { toast } from 'sonner';
import { useAdminInvites, useCancelInvite, useDeleteAccount, useDirectory, useDirectoryEntry, useInviteAdmin, useOrders, useSetAccountStatus } from '../../lib/queries';
import { friendlyError } from '../../lib/supabase';
import { dateOnly, displayPhone, num, relative } from '../../lib/format';
import type { DirectoryEntry } from '../../lib/types';
import { AccountPill, Avatar, Button, Card, Confirm, Empty, Field, Input, OrderPill, Segmented, Skeleton } from '../../components/ui';
import { listChild, listParent, Page } from '../../components/motion';
import { trackGlow } from '../../components/effects/pointer';
import { useMe } from '../auth/AuthProvider';
import { ShopSheet } from './ShopSheet';

type Tab = 'retailers' | 'admins' | 'pending';

export function Users() {
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab) || 'retailers';
  const [search, setSearch] = useState('');
  const dir = useDirectory();

  const all = dir.data ?? [];
  const retailersCount = all.filter((u) => u.role === 'retailer').length;
  const adminsCount = all.filter((u) => u.role === 'admin' && u.status !== 'pending').length;
  const pending = all.filter((u) => u.role === 'admin' && u.status === 'pending');
  const term = search.trim().toLowerCase();
  const rows = all
    .filter((u) => (tab === 'retailers' ? u.role === 'retailer' : tab === 'admins' ? u.role === 'admin' && u.status !== 'pending' : u.role === 'admin' && u.status === 'pending'))
    .filter((u) => !term || [u.full_name, u.shop_name, u.city, u.phone, u.email].some((v) => v?.toLowerCase().includes(term)));

  return (
    <Page>
      <section className="weave grain relative mb-6 overflow-hidden rounded-[24px] bg-gradient-to-br from-indigo via-wine to-maroon p-5 text-paper shadow-[var(--shadow-lift)] sm:p-7">
        <span aria-hidden className="blob -top-16 -right-10 size-56 bg-rose/35" />
        <span aria-hidden className="blob -bottom-20 left-1/3 size-56 bg-blush/30" />
        <span aria-hidden className="blob -top-12 left-1/2 size-44 bg-saffron/25" />
        <div className="relative flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-[11px] font-semibold tracking-[0.16em] text-blush-100 uppercase">People</p>
            <h1 className="mt-1 text-[30px] leading-[1.06] font-medium sm:text-[38px]">
              Users <em className="text-blush">&amp;</em> admins
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={() => setParams({ tab: 'retailers' })} className="inline-flex items-center gap-1.5 rounded-full bg-rose/25 px-3.5 py-1.5 text-xs font-bold text-rose-100 ring-1 ring-blush/45 transition hover:bg-rose/35">
              <span className="size-2 rounded-full bg-blush" />
              {num(retailersCount)} Users
            </button>
            <button onClick={() => setParams({ tab: 'admins' })} className="inline-flex items-center gap-1.5 rounded-full bg-plum/30 px-3.5 py-1.5 text-xs font-bold text-plum-100 ring-1 ring-plum/50 transition hover:bg-plum/40">
              <span className="size-2 rounded-full bg-plum-100" />
              {num(adminsCount)} Admins
            </button>
            {pending.length > 0 && (
              <button onClick={() => setParams({ tab: 'pending' })} className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-maroon to-rose px-3.5 py-1.5 text-xs font-bold text-white shadow-sm transition hover:brightness-110">
                {num(pending.length)} Pending
              </button>
            )}
          </div>
        </div>
      </section>

      <div className="mb-6 flex flex-wrap items-center gap-3">
        <Segmented id="users" value={tab} onChange={(t) => setParams({ tab: t })} options={[
          { value: 'retailers', label: 'Users' },
          { value: 'admins', label: 'Admins' },
          { value: 'pending', label: <>Requests{pending.length > 0 && <span className="ml-1.5 rounded-full bg-gradient-to-r from-maroon to-rose px-1.5 text-[11px] font-bold text-white">{pending.length}</span>}</> },
        ]} />
        <label className="flex h-10 w-full max-w-xs items-center gap-2 rounded-full border border-line bg-card px-3.5 transition focus-within:border-rose focus-within:ring-4 focus-within:ring-rose/15">
          <Search className="size-4 shrink-0 text-ink-mute" />
          <input
            className="h-full w-full min-w-0 bg-transparent text-sm text-ink placeholder:text-ink-mute focus:outline-none"
            placeholder="Name, shop, city, phone or email"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {search && (
            <button type="button" onClick={() => setSearch('')} aria-label="Clear search" className="grid size-6 shrink-0 place-items-center rounded-full text-ink-mute hover:bg-rose-100 hover:text-rose">
              <X className="size-3.5" />
            </button>
          )}
        </label>
      </div>

      {tab === 'admins' && <AddAdmin />}

      {dir.isPending ? (
        <div className="space-y-2">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-20" />)}</div>
      ) : !rows.length ? (
        <Empty icon={<UsersIcon className="size-7" />} title={tab === 'pending' ? 'No requests' : 'Nobody here yet'} body={tab === 'retailers' ? 'Retailers appear here once they register and confirm their email.' : tab === 'pending' ? 'New admin requests wait here for any admin to approve.' : 'Only you so far.'} />
      ) : (
        <motion.ul key={tab} variants={listParent} initial="hidden" animate="show" className="space-y-2">
          {rows.map((u) => (
            <motion.li key={u.id} variants={listChild}>
              <UserRow u={u} />
            </motion.li>
          ))}
        </motion.ul>
      )}
    </Page>
  );
}

/** Any admin: add an admin by email, and see who hasn't signed up yet. */
function AddAdmin() {
  const invites = useAdminInvites(true);
  const invite = useInviteAdmin();
  const cancel = useCancelInvite();
  const [address, setAddress] = useState('');

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const v = address.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) return toast.error('Enter a valid email address');
    invite.mutate(v, {
      onSuccess: (r) => {
        setAddress('');
        toast.success(r === 'invited' ? `${v} can now sign up as an admin` : `${v} is now an admin`, {
          description: r === 'invited' ? 'They become an admin as soon as they register and confirm their email.' : undefined,
        });
      },
      onError: (err) => toast.error(friendlyError(err)),
    });
  };

  return (
    <Card className="mb-6 border-t-4 border-t-maroon p-5">
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-gradient-to-br from-maroon to-rose text-white shadow-sm"><MailPlus className="size-5" /></span>
        <div className="min-w-0">
          <p className="font-display text-xl font-medium">Add an admin</p>
          <p className="text-sm text-ink-mute">Enter their email. If they already have an account they become an admin now; otherwise as soon as they register.</p>
        </div>
      </div>
      <form onSubmit={submit} className="mt-4 flex flex-col gap-2 sm:flex-row">
        <Input type="email" inputMode="email" autoComplete="off" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Staff member’s email address" className="h-11 sm:flex-1" />
        <Button type="submit" loading={invite.isPending} icon={<MailPlus className="size-4" />}>Add admin</Button>
      </form>
      {!!invites.data?.length && (
        <div className="mt-4">
          <p className="label-caps mb-2">Waiting to sign up</p>
          <ul className="divide-y divide-line rounded-2xl border border-line">
            {invites.data.map((i) => (
              <li key={i.email} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                <span className="min-w-0 flex-1 truncate font-semibold">{i.email}</span>
                <span className="shrink-0 text-xs text-ink-mute">{relative(i.created_at)}</span>
                <button onClick={() => cancel.mutate(i.email, { onError: (e) => toast.error(friendlyError(e)) })} aria-label={`Cancel invite for ${i.email}`}
                  className="tap grid size-8 shrink-0 place-items-center rounded-full text-ink-mute hover:bg-madder-100 hover:text-madder"><X className="size-4" /></button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}

const ROW_ACCENTS = [
  { bar: 'bg-gradient-to-b from-maroon to-rose', ring: 'ring-2 ring-rose/45' },
  { bar: 'bg-gradient-to-b from-rose to-blush', ring: 'ring-2 ring-blush/55' },
  { bar: 'bg-gradient-to-b from-wine to-plum', ring: 'ring-2 ring-plum/45' },
  { bar: 'bg-gradient-to-b from-turquoise to-indigo', ring: 'ring-2 ring-turquoise/45' },
  { bar: 'bg-gradient-to-b from-saffron to-maroon', ring: 'ring-2 ring-saffron/55' },
];

function UserRow({ u }: { u: DirectoryEntry }) {
  const displayName = u.shop_name ?? u.full_name;
  const accentIdx = [...displayName].reduce((h, c) => h + c.charCodeAt(0), 0) % ROW_ACCENTS.length;
  const accent = ROW_ACCENTS[accentIdx]!;
  const packs = Number(u.packs_ordered);

  return (
    <Link
      to={`/admin/users/${u.id}`}
      onPointerMove={trackGlow}
      className="card-interactive glow group relative flex items-center gap-4 overflow-hidden rounded-2xl border border-line bg-card p-4 pl-5 hover:border-rose/60"
    >
      <span aria-hidden className={`absolute inset-y-2.5 left-1.5 w-1 rounded-full ${accent.bar}`} />
      <Avatar name={displayName} className={accent.ring} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <p className="truncate font-semibold transition-colors group-hover:text-maroon">{displayName}</p>
          {u.status !== 'active' && <AccountPill status={u.status} />}
          {u.is_owner && <span className="rounded-full bg-gradient-to-r from-maroon via-rose to-blush px-2.5 py-0.5 text-[10.5px] font-bold text-white shadow-sm">Super admin</span>}
        </div>
        <p className="truncate text-sm text-ink-mute">{u.shop_name ? `${u.full_name} · ` : ''}{u.city ?? u.email ?? displayPhone(u.phone)}</p>
      </div>
      {u.role === 'retailer' && (
        <div className="hidden text-right sm:block">
          <span className={`tabular inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold ${packs > 0 ? 'bg-rose-100 text-maroon' : 'bg-paper-2 text-ink-soft'}`}>
            {num(packs)} packs
          </span>
          <p className="mt-1 text-xs text-ink-mute">{u.order_count} orders{u.last_order_at ? ` · ${relative(u.last_order_at)}` : ''}</p>
        </div>
      )}
      <ChevronRight className="size-5 text-ink-mute transition group-hover:translate-x-1 group-hover:text-rose" />
    </Link>
  );
}

export function UserDetail() {
  const { id } = useParams();
  const me = useMe();
  const navigate = useNavigate();
  const user = useDirectoryEntry(id);
  const orders = useOrders({ retailerId: id, status: 'all' });
  const setStatus = useSetAccountStatus();
  const del = useDeleteAccount();
  const [confirm, setConfirm] = useState<'block' | 'unblock' | 'approve' | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [typed, setTyped] = useState('');
  const [editing, setEditing] = useState(false);

  if (user.isPending) return <Skeleton className="h-64" />;
  if (!user.data) return <Empty icon={<UsersIcon className="size-7" />} title="Not found" body="This account may have been deleted." />;
  const u = user.data;

  // Any admin can settle a pending admin request; pausing or deleting an existing admin is the super admin's call.
  const canManage = u.id !== me.id && !u.is_owner && (u.role === 'retailer' || u.status === 'pending' || me.is_owner);
  const run = () => {
    if (!confirm) return;
    setStatus.mutate({ id: u.id, status: confirm === 'block' ? 'blocked' : 'active' }, {
      onSuccess: () => {
        toast.success(confirm === 'approve' ? `${u.full_name} is now an admin` : confirm === 'block' ? 'Account paused' : 'Account restored');
        setConfirm(null);
        user.refetch();
      },
      onError: (e) => toast.error(friendlyError(e)),
    });
  };

  const remove = () =>
    del.mutate(u.id, {
      onSuccess: () => {
        toast.success(`${u.shop_name ?? u.full_name}’s account was deleted`, { description: u.role === 'retailer' ? 'Their past orders are kept.' : undefined });
        setDeleting(false);
        navigate(u.role === 'admin' ? '/admin/users?tab=admins' : '/admin/users', { replace: true });
      },
      onError: (e) => toast.error(friendlyError(e)),
    });

  return (
    <Page>
      <button onClick={() => navigate(-1)} className="mb-4 inline-flex items-center gap-1.5 text-sm font-semibold text-ink-soft hover:text-ink"><ArrowLeft className="size-4" /> Back</button>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[340px_minmax(0,1fr)]">
        <Card className="h-fit p-6">
          <Avatar name={u.shop_name ?? u.full_name} className="size-16 text-xl" />
          <h1 className="mt-4 text-[28px] leading-tight font-medium">{u.shop_name ?? u.full_name}</h1>
          <p className="text-sm text-ink-soft">{u.shop_name ? u.full_name : u.role === 'admin' ? (u.is_owner ? 'Super admin' : 'Admin') : 'Retailer'}</p>
          <div className="mt-3"><AccountPill status={u.status} /></div>
          <div className="stitch my-5" />
          <dl className="space-y-2.5 text-sm">
            {u.email && <Row k="Email" v={<a className="font-semibold text-indigo hover:underline" href={`mailto:${u.email}`}>{u.email}</a>} />}
            <Row k="Mobile" v={u.phone ? <a className="font-semibold text-indigo hover:underline" href={`tel:+${u.phone.replace(/\D/g, '')}`}><Phone className="mr-1 inline size-3.5" />{displayPhone(u.phone)}</a> : '—'} />
            {u.gst_number && <Row k="GSTIN" v={<span className="font-mono text-[13px]">{u.gst_number}</span>} />}
            {(u.area || u.city || u.state) && <Row k="Location" v={[u.area, u.city, u.state].filter(Boolean).join(', ')} />}
            <Row k="Joined" v={dateOnly(u.created_at)} />
            {u.role === 'retailer' && <Row k="Ordered" v={`${num(Number(u.packs_ordered))} packs · ${num(Number(u.pieces_ordered))} pcs · ${u.order_count} orders`} />}
          </dl>
          {u.role === 'retailer' && u.shop_name && <Button variant="outline" className="mt-5 w-full" icon={<Pencil className="size-4" />} onClick={() => setEditing(true)}>Edit shop details</Button>}
          {canManage && (
            <div className="mt-3 flex gap-2">
              {u.status === 'pending' && <Button className="flex-1" icon={<ShieldCheck className="size-4" />} onClick={() => setConfirm('approve')}>Approve admin</Button>}
              {u.status === 'active' && <Button variant="outline" className="flex-1 hover:!border-madder hover:!text-madder" icon={<Ban className="size-4" />} onClick={() => setConfirm('block')}>Pause account</Button>}
              {u.status === 'blocked' && <Button className="flex-1" icon={<Check className="size-4" />} onClick={() => setConfirm('unblock')}>Restore account</Button>}
              {u.status === 'pending' && <Button variant="ghost" onClick={() => setConfirm('block')}>Decline</Button>}
            </div>
          )}
          {canManage && u.status === 'blocked' && (
            <div className="mt-4 rounded-2xl border border-madder/30 bg-madder-100/50 p-4">
              <p className="text-sm font-semibold text-madder">Remove for good</p>
              <p className="mt-1 text-xs leading-relaxed text-ink-soft">Deletes this paused account and its sign-in. {u.role === 'retailer' ? 'Past orders stay on the order board.' : ''}</p>
              <Button variant="danger" size="sm" className="mt-3 w-full" icon={<Trash2 className="size-4" />} onClick={() => { setTyped(''); setDeleting(true); }}>Delete account</Button>
            </div>
          )}
        </Card>

        {u.role === 'retailer' && (
          <div>
            <h2 className="mb-4 text-2xl font-medium">Order history</h2>
            {!orders.data?.length ? (
              <p className="rounded-2xl border border-dashed border-line-strong p-6 text-center text-sm text-ink-mute">No orders yet.</p>
            ) : (
              <ul className="divide-y divide-line overflow-hidden rounded-[var(--radius-card)] border border-line bg-card">
                {orders.data.map((o) => (
                  <li key={o.id}>
                    <Link to={`/admin/orders/${o.id}`} className="flex items-center gap-3 p-4 text-sm transition hover:bg-paper/60">
                      <span className="tabular w-14 font-display font-semibold text-ink-mute">#{o.order_number}</span>
                      <span className="flex-1 text-ink-soft">{dateOnly(o.created_at)}</span>
                      <span className="tabular font-semibold">{num(o.total_pieces)} pcs</span>
                      <OrderPill status={o.status} />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      {editing && <ShopSheet shop={u} onClose={() => setEditing(false)} onSaved={() => user.refetch()} />}

      <Confirm open={!!confirm} onClose={() => setConfirm(null)} onConfirm={run} loading={setStatus.isPending}
        tone={confirm === 'block' ? 'danger' : 'primary'}
        title={confirm === 'approve' ? 'Give admin access?' : confirm === 'block' ? (u.status === 'pending' ? 'Decline this request?' : 'Pause this account?') : 'Restore this account?'}
        confirmLabel={confirm === 'approve' ? 'Approve' : confirm === 'block' ? (u.status === 'pending' ? 'Decline' : 'Pause') : 'Restore'}
        body={confirm === 'approve' ? `${u.full_name} will be able to manage orders, the catalogue and retailers.` : confirm === 'block' ? 'They will be signed out of everything and can’t place orders until you restore them. You can delete the account after pausing it.' : 'They will be able to sign in and order again.'} />

      <Confirm open={deleting} onClose={() => setDeleting(false)} onConfirm={() => typed.trim().toUpperCase() === 'DELETE' ? remove() : toast.error('Type DELETE to confirm')}
        loading={del.isPending} title="Delete this account?" confirmLabel="Delete forever"
        body={<>This permanently removes <b>{u.shop_name ?? u.full_name}</b> and their sign-in. It can’t be undone. {u.role === 'retailer' && 'Their orders stay on the order board with the shop details recorded at the time.'}</>}>
        <Field label="Type DELETE to confirm" htmlFor="del-confirm">
          <Input id="del-confirm" value={typed} autoComplete="off" onChange={(e) => setTyped(e.target.value)} placeholder="DELETE" />
        </Field>
      </Confirm>
    </Page>
  );
}

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return <div className="flex justify-between gap-4"><dt className="shrink-0 text-ink-mute">{k}</dt><dd className="min-w-0 text-right font-semibold [overflow-wrap:anywhere]">{v}</dd></div>;
}
