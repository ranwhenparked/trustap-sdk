import createClient, {
  createPathBasedClient,
  mergeHeaders,
  type Client,
  type ClientOptions,
  type PathBasedClient,
} from "openapi-fetch";
import type { paths } from "./generated/types.ts";

export const TRUSTAP_BASE_URLS = {
  sandbox: "https://api.test.trustap.com",
  production: "https://api.trustap.com",
} as const;

export type TrustapClient = Client<paths>;
export type TrustapPathClient = PathBasedClient<paths>;

export type TrustapAuth =
  | { type: "apiKey"; apiKey: string }
  | { type: "oauth"; accessToken: string };

export type TrustapClientOptions = Omit<ClientOptions, "baseUrl" | "headers"> & {
  baseUrl?: string;
  headers?: ClientOptions["headers"];
  auth?: TrustapAuth;
};

export function createApiKeyAuthHeader(apiKey: string): string {
  if (typeof apiKey !== "string" || apiKey.trim().length === 0 || /[\s:]/.test(apiKey)) {
    throw new Error("Invalid Trustap API key");
  }
  return `Basic ${encodeBase64(`${apiKey}:`)}`;
}

export function createBearerAuthHeader(accessToken: string): string {
  if (typeof accessToken !== "string" || accessToken.trim().length === 0 || /\s/.test(accessToken)) {
    throw new Error("Invalid Trustap OAuth access token");
  }
  return `Bearer ${accessToken}`;
}

export function createTrustapClient(options: TrustapClientOptions = {}): TrustapClient {
  return createClient<paths>(toClientOptions(options));
}

export function createTrustapPathClient(
  options: TrustapClientOptions = {},
): TrustapPathClient {
  return createPathBasedClient<paths>(toClientOptions(options));
}

function toClientOptions(options: TrustapClientOptions): ClientOptions {
  const { baseUrl = TRUSTAP_BASE_URLS.sandbox, headers, auth, ...rest } = options;
  const authHeader = resolveAuthHeader(auth);
  return {
    baseUrl,
    headers: mergeHeaders(
      { "Content-Type": "application/json" },
      headers,
      authHeader ? { Authorization: authHeader } : undefined,
    ),
    ...rest,
  };
}

function resolveAuthHeader(auth?: TrustapAuth): string | undefined {
  if (!auth) return undefined;
  return auth.type === "apiKey"
    ? createApiKeyAuthHeader(auth.apiKey)
    : createBearerAuthHeader(auth.accessToken);
}

function encodeBase64(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return globalThis.btoa(binary);
}
