import { Product } from '../types';

/**
 * Standard Code-128 bar/space width patterns for values 0..106.
 * Each pattern encodes 3 bars and 3 spaces (11 modules total),
 * except STOP (value 106) which has 7 elements (13 modules total).
 */
export const CODE128_PATTERNS: readonly string[] = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312',
  '132212', '221213', '221312', '231212', '112232', '122132', '122231', '113222',
  '123122', '123221', '223211', '221132', '221231', '213212', '223112', '312131',
  '311222', '321122', '321221', '312212', '322112', '322211', '212123', '212321',
  '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121',
  '313121', '211331', '231131', '213113', '213311', '213131', '311123', '311321',
  '331121', '312113', '312311', '332111', '314111', '221411', '431111', '111224',
  '111422', '121124', '121421', '141122', '141221', '112214', '112412', '122114',
  '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112',
  '421211', '212141', '214121', '412121', '111143', '111341', '131141', '114113',
  '114311', '411113', '411311', '113141', '114131', '311141', '411131', '211412',
  '211214', '211232', '2331112',
];

const START_CODE_B = 104;
const STOP_CODE = 106;

/**
 * Sanitizes any product code/SKU to printable ASCII 32..126 supported by Code-128 Set B.
 */
export function sanitizeCode128Text(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/[^\x20-\x7E]/g, '-')
    .slice(0, 48);
  return cleaned || 'PS0001';
}

/**
 * Resolves the best scannable value for a product sticker:
 * explicit barcode -> SKU -> deterministic compact product ID.
 */
export function resolveProductBarcodeValue(product: Pick<Product, 'id' | 'barcode' | 'sku'>): string {
  const candidate =
    product.barcode?.trim() ||
    product.sku?.trim() ||
    product.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 12).toUpperCase() ||
    'PS0001';
  return sanitizeCode128Text(candidate);
}

/**
 * Encodes text using Code-128 Set B (Start B + ASCII offsets + Mod-103 Checksum + Stop).
 */
export function encodeCode128B(rawText: string): {
  encodedText: string;
  values: number[];
  bars: number[];
  totalModules: number;
} {
  const encodedText = sanitizeCode128Text(rawText);
  const dataValues: number[] = [];

  for (let i = 0; i < encodedText.length; i++) {
    const code = encodedText.charCodeAt(i) - 32;
    dataValues.push(Math.max(0, Math.min(94, code)));
  }

  let checksum = START_CODE_B;
  dataValues.forEach((val, index) => {
    checksum += val * (index + 1);
  });
  const checkDigit = checksum % 103;

  const fullValues = [START_CODE_B, ...dataValues, checkDigit, STOP_CODE];
  const bars: number[] = [];

  for (const v of fullValues) {
    const pattern = CODE128_PATTERNS[v];
    for (let j = 0; j < pattern.length; j++) {
      bars.push(Number(pattern[j]));
    }
  }

  const totalModules = bars.reduce((sum, w) => sum + w, 0);
  return { encodedText, values: fullValues, bars, totalModules };
}

export interface BarcodeBarRect {
  x: number;
  width: number;
}

/**
 * Converts a Code-128 bar-width sequence into SVG `<rect>` x/width coordinates
 * including quiet zones on both ends.
 */
export function buildCode128Rects(
  rawText: string,
  quietZoneModules = 8
): {
  encodedText: string;
  viewBoxWidth: number;
  rects: BarcodeBarRect[];
} {
  const { encodedText, bars, totalModules } = encodeCode128B(rawText);
  const rects: BarcodeBarRect[] = [];
  let cursor = quietZoneModules;

  for (let i = 0; i < bars.length; i++) {
    const w = bars[i];
    // Even indices are dark bars; odd indices are white spaces
    if (i % 2 === 0) {
      rects.push({ x: cursor, width: w });
    }
    cursor += w;
  }

  return {
    encodedText,
    viewBoxWidth: totalModules + quietZoneModules * 2,
    rects,
  };
}
