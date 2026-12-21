import { apiBaseUrl } from "@/lib/api-base-url";

type ApiEnvelope<T> = {
  data?: T;
  meta?: { page: number; limit: number; total: number; totalPages: number };
  error?: { code?: string; message?: string; details?: unknown };
};

export type ApiValidationIssue = { path: string; message: string };

export class ApiRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly issues: ApiValidationIssue[] = [],
    readonly code?: string,
  ) {
    super(message);
  }
}

async function requestEnvelope<T>(path: string, init?: RequestInit): Promise<{ data: T; meta?: ApiEnvelope<T>["meta"] }> {
  const response = await fetch(`${apiBaseUrl}${path}`, {
    ...init,
    credentials: "include",
    cache: "no-store",
  });
  if (response.status === 204) return { data: undefined as T };
  const envelope = (await response.json()) as ApiEnvelope<T>;
  if (!response.ok || envelope.data === undefined) {
    const details = envelope.error?.details;
    const issues = Array.isArray(details)
      ? details.filter(
          (detail): detail is ApiValidationIssue =>
            typeof detail === "object" &&
            detail !== null &&
            typeof detail.path === "string" &&
            typeof detail.message === "string",
        )
      : [];
    throw new ApiRequestError(
      envelope.error?.message ?? "The request could not be completed.",
      response.status,
      issues,
      envelope.error?.code,
    );
  }
  return { data: envelope.data, meta: envelope.meta };
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const envelope = await requestEnvelope<T>(path, init);
  return envelope.data;
}

let refreshInFlight: Promise<void> | null = null;

async function refreshSession() {
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      const csrf = await request<{ csrfToken: string }>("/auth/csrf");
      await request("/auth/refresh", {
        method: "POST",
        headers: { "x-csrf-token": csrf.csrfToken },
      });
    })().finally(() => {
      refreshInFlight = null;
    });
  }
  await refreshInFlight;
}

export function getAuthData<T>(path: string) {
  return request<T>(path).catch(async (error: unknown) => {
    if (!(error instanceof ApiRequestError) || error.status !== 401) {
      throw error;
    }
    await refreshSession();
    return request<T>(path);
  });
}

export async function getAuthPage<T>(path: string) {
  const attempt = async () => {
    const envelope = await requestEnvelope<T[]>(path);
    if (!envelope.data || !envelope.meta) {
      throw new Error("The server did not return pagination information.");
    }
    return { data: envelope.data, meta: envelope.meta };
  };
  try {
    return await attempt();
  } catch (error) {
    if (!(error instanceof ApiRequestError) || error.status !== 401) throw error;
    await refreshSession();
    return attempt();
  }
}

export function postAuthData<T>(path: string, body?: unknown) {
  return mutateAuthData<T>("POST", path, body ?? {});
}

export function patchAuthData<T>(path: string, body: unknown) {
  return mutateAuthData<T>("PATCH", path, body);
}

export function putAuthData<T>(path: string, body: unknown) {
  return mutateAuthData<T>("PUT", path, body);
}

export function deleteAuthData(path: string) {
  return mutateAuthData<void>("DELETE", path);
}

async function mutateAuthData<T>(method: string, path: string, body?: unknown) {
  const attempt = async () => {
    const csrf = await request<{ csrfToken: string }>("/auth/csrf");
    return request<T>(path, {
      method,
      headers: {
        "content-type": "application/json",
        "x-csrf-token": csrf.csrfToken,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  };
  try {
    return await attempt();
  } catch (error) {
    if (!(error instanceof ApiRequestError) || error.status !== 401) throw error;
    await refreshSession();
    return attempt();
  }
}

