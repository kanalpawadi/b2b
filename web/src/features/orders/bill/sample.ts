import type { OrderItem, OrderWithItems } from '../../../lib/types';
import { billRows, orderDoc, type BillData, type ProductInfo } from './data';

const KINDS = [
  { trade: 'Vests', name: 'Cotton Rib Vest', sizes: ['80', '85', '90', '95'] },
  { trade: 'Briefs', name: 'Classic Brief', sizes: ['S', 'M', 'L', 'XL'] },
  { trade: 'Night suits', name: 'Printed Night Suit', sizes: ['M', 'L', 'XL', 'XXL'] },
];

/** A made-up order for the tests: `designs` products, each in a few sizes. */
export function sampleOrder(designs = 3, over: Partial<OrderWithItems> = {}): { order: OrderWithItems; products: Map<string, ProductInfo> } {
  const products = new Map<string, ProductInfo>();
  const items: OrderItem[] = [];
  for (let d = 0; d < designs; d++) {
    const kind = KINDS[d % KINDS.length]!;
    const id = `p${d}`;
    products.set(id, { id, sizes: kind.sizes, trade: { name: kind.trade } });
    kind.sizes.slice(0, 3).forEach((size, k) => items.push({
      id: `${id}-${size}`, order_id: 'o1', product_id: id, pack_id: null,
      product_name: `${kind.name} ${d + 1}`, company_name: d % 2 ? 'Sample Knits' : 'Example Mills', sku: null, image_path: null,
      pack_label: size, composition: [{ size, qty: 6 }], pieces_per_pack: 6, packs: k + 1, line_pieces: 6 * (k + 1),
    } as OrderItem));
  }
  return {
    products,
    order: {
      id: 'o1', order_number: 1042, retailer_id: 'r1', status: 'placed', note: 'Please pack the vests separately.',
      retailer_name: 'Sample Owner', shop_name: 'Sample Garments', retailer_phone: '+919800000000', city: 'Pune',
      total_pieces: items.reduce((s, i) => s + i.line_pieces, 0), cancel_reason: null, completed_at: null, cancelled_at: null,
      created_at: '2026-12-29T09:30:00Z', items, ...over,
    },
  };
}

export function sampleBill(designs = 3, over: Partial<OrderWithItems> = {}): BillData {
  const { order, products } = sampleOrder(designs, over);
  return {
    doc: orderDoc(order),
    rows: billRows(order.items, products),
    party: { name: 'Sample Garments', person: 'Sample Owner', address: 'Main Road, Pune, Maharashtra', phone: '+919800000000', gst: '27ABCDE1234F1Z5' },
    history: { position: 3, total: 3, completed: 2, packs: 148 },
  };
}
