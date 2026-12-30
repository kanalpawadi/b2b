import { useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Pencil, Plus, Tags, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { useTradeMutations, useTrades } from '../../lib/queries';
import { friendlyError } from '../../lib/supabase';
import { sortSizes } from '../../lib/sizes';
import { Button, Card, Confirm, Empty, Field, Input, PageHeader, Skeleton } from '../../components/ui';
import { CategoryArt } from '../../components/Artwork';
import { Breadcrumbs } from '../../components/Breadcrumbs';
import { TagInput } from '../../components/TagInput';
import { listChild, listParent, Page } from '../../components/motion';
import type { Trade } from '../../lib/types';
import { DrawingPicker } from './DrawingPicker';


async function attempt(fn: () => Promise<unknown>, ok?: string) {
  try {
    await fn();
    if (ok) toast.success(ok);
    return true;
  } catch (e) {
    toast.error(friendlyError(e));
    return false;
  }
}

/** Categories (Vests, Briefs…) are shared by every company. Each keeps its sizes, smallest first. */
export function Trades() {
  const trades = useTrades();

  return (
    <Page>
      <Breadcrumbs back="/admin/companies" items={[{ label: 'Companies', to: '/admin/companies' }, { label: 'Categories' }]} />
      <PageHeader eyebrow="Set-up" title={<>Categories</>} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[360px_minmax(0,1fr)]">
        <AddCategory />
        <div>
          {trades.isPending ? (
            <div className="space-y-3">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-28" />)}</div>
          ) : !trades.data?.length ? (
            <Empty icon={<Tags className="size-7" />} title="No categories yet" body="Add your first category with its sizes. You can also create one while adding a product." />
          ) : (
            <>
            <p className="mb-3 text-sm text-ink-mute">Tap a drawing to change it. Removing a size only stops it being offered for new products.</p>
            <motion.ul variants={listParent} initial="hidden" animate="show" className="space-y-3">
              <AnimatePresence initial={false}>
                {trades.data.map((t) => (
                  <motion.li key={t.id} variants={listChild} layout exit={{ opacity: 0, height: 0 }}>
                    <CategoryCard t={t} />
                  </motion.li>
                ))}
              </AnimatePresence>
            </motion.ul>
            </>
          )}
        </div>
      </div>
    </Page>
  );
}

function AddCategory() {
  const { create } = useTradeMutations();
  const [name, setName] = useState('');
  const [sizes, setSizes] = useState<string[]>([]);
  const [errors, setErrors] = useState<{ name?: string; sizes?: string }>({});

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const err = { name: name.trim() ? undefined : 'Enter the category name.', sizes: sizes.length ? undefined : 'Add at least one size.' };
    setErrors(err);
    if (err.name || err.sizes) return;
    if (await attempt(() => create.mutateAsync({ name, sizes }), `${name.trim()} added`)) {
      setName('');
      setSizes([]);
    }
  };

  return (
    <Card className="h-fit p-5 lg:sticky lg:top-24">
      <h2 className="text-2xl font-medium">New category</h2>
      <p className="mt-1 text-sm text-ink-mute">Products added to it choose from these sizes.</p>
      <div className="mt-4 flex items-center gap-3 rounded-2xl bg-paper-2 p-3">
        <CategoryArt category={{ name }} className="size-16 shrink-0" rounded="rounded-xl" />
        <p className="text-xs text-ink-mute">{name.trim() ? 'Retailers see this drawing. You can choose another after adding it.' : 'The drawing follows the name as you type.'}</p>
      </div>
      <form onSubmit={submit} noValidate className="mt-4 space-y-4">
        <Field label="Name" htmlFor="cname" error={errors.name}>
          <Input id="cname" value={name} maxLength={80} placeholder="The kind of garment" invalid={!!errors.name} onChange={(e) => { setName(e.target.value); setErrors((v) => ({ ...v, name: undefined })); }} />
        </Field>
        <Field label="Sizes (required)" htmlFor="csizes" error={errors.sizes} hint="Type each size and press Enter. Kept smallest first.">
          <TagInput id="csizes" values={sizes} maxLength={20} invalid={!!errors.sizes} placeholder="Type one size, then Enter or +"
            onChange={(v) => { setSizes(sortSizes(v)); setErrors((x) => ({ ...x, sizes: undefined })); }} />
        </Field>
        <Button type="submit" className="w-full" loading={create.isPending} icon={<Plus className="size-4" />}>Add category</Button>
      </form>
    </Card>
  );
}

function CategoryCard({ t }: { t: Trade }) {
  const { rename, remove, setSizes } = useTradeMutations();
  const [editing, setEditing] = useState(false);
  const [newName, setNewName] = useState(t.name);
  const [draft, setDraft] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [drawing, setDrawing] = useState(false);

  const saveSizes = (next: string[]) => attempt(() => setSizes.mutateAsync({ id: t.id, sizes: sortSizes(next) }));

  const addSize = async (e: FormEvent) => {
    e.preventDefault();
    const parts = draft.split(',').map((s) => s.trim().replace(/\s+/g, ' ').slice(0, 20)).filter(Boolean)
      .filter((s) => !t.sizes.some((x) => x.toLowerCase() === s.toLowerCase()));
    if (!parts.length) return setDraft('');
    if (await saveSizes([...t.sizes, ...parts])) setDraft('');
  };

  const dropSize = (s: string) => {
    if (t.sizes.length <= 1) return toast.error('A category needs at least one size');
    saveSizes(t.sizes.filter((x) => x !== s));
  };

  return (
    <Card className="group p-5">
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => setDrawing(true)} aria-label={`Change the drawing for ${t.name}`} title="Change the drawing" className="mr-1 shrink-0 rounded-xl transition hover:-rotate-2 hover:shadow-[var(--shadow-lift)]">
          <CategoryArt category={t} className="size-14" rounded="rounded-xl" />
        </button>
        {editing ? (
          <form className="flex flex-1 gap-1" onSubmit={async (e) => { e.preventDefault(); if (await attempt(() => rename.mutateAsync({ id: t.id, name: newName }))) setEditing(false); }}>
            <input autoFocus value={newName} maxLength={80} onChange={(e) => setNewName(e.target.value)} aria-label="Category name" className="h-10 min-w-0 flex-1 rounded-lg border border-indigo bg-card px-3 font-display text-lg focus:outline-none" />
            <button type="submit" aria-label="Save name" className="grid size-10 place-items-center rounded-lg text-leaf hover:bg-leaf-100"><Check className="size-4" /></button>
            <button type="button" aria-label="Cancel" onClick={() => { setEditing(false); setNewName(t.name); }} className="grid size-10 place-items-center rounded-lg text-ink-mute hover:bg-paper-2"><X className="size-4" /></button>
          </form>
        ) : (
          <>
            <h3 className="min-w-0 flex-1 truncate font-display text-xl font-medium">{t.name}</h3>
            <button aria-label={`Rename ${t.name}`} title="Rename" onClick={() => setEditing(true)} className="tap grid size-9 place-items-center rounded-lg text-ink-mute transition hover:bg-paper-2 hover:text-ink"><Pencil className="size-4" /></button>
            <button aria-label={`Delete ${t.name}`} title="Delete category" onClick={() => setConfirm(true)} className="tap grid size-9 place-items-center rounded-lg text-ink-mute transition hover:bg-madder-100 hover:text-madder"><Trash2 className="size-4" /></button>
          </>
        )}
      </div>

      <p className="label-caps mt-3 mb-2">Sizes</p>
      <div className="flex flex-wrap items-center gap-1.5">
        <AnimatePresence initial={false}>
          {t.sizes.map((s) => (
            <motion.span key={s} layout initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.8 }}
              className="inline-flex items-center gap-1 rounded-full bg-indigo-100 py-1 pr-1 pl-3 text-[13px] font-semibold text-indigo">
              {s}
              <button type="button" onClick={() => dropSize(s)} aria-label={`Remove size ${s}`} title="Remove size" className="tap grid size-5 place-items-center rounded-full hover:bg-indigo hover:text-paper">
                <X className="size-3" />
              </button>
            </motion.span>
          ))}
        </AnimatePresence>
        <form onSubmit={addSize} className="flex items-center">
          <input value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={60} placeholder="+ Add size" aria-label={`Add a size to ${t.name}`}
            className="h-8 w-28 rounded-full border border-dashed border-line-strong bg-transparent px-3 text-[13px] focus:border-indigo focus:outline-none" />
          {draft.trim() && <button type="submit" aria-label="Add size" className="ml-1 tap grid size-8 place-items-center rounded-full bg-indigo text-paper"><Plus className="size-4" /></button>}
        </form>
      </div>

      {drawing && <DrawingPicker category={t} onClose={() => setDrawing(false)} />}
      <Confirm open={confirm} onClose={() => setConfirm(false)} loading={remove.isPending} title={`Delete ${t.name}?`} confirmLabel="Delete category"
        body="Only a category with no products in it can be deleted. Move or delete its products first."
        onConfirm={async () => { if (await attempt(() => remove.mutateAsync(t.id), `${t.name} deleted`)) setConfirm(false); }} />
    </Card>
  );
}
