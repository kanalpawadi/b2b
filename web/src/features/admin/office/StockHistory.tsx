import { useState } from 'react';
import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { useStockMoves } from '../../../lib/officeQueries';
import { MOVE_LABEL, options, type StockProduct } from '../../../lib/stock';
import { dateTime, num } from '../../../lib/format';
import { Sheet, Skeleton } from '../../../components/ui';
import { DownloadButtons } from '../../documents/DownloadButtons';
import { movesReport } from '../../documents/report';
import { FilterSelect } from './parts';

const signed = (n: number) => (n > 0 ? `+${num(n)}` : n < 0 ? `−${num(-n)}` : '');

/** Every change to a product's stock: who, when, how many and why. Nothing here can be edited. */
export function StockHistory({ product, onClose }: { product: StockProduct; onClose: () => void }) {
  const moves = useStockMoves(product.id);
  const [size, setSize] = useState('');
  const rows = (moves.data ?? []).filter((m) => !size || m.size === size);
  return (
    <Sheet open onClose={onClose} wide title={<span className="font-display">{product.name}</span>}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <FilterSelect label="All sizes" value={size} onChange={setSize} options={options(moves.data ?? [], (m) => m.size, (m) => m.size)} />
        <DownloadButtons disabled={!rows.length} report={() => movesReport(rows, product.name, [product.company, size ? `Size ${size}` : 'All sizes'])} />
      </div>
      {moves.isPending ? <Skeleton className="h-64" /> : moves.isError ? (
        <p className="py-8 text-center text-sm text-ink-mute">Couldn’t load the history. <button className="font-semibold text-indigo hover:underline" onClick={() => moves.refetch()}>Try again</button></p>
      ) : !rows.length ? (
        <p className="py-8 text-center text-sm text-ink-mute">Nothing has happened yet. It starts with the opening stock.</p>
      ) : (
        <ol className="divide-y divide-line rounded-2xl border border-line bg-card">
          {rows.map((m) => (
            <li key={m.id} className="flex gap-3 px-4 py-3 text-sm">
              <span className="w-12 shrink-0 font-display text-base font-medium break-words">{m.size}</span>
              <span className="min-w-0 flex-1">
                <span className="font-semibold">{MOVE_LABEL[m.kind]}</span>
                {m.order_number && <> · {m.order_id ? <Link to={`/admin/orders/${m.order_id}`} className="font-semibold text-indigo hover:underline">#{m.order_number}</Link> : `#${m.order_number}`}</>}
                {m.reason && <span className="block break-words text-ink-soft">{m.reason}</span>}
                <span className="block text-xs text-ink-mute">{dateTime(m.created_at)}{m.actor_name && ` · ${m.actor_name}`}</span>
              </span>
              <span className="tabular shrink-0 text-right">
                <span className={clsx('block font-bold', (m.shelf_change || m.aside_change) < 0 ? 'text-madder' : 'text-leaf')}>{m.shelf_change ? signed(m.shelf_change) : `${signed(m.aside_change)} aside`}</span>
                <span className="block text-xs text-ink-mute">{num(m.on_shelf)} on shelf</span>
              </span>
            </li>
          ))}
        </ol>
      )}
      {moves.data?.length === 300 && <p className="mt-3 text-center text-xs text-ink-mute">The latest 300 changes.</p>}
    </Sheet>
  );
}
