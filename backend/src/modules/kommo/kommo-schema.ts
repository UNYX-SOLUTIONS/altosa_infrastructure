import { z } from 'zod';

export const kommoTemplatesQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const kommoLeadSearchQuerySchema = z.object({
  query: z.string().trim().min(2, 'La búsqueda debe tener al menos 2 caracteres').max(120),
  limit: z.coerce.number().int().min(1).max(50).optional(),
});

export const kommoLeadIdParamSchema = z.object({
  id: z.coerce.number().int().positive(),
});

export const kommoLeadStatusBodySchema = z.object({
  status: z.enum([
    'DRAFT',
    'NEGOTIATION',
    'RESERVED',
    'PICKING',
    'DISPATCHED',
    'IN_TRANSIT',
    'DELIVERED',
    'CANCELLED',
  ]),
  orderNumber: z.string().trim().min(1).max(40),
  comment: z.string().trim().max(1000).optional().or(z.literal('')),
});

export type KommoTemplatesQuery = z.infer<typeof kommoTemplatesQuerySchema>;
export type KommoLeadStatusBody = z.infer<typeof kommoLeadStatusBodySchema>;
