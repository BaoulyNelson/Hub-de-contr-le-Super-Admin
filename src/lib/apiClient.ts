export class HubApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'HubApiError';
    this.status = status;
    this.code = code;
  }
}

type UnauthorizedHandler = () => void;

let onUnauthorized: UnauthorizedHandler | null = null;

export function setUnauthorizedHandler(handler: UnauthorizedHandler | null): void {
  onUnauthorized = handler;
}

const MUTATION_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { timeoutMs?: number } = {},
): Promise<T> {
  const { timeoutMs = 12_000, headers, method = 'GET', ...rest } = options;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const upperMethod = method.toUpperCase();
  const reqHeaders = new Headers(headers);
  reqHeaders.set('Accept', 'application/json');

  if (rest.body && !reqHeaders.has('Content-Type')) {
    reqHeaders.set('Content-Type', 'application/json');
  }
  if (MUTATION_METHODS.has(upperMethod)) {
    reqHeaders.set('X-Hub-CSRF', '1');
  }

  try {
    const response = await fetch(path, {
      ...rest,
      method: upperMethod,
      headers: reqHeaders,
      credentials: 'include',
      signal: controller.signal,
    });

    const contentType = response.headers.get('content-type') || '';
    const isJson = contentType.includes('application/json');
    const body = isJson ? await response.json().catch(() => null) : null;

    if (!response.ok) {
      const errCode = body?.error?.code || `HTTP_${response.status}`;
      const errMsg =
        body?.error?.message ||
        (response.status === 401
          ? 'Session expirée ou non authentifiée.'
          : 'Erreur lors de la communication avec le serveur du Hub.');

      if (response.status === 401 && onUnauthorized && !path.startsWith('/api/hub/auth/')) {
        onUnauthorized();
      }
      throw new HubApiError(response.status, errCode, errMsg);
    }

    return body as T;
  } catch (err) {
    if (err instanceof HubApiError) {
      throw err;
    }
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new HubApiError(408, 'TIMEOUT', 'La requête vers le serveur du Hub a expiré.');
    }
    throw new HubApiError(0, 'NETWORK_ERROR', 'Impossible de joindre le serveur du Hub.');
  } finally {
    clearTimeout(timer);
  }
}
