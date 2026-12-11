import { validateAndSanitizeTelemetry, type TelemetrySummary } from '../../src/domain/telemetry.ts';
import type { SyncOutcome } from '../../src/domain/hub.ts';
import {
  buildProjectTelemetryUrl,
  SsrfValidationError,
  validateSafeOutboundUrl,
  type DnsResolver,
} from './ssrfGuard.ts';

const REQUEST_TIMEOUT_MS = 8_000;
const MAX_RESPONSE_BYTES = 1024 * 1024; // 1 Mo

export type FetchTelemetryResult = {
  reachable: boolean;
  authenticated: boolean;
  schemaValid: boolean;
  outcome: SyncOutcome;
  httpStatus: number | null;
  latencyMs: number;
  summary: TelemetrySummary | null;
  errorCode: string | null;
  errorMessage: string | null;
  issues: string[];
};

export type FetchLike = typeof fetch;

async function readLimitedJsonBody(response: Response, maxBytes: number): Promise<unknown> {
  const contentLengthHeader = response.headers.get('content-length');
  if (contentLengthHeader) {
    const declared = Number.parseInt(contentLengthHeader, 10);
    if (!Number.isNaN(declared) && declared > maxBytes) {
      throw new Error('RESPONSE_TOO_LARGE');
    }
  }

  if (!response.body) {
    const text = await response.text();
    if (Buffer.byteLength(text, 'utf8') > maxBytes) {
      throw new Error('RESPONSE_TOO_LARGE');
    }
    return JSON.parse(text);
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new Error('RESPONSE_TOO_LARGE');
      }
      chunks.push(value);
    }
  }

  const full = Buffer.concat(chunks);
  return JSON.parse(full.toString('utf8'));
}

export async function fetchProjectTelemetry(params: {
  baseUrl: string;
  telemetryPath: string;
  token: string;
  highLatencyMs?: number;
  fetchImpl?: FetchLike;
  dnsResolver?: DnsResolver;
}): Promise<FetchTelemetryResult> {
  const startedAt = performance.now();
  const fetchFn = params.fetchImpl ?? fetch;
  const highLatencyMs = params.highLatencyMs ?? 1500;

  let targetUrl: string;
  try {
    targetUrl = buildProjectTelemetryUrl(params.baseUrl, params.telemetryPath);
    await validateSafeOutboundUrl(targetUrl, params.dnsResolver);
  } catch (err) {
    const msg =
      err instanceof SsrfValidationError
        ? err.message
        : 'URL de télémétrie invalide ou refusée par la politique de sécurité.';
    return {
      reachable: false,
      authenticated: false,
      schemaValid: false,
      outcome: 'offline',
      httpStatus: null,
      latencyMs: Math.round(performance.now() - startedAt),
      summary: null,
      errorCode: 'SSRF_BLOCKED',
      errorMessage: msg,
      issues: [msg],
    };
  }

  let response: Response;
  try {
    response = await fetchFn(targetUrl, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${params.token}`,
        Accept: 'application/json',
        'User-Agent': 'HubSupervisionCollector/1.0',
      },
      redirect: 'manual',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    const isTimeout =
      err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
    return {
      reachable: false,
      authenticated: false,
      schemaValid: false,
      outcome: 'offline',
      httpStatus: null,
      latencyMs: Math.round(performance.now() - startedAt),
      summary: null,
      errorCode: isTimeout ? 'TIMEOUT' : 'NETWORK_ERROR',
      errorMessage: isTimeout
        ? 'Délai d’attente dépassé lors de l’appel au projet (8 s).'
        : 'Projet injoignable sur le réseau.',
      issues: [],
    };
  }

  const latencyMs = Math.round(performance.now() - startedAt);

  if (response.status >= 300 && response.status < 400) {
    return {
      reachable: true,
      authenticated: false,
      schemaValid: false,
      outcome: 'offline',
      httpStatus: response.status,
      latencyMs,
      summary: null,
      errorCode: 'REDIRECT_BLOCKED',
      errorMessage: `Redirection HTTP (${response.status}) refusée par la politique de sécurité.`,
      issues: [],
    };
  }

  if (response.status === 401 || response.status === 403) {
    return {
      reachable: true,
      authenticated: false,
      schemaValid: false,
      outcome: 'auth_error',
      httpStatus: response.status,
      latencyMs,
      summary: null,
      errorCode: 'AUTH_ERROR',
      errorMessage: `Jeton refusé par le projet (HTTP ${response.status}).`,
      issues: [],
    };
  }

  if (!response.ok) {
    return {
      reachable: response.status < 500,
      authenticated: true,
      schemaValid: false,
      outcome: 'offline',
      httpStatus: response.status,
      latencyMs,
      summary: null,
      errorCode: `HTTP_${response.status}`,
      errorMessage:
        response.status === 404
          ? 'Endpoint de télémétrie désactivé ou introuvable (HTTP 404).'
          : `Le projet a répondu avec une erreur HTTP ${response.status}.`,
      issues: [],
    };
  }

  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  if (!contentType.includes('application/json')) {
    return {
      reachable: true,
      authenticated: true,
      schemaValid: false,
      outcome: 'schema_error',
      httpStatus: response.status,
      latencyMs,
      summary: null,
      errorCode: 'INVALID_CONTENT_TYPE',
      errorMessage: 'Type de contenu invalide : application/json requis.',
      issues: [`Content-Type reçu : ${contentType || 'absent'}`],
    };
  }

  let parsedBody: unknown;
  try {
    parsedBody = await readLimitedJsonBody(response, MAX_RESPONSE_BYTES);
  } catch (err) {
    const tooLarge = err instanceof Error && err.message === 'RESPONSE_TOO_LARGE';
    return {
      reachable: true,
      authenticated: true,
      schemaValid: false,
      outcome: 'schema_error',
      httpStatus: response.status,
      latencyMs,
      summary: null,
      errorCode: tooLarge ? 'PAYLOAD_TOO_LARGE' : 'INVALID_JSON',
      errorMessage: tooLarge
        ? 'Réponse supérieure à la limite autorisée de 1 Mo.'
        : 'Corps JSON illisible ou mal formé.',
      issues: [],
    };
  }

  const validation = validateAndSanitizeTelemetry(parsedBody);
  if (!validation.ok) {
    return {
      reachable: true,
      authenticated: true,
      schemaValid: false,
      outcome: 'schema_error',
      httpStatus: response.status,
      latencyMs,
      summary: null,
      errorCode: 'SCHEMA_INVALID',
      errorMessage: validation.errorMessage,
      issues: validation.issues,
    };
  }

  const summary = validation.data;
  const hasCriticalErrors = (summary.health.critical_errors_24h ?? 0) > 0;
  const isDegraded =
    summary.health.status === 'degraded' ||
    summary.health.status === 'down' ||
    !summary.health.database_ok ||
    latencyMs > highLatencyMs ||
    hasCriticalErrors;

  return {
    reachable: true,
    authenticated: true,
    schemaValid: true,
    outcome: isDegraded ? 'degraded' : 'success',
    httpStatus: response.status,
    latencyMs,
    summary,
    errorCode: null,
    errorMessage: null,
    issues: [],
  };
}
