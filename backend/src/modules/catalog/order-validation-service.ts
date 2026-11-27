import { getPrisma } from '../../config/prisma';
import { parseStockFromSpecs } from '../../utils/catalog-stock';
import type { OrderValidationBody } from './catalog-schema';

export type OrderValidationStatus =
  | 'OK'
  | 'NOT_FOUND'
  | 'INACTIVE'
  | 'NO_PRICE'
  | 'AMBIGUOUS_SKU';

export interface OrderValidationItem {
  sku: string;
  requestedQuantity: number;
  status: OrderValidationStatus;
  found: boolean;
  active: boolean;
  productId: number | null;
  variantId: number | null;
  productName: string | null;
  variantName: string | null;
  productLine: string | null;
  imageUrl: string | null;
  unitPrice: number | null;
  taxRate: number;
  priceWithIva: number | null;
  stock: number | null;
}

const ESTADO_ACTIVO = 1;

function emptyResult(
  sku: string,
  requestedQuantity: number,
  status: OrderValidationStatus
): OrderValidationItem {
  return {
    sku,
    requestedQuantity,
    status,
    found: false,
    active: false,
    productId: null,
    variantId: null,
    productName: null,
    variantName: null,
    productLine: null,
    imageUrl: null,
    unitPrice: null,
    taxRate: 15,
    priceWithIva: null,
    stock: null,
  };
}

export async function validateOrderItems(
  input: OrderValidationBody
): Promise<OrderValidationItem[]> {
  const prisma = getPrisma();
  const requested = input.items.map((item) => ({
    sku: item.sku.trim(),
    quantity: item.quantity,
  }));
  const skus = Array.from(new Set(requested.map((item) => item.sku)));

  const variants = await prisma.productoVariante.findMany({
    where: { sku: { in: skus } },
    include: {
      producto: {
        include: {
          subcategoria: { include: { categoria: true } },
        },
      },
    },
  });

  const bySku = new Map<string, typeof variants>();
  for (const variant of variants) {
    const sku = variant.sku?.trim();
    if (!sku) {
      continue;
    }
    const matches = bySku.get(sku) ?? [];
    matches.push(variant);
    bySku.set(sku, matches);
  }

  return requested.map(({ sku, quantity }) => {
    const matches = bySku.get(sku) ?? [];

    if (matches.length === 0) {
      return emptyResult(sku, quantity, 'NOT_FOUND');
    }

    if (matches.length > 1) {
      return emptyResult(sku, quantity, 'AMBIGUOUS_SKU');
    }

    const variant = matches[0];
    if (!variant) {
      return emptyResult(sku, quantity, 'NOT_FOUND');
    }

    const product = variant.producto;
    const active =
      product.isActive &&
      variant.isActive &&
      product.estadoId === ESTADO_ACTIVO &&
      variant.estadoId === ESTADO_ACTIVO;
    const unitPrice = variant.precioUsd === null ? null : Number(variant.precioUsd);
    const taxRate = variant.porcentajeIva ?? 15;
    const priceWithIva =
      unitPrice === null
        ? null
        : Math.round((unitPrice + (unitPrice * taxRate) / 100) * 10_000) / 10_000;
    const status: OrderValidationStatus = !active
      ? 'INACTIVE'
      : unitPrice === null
        ? 'NO_PRICE'
        : 'OK';

    return {
      sku,
      requestedQuantity: quantity,
      status,
      found: true,
      active,
      productId: product.idProducto,
      variantId: variant.idVariante,
      productName: product.producto,
      variantName: variant.nombre ?? variant.color ?? null,
      productLine: product.subcategoria?.nombre ?? null,
      imageUrl: variant.imagenUrl,
      unitPrice,
      taxRate,
      priceWithIva,
      stock: parseStockFromSpecs(variant.especificacionesAdicionales),
    };
  });
}
