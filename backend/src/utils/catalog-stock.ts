/**
 * El stock del catálogo vive dentro de `especificaciones_adicionales` como JSON
 * en texto (`{ "stock": 12 }`). Este parser centraliza la lectura para que los
 * consumidores del API no dependan del formato interno de la base.
 */
export function parseStockFromSpecs(raw: string | null | undefined): number | null {
  if (!raw) {
    return null;
  }

  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }

    const rawStock = (parsed as Record<string, unknown>).stock;
    const numeric =
      typeof rawStock === 'number'
        ? rawStock
        : typeof rawStock === 'string' && rawStock.trim() !== ''
          ? Number(rawStock)
          : null;

    if (numeric === null || !Number.isFinite(numeric)) {
      return null;
    }

    return Math.max(0, Math.trunc(numeric));
  } catch {
    return null;
  }
}
