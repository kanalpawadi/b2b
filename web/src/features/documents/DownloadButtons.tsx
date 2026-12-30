import { useState } from 'react';
import { FileSpreadsheet, FileText } from 'lucide-react';
import { toast } from 'sonner';
import { friendlyError } from '../../lib/supabase';
import { isStaleBuildError, reloadForNewVersion } from '../../lib/staleBuild';
import { Button } from '../../components/ui';
import type { BillData } from '../orders/bill/data';
import type { Report } from './report';

type Kind = 'pdf' | 'excel';
type Source = { bill: () => Promise<BillData>; report?: never } | {
  report: () => Report;
  /** When Excel gets a different layout from the PDF. */
  sheet?: () => Promise<Report>;
  bill?: never;
};

const saveBill = { pdf: () => import('../orders/bill/pdf').then((m) => m.downloadBillPdf), excel: () => import('../orders/bill/excel').then((m) => m.downloadBillExcel) };
const saveReport = { pdf: () => import('./reportPdf').then((m) => m.downloadReportPdf), excel: () => import('./reportExcel').then((m) => m.downloadReportExcel) };

/** Downloads a bill or a list as PDF or Excel. For the office only: never put this on a retailer's screen. */
export function DownloadButtons({ name = '', disabled, ...source }: { name?: string; disabled?: boolean } & Source) {
  const [busy, setBusy] = useState<Kind | null>(null);

  const run = async (kind: Kind) => {
    setBusy(kind);
    try {
      if (source.bill) {
        const [data, save] = await Promise.all([source.bill(), saveBill[kind]()]);
        await save(data);
      } else {
        const [report, save] = await Promise.all([kind === 'excel' && source.sheet ? source.sheet() : source.report(), saveReport[kind]()]);
        await save(report);
      }
      toast.success(kind === 'pdf' ? 'PDF downloaded' : 'Excel file downloaded');
    } catch (e) {
      // The app was updated while this tab was open: load the new version on this page.
      if (isStaleBuildError(e) && reloadForNewVersion(window.location.pathname + window.location.search)) {
        toast.message('The app was just updated. Loading the new version…', { description: 'Tap the button again once it opens.' });
        return;
      }
      toast.error(`Couldn’t make the file. ${friendlyError(e)}`);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex gap-2">
      <Button variant="outline" size="sm" loading={busy === 'pdf'} disabled={disabled || !!busy} icon={<FileText className="size-4 text-madder" />} onClick={() => run('pdf')}>{name} PDF</Button>
      <Button variant="outline" size="sm" loading={busy === 'excel'} disabled={disabled || !!busy} icon={<FileSpreadsheet className="size-4 text-leaf" />} onClick={() => run('excel')}>{name} Excel</Button>
    </div>
  );
}
