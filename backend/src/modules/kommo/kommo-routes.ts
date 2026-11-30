import { Router } from 'express';
import { asyncHandler } from '../../utils/async-handler';
import * as kommoController from './kommo-controller';

export const kommoRouter = Router();

kommoRouter.get('/templates', asyncHandler(kommoController.listTemplates));
kommoRouter.post('/sync-templates', asyncHandler(kommoController.syncTemplates));
kommoRouter.get('/leads/search', asyncHandler(kommoController.searchLeads));
kommoRouter.get('/leads/:id/contacts', asyncHandler(kommoController.getLeadContacts));
kommoRouter.get('/leads/:id', asyncHandler(kommoController.getLead));
kommoRouter.post('/leads/:id/status', asyncHandler(kommoController.notifyLeadStatus));
