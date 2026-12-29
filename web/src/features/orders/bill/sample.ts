import type { OrderItem } from '../../../lib/types';
import { billRows, type BillData, type ProductInfo } from './data';

/** A made-up order for the tests: `designs` products, each in a few sizes. */
export function sampleBill(designs = 3, over: Partial<BillData['order']> = {}): BillData {
  const kinds = [
    { trade: 'Vests', name: 'Cotton Rib Vest', sizes: ['80', '85', '90', '95'] },
    { trade: 'Briefs', name: 'Classic Brief', sizes: ['S', 'M', 'L', 'XL'] },
    { trade: 'Night suits', name: 'Printed Night Suit', sizes: ['M', 'L', 'XL', 'XXL'] },
  ];
  const products = new Map<string, ProductInfo>();
  const items: OrderItem[] = [];
  for (let d = 0; d < designs; d++) {
    const kind = kinds[d % kinds.length]!;
    const id = `p${d}`;
    products.set(id, { id, sizes: kind.sizes, trade: { name: kind.trade } });
    kind.sizes.slice(0, 3).forEach((size, k) => items.push({
      id: `${id}-${size}`, order_id: 'o1', product_id: id, pack_id: null,
      product_name: `${kind.name} ${d + 1}`, company_name: d % 2 ? 'Sample Knits' : 'Example Mills', sku: null, image_path: null,
      pack_label: size, composition: [{ size, qty: 6 }], pieces_per_pack: 6, packs: k + 1, line_pieces: 6 * (k + 1),
    } as OrderItem));
  }
  const rows = billRows(items, products);
  return {
    order: {
      id: 'o1', order_number: 1042, retailer_id: 'r1', status: 'placed', note: 'Please pack the vests separately.',
      retailer_name: 'Sample Owner', shop_name: 'Sample Garments', retailer_phone: '+919800000000', city: 'Pune',
      total_pieces: rows.reduce((s, r) => s + r.pieces, 0), cancel_reason: null, completed_at: null, cancelled_at: null,
      created_at: '2026-12-29T09:30:00Z', items, ...over,
    },
    rows,
    buyer: { full_name: 'Sample Owner', shop_name: 'Sample Garments', phone: '+919800000000', email: 'shop@example.test', gst_number: '27ABCDE1234F1Z5', area: 'Main Road', city: 'Pune', state: 'Maharashtra' },
    history: { position: 3, total: 3, completed: 2, packs: 148 },
  };
}
