import { apiBaseUrl } from "@/lib/api-base-url";

type ApiEnvelope<T> = {
  data?: T;
  meta?: { page: number; limit: number; total: number; totalPages: number };
  error?: { code?: string; message?: string };
};

export class StorefrontApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
  }
}

async function readEnvelope<T>(response: Response): Promise<ApiEnvelope<T>> {
  try {
    return (await response.json()) as ApiEnvelope<T>;
  } catch {
    throw new StorefrontApiError(
      "The commerce service returned an invalid response.",
      response.status,
    );
  }
}

async function getCsrfToken() {
  const response = await fetch(`${apiBaseUrl}/auth/csrf`, {
    credentials: "include",
    cache: "no-store",
  });
  const envelope = await readEnvelope<{ csrfToken: string }>(response);
  if (!response.ok || !envelope.data?.csrfToken) {
    throw new StorefrontApiError(
      envelope.error?.message ?? "Could not start a secure checkout request.",
      response.status,
      envelope.error?.code,
    );
  }
  return envelope.data.csrfToken;
}

let refreshInFlight: Promise<void> | null = null;

async function refreshSession() {
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      const csrfToken = await getCsrfToken();
      const response = await fetch(`${apiBaseUrl}/auth/refresh`, {
        method: "POST",
        credentials: "include",
        cache: "no-store",
        headers: { "x-csrf-token": csrfToken },
      });
      const envelope = await readEnvelope<unknown>(response);
      if (!response.ok) {
        throw new StorefrontApiError(
          envelope.error?.message ?? "Your session has expired. Sign in again.",
          response.status,
          envelope.error?.code,
        );
      }
    })().finally(() => {
      refreshInFlight = null;
    });
  }
  await refreshInFlight;
}

async function requestEnvelope<T>(
  path: string,
  init: RequestInit = {},
  retryAfterRefresh = true,
): Promise<ApiEnvelope<T>> {
  const method = (init.method ?? "GET").toUpperCase();
  const headers = new Headers(init.headers);
  if (!["GET", "HEAD", "OPTIONS"].includes(method)) {
    headers.set("x-csrf-token", await getCsrfToken());
  }
  const response = await fetch(`${apiBaseUrl}${path}`, {
    ...init,
    method,
    headers,
    credentials: "include",
    cache: "no-store",
  });

  if (response.status === 401 && retryAfterRefresh && path !== "/auth/refresh") {
    await refreshSession();
    return requestEnvelope<T>(path, init, false);
  }
  if (response.status === 204) return {};

  const envelope = await readEnvelope<T>(response);
  if (!response.ok || envelope.data === undefined) {
    throw new StorefrontApiError(
      envelope.error?.message ?? "The request could not be completed.",
      response.status,
      envelope.error?.code,
    );
  }
  return envelope;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const envelope = await requestEnvelope<T>(path, init);
  if (envelope.data === undefined) return undefined as T;
  return envelope.data;
}

export function apiGet<T>(path: string) {
  return request<T>(path);
}

export async function apiGetPage<T>(path: string) {
  const envelope = await requestEnvelope<T[]>(path);
  const { data, meta } = envelope;
  if (
    !data ||
    !Array.isArray(data) ||
    !meta ||
    !Number.isInteger(meta.page) ||
    !Number.isInteger(meta.limit) ||
    !Number.isInteger(meta.total) ||
    !Number.isInteger(meta.totalPages) ||
    meta.page < 1 ||
    meta.limit < 1 ||
    meta.total < 0 ||
    meta.totalPages < 0
  ) {
    throw new StorefrontApiError(
      "The commerce service returned invalid pagination.",
      502,
    );
  }
  return { data, meta };
}

export function apiPost<T>(path: string, body: unknown) {
  return request<T>(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

export function apiPatch<T>(path: string, body: unknown) {
  return request<T>(path, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

export function apiDelete(path: string) {
  return request<void>(path, { method: "DELETE" });
}

