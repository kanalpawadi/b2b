import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AnimatePresence, motion, Reorder } from 'motion/react';
import clsx from 'clsx';
import { Building2, Check, ImagePlus, Link2, Plus, Star, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { useCompany, useDeleteProduct, useProduct, useSaveProduct, useTrades } from '../../lib/queries';
import { friendlyError, isWebUrl } from '../../lib/supabase';
import { removeProductImages, uploadProductImage } from '../../lib/images';
import { Button, Card, Confirm, Empty, Field, Input, PageHeader, Select, Skeleton, Spinner, TextArea, Toggle } from '../../components/ui';
import { Page } from '../../components/motion';
import { Breadcrumbs } from '../../components/Breadcrumbs';
import { CompanyLogo } from '../../components/CompanyLogo';
import { TagInput } from '../../components/TagInput';
import { ProductImage } from '../catalogue/Swatch';
import type { ProductWithRefs } from '../../lib/types';

const NEW_TRADE = '__new__';
const MAX_IMAGES = 8;
const SIZE_HINTS = ['S', 'M', 'L', 'XL', 'XXL', '80', '85', '90', '95', '100', 'Free Size'];

type Errors = Partial<Record<'name' | 'trade' | 'catSizes' | 'sizes' | 'images' | 'pack_of' | 'mrp', string>>;


export function ProductFormPage() {
  const { companyId, productId } = useParams();
  const company = useCompany(companyId);
  const product = useProduct(productId);

  if (company.isPending || (productId && product.isPending)) {
    return <Page><Skeleton className="mb-6 h-10 w-64" /><Skeleton className="h-[480px]" /></Page>;
  }
  if (!company.data || (productId && (!product.data || product.data.company_id !== companyId))) {
    return (
      <Page>
        <Empty icon={<Building2 className="size-7" />} title={productId ? 'Product not found' : 'Company not found'} body="It may have been removed."
          action={<Link to="/admin/companies"><Button variant="outline">All companies</Button></Link>} />
      </Page>
    );
  }
  return <ProductForm key={productId ?? 'new'} companyId={company.data.id} companyName={company.data.name} companyLogo={company.data.logo_path} product={product.data ?? null} />;
}

function ProductForm({ companyId, companyName, companyLogo, product }: { companyId: string; companyName: string; companyLogo: string | null; product: ProductWithRefs | null }) {
  const navigate = useNavigate();
  const trades = useTrades();
  const save = useSaveProduct();
  const del = useDeleteProduct();
  const fileRef = useRef<HTMLInputElement>(null);
  const storageKey = useMemo(() => product?.id ?? crypto.randomUUID(), [product]);
  const back = `/admin/companies/${companyId}`;

  const [f, setF] = useState({
    name: product?.name ?? '',
    tradeId: product?.trade_id ?? '',
    newTrade: '',
    packOf: product?.pack_of ? String(product.pack_of) : '',
    mrp: product?.mrp != null ? String(product.mrp) : '',
    description: product?.description ?? '',
    isActive: product?.is_active ?? true,
  });
  const [colours, setColours] = useState<string[]>(product?.colours ?? []);
  /** Sizes typed for a new category (or for an older category that has none saved). */
  const [typedSizes, setTypedSizes] = useState<string[]>([]);
  const [sizes, setSizes] = useState<string[]>(product?.sizes ?? []);
  const [images, setImages] = useState<string[]>(product?.image_paths ?? []);
  const [urlDraft, setUrlDraft] = useState('');
  const [uploading, setUploading] = useState(0);
  const [errors, setErrors] = useState<Errors>({});
  const [confirmDelete, setConfirmDelete] = useState(false);
  const uploaded = useRef<string[]>([]);

  const isNew = f.tradeId === NEW_TRADE;
  const trade = trades.data?.find((t) => t.id === f.tradeId);
  /** The category already has sizes saved: pick from them, nothing to type. */
  const hasSaved = !isNew && !!trade && trade.sizes.length > 0;
  const askSizes = isNew || (!!trade && !hasSaved);

  /** Every size this category comes in, in its saved order. */
  const options = useMemo(() => {
    const base = hasSaved ? trade!.sizes : askSizes ? typedSizes : [];
    // An older product may use a size the category list doesn't have yet.
    const extra = product && product.trade_id === f.tradeId
      ? product.sizes.filter((s) => !base.some((b) => b.toLowerCase() === s.toLowerCase()))
      : [];
    return [...base, ...extra];
  }, [hasSaved, askSizes, trade, typedSizes, product, f.tradeId]);

  // A brand-new company has no categories yet: start on "new category".
  useEffect(() => {
    if (!product && trades.data && !trades.data.length) setF((v) => ({ ...v, tradeId: NEW_TRADE }));
  }, [trades.data, product]);

  const set = (patch: Partial<typeof f>, clear?: keyof Errors) => {
    setF((v) => ({ ...v, ...patch }));
    if (clear) setErrors((v) => ({ ...v, [clear]: undefined }));
  };

  const chooseTrade = (id: string) => {
    set({ tradeId: id }, 'trade');
    setErrors((v) => ({ ...v, sizes: undefined, catSizes: undefined }));
    const t = trades.data?.find((x) => x.id === id);
    if (product && id === product.trade_id) setSizes(product.sizes);
    else if (t?.sizes.length) setSizes(t.sizes); // start with every size ticked
    else setSizes(typedSizes);
  };

  const onTypedSizes = (next: string[]) => {
    const added = next.filter((s) => !typedSizes.includes(s));
    setSizes((cur) => [...cur.filter((s) => next.includes(s) || !typedSizes.includes(s)), ...added]);
    setTypedSizes(next);
    setErrors((e) => ({ ...e, catSizes: undefined, sizes: undefined }));
  };

  const toggleSize = (s: string) => {
    setSizes((cur) => (cur.includes(s) ? cur.filter((x) => x !== s) : [...cur, s]));
    setErrors((e) => ({ ...e, sizes: undefined }));
  };

  const addUrl = () => {
    const u = urlDraft.trim();
    if (!u) return;
    if (!/^https?:\/\/\S+$/i.test(u)) return setErrors({ ...errors, images: 'Enter a full web address starting with http:// or https://' });
    if (images.includes(u)) return setUrlDraft('');
    if (images.length >= MAX_IMAGES) return setErrors({ ...errors, images: `Up to ${MAX_IMAGES} images.` });
    setImages([...images, u]);
    setUrlDraft('');
    setErrors({ ...errors, images: undefined });
  };

  const onFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    const list = [...files].slice(0, MAX_IMAGES - images.length);
    setUploading((n) => n + list.length);
    for (const file of list) {
      try {
        const path = await uploadProductImage(storageKey, file);
        uploaded.current.push(path);
        setImages((imgs) => [...imgs, path]);
      } catch (e) {
        toast.error(friendlyError(e));
      } finally {
        setUploading((n) => n - 1);
      }
    }
  };

  const chosen = options.filter((s) => sizes.includes(s));
  const mrp = Number(f.mrp);

  const validate = (): Errors => {
    const e: Errors = {};
    if (!f.name.trim()) e.name = 'Enter the product name.';
    if (!f.tradeId) e.trade = 'Choose a category.';
    else if (isNew && !f.newTrade.trim()) e.trade = 'Type the new category’s name.';
    if (askSizes && !typedSizes.length) e.catSizes = 'Add the sizes this category comes in.';
    else if (f.tradeId && !chosen.length) e.sizes = 'Choose at least one size.';
    if (!/^\d+(\.\d{1,2})?$/.test(f.mrp.trim()) || !(mrp > 0) || mrp >= 10_000_000) e.mrp = 'Enter the MRP in rupees, e.g. 249.';
    if (!/^\d+$/.test(f.packOf.trim()) || Number(f.packOf) < 1 || Number(f.packOf) > 999) e.pack_of = 'Enter a whole number of pieces, 1 to 999.';
    if (urlDraft.trim()) e.images = 'Press Add to include the image address you typed, or clear it.';
    return e;
  };

  const submit = (ev: FormEvent) => {
    ev.preventDefault();
    const e = validate();
    setErrors(e);
    if (Object.values(e).some(Boolean)) return toast.error('Check the highlighted fields');

    save.mutate({
      id: product?.id,
      input: {
        company_id: companyId,
        trade_id: isNew ? null : f.tradeId,
        trade_name: isNew ? f.newTrade.trim() : null,
        trade_sizes: askSizes ? typedSizes : [],
        name: f.name.trim(),
        mrp,
        description: f.description.trim(),
        colours, sizes: chosen, image_paths: images,
        pack_of: Number(f.packOf),
        is_active: f.isActive,
      },
    }, {
      onSuccess: () => {
        removeProductImages((product?.image_paths ?? []).filter((p) => !images.includes(p)));
        toast.success(product ? 'Product updated' : 'Product added', { description: product ? undefined : 'Retailers have been notified.' });
        navigate(back);
      },
      onError: (err) => {
        const msg = friendlyError(err);
        if (/already exists/i.test(msg)) setErrors({ name: msg });
        toast.error(msg);
      },
    });
  };

  const cancel = () => {
    // Photos uploaded during this visit and never saved shouldn't linger in storage.
    removeProductImages(uploaded.current.filter((p) => !(product?.image_paths ?? []).includes(p)));
    navigate(back);
  };

  const legacyPacks = product?.packs.some((k) => k.composition.length > 1);
  const canAddImage = images.length + uploading < MAX_IMAGES;
  const actions = <Actions product={product} saving={save.isPending} uploading={uploading > 0} onDelete={() => setConfirmDelete(true)} onCancel={cancel} />;

  return (
    <Page>
      <Breadcrumbs back={back} items={[{ label: 'Companies', to: '/admin/companies' }, { label: companyName, to: back }, { label: product ? product.name : 'Add product' }]} />
      <PageHeader eyebrow={product ? 'Edit product' : 'New product'} title={product ? product.name : <>Add a <em className="text-indigo">product</em></>}>
        <span className="flex items-center gap-2 text-sm font-semibold text-ink-soft">
          <CompanyLogo path={companyLogo} name={companyName} className="size-9 rounded-xl" /> {companyName}
        </span>
      </PageHeader>

      {legacyPacks && (
        <Card className="mb-6 border-marigold bg-marigold-100 p-4 text-sm text-[#6d470c]">
          This product was set up with mixed-size packs. Saving switches it to one pack of <b>{f.packOf || 'N'}</b> pieces per size. Past orders keep their details.
        </Card>
      )}

      <form onSubmit={submit} noValidate className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,400px)]">
        {/* Left: where it sits and how it's sold. */}
        <Card className="space-y-6 p-5 sm:p-6">
          <Field label="Category" htmlFor="ptrade" error={errors.trade} hint={`The section retailers find it under in ${companyName}.`}>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Select id="ptrade" value={f.tradeId} onChange={(e) => chooseTrade(e.target.value)} className="sm:max-w-64">
                <option value="">Choose…</option>
                {trades.data?.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                <option value={NEW_TRADE}>+ New category…</option>
              </Select>
              <AnimatePresence>
                {isNew && (
                  <motion.div initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }} className="flex-1">
                    <Input autoFocus value={f.newTrade} maxLength={80} placeholder="New category name, e.g. Vests" aria-label="New category name" invalid={!!errors.trade} onChange={(e) => set({ newTrade: e.target.value }, 'trade')} />
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </Field>

          <AnimatePresence initial={false}>
            {askSizes && (
              <motion.div key="catsizes" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
                <Field label={isNew ? 'Size (required)' : `Sizes in ${trade?.name ?? 'this category'}`} htmlFor="pcatsizes" error={errors.catSizes}
                  hint={isNew
                    ? 'Type each size and press Enter: S, XL, 85, 90 cm, Free Size… Saved with the category for every product added to it later.'
                    : 'This category has no sizes saved yet. Add them once and they’re kept for every product in it.'}>
                  <TagInput id="pcatsizes" values={typedSizes} maxLength={20} invalid={!!errors.catSizes} placeholder="Type a size and press Enter" suggestions={SIZE_HINTS} onChange={onTypedSizes} />
                </Field>
              </motion.div>
            )}
          </AnimatePresence>

          <Field label="Sizes for this product" error={errors.sizes}
            hint={!f.tradeId ? 'Choose a category to see its sizes.' : options.length ? 'Tap to include or leave out. Each size is ordered in its own pack.' : 'Sizes you add above appear here.'}>
            {options.length > 0 && (
              <div role="group" aria-label="Sizes for this product" className="flex flex-wrap gap-2">
                {options.map((s) => {
                  const on = sizes.includes(s);
                  return (
                    <motion.button key={s} type="button" layout onClick={() => toggleSize(s)} aria-pressed={on} whileTap={{ scale: 0.94 }}
                      className={clsx('inline-flex h-10 items-center gap-1.5 rounded-full border px-4 text-sm font-semibold transition-colors',
                        on ? 'border-indigo bg-indigo text-paper' : 'border-line-strong bg-card text-ink-soft hover:border-indigo hover:text-indigo')}>
                      {on && <Check className="size-3.5" />}{s}
                    </motion.button>
                  );
                })}
              </div>
            )}
          </Field>

          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Pack of (pieces)" htmlFor="ppack" error={errors.pack_of}>
              <Input id="ppack" inputMode="numeric" value={f.packOf} invalid={!!errors.pack_of} placeholder="e.g. 6" onChange={(e) => set({ packOf: e.target.value.replace(/\D/g, '') }, 'pack_of')} />
            </Field>
          </div>

          <Field label="Colours" htmlFor="pcolours" hint="Optional. Type each colour and press Enter.">
            <TagInput id="pcolours" values={colours} onChange={setColours} placeholder="e.g. White, Black, Skin, Navy" />
          </Field>

          {product && <Toggle checked={f.isActive} onChange={(v) => set({ isActive: v })} label={f.isActive ? 'Live — retailers can order it' : 'Hidden from retailers'} />}

          <div className="hidden flex-wrap items-center gap-2 border-t border-line pt-5 lg:flex">{actions}</div>
        </Card>

        {/* Right: the product itself — photo, then name, MRP and description. */}
        <Card className="space-y-5 p-5 sm:p-6 lg:sticky lg:top-24 lg:self-start">
          <div>
            <button type="button" onClick={() => canAddImage && fileRef.current?.click()}
              className="relative block w-full overflow-hidden rounded-2xl" aria-label={images.length ? 'Add another photo' : 'Upload a photo'}>
              <ProductImage path={images[0]} name={f.name || 'Product'} className="aspect-[4/5] w-full" />
              {!images.length && (
                <span className="absolute inset-x-3 bottom-3 flex items-center justify-center gap-2 rounded-xl bg-card/95 py-2.5 text-sm font-semibold text-ink">
                  {uploading ? <Spinner className="size-4" /> : <ImagePlus className="size-4" />} Upload a photo
                </span>
              )}
              {images.length > 0 && (
                <span className="absolute bottom-3 left-3 inline-flex items-center gap-1 rounded-full bg-card/95 px-2.5 py-1 text-[11px] font-bold">
                  <Star className="size-3 fill-marigold text-marigold" />Cover
                </span>
              )}
            </button>
            <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={(e) => { onFiles(e.target.files); e.target.value = ''; }} />

            {images.length > 0 && (
              <Reorder.Group axis="x" values={images} onReorder={setImages} className="no-scrollbar mt-3 flex gap-2 overflow-x-auto pb-1">
                {images.map((path) => (
                  <Reorder.Item key={path} value={path} className="relative shrink-0 cursor-grab active:cursor-grabbing" title={isWebUrl(path) ? path : 'Uploaded photo'}>
                    <ProductImage path={path} name={f.name || 'Photo'} className="h-20 w-16" rounded="rounded-lg" />
                    <button type="button" onClick={() => setImages(images.filter((x) => x !== path))} aria-label="Remove image" className="absolute top-1 right-1 grid size-5 place-items-center rounded-full bg-ink/70 text-white">
                      <X className="size-3" />
                    </button>
                  </Reorder.Item>
                ))}
                {canAddImage && (
                  <button type="button" onClick={() => fileRef.current?.click()} aria-label="Upload another photo"
                    className="grid h-20 w-16 shrink-0 place-items-center rounded-lg border border-dashed border-line-strong text-ink-mute hover:border-indigo hover:text-indigo">
                    {uploading ? <Spinner className="size-4" /> : <Plus className="size-4" />}
                  </button>
                )}
              </Reorder.Group>
            )}

            <div className="mt-3 flex gap-2">
              <div className="min-w-0 flex-1">
                <Input id="purl" type="url" value={urlDraft} invalid={!!errors.images} placeholder="…or paste an image address" aria-label="Image URL" className="h-10"
                  onChange={(e) => { setUrlDraft(e.target.value); setErrors((v) => ({ ...v, images: undefined })); }}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addUrl(); } }} />
              </div>
              <Button type="button" variant="outline" size="sm" icon={<Link2 className="size-4" />} onClick={addUrl} disabled={!urlDraft.trim()}>Add</Button>
            </div>
            {errors.images
              ? <p className="mt-1.5 text-[13px] font-medium text-madder">{errors.images}</p>
              : <p className="mt-1.5 text-[12.5px] text-ink-mute">Optional. Up to {MAX_IMAGES}; drag to reorder — the first is the cover.</p>}
          </div>

          <Field label="Product name" htmlFor="pname" error={errors.name}>
            <Input id="pname" value={f.name} maxLength={120} invalid={!!errors.name} placeholder="e.g. Men’s Cotton Rib Vest" onChange={(e) => set({ name: e.target.value }, 'name')} />
          </Field>

          <Field label="MRP" htmlFor="pmrp" error={errors.mrp} hint="Price printed on the piece, in rupees.">
            <Input id="pmrp" prefix="₹" inputMode="decimal" value={f.mrp} invalid={!!errors.mrp} placeholder="e.g. 249"
              onChange={(e) => set({ mrp: e.target.value.replace(/[^\d.]/g, '') }, 'mrp')} />
          </Field>

          <Field label="Description" htmlFor="pdesc" hint="Optional. Fabric, fit, anything retailers should know.">
            <TextArea id="pdesc" value={f.description} maxLength={2000} placeholder="e.g. 100% combed cotton, ribbed, tagless neck" onChange={(e) => set({ description: e.target.value })} />
          </Field>
        </Card>

        <div className="flex flex-wrap items-center gap-2 lg:hidden">{actions}</div>
      </form>

      <Confirm open={confirmDelete} onClose={() => setConfirmDelete(false)} loading={del.isPending} title="Delete this product?" confirmLabel="Delete product"
        body="Past orders keep their copy of it. If you only want to stop selling it, switch it to Hidden instead."
        onConfirm={() => product && del.mutate(product.id, {
          onSuccess: () => { removeProductImages(product.image_paths); toast.success('Product deleted'); navigate(back); },
          onError: (e) => toast.error(friendlyError(e)),
        })} />
    </Page>
  );
}

function Actions({ product, saving, uploading, onDelete, onCancel }: {
  product: ProductWithRefs | null; saving: boolean; uploading: boolean; onDelete: () => void; onCancel: () => void;
}) {
  return (
    <>
      {product && <Button type="button" variant="ghost" className="text-madder" icon={<Trash2 className="size-4" />} onClick={onDelete}>Delete</Button>}
      <div className="flex-1" />
      <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
      <Button type="submit" loading={saving} disabled={uploading} icon={!product ? <Plus className="size-4" /> : undefined}>{product ? 'Save changes' : 'Add product'}</Button>
    </>
  );
}
