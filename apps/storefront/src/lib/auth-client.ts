import { apiBaseUrl } from "@/lib/api-base-url";

type ApiEnvelope<T> = {
  data?: T;
  error?: { message?: string };
};

export async function authRequest<T>(path: string, body?: unknown): Promise<T> {
  const csrfResponse = await fetch(`${apiBaseUrl}/auth/csrf`, {
    credentials: "include",
    cache: "no-store",
  });
  if (!csrfResponse.ok) {
    throw new Error("Authentication service is unavailable. Try again shortly.");
  }
  const csrfEnvelope = (await csrfResponse.json()) as ApiEnvelope<{
    csrfToken: string;
  }>;
  const csrfToken = csrfEnvelope.data?.csrfToken;
  if (!csrfToken) {
    throw new Error("Authentication service returned an invalid response.");
  }

  const response = await fetch(`${apiBaseUrl}${path}`, {
    method: "POST",
    credentials: "include",
    cache: "no-store",
    headers: {
      "content-type": "application/json",
      "x-csrf-token": csrfToken,
    },
    body: JSON.stringify(body ?? {}),
  });
  const envelope = (await response.json()) as ApiEnvelope<T>;
  if (!response.ok || envelope.data === undefined) {
    throw new Error(envelope.error?.message ?? "The request could not be completed.");
  }
  return envelope.data;
}

