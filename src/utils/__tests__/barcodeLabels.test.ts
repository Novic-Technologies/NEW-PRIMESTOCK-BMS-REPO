import { describe, expect, it } from 'vitest';
import {
  buildCode128Rects,
  encodeCode128B,
  resolveProductBarcodeValue,
} from '../barcodeLabels';

describe('Code-128B Barcode Label Generator', () => {
  it('encodes Code-128B with Start B (104), modulo-103 checksum, and Stop (106)', () => {
    const res = encodeCode128B('SKU-101');
    expect(res.encodedText).toBe('SKU-101');
    // Start B + 7 data chars + 1 check digit + Stop = 10 symbols
    expect(res.values).toHaveLength(10);
    expect(res.values[0]).toBe(104);
    expect(res.values[res.values.length - 1]).toBe(106);

    // Each regular symbol has 11 modules, Stop has 13 => 9*11 + 13 = 112 modules
    expect(res.totalModules).toBe(112);

    // Every bar sequence ends cleanly with a dark bar at even index
    expect(res.bars.length % 2).toBe(1);
  });

  it('builds deterministic SVG bar rectangles bounded inside viewBox with quiet zones', () => {
    const built = buildCode128Rects('600123456789', 8);
    expect(built.rects.length).toBeGreaterThan(20);
    expect(built.rects[0].x).toBe(8);
    const lastRect = built.rects[built.rects.length - 1];
    expect(lastRect.x + lastRect.width).toBe(built.viewBoxWidth - 8);
  });

  it('prefers barcode, falls back to SKU, then sanitized product ID', () => {
    expect(
      resolveProductBarcodeValue({ id: 'abc-12345', barcode: '6123456', sku: 'SK-1' })
    ).toBe('6123456');
    expect(
      resolveProductBarcodeValue({ id: 'abc-12345', barcode: '', sku: 'DRINK-500ML' })
    ).toBe('DRINK-500ML');
    expect(resolveProductBarcodeValue({ id: 'p998877665544' })).toBe('P99887766554');
  });
});
