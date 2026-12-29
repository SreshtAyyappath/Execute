export class Unauthorized extends Error {}
export async function api<T = unknown>(
  path: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
  const response = await fetch("/api/" + path, {
    method,
    headers: { "Content-Type": "application/json", "X-Execute": "1", "X-Execute-Approval": "1" },
    body: JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(14000),
  });
  if (!response.ok) {
    const message =
      (await response.json().catch(() => null))?.error ||
      "Request failed. Please retry.";
    throw response.status === 401
      ? new Unauthorized(message)
      : new Error(message);
  }
  return response.json();
}
