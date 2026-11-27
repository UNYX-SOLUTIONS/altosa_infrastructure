import type { Request, Response } from 'express';
import { sendSuccess } from '../../utils/api-response';
import {
  kommoLeadIdParamSchema,
  kommoLeadSearchQuerySchema,
  kommoLeadStatusBodySchema,
  kommoTemplatesQuerySchema,
} from './kommo-schema';
import * as kommoService from './kommo-service';

export async function listTemplates(req: Request, res: Response): Promise<void> {
  const query = kommoTemplatesQuerySchema.parse(req.query);
  const templates = await kommoService.searchTemplates(query.search, query.limit);
  sendSuccess(res, templates);
}

export async function syncTemplates(_req: Request, res: Response): Promise<void> {
  const result = await kommoService.syncTemplates();
  sendSuccess(res, result);
}

export async function searchLeads(req: Request, res: Response): Promise<void> {
  const { query, limit } = kommoLeadSearchQuerySchema.parse(req.query);
  const items = await kommoService.searchLeads(query, limit);
  sendSuccess(res, { items });
}

export async function getLeadContacts(req: Request, res: Response): Promise<void> {
  const { id } = kommoLeadIdParamSchema.parse(req.params);
  const items = await kommoService.getLeadContacts(id);
  sendSuccess(res, { items });
}

export async function getLead(req: Request, res: Response): Promise<void> {
  const { id } = kommoLeadIdParamSchema.parse(req.params);
  const lead = await kommoService.getLeadById(id);
  sendSuccess(res, lead);
}

export async function notifyLeadStatus(req: Request, res: Response): Promise<void> {
  const { id } = kommoLeadIdParamSchema.parse(req.params);
  const input = kommoLeadStatusBodySchema.parse(req.body);
  const result = await kommoService.notifyLeadStatus(id, input);
  sendSuccess(res, result);
}
