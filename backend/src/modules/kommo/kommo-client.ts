import { env } from '../../config/env';
import { HttpError } from '../../utils/api-response';

const PAGE_SIZE = 250;
const MAX_PAGES = 100;
const TIMEOUT_MS = 30_000;
const MAX_RETRIES = 2;
const RETRY_BASE_MS = 500;

export interface KommoTemplateDto {
  id: number;
  account_id?: number;
  name?: string;
  content?: string;
  type?: string;
  is_editable?: boolean;
  created_at?: number;
  updated_at?: number;
  external_id?: string;
  [key: string]: unknown;
}

interface KommoTemplatesResponse {
  _embedded?: { chat_templates?: KommoTemplateDto[] };
  _links?: { next?: { href?: string } };
}

export function isKommoConfigured(): boolean {
  return Boolean(env.KOMMO_API_URL && env.KOMMO_API_KEY);
}

function requireConfig(): { baseUrl: string; token: string } {
  if (!env.KOMMO_API_URL || !env.KOMMO_API_KEY) {
    throw new HttpError(
      503,
      'Kommo no está configurado (faltan KOMMO_API_URL y KOMMO_API_KEY).',
      'KOMMO_NOT_CONFIGURED'
    );
  }
  return {
    baseUrl: env.KOMMO_API_URL.replace(/\/+$/, ''),
    token: env.KOMMO_API_KEY,
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

interface KommoPageAttempt {
  status: number;
  statusText: string;
  body: KommoTemplatesResponse | null;
  retryAfterMs: number | null;
}

async function fetchPageAttempt(url: string, token: string): Promise<KommoPageAttempt> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });

    if (response.status === 204) {
      return {
        status: 204,
        statusText: response.statusText,
        body: null,
        retryAfterMs: null,
      };
    }

    const retryAfter = Number(response.headers.get('retry-after'));
    const body = (await response.json().catch(() => null)) as KommoTemplatesResponse | null;

    return {
      status: response.status,
      statusText: response.statusText,
      body,
      retryAfterMs:
        Number.isFinite(retryAfter) && retryAfter > 0
          ? Math.min(retryAfter * 1000, 10_000)
          : null,
    };
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchPage(
  page: number
): Promise<{ items: KommoTemplateDto[]; hasNext: boolean }> {
  const { baseUrl, token } = requireConfig();
  const url = `${baseUrl}/api/v4/chats/templates?page=${page}&limit=${PAGE_SIZE}`;

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
    try {
      const result = await fetchPageAttempt(url, token);

      if (result.status === 204) {
        return { items: [], hasNext: false };
      }

      if (result.status === 401 || result.status === 403) {
        throw new HttpError(
          502,
          'Kommo rechazó el token o la integración no tiene permisos para listar plantillas.',
          'KOMMO_UNAUTHORIZED'
        );
      }

      if (result.status === 429 || result.status >= 500) {
        if (attempt < MAX_RETRIES) {
          const delay = result.retryAfterMs ?? RETRY_BASE_MS * 2 ** attempt;
          await sleep(delay);
          continue;
        }
        throw new HttpError(
          502,
          `Kommo respondió con estado ${result.status} (${result.statusText}).`,
          'KOMMO_API_ERROR'
        );
      }

      if (result.status < 200 || result.status >= 300) {
        throw new HttpError(
          502,
          `Kommo respondió con estado ${result.status} (${result.statusText}).`,
          'KOMMO_API_ERROR'
        );
      }

      const items = Array.isArray(result.body?._embedded?.chat_templates)
        ? result.body._embedded.chat_templates
        : [];

      return {
        items,
        hasNext: Boolean(result.body?._links?.next?.href),
      };
    } catch (error) {
      if (error instanceof HttpError) {
        throw error;
      }
      if (attempt < MAX_RETRIES) {
        await sleep(RETRY_BASE_MS * 2 ** attempt);
        continue;
      }
      if (error instanceof Error && error.name === 'AbortError') {
        throw new HttpError(504, 'Tiempo de espera agotado consultando Kommo.', 'KOMMO_TIMEOUT');
      }
      throw new HttpError(502, 'No se pudo conectar con la API de Kommo.', 'KOMMO_UNREACHABLE');
    }
  }

  throw new HttpError(502, 'No se pudo consultar Kommo.', 'KOMMO_UNREACHABLE');
}
export interface KommoLeadDto {
  id: number;
  name?: string;
  price?: number;
  status_id?: number;
  pipeline_id?: number;
  responsible_user_id?: number;
  updated_at?: number;
}

interface KommoLeadsResponse {
  _embedded?: { leads?: KommoLeadDto[] };
}

interface KommoLeadContactsResponse {
  _embedded?: { contacts?: Array<{ id: number; is_main?: boolean }> };
}

interface KommoContactRaw {
  id: number;
  name?: string;
  first_name?: string;
  last_name?: string;
  custom_fields_values?: Array<{
    field_code?: string | null;
    values?: Array<{ value?: string | number | boolean | null }>;
  }>;
}

export interface KommoContactDto {
  id: number;
  name: string;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  email: string | null;
  isMain: boolean;
}

interface KommoNoteDto {
  id?: number | string;
}

interface KommoNotesResponse {
  _embedded?: { notes?: KommoNoteDto[] };
}

interface KommoRequestOptions {
  notFound?: { message: string; code: string };
}

async function requestKommo<T>(
  method: 'GET' | 'POST',
  url: string,
  body: unknown | undefined,
  options?: KommoRequestOptions
): Promise<T | null> {
  const { token } = requireConfig();

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);

    try {
      const response = await fetch(url, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        signal: controller.signal,
      });

      if (response.status === 204) {
        return null;
      }

      const retryAfter = Number(response.headers.get('retry-after'));
      const retryAfterMs =
        Number.isFinite(retryAfter) && retryAfter > 0
          ? Math.min(retryAfter * 1000, 10_000)
          : null;
      const parsed = (await response.json().catch(() => null)) as T | null;

      if (response.status === 401 || response.status === 403) {
        throw new HttpError(
          502,
          'Kommo rechazó el token o la integración no tiene permisos para operar leads.',
          'KOMMO_UNAUTHORIZED'
        );
      }

      if (response.status === 404 && options?.notFound) {
        throw new HttpError(404, options.notFound.message, options.notFound.code);
      }

      if (response.status === 429 || response.status >= 500) {
        if (attempt < MAX_RETRIES) {
          const delay = retryAfterMs ?? RETRY_BASE_MS * 2 ** attempt;
          await sleep(delay);
          continue;
        }
        throw new HttpError(
          502,
          `Kommo respondió con estado ${response.status}.`,
          'KOMMO_API_ERROR'
        );
      }

      if (!response.ok) {
        throw new HttpError(
          502,
          `Kommo respondió con estado ${response.status}.`,
          'KOMMO_API_ERROR'
        );
      }

      return parsed;
    } catch (error) {
      if (error instanceof HttpError) {
        throw error;
      }
      if (attempt < MAX_RETRIES) {
        await sleep(RETRY_BASE_MS * 2 ** attempt);
        continue;
      }
      if (error instanceof Error && error.name === 'AbortError') {
        throw new HttpError(504, 'Tiempo de espera agotado consultando Kommo.', 'KOMMO_TIMEOUT');
      }
      throw new HttpError(502, 'No se pudo conectar con la API de Kommo.', 'KOMMO_UNREACHABLE');
    } finally {
      clearTimeout(timeout);
    }
  }

  throw new HttpError(502, 'No se pudo consultar Kommo.', 'KOMMO_UNREACHABLE');
}

export async function fetchKommoLeadById(id: number): Promise<KommoLeadDto> {
  const { baseUrl } = requireConfig();
  const data = await requestKommo<KommoLeadDto>(
    'GET',
    `${baseUrl}/api/v4/leads/${id}`,
    undefined,
    {
      notFound: {
        message: 'Lead de Kommo no encontrado.',
        code: 'KOMMO_LEAD_NOT_FOUND',
      },
    }
  );

  if (!data || typeof data.id !== 'number') {
    throw new HttpError(502, 'Kommo devolvió un Lead inválido.', 'KOMMO_API_ERROR');
  }

  return data;
}

export async function addKommoLeadNote(
  id: number,
  text: string
): Promise<{ noteId: string | null }> {
  const { baseUrl } = requireConfig();
  const data = await requestKommo<KommoNotesResponse>(
    'POST',
    `${baseUrl}/api/v4/leads/${id}/notes`,
    [{ note_type: 'common', params: { text } }],
    {
      notFound: {
        message: 'Lead de Kommo no encontrado.',
        code: 'KOMMO_LEAD_NOT_FOUND',
      },
    }
  );

  const note = data?._embedded?.notes?.[0];
  return { noteId: note?.id !== undefined ? String(note.id) : null };
}

function extractContactField(raw: KommoContactRaw, fieldCode: string): string | null {
  const field = raw.custom_fields_values?.find((item) => item.field_code === fieldCode);
  const value = field?.values?.[0]?.value;
  if (value === undefined || value === null) {
    return null;
  }
  const text = String(value).trim();
  return text || null;
}

function mapKommoContact(raw: KommoContactRaw, isMain: boolean): KommoContactDto {
  const firstName = raw.first_name?.trim() || null;
  const lastName = raw.last_name?.trim() || null;
  const name =
    raw.name?.trim() ||
    [firstName, lastName].filter(Boolean).join(' ') ||
    `Contacto #${raw.id}`;

  return {
    id: raw.id,
    name,
    firstName,
    lastName,
    phone: extractContactField(raw, 'PHONE'),
    email: extractContactField(raw, 'EMAIL'),
    isMain,
  };
}

export async function searchKommoLeads(
  query: string,
  limit = 20
): Promise<KommoLeadDto[]> {
  const { baseUrl } = requireConfig();
  const params = new URLSearchParams({
    query,
    limit: String(limit),
  });
  const data = await requestKommo<KommoLeadsResponse>(
    'GET',
    `${baseUrl}/api/v4/leads?${params.toString()}`,
    undefined
  );

  return data?._embedded?.leads ?? [];
}

export async function fetchKommoLeadContacts(leadId: number): Promise<KommoContactDto[]> {
  const { baseUrl } = requireConfig();
  const lead = await requestKommo<KommoLeadContactsResponse>(
    'GET',
    `${baseUrl}/api/v4/leads/${leadId}?with=contacts`,
    undefined,
    {
      notFound: {
        message: 'Lead de Kommo no encontrado.',
        code: 'KOMMO_LEAD_NOT_FOUND',
      },
    }
  );

  const entries = lead?._embedded?.contacts ?? [];
  const contacts = await Promise.all(
    entries.slice(0, 20).map(async (entry) => {
      try {
        const raw = await requestKommo<KommoContactRaw>(
          'GET',
          `${baseUrl}/api/v4/contacts/${entry.id}`,
          undefined,
          {
            notFound: {
              message: 'Contacto de Kommo no encontrado.',
              code: 'KOMMO_CONTACT_NOT_FOUND',
            },
          }
        );
        return raw ? mapKommoContact(raw, entry.is_main === true) : null;
      } catch (error) {
        if (error instanceof HttpError && error.statusCode === 404) {
          return null;
        }
        throw error;
      }
    })
  );

  return contacts.filter((contact): contact is KommoContactDto => contact !== null);
}

export async function fetchAllKommoTemplates(): Promise<KommoTemplateDto[]> {
  requireConfig();

  const all: KommoTemplateDto[] = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const { items, hasNext } = await fetchPage(page);
    all.push(...items);
    if (!hasNext || items.length === 0) {
      break;
    }
  }

  return all;
}
