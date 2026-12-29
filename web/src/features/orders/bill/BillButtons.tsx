import { useState } from 'react';
import { FileSpreadsheet, FileText } from 'lucide-react';
import { toast } from 'sonner';
import { friendlyError } from '../../../lib/supabase';
import { isStaleBuildError, reloadForNewVersion } from '../../../lib/staleBuild';
import { Button } from '../../../components/ui';

type Kind = 'pdf' | 'excel';

/** Downloads an order's bill. For the office only: never put this on a retailer's screen. */
export function BillButtons({ orderId }: { orderId: string }) {
  const [busy, setBusy] = useState<Kind | null>(null);

  const run = async (kind: Kind) => {
    setBusy(kind);
    try {
      const { loadBill } = await import('./data');
      const [data, save] = await Promise.all([
        loadBill(orderId),
        kind === 'pdf' ? import('./pdf').then((m) => m.downloadBillPdf) : import('./excel').then((m) => m.downloadBillExcel),
      ]);
      await save(data);
      toast.success(kind === 'pdf' ? 'PDF bill downloaded' : 'Excel bill downloaded');
    } catch (e) {
      // The app was updated while this tab was open: load the new version on this order's page.
      if (isStaleBuildError(e) && reloadForNewVersion(`/admin/orders/${orderId}`)) {
        toast.message('The app was just updated. Loading the new version…', { description: 'Tap the bill button again once it opens.' });
        return;
      }
      toast.error(`Couldn’t make the bill. ${friendlyError(e)}`);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex gap-2">
      <Button variant="outline" size="sm" loading={busy === 'pdf'} disabled={!!busy} icon={<FileText className="size-4 text-madder" />} onClick={() => run('pdf')}>Bill PDF</Button>
      <Button variant="outline" size="sm" loading={busy === 'excel'} disabled={!!busy} icon={<FileSpreadsheet className="size-4 text-leaf" />} onClick={() => run('excel')}>Bill Excel</Button>
    </div>
  );
}
