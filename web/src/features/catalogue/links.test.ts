import { describe, expect, it } from 'vitest';
import { announcementLink, catalogueLink } from './links';

describe('catalogue addresses', () => {
  it('holds the filters and the open design, and nothing when there are none', () => {
    expect(catalogueLink()).toBe('/catalogue');
    expect(catalogueLink({ brand: 'b1', category: null })).toBe('/catalogue?brand=b1');
    expect(catalogueLink({ brand: 'b1', category: 't1', product: 'p1' })).toBe('/catalogue?brand=b1&category=t1&product=p1');
    expect(catalogueLink({ q: 'a & b' })).toBe('/catalogue?q=a+%26+b');
  });

  it('opens an update on what it is about', () => {
    expect(announcementLink({ company_id: 'b1', trade_id: 't1', product_id: 'p1' })).toBe('/catalogue?brand=b1&category=t1&product=p1');
    expect(announcementLink({ company_id: 'b1', trade_id: null, product_id: null })).toBe('/catalogue?brand=b1');
    expect(announcementLink({ company_id: null, trade_id: null, product_id: null })).toBeNull();
  });
});
