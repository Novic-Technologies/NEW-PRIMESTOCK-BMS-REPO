import { useState, useMemo, useEffect } from 'react';
import { liveQuery } from 'dexie';
import { Customer, Product, Sale, SplitPaymentPart, StockDeltaOperation } from '../types';
import { useAuthStore } from '../store/authStore';
import { localDb } from '../services/db';
import { db } from '../firebase';
import { doc, setDoc } from 'firebase/firestore';
import { handleFirestoreError, OperationType } from '../utils/errorHandlers';
import { stripUndefined } from '../utils/firestoreUtils';
import { computeTrialState } from '../utils/trialUtils';
import { getTrialDaysCount } from '../utils/planLimits';
import { getEffectiveStock } from '../utils/branchStock';
import {
  applyProductStockDeltaTransaction,
  computeUpdatedProductFromDelta,
} from '../utils/atomicStockSync';
import { fiscalizeEfrisReceipt } from '../services/aiService';
import { logWorkspaceAudit } from './useAuditLog';
import { normalizeIsoDate, normalizeUgPhone } from '../utils/smartImportParser';
import { canManageInventoryData, hasSectionAccess } from '../utils/rbac';
import { getHookCache, hasHookCache, setHookCache } from '../utils/hookCache';
import toast from 'react-hot-toast';

export interface CartItem extends Product {
  quantity: number;
  appliedPrice: number;
  priceTier: 'retail' | 'wholesale' | 'vip';
  customPrice?: boolean;
}

export interface HeldCart {
  id: string;
  label: string;
  items: CartItem[];
  discount: number;
  customerId: string | null;
  parkedAt: string;
}

export function resolveCustomerTierPrice(
  product: Product,
  customerType?: Customer['type']
): { price: number; tier: 'retail' | 'wholesale' | 'vip' } {
  if (customerType === 'Wholesale' && product.wholesalePrice && product.wholesalePrice > 0) {
    return { price: product.wholesalePrice, tier: 'wholesale' };
  }
  if (customerType === 'VIP' && product.vipPrice && product.vipPrice > 0) {
    return { price: product.vipPrice, tier: 'vip' };
  }
  return { price: product.sellingPrice, tier: 'retail' };
}

export function usePOS() {
  const { user, tenant, activeBranchId } = useAuthStore();
  const [cart, setCart] = useState<CartItem[]>([]);
  const [discount, setDiscount] = useState(0);
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [sales, setSales] = useState<Sale[]>(
    () => getHookCache<Sale[]>('sales', tenant?.id) ?? []
  );
  const [isLoading, setIsLoading] = useState<boolean>(
    () => (tenant?.id ? !hasHookCache('sales', tenant.id) : false)
  );
  const [heldCarts, setHeldCarts] = useState<HeldCart[]>([]);
  const [selectedCustomerType, setSelectedCustomerType] = useState<Customer['type'] | undefined>(undefined);

  const effectiveBranchId =
    activeBranchId && activeBranchId !== 'ALL' ? activeBranchId : user?.branchId || undefined;

  useEffect(() => {
    if (!tenant) {
      setSales([]);
      setHeldCarts([]);
      setIsLoading(false);
      return;
    }

    setSales(getHookCache<Sale[]>('sales', tenant.id) ?? []);
    setIsLoading(!hasHookCache('sales', tenant.id));
    const storageKey = `primestock_held_carts_${tenant.id}`;
    try {
      const saved = localStorage.getItem(storageKey);
      setHeldCarts(saved ? (JSON.parse(saved) as HeldCart[]) : []);
    } catch {
      setHeldCarts([]);
    }

    const subscription = liveQuery(() =>
      localDb.sales.where('tenantId').equals(tenant.id).toArray()
    ).subscribe({
      next: (items) => {
        const sorted = [...items].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        setHookCache('sales', tenant.id, sorted);
        setSales(sorted);
        setIsLoading(false);
      },
      error: (err) => {
        console.error('Load sales error:', err);
        setIsLoading(false);
      },
    });

    return () => subscription.unsubscribe();
  }, [tenant?.id]);

  // Re-price existing cart items whenever customer tier changes
  useEffect(() => {
    if (!customerId) {
      setSelectedCustomerType(undefined);
      setCart((prev) =>
        prev.map((item) => ({
          ...item,
          appliedPrice: item.sellingPrice,
          priceTier: 'retail',
        }))
      );
      return;
    }

    localDb.customers.get(customerId).then((customer) => {
      const cType = customer?.type;
      setSelectedCustomerType(cType);
      setCart((prev) =>
        prev.map((item) => {
          const resolved = resolveCustomerTierPrice(item, cType);
          return {
            ...item,
            appliedPrice: resolved.price,
            priceTier: resolved.tier,
          };
        })
      );
    });
  }, [customerId]);

  const persistHeldCarts = (next: HeldCart[]) => {
    setHeldCarts(next);
    if (!tenant) return;
    try {
      localStorage.setItem(`primestock_held_carts_${tenant.id}`, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  };

  const parkCurrentCart = (label?: string) => {
    if (cart.length === 0) return;
    const held: HeldCart = {
      id: crypto.randomUUID(),
      label: label?.trim() || `Order #${heldCarts.length + 1}`,
      items: cart,
      discount,
      customerId,
      parkedAt: new Date().toISOString(),
    };
    persistHeldCarts([held, ...heldCarts]);
    setCart([]);
    setDiscount(0);
    setCustomerId(null);
    toast.success(`Cart parked as "${held.label}"`);
  };

  const resumeHeldCart = (heldId: string) => {
    const target = heldCarts.find((h) => h.id === heldId);
    if (!target) return;
    setCart(target.items);
    setDiscount(target.discount);
    setCustomerId(target.customerId);
    persistHeldCarts(heldCarts.filter((h) => h.id !== heldId));
    toast.success(`Resumed "${target.label}"`);
  };

  const discardHeldCart = (heldId: string) => {
    persistHeldCarts(heldCarts.filter((h) => h.id !== heldId));
  };

  const addToCart = (product: Product) => {
    const availableStock = getEffectiveStock(product, effectiveBranchId);
    if (availableStock <= 0) {
      toast.error(`${product.name} is out of stock in this branch`);
      return;
    }
    const resolved = resolveCustomerTierPrice(product, selectedCustomerType);
    setCart((prev) => {
      const existing = prev.find((item) => item.id === product.id);
      if (existing) {
        if (existing.quantity >= availableStock) {
          toast.error(`Only ${availableStock} ${product.unit || 'units'} available in stock`);
          return prev;
        }
        return prev.map((item) =>
          item.id === product.id ? { ...item, quantity: item.quantity + 1 } : item
        );
      }
      return [
        ...prev,
        {
          ...product,
          quantity: 1,
          appliedPrice: resolved.price,
          priceTier: resolved.tier,
        },
      ];
    });
  };

  const removeFromCart = (productId: string) => {
    setCart((prev) => prev.filter((item) => item.id !== productId));
  };

  const updateQuantity = (productId: string, quantity: number) => {
    if (quantity <= 0) {
      removeFromCart(productId);
      return;
    }
    setCart((prev) =>
      prev.map((item) => {
        if (item.id !== productId) return item;
        const available = getEffectiveStock(item, effectiveBranchId);
        const clamped = Math.min(quantity, Math.max(1, available));
        return { ...item, quantity: clamped };
      })
    );
  };

  const updateItemPrice = (productId: string, newPrice: number) => {
    const cleanPrice = Math.max(0, Math.round(Number(newPrice) || 0));
    setCart((prev) =>
      prev.map((item) =>
        item.id === productId
          ? { ...item, appliedPrice: cleanPrice, customPrice: true }
          : item
      )
    );
  };

  const subtotal = useMemo(
    () => cart.reduce((acc, item) => acc + item.appliedPrice * item.quantity, 0),
    [cart]
  );

  const safeDiscount = useMemo(
    () => Math.min(Math.max(0, discount), subtotal),
    [discount, subtotal]
  );

  const taxConfig = useMemo(() => {
    const enabled = Boolean(tenant?.preferences?.taxEnabled);
    const rate = enabled ? Number(tenant?.preferences?.taxRate ?? 18) : 0;
    const inclusive = tenant?.preferences?.taxInclusive ?? true;
    return { enabled, rate, inclusive };
  }, [tenant?.preferences]);

  const { taxAmount, total } = useMemo(() => {
    const discountedBase = Math.max(0, subtotal - safeDiscount);
    if (!taxConfig.enabled || taxConfig.rate <= 0 || discountedBase === 0) {
      return { taxAmount: 0, total: discountedBase };
    }
    if (taxConfig.inclusive) {
      const tax = Math.round(discountedBase - discountedBase / (1 + taxConfig.rate / 100));
      return { taxAmount: tax, total: discountedBase };
    }
    const tax = Math.round(discountedBase * (taxConfig.rate / 100));
    return { taxAmount: tax, total: discountedBase + tax };
  }, [subtotal, safeDiscount, taxConfig]);

  const clearCart = () => {
    setCart([]);
    setDiscount(0);
    setCustomerId(null);
  };

  const applyOrderDraft = async (
    draftItems: Array<{ product: Product; quantity: number }>,
    targetCustomerId?: string | null
  ) => {
    let resolvedType = selectedCustomerType;
    if (targetCustomerId !== undefined) {
      setCustomerId(targetCustomerId || null);
      if (targetCustomerId) {
        const cust = await localDb.customers.get(targetCustomerId);
        resolvedType = cust?.type;
      } else {
        resolvedType = undefined;
      }
    }

    const nextItems: CartItem[] = [];
    for (const entry of draftItems) {
      const available = getEffectiveStock(entry.product, effectiveBranchId);
      if (available <= 0) continue;
      const qty = Math.min(Math.max(1, Math.round(entry.quantity) || 1), available);
      const resolved = resolveCustomerTierPrice(entry.product, resolvedType);
      nextItems.push({
        ...entry.product,
        quantity: qty,
        appliedPrice: resolved.price,
        priceTier: resolved.tier,
      });
    }

    if (nextItems.length === 0) {
      toast.error('None of the drafted items have available stock in this branch');
      return false;
    }

    setCart(nextItems);
    toast.success(`Loaded ${nextItems.length} item(s) into POS cart`);
    return true;
  };

  const persistSaleAndSideEffects = async (
    sale: Sale,
    action: 'create' | 'update',
    stockOps: StockDeltaOperation[],
    updatedCustomer: Customer | null
  ) => {
    if (!tenant) return;

    await localDb.transaction(
      'rw',
      [localDb.sales, localDb.products, localDb.customers],
      async () => {
        await localDb.sales.put(sale);
        if (stockOps.length > 0) {
          const mergedLocal = new Map<string, Product>();
          for (const op of stockOps) {
            const base =
              mergedLocal.get(op.id) || (await localDb.products.get(op.id)) || op.fallbackSnapshot;
            if (base) {
              mergedLocal.set(op.id, computeUpdatedProductFromDelta(base, op));
            }
          }
          const toPut = Array.from(mergedLocal.values());
          if (toPut.length > 0) {
            await localDb.products.bulkPut(toPut);
          }
        }
        if (updatedCustomer) {
          await localDb.customers.put(updatedCustomer);
        }
      }
    );

    if (navigator.onLine) {
      const writePromises: Promise<void>[] = [];

      writePromises.push(
        setDoc(doc(db, `tenants/${tenant.id}/sales`, sale.id), stripUndefined(sale)).catch(
          async (error) => {
            await localDb.syncQueue.add({
              tenantId: tenant.id,
              table: 'sales',
              action,
              data: sale,
              status: 'pending',
              createdAt: Date.now(),
            });
            try {
              handleFirestoreError(error, OperationType.WRITE, `tenants/${tenant.id}/sales/${sale.id}`);
            } catch (err) {
              console.error(err);
            }
          }
        )
      );

      for (const op of stockOps) {
        writePromises.push(
          applyProductStockDeltaTransaction(tenant.id, op)
            .then(() => undefined)
            .catch(async (error) => {
              await localDb.syncQueue.add({
                tenantId: tenant.id,
                table: 'products',
                action: 'stock_delta',
                data: stripUndefined(op),
                status: 'pending',
                createdAt: Date.now(),
              });
              try {
                handleFirestoreError(
                  error,
                  OperationType.UPDATE,
                  `tenants/${tenant.id}/products/${op.id}`
                );
              } catch (err) {
                console.error(err);
              }
            })
        );
      }

      if (updatedCustomer) {
        writePromises.push(
          setDoc(
            doc(db, `tenants/${tenant.id}/customers`, updatedCustomer.id),
            stripUndefined(updatedCustomer)
          ).catch(async (error) => {
            await localDb.syncQueue.add({
              tenantId: tenant.id,
              table: 'customers',
              action: 'update',
              data: updatedCustomer,
              status: 'pending',
              createdAt: Date.now(),
            });
            try {
              handleFirestoreError(
                error,
                OperationType.UPDATE,
                `tenants/${tenant.id}/customers/${updatedCustomer.id}`
              );
            } catch (err) {
              console.error(err);
            }
          })
        );
      }

      await Promise.all(writePromises);
    } else {
      const now = Date.now();
      const queueItems = [
        {
          tenantId: tenant.id,
          table: 'sales' as const,
          action,
          data: sale,
          status: 'pending' as const,
          createdAt: now,
        },
        ...stockOps.map((op) => ({
          tenantId: tenant.id,
          table: 'products' as const,
          action: 'stock_delta' as const,
          data: stripUndefined(op),
          status: 'pending' as const,
          createdAt: now,
        })),
        ...(updatedCustomer
          ? [
              {
                tenantId: tenant.id,
                table: 'customers' as const,
                action: 'update' as const,
                data: updatedCustomer,
                status: 'pending' as const,
                createdAt: now,
              },
            ]
          : []),
      ];
      await localDb.syncQueue.bulkAdd(queueItems);
    }
  };

  const processSale = async (
    paymentMethod: string,
    shiftId?: string | null,
    options?: {
      splitPayments?: SplitPaymentPart[];
      status?: 'completed' | 'pending';
      branchName?: string;
      paymentProvider?: string;
      paymentReference?: string;
      payerPhone?: string;
      cashTendered?: number;
      changeGiven?: number;
      cashierId?: string;
      cashierName?: string;
      loyaltyPointsToRedeem?: number;
    }
  ): Promise<Sale | undefined> => {
    if (!user || !tenant || cart.length === 0) return undefined;
    if (!hasSectionAccess(user, 'pos')) {
      toast.error('You do not have POS checkout permission');
      return undefined;
    }

    const trialState = computeTrialState(tenant);
    if (trialState.isSoftLocked) {
      toast.error(`Your ${getTrialDaysCount()}-day trial has expired. Upgrade in Billing to resume POS checkout.`);
      return undefined;
    }

    const loyaltyEnabled = tenant.preferences?.loyaltyEnabled !== false;
    const ugxPerPointEarned = Math.max(100, Number(tenant.preferences?.loyaltyPointsPerUgx ?? 10000));
    const ugxPerPointRedeemed = Math.max(1, Number(tenant.preferences?.loyaltyUgxPerPoint ?? 100));

    let customerRecord: Customer | undefined;
    if (customerId) {
      customerRecord = await localDb.customers.get(customerId);
    }

    const requestedRedeem = Math.max(0, Math.floor(Number(options?.loyaltyPointsToRedeem) || 0));
    const maxRedeemByBalance = customerRecord ? Math.max(0, customerRecord.loyaltyPoints || 0) : 0;
    const maxRedeemByTotal = Math.floor(total / ugxPerPointRedeemed);
    const loyaltyPointsRedeemed =
      loyaltyEnabled && customerRecord
        ? Math.min(requestedRedeem, maxRedeemByBalance, maxRedeemByTotal)
        : 0;
    const loyaltyDiscountUgx = loyaltyPointsRedeemed * ugxPerPointRedeemed;
    const netTotal = Math.max(0, total - loyaltyDiscountUgx);

    const splitParts = options?.splitPayments?.filter((p) => p.amount > 0) || [];
    const creditPortion =
      paymentMethod === 'Customer Credit'
        ? netTotal
        : splitParts
            .filter((p) => p.method === 'Customer Credit')
            .reduce((s, p) => s + p.amount, 0);

    if (creditPortion > 0) {
      if (!customerId) {
        toast.error('Select a customer before recording a Customer Credit balance');
        return undefined;
      }
      if (customerRecord && customerRecord.creditLimit > 0) {
        const projected = (customerRecord.currentBalance || 0) + creditPortion;
        if (projected > customerRecord.creditLimit) {
          toast.error(
            `Credit limit exceeded for ${customerRecord.name} (Limit: UGX ${customerRecord.creditLimit.toLocaleString()})`
          );
          return undefined;
        }
      }
    }

    const saleStatus = options?.status || 'completed';
    const allBranches = await localDb.branches.where('tenantId').equals(tenant.id).toArray();
    const branchIds = allBranches.map((b) => b.id);
    const branchName =
      options?.branchName ||
      allBranches.find((b) => b.id === effectiveBranchId)?.name ||
      undefined;

    const loyaltyPointsEarned =
      saleStatus === 'completed' && loyaltyEnabled && customerRecord
        ? Math.floor(netTotal / ugxPerPointEarned)
        : 0;

    let sale: Sale = stripUndefined({
      id: crypto.randomUUID(),
      tenantId: tenant.id,
      ...(effectiveBranchId ? { branchId: effectiveBranchId } : {}),
      ...(branchName ? { branchName } : {}),
      ...(shiftId ? { shiftId } : {}),
      reference: `SALE-${Date.now()}`,
      ...(customerId ? { customerId } : {}),
      userId: user.uid,
      ...(options?.cashierId ? { cashierId: options.cashierId } : {}),
      ...(options?.cashierName ? { cashierName: options.cashierName } : {}),
      items: cart.map((item) => ({
        productId: item.id,
        name: item.name,
        quantity: item.quantity,
        price: item.appliedPrice,
        costPrice: Number(item.buyingPrice) || 0,
        total: item.appliedPrice * item.quantity,
      })),
      subtotal,
      discount: safeDiscount,
      ...(taxConfig.enabled ? { taxAmount, taxRate: taxConfig.rate } : {}),
      total: netTotal,
      paymentMethod: splitParts.length > 1 ? 'Split Payment' : paymentMethod,
      ...(options?.paymentProvider ? { paymentProvider: options.paymentProvider } : {}),
      ...(options?.paymentReference ? { paymentReference: options.paymentReference } : {}),
      ...(options?.payerPhone ? { payerPhone: options.payerPhone } : {}),
      ...(typeof options?.cashTendered === 'number' ? { cashTendered: options.cashTendered } : {}),
      ...(typeof options?.changeGiven === 'number' ? { changeGiven: options.changeGiven } : {}),
      ...(splitParts.length > 0 ? { splitPayments: splitParts } : {}),
      ...(loyaltyPointsEarned > 0 ? { loyaltyPointsEarned } : {}),
      ...(loyaltyPointsRedeemed > 0 ? { loyaltyPointsRedeemed, loyaltyDiscountUgx } : {}),
      status: saleStatus,
      createdAt: new Date().toISOString(),
    });

    if (saleStatus === 'completed' && tenant.preferences?.efrisEnabled) {
      if (navigator.onLine) {
        try {
          const efris = await fiscalizeEfrisReceipt({
            reference: sale.reference,
            tin: tenant.tin,
            businessName: tenant.name,
            branchName,
            buyerName: customerRecord?.name,
            items: sale.items.map((it) => ({
              productName: it.name,
              quantity: it.quantity,
              price: it.price,
              subtotal: it.total,
            })),
            subtotal: sale.subtotal,
            taxAmount: sale.taxAmount || 0,
            total: sale.total,
            paymentMethod: sale.paymentMethod,
            deviceNo: tenant.preferences.efrisDeviceNo,
            sandbox: tenant.preferences.efrisSandbox !== false,
          });
          sale = stripUndefined({ ...sale, ...efris });
        } catch {
          sale = stripUndefined({ ...sale, efrisStatus: 'pending' });
        }
      } else {
        sale = stripUndefined({ ...sale, efrisStatus: 'pending' });
      }
    }

    try {
      const stockOps: StockDeltaOperation[] = [];
      for (const item of cart) {
        const product = await localDb.products.get(item.id);
        if (product) {
          stockOps.push({
            id: product.id,
            branchId: effectiveBranchId,
            branchIds,
            qtyDelta: -item.quantity,
            useFefo: true,
            fallbackSnapshot: product,
          });
        }
      }

      let updatedCustomer: Customer | null = null;
      if (customerRecord) {
        updatedCustomer = stripUndefined({
          ...customerRecord,
          loyaltyPoints: Math.max(
            0,
            (customerRecord.loyaltyPoints || 0) - loyaltyPointsRedeemed + loyaltyPointsEarned
          ),
          currentBalance: (customerRecord.currentBalance || 0) + creditPortion,
        });
      }

      await persistSaleAndSideEffects(sale, 'create', stockOps, updatedCustomer);

      void logWorkspaceAudit({
        tenantId: tenant.id,
        branchId: effectiveBranchId,
        actorId: user.uid,
        actorName: user.name,
        actorRole: user.role,
        action: saleStatus === 'pending' ? 'SALE_PENDING_CREATED' : 'SALE_COMPLETED',
        entityType: 'sale',
        entityId: sale.id,
        summary: `${sale.reference} — UGX ${sale.total.toLocaleString()} (${sale.paymentMethod})${
          sale.efrisFdn ? ` · EFRIS FDN ${sale.efrisFdn}` : ''
        }${options?.cashierName ? ` · Cashier: ${options.cashierName}` : ''}`,
      });

      clearCart();
      toast.success(
        saleStatus === 'pending'
          ? 'Order saved as Pending Payment'
          : sale.efrisFdn
          ? `Sale completed & fiscalized (FDN ${sale.efrisFdn})`
          : 'Sale completed successfully'
      );
      return sale;
    } catch (error) {
      console.error('Process sale error:', error);
      toast.error('Failed to process sale');
      return undefined;
    }
  };

  const refundSale = async (saleId: string, reason: string): Promise<boolean> => {
    if (!user || !tenant) return false;
    if (!['admin', 'manager'].includes(user.role)) {
      toast.error('Only managers or admins can refund or void sales');
      return false;
    }
    if (computeTrialState(tenant).isSoftLocked) {
      toast.error('Your trial has expired. Upgrade in Billing first.');
      return false;
    }

    const sale = await localDb.sales.get(saleId);
    if (!sale || sale.status === 'refunded') return false;

    const allBranches = await localDb.branches.where('tenantId').equals(tenant.id).toArray();
    const branchIds = allBranches.map((b) => b.id);

    const stockOps: StockDeltaOperation[] = [];
    for (const item of sale.items) {
      const product = await localDb.products.get(item.productId);
      if (product) {
        stockOps.push({
          id: product.id,
          branchId: sale.branchId,
          branchIds,
          qtyDelta: item.quantity,
          useFefo: true,
          fallbackSnapshot: product,
        });
      }
    }

    let updatedCustomer: Customer | null = null;
    if (sale.customerId) {
      const customer = await localDb.customers.get(sale.customerId);
      if (customer) {
        const creditPortion =
          sale.paymentMethod === 'Customer Credit'
            ? sale.total
            : (sale.splitPayments || [])
                .filter((p) => p.method === 'Customer Credit')
                .reduce((s, p) => s + p.amount, 0);

        const earnedToReverse = sale.loyaltyPointsEarned ?? Math.floor(sale.total / 10000);
        const redeemedToRestore = sale.loyaltyPointsRedeemed || 0;

        updatedCustomer = stripUndefined({
          ...customer,
          currentBalance: Math.max(0, (customer.currentBalance || 0) - creditPortion),
          loyaltyPoints: Math.max(0, (customer.loyaltyPoints || 0) - earnedToReverse + redeemedToRestore),
        });
      }
    }

    let refundedSale: Sale = stripUndefined({
      ...sale,
      status: 'refunded',
      refundedAt: new Date().toISOString(),
      refundReason: reason.trim() || 'Customer return / voided',
    });

    if (tenant.preferences?.efrisEnabled && navigator.onLine) {
      try {
        const cn = await fiscalizeEfrisReceipt({
          reference: `${sale.reference}-CN`,
          tin: tenant.tin,
          businessName: tenant.name,
          branchName: sale.branchName,
          items: sale.items.map((it) => ({
            productName: it.name,
            quantity: it.quantity,
            price: it.price,
            subtotal: it.total,
          })),
          subtotal: sale.subtotal,
          taxAmount: sale.taxAmount || 0,
          total: sale.total,
          paymentMethod: sale.paymentMethod,
          deviceNo: tenant.preferences.efrisDeviceNo,
          sandbox: tenant.preferences.efrisSandbox !== false,
          isCreditNote: true,
        });
        refundedSale = stripUndefined({ ...refundedSale, ...cn });
      } catch {
        // Non-blocking fallback
      }
    }

    await persistSaleAndSideEffects(refundedSale, 'update', stockOps, updatedCustomer);

    void logWorkspaceAudit({
      tenantId: tenant.id,
      branchId: sale.branchId,
      actorId: user.uid,
      actorName: user.name,
      actorRole: user.role,
      action: 'SALE_REFUNDED',
      entityType: 'sale',
      entityId: sale.id,
      summary: `Refunded ${sale.reference} (UGX ${sale.total.toLocaleString()}) — ${refundedSale.refundReason}`,
    });

    toast.success(`${sale.reference} refunded & stock restored`);
    return true;
  };

  const retryEfrisFiscalization = async (saleId: string): Promise<Sale | undefined> => {
    if (!user || !tenant) return undefined;
    if (!tenant.preferences?.efrisEnabled) {
      toast.error('Enable URA EFRIS in Settings first');
      return undefined;
    }
    if (!navigator.onLine) {
      toast.error('Connect to the internet to fiscalize receipt');
      return undefined;
    }
    const sale = await localDb.sales.get(saleId);
    if (!sale) return undefined;
    const customer = sale.customerId ? await localDb.customers.get(sale.customerId) : undefined;
    try {
      const efris = await fiscalizeEfrisReceipt({
        reference: sale.status === 'refunded' ? `${sale.reference}-CN` : sale.reference,
        tin: tenant.tin,
        businessName: tenant.name,
        branchName: sale.branchName,
        buyerName: customer?.name,
        items: sale.items.map((it) => ({
          productName: it.name,
          quantity: it.quantity,
          price: it.price,
          subtotal: it.total,
        })),
        subtotal: sale.subtotal,
        taxAmount: sale.taxAmount || 0,
        total: sale.total,
        paymentMethod: sale.paymentMethod,
        deviceNo: tenant.preferences.efrisDeviceNo,
        sandbox: tenant.preferences.efrisSandbox !== false,
        isCreditNote: sale.status === 'refunded',
      });
      const updated = stripUndefined({ ...sale, ...efris });
      await persistSaleAndSideEffects(updated, 'update', [], null);
      toast.success(`Fiscalized ${sale.reference} · FDN ${efris.efrisFdn}`);
      return updated;
    } catch (err: any) {
      toast.error(err?.message || 'EFRIS fiscalization failed');
      return undefined;
    }
  };

  const settlePendingSale = async (
    saleId: string,
    paymentMethod: string,
    options?: {
      paymentProvider?: string;
      paymentReference?: string;
      payerPhone?: string;
      cashTendered?: number;
      changeGiven?: number;
    }
  ): Promise<boolean> => {
    if (!user || !tenant) return false;
    if (computeTrialState(tenant).isSoftLocked) {
      toast.error('Your trial has expired. Upgrade in Billing first.');
      return false;
    }
    if (!['admin', 'manager'].includes(user.role)) {
      toast.error('Only managers or admins can settle pending invoices');
      return false;
    }

    const sale = await localDb.sales.get(saleId);
    if (!sale || sale.status !== 'pending') return false;

    const updatedSale: Sale = stripUndefined({
      ...sale,
      paymentMethod,
      ...(options?.paymentProvider ? { paymentProvider: options.paymentProvider } : {}),
      ...(options?.paymentReference ? { paymentReference: options.paymentReference } : {}),
      ...(options?.payerPhone ? { payerPhone: options.payerPhone } : {}),
      ...(typeof options?.cashTendered === 'number' ? { cashTendered: options.cashTendered } : {}),
      ...(typeof options?.changeGiven === 'number' ? { changeGiven: options.changeGiven } : {}),
      status: 'completed',
    });

    await persistSaleAndSideEffects(updatedSale, 'update', [], null);

    void logWorkspaceAudit({
      tenantId: tenant.id,
      branchId: sale.branchId,
      actorId: user.uid,
      actorName: user.name,
      actorRole: user.role,
      action: 'SALE_SETTLED',
      entityType: 'sale',
      entityId: sale.id,
      summary: `Settled pending sale ${sale.reference} via ${paymentMethod}`,
    });

    toast.success(`${sale.reference} marked as Paid`);
    return true;
  };

  const bulkImportSales = async (
    rows: Array<Record<string, any>>,
    options?: { deductStock?: boolean }
  ): Promise<number> => {
    if (!user || !tenant) return 0;
    if (computeTrialState(tenant).isSoftLocked) {
      toast.error('Your trial has expired. Upgrade in Billing first.');
      return 0;
    }
    if (
      !canManageInventoryData(user) &&
      !hasSectionAccess(user, 'sales') &&
      !hasSectionAccess(user, 'bulk_import')
    ) {
      toast.error('You do not have permission to import sales');
      return 0;
    }

    const [allProducts, allCustomers, allBranches] = await Promise.all([
      localDb.products.where('tenantId').equals(tenant.id).toArray(),
      localDb.customers.where('tenantId').equals(tenant.id).toArray(),
      localDb.branches.where('tenantId').equals(tenant.id).toArray(),
    ]);
    const branchIds = allBranches.map((b) => b.id);
    const branchName = allBranches.find((b) => b.id === effectiveBranchId)?.name;

    const findProduct = (sku?: string, name?: string) => {
      const cleanSku = String(sku || '').trim().toLowerCase();
      if (cleanSku) {
        const bySku = allProducts.find(
          (p) =>
            (p.sku && p.sku.toLowerCase() === cleanSku) ||
            (p.barcode && p.barcode.toLowerCase() === cleanSku)
        );
        if (bySku) return bySku;
      }
      const cleanName = String(name || '').trim().toLowerCase();
      if (!cleanName) return undefined;
      return (
        allProducts.find((p) => p.name.trim().toLowerCase() === cleanName) ||
        allProducts.find((p) => p.name.toLowerCase().includes(cleanName))
      );
    };

    const findCustomer = (name?: string, phone?: string) => {
      const cleanPhone = String(phone || '').replace(/[^\d]/g, '');
      const cleanName = String(name || '').trim().toLowerCase();
      return allCustomers.find(
        (c) =>
          (cleanPhone.length >= 9 && c.phone.replace(/[^\d]/g, '').endsWith(cleanPhone.slice(-9))) ||
          (cleanName && c.name.trim().toLowerCase() === cleanName)
      );
    };

    const salesToCreate: Sale[] = [];
    const newCustomersToCreate: Customer[] = [];
    const aggregatedDeltas = new Map<string, number>();

    const groupedByRef = new Map<
      string,
      {
        reference: string;
        customerId?: string;
        items: Sale['items'];
        subtotal: number;
        discount: number;
        total: number;
        paymentMethod: string;
        status: Sale['status'];
        createdAt: string;
      }
    >();

    rows.forEach((row, idx) => {
      const totalVal = Math.max(0, Number(row.total) || 0);
      const rawItems = Array.isArray(row.items) && row.items.length > 0 ? row.items : null;

      const saleItems = rawItems
        ? rawItems.slice(0, 200).map((it: any) => {
            const matched = findProduct(it.sku, it.name);
            const qty = Math.max(1, Number(it.quantity) || 1);
            const unitPrice = Math.max(0, Number(it.price ?? it.unitPrice) || matched?.sellingPrice || 0);
            const lineTotal = Math.max(0, Number(it.total) || qty * unitPrice);
            return {
              productId: matched?.id || 'imported-item',
              name: String(it.name || matched?.name || 'Imported Item').slice(0, 150),
              quantity: qty,
              price: unitPrice,
              costPrice: matched?.buyingPrice || 0,
              total: lineTotal,
            };
          })
        : [
            (() => {
              const matched = findProduct(row.sku, row.itemName);
              const qty = Math.max(1, Number(row.quantity) || 1);
              const unitPrice =
                Math.max(0, Number(row.unitPrice) || 0) ||
                (qty > 0 ? Math.round(totalVal / qty) : totalVal);
              return {
                productId: matched?.id || 'imported-item',
                name: String(row.itemName || matched?.name || 'Imported Sale').slice(0, 150),
                quantity: qty,
                price: unitPrice,
                costPrice: matched?.buyingPrice || 0,
                total: totalVal || qty * unitPrice,
              };
            })(),
          ];

      const subtotalVal = saleItems.reduce((s, i) => s + i.total, 0);
      const discountVal = Math.max(0, Number(row.discount) || 0);
      const finalTotal = totalVal > 0 ? totalVal : Math.max(0, subtotalVal - discountVal);

      if (finalTotal <= 0 && subtotalVal <= 0) return;

      const cleanCustName = String(row.customerName || '').trim();
      const normalizedCustPhone = normalizeUgPhone(row.customerPhone).slice(0, 30);
      let matchedCust = findCustomer(cleanCustName, normalizedCustPhone);
      if (
        !matchedCust &&
        cleanCustName &&
        cleanCustName.toLowerCase() !== 'walk-in' &&
        normalizedCustPhone.length >= 10
      ) {
        const createdCust: Customer = stripUndefined({
          id: crypto.randomUUID(),
          tenantId: tenant.id,
          name: cleanCustName.slice(0, 150),
          phone: normalizedCustPhone,
          type: 'Individual',
          creditLimit: 0,
          currentBalance: 0,
          loyaltyPoints: 0,
          createdAt: new Date().toISOString(),
        });
        allCustomers.push(createdCust);
        newCustomersToCreate.push(createdCust);
        matchedCust = createdCust;
      }

      let createdIso = new Date().toISOString();
      if (row.saleDate) {
        const isoDate = normalizeIsoDate(row.saleDate);
        const parsedDate = new Date(isoDate.includes('T') ? isoDate : `${isoDate}T12:00:00Z`);
        if (!Number.isNaN(parsedDate.getTime())) {
          createdIso = parsedDate.toISOString();
        }
      }

      const rawStatus = String(row.status || 'completed').trim().toLowerCase();
      const status: Sale['status'] =
        rawStatus === 'pending' || rawStatus === 'overdue' || rawStatus === 'unpaid' || rawStatus === 'partial'
          ? 'pending'
          : rawStatus === 'refunded' || rawStatus === 'void' || rawStatus === 'voided'
          ? 'refunded'
          : 'completed';

      const explicitRef = String(row.reference || '').trim().slice(0, 64);
      const groupKey = explicitRef ? `REF_${explicitRef.toLowerCase()}` : `SINGLE_${idx}`;
      const paymentMethod = String(row.paymentMethod || 'Cash').trim().slice(0, 64) || 'Cash';

      const existingGroup = groupedByRef.get(groupKey);
      if (existingGroup) {
        existingGroup.items.push(...saleItems);
        existingGroup.subtotal += subtotalVal || finalTotal;
        existingGroup.discount += discountVal;
        existingGroup.total += finalTotal;
        if (!existingGroup.customerId && matchedCust?.id) {
          existingGroup.customerId = matchedCust.id;
        }
        if (existingGroup.paymentMethod === 'Cash' && paymentMethod !== 'Cash') {
          existingGroup.paymentMethod = paymentMethod;
        }
        if (status === 'pending' && existingGroup.status === 'completed') {
          existingGroup.status = 'pending';
        }
      } else {
        groupedByRef.set(groupKey, {
          reference: explicitRef || `IMP-${Date.now().toString().slice(-6)}-${groupedByRef.size + 1}`,
          ...(matchedCust ? { customerId: matchedCust.id } : {}),
          items: [...saleItems],
          subtotal: subtotalVal || finalTotal,
          discount: discountVal,
          total: finalTotal,
          paymentMethod,
          status,
          createdAt: createdIso,
        });
      }
    });

    for (const grp of groupedByRef.values()) {
      const sale: Sale = stripUndefined({
        id: crypto.randomUUID(),
        tenantId: tenant.id,
        ...(effectiveBranchId ? { branchId: effectiveBranchId } : {}),
        ...(branchName ? { branchName } : {}),
        reference: grp.reference,
        ...(grp.customerId ? { customerId: grp.customerId } : {}),
        userId: user.uid,
        cashierId: user.uid,
        cashierName: user.name,
        items: grp.items.slice(0, 200),
        subtotal: grp.subtotal,
        discount: grp.discount,
        total: grp.total,
        paymentMethod: grp.paymentMethod,
        status: grp.status,
        createdAt: grp.createdAt,
      });

      salesToCreate.push(sale);

      if (options?.deductStock && grp.status !== 'refunded') {
        for (const item of grp.items) {
          if (item.productId === 'imported-item') continue;
          const matchedProd = allProducts.find((p) => p.id === item.productId);
          if (matchedProd) {
            aggregatedDeltas.set(
              matchedProd.id,
              (aggregatedDeltas.get(matchedProd.id) || 0) - item.quantity
            );
          }
        }
      }
    }

    if (salesToCreate.length === 0) {
      toast.error('No valid sales rows found to import.');
      return 0;
    }

    const bulkStockOps: StockDeltaOperation[] = Array.from(aggregatedDeltas.entries()).map(
      ([prodId, qtyDelta]) => ({
        id: prodId,
        branchId: effectiveBranchId,
        branchIds,
        qtyDelta,
        useFefo: true,
        fallbackSnapshot: allProducts.find((p) => p.id === prodId),
      })
    );

    const updatedProductsList: Product[] = bulkStockOps
      .map((op) => {
        const base = allProducts.find((p) => p.id === op.id);
        return base ? computeUpdatedProductFromDelta(base, op) : null;
      })
      .filter((p): p is Product => Boolean(p));

    await localDb.transaction('rw', [localDb.sales, localDb.products, localDb.customers], async () => {
      await localDb.sales.bulkPut(salesToCreate);
      if (updatedProductsList.length > 0) {
        await localDb.products.bulkPut(updatedProductsList);
      }
      if (newCustomersToCreate.length > 0) {
        await localDb.customers.bulkPut(newCustomersToCreate);
      }
    });

    if (navigator.onLine) {
      for (const cust of newCustomersToCreate) {
        try {
          await setDoc(doc(db, `tenants/${tenant.id}/customers`, cust.id), cust);
        } catch {
          await localDb.syncQueue.add({
            tenantId: tenant.id,
            table: 'customers',
            action: 'create',
            data: cust,
            status: 'pending',
            createdAt: Date.now(),
          });
        }
      }
      const CHUNK_SIZE = 10;
      for (let i = 0; i < salesToCreate.length; i += CHUNK_SIZE) {
        await Promise.all(
          salesToCreate.slice(i, i + CHUNK_SIZE).map(async (sale) => {
            try {
              await setDoc(doc(db, `tenants/${tenant.id}/sales`, sale.id), sale);
            } catch {
              await localDb.syncQueue.add({
                tenantId: tenant.id,
                table: 'sales',
                action: 'create',
                data: sale,
                status: 'pending',
                createdAt: Date.now(),
              });
            }
          })
        );
      }
      for (const op of bulkStockOps) {
        try {
          await applyProductStockDeltaTransaction(tenant.id, op);
        } catch {
          await localDb.syncQueue.add({
            tenantId: tenant.id,
            table: 'products',
            action: 'stock_delta',
            data: stripUndefined(op),
            status: 'pending',
            createdAt: Date.now(),
          });
        }
      }
    } else {
      const now = Date.now();
      await localDb.syncQueue.bulkAdd([
        ...newCustomersToCreate.map((cust) => ({
          tenantId: tenant.id,
          table: 'customers' as const,
          action: 'create' as const,
          data: cust,
          status: 'pending' as const,
          createdAt: now,
        })),
        ...salesToCreate.map((sale) => ({
          tenantId: tenant.id,
          table: 'sales' as const,
          action: 'create' as const,
          data: sale,
          status: 'pending' as const,
          createdAt: now,
        })),
        ...bulkStockOps.map((op) => ({
          tenantId: tenant.id,
          table: 'products' as const,
          action: 'stock_delta' as const,
          data: stripUndefined(op),
          status: 'pending' as const,
          createdAt: now,
        })),
      ]);
    }

    void logWorkspaceAudit({
      tenantId: tenant.id,
      branchId: effectiveBranchId,
      actorId: user.uid,
      actorName: user.name,
      actorRole: user.role,
      action: 'SALE_BULK_IMPORT',
      entityType: 'sale',
      summary: `Imported ${salesToCreate.length} sale(s) via Smart Import${
        options?.deductStock ? ' (with stock deduction)' : ''
      }`,
    });

    toast.success(`Imported ${salesToCreate.length} sale${salesToCreate.length === 1 ? '' : 's'}`);
    return salesToCreate.length;
  };

  const bulkImportRefunds = async (
    rows: Array<Record<string, any>>,
    options?: { restoreStock?: boolean }
  ): Promise<number> => {
    if (!user || !tenant) return 0;
    if (!['admin', 'manager'].includes(user.role)) {
      toast.error('Only managers or admins can import refunds');
      return 0;
    }
    if (computeTrialState(tenant).isSoftLocked) {
      toast.error('Your trial has expired. Upgrade in Billing first.');
      return 0;
    }

    const [existingSales, allProducts, allBranches] = await Promise.all([
      localDb.sales.where('tenantId').equals(tenant.id).toArray(),
      localDb.products.where('tenantId').equals(tenant.id).toArray(),
      localDb.branches.where('tenantId').equals(tenant.id).toArray(),
    ]);
    const branchIds = allBranches.map((b) => b.id);
    const branchName = allBranches.find((b) => b.id === effectiveBranchId)?.name;

    let processed = 0;

    for (const row of rows) {
      const ref = String(row.reference || '').trim();
      const reason = String(row.refundReason || 'Imported customer refund').trim().slice(0, 300);
      const matchedSale = ref
        ? existingSales.find((s) => s.reference.toLowerCase() === ref.toLowerCase() && s.status !== 'refunded')
        : undefined;

      let refundDateIso = new Date().toISOString();
      if (row.refundDate) {
        const isoDate = normalizeIsoDate(row.refundDate);
        const d = new Date(isoDate.includes('T') ? isoDate : `${isoDate}T12:00:00Z`);
        if (!Number.isNaN(d.getTime())) refundDateIso = d.toISOString();
      }

      if (matchedSale) {
        if (options?.restoreStock) {
          const ok = await refundSale(matchedSale.id, reason);
          if (ok) processed++;
        } else {
          const updated: Sale = stripUndefined({
            ...matchedSale,
            status: 'refunded',
            refundedAt: refundDateIso,
            refundReason: reason,
          });
          await persistSaleAndSideEffects(updated, 'update', [], null);
          processed++;
        }
        continue;
      }

      const totalVal = Math.max(0, Number(row.total) || 0);
      if (totalVal <= 0) continue;

      const qty = Math.max(1, Number(row.quantity) || 1);
      const cleanItemName = String(row.itemName || '').trim().toLowerCase();
      const matchedProd = cleanItemName
        ? allProducts.find((p) => p.name.trim().toLowerCase() === cleanItemName) ||
          allProducts.find((p) => p.name.toLowerCase().includes(cleanItemName))
        : undefined;

      const refundRecord: Sale = stripUndefined({
        id: crypto.randomUUID(),
        tenantId: tenant.id,
        ...(effectiveBranchId ? { branchId: effectiveBranchId } : {}),
        ...(branchName ? { branchName } : {}),
        reference: ref.slice(0, 64) || `REF-${Date.now().toString().slice(-6)}-${processed + 1}`,
        userId: user.uid,
        cashierId: user.uid,
        cashierName: user.name,
        items: [
          {
            productId: matchedProd?.id || 'imported-refund',
            name: String(row.itemName || matchedProd?.name || 'Refunded Item').slice(0, 150),
            quantity: qty,
            price: Math.round(totalVal / qty),
            costPrice: matchedProd?.buyingPrice || 0,
            total: totalVal,
          },
        ],
        subtotal: totalVal,
        discount: 0,
        total: totalVal,
        paymentMethod: String(row.paymentMethod || 'Cash').trim().slice(0, 64) || 'Cash',
        status: 'refunded',
        refundedAt: refundDateIso,
        refundReason: reason,
        createdAt: refundDateIso,
      });

      const restoreStockOps: StockDeltaOperation[] =
        options?.restoreStock && matchedProd
          ? [
              {
                id: matchedProd.id,
                branchId: effectiveBranchId,
                branchIds,
                qtyDelta: qty,
                useFefo: true,
                fallbackSnapshot: matchedProd,
              },
            ]
          : [];

      await persistSaleAndSideEffects(refundRecord, 'create', restoreStockOps, null);
      processed++;
    }

    if (processed > 0) {
      void logWorkspaceAudit({
        tenantId: tenant.id,
        branchId: effectiveBranchId,
        actorId: user.uid,
        actorName: user.name,
        actorRole: user.role,
        action: 'REFUND_BULK_IMPORT',
        entityType: 'sale',
        summary: `Imported ${processed} refund record(s) via Smart Import`,
      });
      toast.success(`Imported ${processed} refund record${processed === 1 ? '' : 's'}`);
    } else {
      toast.error('No valid refund records found to import.');
    }
    return processed;
  };

  return {
    cart,
    heldCarts,
    addToCart,
    removeFromCart,
    updateQuantity,
    updateItemPrice,
    parkCurrentCart,
    resumeHeldCart,
    discardHeldCart,
    subtotal,
    taxAmount,
    taxConfig,
    total,
    discount: safeDiscount,
    setDiscount,
    customerId,
    setCustomerId,
    selectedCustomerType,
    processSale,
    refundSale,
    retryEfrisFiscalization,
    settlePendingSale,
    bulkImportSales,
    bulkImportRefunds,
    applyOrderDraft,
    clearCart,
    sales,
    isLoading,
  };
}
