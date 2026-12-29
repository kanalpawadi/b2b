import { useState } from 'react';
import { toast } from 'sonner';
import { useEditShop } from '../../lib/officeQueries';
import type { DirectoryEntry } from '../../lib/types';
import { Button, Field, Input, Select, Sheet } from '../../components/ui';
import { STATES } from '../auth/states';
import { attempt } from './office/parts';

/** Corrects a retailer's shop details. Orders already placed keep the details they were placed with. */
export function ShopSheet({ shop: u, onClose, onSaved }: { shop: DirectoryEntry; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({
    shop_name: u.shop_name ?? '', full_name: u.full_name, phone: (u.phone ?? '').replace(/\D/g, '').replace(/^91(?=\d{10}$)/, ''),
    gst_number: u.gst_number ?? '', area: u.area ?? '', city: u.city ?? '', state: u.state ?? '',
  });
  const save = useEditShop();
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));

  const submit = async () => {
    if (f.shop_name.trim().length < 2) return toast.error('Enter the shop name');
    if (f.full_name.trim().length < 2) return toast.error('Enter the owner’s name');
    if (!/^[6-9]\d{9}$/.test(f.phone)) return toast.error('Enter a 10-digit Indian mobile number');
    if (f.city.trim().length < 2 || !f.state) return toast.error('Enter the city and state');
    if (f.gst_number.trim() && !/^\d{2}[A-Z0-9]{13}$/i.test(f.gst_number.trim())) return toast.error('A GSTIN has 15 characters and starts with 2 digits');
    if (await attempt(save.mutateAsync({ ...f, id: u.id }), 'Shop details saved')) { onSaved(); onClose(); }
  };

  return (
    <Sheet open onClose={onClose} title="Edit shop" footer={<Button className="w-full" loading={save.isPending} onClick={submit}>Save details</Button>}>
      <div className="space-y-4">
        <Field label="Shop name" htmlFor="s-shop"><Input id="s-shop" value={f.shop_name} maxLength={120} onChange={set('shop_name')} /></Field>
        <Field label="Owner’s name" htmlFor="s-name"><Input id="s-name" value={f.full_name} maxLength={80} onChange={set('full_name')} /></Field>
        <Field label="Mobile" htmlFor="s-phone"><Input id="s-phone" prefix="+91" inputMode="numeric" value={f.phone} maxLength={10} onChange={(e) => setF((x) => ({ ...x, phone: e.target.value.replace(/\D/g, '') }))} /></Field>
        <Field label="GSTIN (optional)" htmlFor="s-gst"><Input id="s-gst" value={f.gst_number} maxLength={15} className="uppercase" onChange={set('gst_number')} /></Field>
        <Field label="Area (optional)" htmlFor="s-area"><Input id="s-area" value={f.area} maxLength={120} onChange={set('area')} /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="City" htmlFor="s-city"><Input id="s-city" value={f.city} maxLength={80} onChange={set('city')} /></Field>
          <Field label="State" htmlFor="s-state">
            <Select id="s-state" value={f.state} onChange={set('state')}><option value="">Choose</option>{f.state && !STATES.includes(f.state) && <option>{f.state}</option>}{STATES.map((s) => <option key={s}>{s}</option>)}</Select>
          </Field>
        </div>
        <p className="text-xs text-ink-mute">The email is their sign-in, so only they can change it. Orders already placed keep the details they were placed with.</p>
      </div>
    </Sheet>
  );
}
