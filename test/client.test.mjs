import assert from "node:assert/strict";
import { test } from "node:test";

import {
  createApiKeyAuthHeader,
  createBearerAuthHeader,
  createTrustapClient,
  createTrustapPathClient,
} from "../dist/index.js";

test("bodyless POST requests include JSON content type", async () => {
  let request;
  const client = createTrustapClient({
    auth: { apiKey: "test-key", type: "apiKey" },
    fetch: async (input) => {
      request = input;
      return Response.json({});
    },
  });

  await client.POST("/v2/transactions/{transaction_id}/accept_payment", {
    params: { path: { transaction_id: "tx_1" } },
  });

  assert.equal(request.headers.get("content-type"), "application/json");
});

test("caller headers override defaults while SDK auth wins", async () => {
  let request;
  const client = createTrustapClient({
    auth: { apiKey: "test-key", type: "apiKey" },
    fetch: async (input) => {
      request = input;
      return Response.json({});
    },
    headers: {
      Authorization: "Bearer caller-value",
      "Content-Type": "application/vnd.test+json",
      "X-Test": "caller-value",
    },
  });

  await client.POST("/v2/transactions/{transaction_id}/accept_payment", {
    params: { path: { transaction_id: "tx_1" } },
  });

  assert.equal(request.headers.get("content-type"), "application/vnd.test+json");
  assert.equal(request.headers.get("x-test"), "caller-value");
  assert.match(request.headers.get("authorization"), /^Basic /);
});

test("path-based client includes JSON content type", async () => {
  let request;
  const client = createTrustapPathClient({
    fetch: async (input) => {
      request = input;
      return Response.json({});
    },
  });

  await client["/v2/transactions/{transaction_id}/accept_payment"].POST({
    params: { path: { transaction_id: "tx_1" } },
  });

  assert.equal(request.headers.get("content-type"), "application/json");
});

const oauth = { type: "oauth", accessToken: "token-123" };
const accept = "/v2/transactions/{transaction_id}/accept_payment";
const params = { params: { path: { transaction_id: "tx_1" } } };

test("OAuth bearer auth on client and path client", async () => {
  const seen = [];
  const fetch = async (input) => {
    seen.push(input.headers.get("authorization"));
    return Response.json({});
  };
  await createTrustapClient({ auth: oauth, fetch }).POST(accept, params);
  await createTrustapPathClient({ auth: oauth, fetch })[accept].POST(params);
  assert.deepEqual(seen, ["Bearer token-123", "Bearer token-123"]);
  assert.equal(createBearerAuthHeader("token-123"), "Bearer token-123");
});

test("invalid credentials throw", () => {
  for (const bad of [undefined, "", "  ", "secret\n"]) {
    assert.throws(() => createApiKeyAuthHeader(bad), /Invalid Trustap API key/);
    assert.throws(() => createBearerAuthHeader(bad), /Invalid Trustap OAuth access token/);
    assert.throws(
      () => createTrustapClient({ auth: { type: "apiKey", apiKey: bad } }),
      /Invalid Trustap API key/,
    );
  }
  assert.throws(() => createApiKeyAuthHeader("a:b"), /Invalid Trustap API key/);
  assert.throws(
    () => createTrustapClient({ auth: { type: "apiKey", apiKey: "a:b" } }),
    /Invalid Trustap API key/,
  );
});
