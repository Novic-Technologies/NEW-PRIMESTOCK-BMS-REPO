import React, { useEffect, useMemo, useState } from 'react';
import { Printer, Plus, Trash2, Search, X, Barcode as BarcodeIcon, Layers } from 'lucide-react';
import { Product } from '../../types';
import { formatUGX } from '../../utils/format';
import { getEffectiveStock } from '../../utils/branchStock';
import { buildCode128Rects, resolveProductBarcodeValue } from '../../utils/barcodeLabels';
import { cn } from '../../lib/utils';

export type BarcodeLabelFormat = 'thermal_50x25' | 'thermal_40x30' | 'a4_24up';

interface LabelQueueItem {
  product: Product;
  copies: number;
}

interface BarcodeLabelPrintModalProps {
  isOpen: boolean;
  onClose: () => void;
  products: Product[];
  initialSelectedProducts?: Product[];
  businessName?: string;
  effectiveBranchId?: string | null;
}

const MAX_STICKERS_PER_BATCH = 300;

const Code128Svg: React.FC<{ value: string; className?: string }> = ({ value, className }) => {
  const { viewBoxWidth, rects } = useMemo(() => buildCode128Rects(value, 8), [value]);

  return (
    <svg
      viewBox={`0 0 ${viewBoxWidth} 36`}
      preserveAspectRatio="none"
      shapeRendering="crispEdges"
      className={cn('w-full bg-white block', className)}
      aria-label={`Barcode ${value}`}
      role="img"
    >
      <rect x={0} y={0} width={viewBoxWidth} height={36} fill="#FFFFFF" />
      {rects.map((bar, idx) => (
        <rect key={idx} x={bar.x} y={0} width={bar.width} height={36} fill="#000000" />
      ))}
    </svg>
  );
};

export const BarcodeLabelPrintModal: React.FC<BarcodeLabelPrintModalProps> = ({
  isOpen,
  onClose,
  products,
  initialSelectedProducts,
  businessName = 'PrimeStock Shop',
  effectiveBranchId = null,
}) => {
  const [format, setFormat] = useState<BarcodeLabelFormat>('thermal_50x25');
  const [showBusinessName, setShowBusinessName] = useState(true);
  const [showPrice, setShowPrice] = useState(true);
  const [showCodeText, setShowCodeText] = useState(true);
  const [showExpiry, setShowExpiry] = useState(true);
  const [pickerSearch, setPickerSearch] = useState('');
  const [queue, setQueue] = useState<LabelQueueItem[]>([]);

  useEffect(() => {
    if (!isOpen) return;
    if (initialSelectedProducts && initialSelectedProducts.length > 0) {
      setQueue(initialSelectedProducts.map((product) => ({ product, copies: 1 })));
    } else {
      setQueue(products.slice(0, 4).map((product) => ({ product, copies: 1 })));
    }
    setPickerSearch('');
  }, [isOpen, initialSelectedProducts, products]);

  const totalStickers = useMemo(
    () => queue.reduce((sum, item) => sum + Math.max(0, item.copies), 0),
    [queue]
  );

  const clampedTotalStickers = Math.min(totalStickers, MAX_STICKERS_PER_BATCH);

  const expandedStickers = useMemo(() => {
    const out: Array<{ key: string; product: Product; codeValue: string }> = [];
    for (const item of queue) {
      const codeValue = resolveProductBarcodeValue(item.product);
      const count = Math.max(0, item.copies);
      for (let i = 0; i < count; i++) {
        if (out.length >= MAX_STICKERS_PER_BATCH) return out;
        out.push({
          key: `${item.product.id}-${i}`,
          product: item.product,
          codeValue,
        });
      }
    }
    return out;
  }, [queue]);

  const availableToAdd = useMemo(() => {
    const queuedIds = new Set(queue.map((q) => q.product.id));
    const term = pickerSearch.trim().toLowerCase();
    return products
      .filter((p) => !queuedIds.has(p.id))
      .filter((p) => {
        if (!term) return true;
        return (
          p.name.toLowerCase().includes(term) ||
          (p.sku || '').toLowerCase().includes(term) ||
          (p.barcode || '').toLowerCase().includes(term)
        );
      })
      .slice(0, 12);
  }, [products, queue, pickerSearch]);

  if (!isOpen) return null;

  const updateCopies = (productId: string, nextCopies: number) => {
    const clean = Math.max(1, Math.min(200, Math.round(nextCopies) || 1));
    setQueue((prev) =>
      prev.map((item) => (item.product.id === productId ? { ...item, copies: clean } : item))
    );
  };

  const removeFromQueue = (productId: string) => {
    setQueue((prev) => prev.filter((item) => item.product.id !== productId));
  };

  const addProductToQueue = (product: Product) => {
    setQueue((prev) => {
      if (prev.some((item) => item.product.id === product.id)) return prev;
      return [...prev, { product, copies: 1 }];
    });
  };

  const matchStockQuantities = () => {
    setQueue((prev) =>
      prev.map((item) => ({
        ...item,
        copies: Math.max(1, Math.min(200, Math.round(getEffectiveStock(item.product, effectiveBranchId)) || 1)),
      }))
    );
  };

  const printPageCss =
    format === 'thermal_50x25'
      ? '@page { size: 50mm 25mm; margin: 0; }'
      : format === 'thermal_40x30'
      ? '@page { size: 40mm 30mm; margin: 0; }'
      : '@page { size: A4 portrait; margin: 8mm; }';

  const isThermal = format === 'thermal_50x25' || format === 'thermal_40x30';

  return (
    <div className="fixed inset-0 bg-primary/45 backdrop-blur-sm z-50 flex items-center justify-center p-2 sm:p-4 barcode-print-portal">
      <style media="print">{printPageCss}</style>

      <div className="bg-surface rounded-2xl shadow-2xl w-full max-w-5xl max-h-[92dvh] flex flex-col border border-border overflow-hidden print:border-0 print:rounded-none print:shadow-none print:max-h-none print:bg-white">
        {/* Modal Header (hidden in print) */}
        <div className="px-5 py-4 border-b border-border bg-primary text-white flex items-center justify-between shrink-0 no-print">
          <div className="flex items-center gap-2.5 min-w-0">
            <BarcodeIcon size={20} className="shrink-0" />
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-bold text-white truncate">
                Print Barcode &amp; UGX Price Stickers
              </h2>
              <p className="text-xs text-white/75 truncate">
                Code-128B scannable adhesive labels for thermal sticker rolls or A4 sticker sheets
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close barcode label modal"
            className="p-1.5 hover:bg-white/10 rounded-lg shrink-0"
          >
            <X size={20} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-hidden grid grid-cols-1 lg:grid-cols-12 print:block print:overflow-visible">
          {/* Left Configuration Column (hidden in print) */}
          <div className="lg:col-span-5 border-b lg:border-b-0 lg:border-r border-border p-4 sm:p-5 space-y-4 overflow-y-auto max-h-[42dvh] lg:max-h-none no-print bg-surface">
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-text-muted mb-2">
                Label Paper / Printer Size
              </label>
              <div className="grid grid-cols-1 gap-2">
                {[
                  {
                    id: 'thermal_50x25' as const,
                    title: '50 × 25 mm Thermal Roll',
                    desc: 'Standard retail & hardware adhesive sticker roll',
                  },
                  {
                    id: 'thermal_40x30' as const,
                    title: '40 × 30 mm Thermal Roll',
                    desc: 'Compact pharmacy, cosmetics & boutique tag',
                  },
                  {
                    id: 'a4_24up' as const,
                    title: 'A4 Sheet · 3 × 8 (24 Labels/Page)',
                    desc: 'Print onto peel-off A4 sticker sheets',
                  },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setFormat(opt.id)}
                    className={cn(
                      'text-left p-2.5 rounded-lg border transition-colors',
                      format === opt.id
                        ? 'border-accent bg-accent/10'
                        : 'border-border bg-surface-alt/40 hover:bg-surface-alt'
                    )}
                  >
                    <p className="text-xs font-bold text-primary">{opt.title}</p>
                    <p className="text-[11px] text-text-muted">{opt.desc}</p>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-text-muted mb-2">
                Sticker Fields
              </label>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <label className="flex items-center gap-2 p-2 rounded-lg border border-border bg-surface-alt/30 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showBusinessName}
                    onChange={(e) => setShowBusinessName(e.target.checked)}
                    className="accent-accent"
                  />
                  <span className="text-primary font-medium">Shop Name</span>
                </label>
                <label className="flex items-center gap-2 p-2 rounded-lg border border-border bg-surface-alt/30 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showPrice}
                    onChange={(e) => setShowPrice(e.target.checked)}
                    className="accent-accent"
                  />
                  <span className="text-primary font-medium">UGX Price</span>
                </label>
                <label className="flex items-center gap-2 p-2 rounded-lg border border-border bg-surface-alt/30 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showCodeText}
                    onChange={(e) => setShowCodeText(e.target.checked)}
                    className="accent-accent"
                  />
                  <span className="text-primary font-medium">SKU / Code</span>
                </label>
                <label className="flex items-center gap-2 p-2 rounded-lg border border-border bg-surface-alt/30 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showExpiry}
                    onChange={(e) => setShowExpiry(e.target.checked)}
                    className="accent-accent"
                  />
                  <span className="text-primary font-medium">Expiry Date</span>
                </label>
              </div>
            </div>

            {/* Selected Products Queue */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-text-muted">
                  Labels Queue ({queue.length} SKUs · {clampedTotalStickers} stickers)
                </span>
                {queue.length > 0 && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={matchStockQuantities}
                      className="text-[11px] font-bold text-accent hover:underline flex items-center gap-1"
                      title="Set label copies equal to branch stock"
                    >
                      <Layers size={12} />
                      Match Stock
                    </button>
                    <button
                      type="button"
                      onClick={() => setQueue([])}
                      className="text-[11px] font-bold text-danger hover:underline"
                    >
                      Clear
                    </button>
                  </div>
                )}
              </div>

              {queue.length === 0 ? (
                <p className="text-xs text-text-muted p-3 rounded-lg border border-dashed border-border text-center">
                  Add one or more products below to generate printable stickers.
                </p>
              ) : (
                <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                  {queue.map(({ product, copies }) => (
                    <div
                      key={product.id}
                      className="flex items-center justify-between gap-2 p-2 rounded-lg border border-border bg-surface-alt/30"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-primary truncate">{product.name}</p>
                        <p className="text-[11px] font-mono tabular-nums text-text-muted truncate">
                          {resolveProductBarcodeValue(product)} · {formatUGX(product.sellingPrice)}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <label className="text-[10px] text-text-muted uppercase font-bold" htmlFor={`copies-${product.id}`}>
                          Qty
                        </label>
                        <input
                          id={`copies-${product.id}`}
                          type="number"
                          min={1}
                          max={200}
                          value={copies}
                          onChange={(e) => updateCopies(product.id, Number(e.target.value))}
                          className="input-sm w-16 text-center font-mono tabular-nums"
                        />
                        <button
                          type="button"
                          onClick={() => removeFromQueue(product.id)}
                          aria-label={`Remove ${product.name}`}
                          className="p-1.5 text-text-muted hover:text-danger rounded"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Catalog Picker */}
            <div className="space-y-2 pt-2 border-t border-border">
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-text-muted" size={14} />
                <input
                  type="text"
                  placeholder="Add product by name, SKU, or barcode..."
                  value={pickerSearch}
                  onChange={(e) => setPickerSearch(e.target.value)}
                  className="input-sm pl-8 w-full"
                />
              </div>
              {availableToAdd.length > 0 && (
                <div className="max-h-36 overflow-y-auto divide-y divide-border border border-border rounded-lg bg-surface">
                  {availableToAdd.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => addProductToQueue(p)}
                      className="w-full px-3 py-2 text-left hover:bg-surface-alt flex items-center justify-between gap-2 text-xs transition-colors"
                    >
                      <span className="truncate font-medium text-primary">{p.name}</span>
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-accent shrink-0">
                        <Plus size={12} />
                        Add
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right Live Preview & Printable Sheet */}
          <div className="lg:col-span-7 bg-canvas/80 p-4 sm:p-6 overflow-y-auto print:bg-white print:p-0 print:overflow-visible">
            <div className="flex items-center justify-between gap-2 mb-3 no-print">
              <span className="text-xs font-bold uppercase tracking-wider text-text-muted">
                Live Sticker Preview
              </span>
              {totalStickers > MAX_STICKERS_PER_BATCH && (
                <span className="text-[11px] font-semibold text-accent-alt">
                  Capped at {MAX_STICKERS_PER_BATCH} stickers per print batch
                </span>
              )}
            </div>

            {expandedStickers.length === 0 ? (
              <div className="h-64 flex flex-col items-center justify-center text-text-muted text-sm border border-dashed border-border rounded-xl no-print">
                <BarcodeIcon size={36} className="opacity-30 mb-2" />
                Select at least one product to preview stickers.
              </div>
            ) : isThermal ? (
              <div className="flex flex-wrap gap-3 justify-center lg:justify-start print:block print:gap-0">
                {expandedStickers.map(({ key, product, codeValue }) => (
                  <div
                    key={key}
                    className={cn(
                      'barcode-label-card barcode-label-thermal bg-white text-slate-950 border border-slate-300 print:border-0 rounded-md print:rounded-none flex flex-col justify-between overflow-hidden shadow-xs print:shadow-none',
                      format === 'thermal_50x25'
                        ? 'w-[50mm] h-[25mm] px-[2.2mm] py-[1.6mm]'
                        : 'w-[40mm] h-[30mm] px-[2mm] py-[1.8mm]'
                    )}
                  >
                    <div className="flex items-start justify-between gap-1 leading-tight">
                      <div className="min-w-0 flex-1">
                        {showBusinessName && (
                          <p className="text-[7px] font-bold uppercase tracking-wider text-slate-600 truncate">
                            {businessName}
                          </p>
                        )}
                        <p className="text-[9.5px] font-extrabold text-slate-950 truncate leading-tight">
                          {product.name}
                        </p>
                      </div>
                      {showExpiry && product.expiryDate && (
                        <span className="text-[6.5px] font-mono font-bold text-slate-700 shrink-0">
                          EXP {product.expiryDate.slice(2, 7)}
                        </span>
                      )}
                    </div>

                    <div className="my-[0.6mm]">
                      <Code128Svg
                        value={codeValue}
                        className={format === 'thermal_50x25' ? 'h-[8.5mm]' : 'h-[10.5mm]'}
                      />
                    </div>

                    <div className="flex items-baseline justify-between gap-1 leading-none">
                      {showCodeText ? (
                        <span className="text-[7.5px] font-mono font-semibold text-slate-800 truncate">
                          {codeValue}
                        </span>
                      ) : (
                        <span />
                      )}
                      {showPrice && (
                        <span className="text-[9.5px] font-mono tabular-nums font-extrabold text-slate-950 shrink-0">
                          {formatUGX(product.sellingPrice)}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 print:grid-cols-3 gap-2.5 print:gap-2">
                {expandedStickers.map(({ key, product, codeValue }) => (
                  <div
                    key={key}
                    className="barcode-label-card bg-white text-slate-950 border border-slate-300 rounded print:rounded-none px-2.5 py-2 flex flex-col justify-between min-h-[30mm]"
                  >
                    <div className="flex items-start justify-between gap-1.5">
                      <div className="min-w-0 flex-1">
                        {showBusinessName && (
                          <p className="text-[8px] font-bold uppercase tracking-wider text-slate-500 truncate">
                            {businessName}
                          </p>
                        )}
                        <p className="text-[11px] font-extrabold text-slate-950 truncate leading-tight">
                          {product.name}
                        </p>
                      </div>
                      {showExpiry && product.expiryDate && (
                        <span className="text-[7.5px] font-mono font-semibold text-slate-700 shrink-0">
                          Exp {product.expiryDate}
                        </span>
                      )}
                    </div>

                    <div className="my-1.5">
                      <Code128Svg value={codeValue} className="h-[10mm]" />
                    </div>

                    <div className="flex items-baseline justify-between gap-1">
                      {showCodeText ? (
                        <span className="text-[8.5px] font-mono font-semibold text-slate-800 truncate">
                          {codeValue}
                        </span>
                      ) : (
                        <span />
                      )}
                      {showPrice && (
                        <span className="text-[11px] font-mono tabular-nums font-extrabold text-slate-950 shrink-0">
                          {formatUGX(product.sellingPrice)}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Footer Actions (hidden in print) */}
        <div className="px-5 py-3.5 border-t border-border bg-surface flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0 no-print">
          <p className="text-xs text-text-muted">
            Tip: In your print dialog, disable &ldquo;Headers &amp; Footers&rdquo; and set scale to 100% for sharp barcode scanning.
          </p>
          <div className="flex items-center justify-end gap-2">
            <button type="button" onClick={onClose} className="btn btn-secondary text-xs">
              Close
            </button>
            <button
              type="button"
              disabled={expandedStickers.length === 0}
              onClick={() => window.print()}
              className="btn btn-primary gap-2 text-xs"
            >
              <Printer size={16} />
              Print {expandedStickers.length} {expandedStickers.length === 1 ? 'Sticker' : 'Stickers'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
