import assert from "node:assert/strict";
import test from "node:test";
import ts from "typescript";
import {
  assertNever,
  createWebhookHandlers,
  TRUSTAP_BASE_URLS,
  createApiKeyAuthHeader,
  mapWebhookToTransactionState,
  trustapWebhookEventSchema,
} from "../dist/index.js";

const paidEvent = {
  code: "tx.paid",
  user_id: "1-buyer",
  target_id: "tx_01kq9gj63sf4pbpesq9kna5ysa",
  target_preview: {
    buyer: { id: "1-buyer", is_guest: true },
    client_id: "client",
    deadlines: { complaints: null },
    description: "Trustap socks",
    events: {
      by_key: { created: "2026-04-28T07:41:21Z", paid: "2026-04-28T07:41:25Z" },
      by_time: [
        { at: "2026-04-28T07:41:21Z", code: "created" },
        { at: "2026-04-28T07:41:25Z", by: "1-buyer", code: "paid" },
      ],
    },
    id: "tx_01kq9gj63sf4pbpesq9kna5ysa",
    pricing: {
      amount: 1000,
      amount_extra: 0,
      currency: "eur",
      fees: { buyer: 50, buyer_client: 0, seller: 0, seller_client: 0 },
    },
    seller: { id: "1-seller", is_guest: true },
    status: "paid",
  },
  time: "2026-04-28T07:41:25.213691597Z",
  metadata: {},
};

test("uses the API v2 environments and API-key auth", () => {
  assert.equal(TRUSTAP_BASE_URLS.sandbox, "https://api.test.trustap.com");
  assert.equal(TRUSTAP_BASE_URLS.production, "https://api.trustap.com");
  assert.equal(createApiKeyAuthHeader("secret"), "Basic c2VjcmV0Og==");
});

test("parses v2 webhook payloads and exposes their resulting state", () => {
  const event = trustapWebhookEventSchema.parse(paidEvent);
  assert.equal(mapWebhookToTransactionState(event), "paid");

  const eventWithoutPreview = trustapWebhookEventSchema.parse({
    code: "tx.funds_released",
    target_id: "tx_01kq9gj63sf4pbpesq9kna5ysa",
    time: "2026-04-28T07:41:25Z",
  });
  assert.equal(mapWebhookToTransactionState(eventWithoutPreview), null);
});

test("types event-specific target previews", () => {
  const tracked = trustapWebhookEventSchema.parse({
    ...paidEvent,
    code: "tx.tracked",
    target_preview: {
      ...paidEvent.target_preview,
      status: "tracked",
      tracking: { tracking_code: "9400111899220000000000" },
    },
  });
  assert.equal(
    tracked.target_preview.tracking.tracking_code,
    "9400111899220000000000",
  );

  assert.equal(
    trustapWebhookEventSchema.safeParse({
      ...paidEvent,
      code: "tx.complained",
      target_preview: {
        ...paidEvent.target_preview,
        complaint: { description: 123 },
        status: "complaint_submitted",
      },
    }).success,
    false,
  );

  const partialPreview = trustapWebhookEventSchema.safeParse({
    ...paidEvent,
    code: "tx.complained",
    target_preview: {
      ...paidEvent.target_preview,
      status: "complaint_submitted",
    },
  });
  assert.equal(partialPreview.success, true);
});

test("rejects v1 webhook codes and transaction IDs", () => {
  assert.equal(
    trustapWebhookEventSchema.safeParse({
      ...paidEvent,
      code: "basic_tx.paid",
      target_id: "32698",
    }).success,
    false,
  );
});

const tx = "tx_01kq9gj63sf4pbpesq9kna5ysa";

test("preserves v5 pricing fees and unknown nested fields", () => {
  const event = trustapWebhookEventSchema.parse({
    ...paidEvent,
    target_preview: {
      ...paidEvent.target_preview,
      buyer: { id: "1-buyer", is_guest: true, extra_user: 1 },
      pricing: {
        ...paidEvent.target_preview.pricing,
        extra_pricing: 1,
        fees: {
          ...paidEvent.target_preview.pricing.fees,
          buyer_service: 1,
          extra_processing: 2,
          postage_processing: 3,
          seller_service: 4,
          future_fee: 5,
        },
      },
    },
  });
  const pricing = event.target_preview.pricing;
  assert.deepEqual(
    [pricing.fees.buyer_service, pricing.fees.extra_processing,
      pricing.fees.postage_processing, pricing.fees.seller_service,
      pricing.fees.future_fee, pricing.extra_pricing,
      event.target_preview.buyer.extra_user],
    [1, 2, 3, 4, 5, 1, 1],
  );
});

test("parses complaint and tracking preview variants", () => {
  const complained = (extra) => ({
    ...paidEvent,
    code: "tx.complained",
    target_preview: {
      ...paidEvent.target_preview,
      status: "complaint_submitted",
      ...extra,
    },
  });
  const ok = trustapWebhookEventSchema.parse(
    complained({
      delivery_complaint: { category: "item_not_received", description: "x" },
    }),
  );
  assert.equal(ok.target_preview.delivery_complaint.category, "item_not_received");
  assert.equal(ok.target_preview.complaint, undefined);
  assert.equal(
    trustapWebhookEventSchema.safeParse(
      complained({ delivery_complaint: { description: 1 } }),
    ).success,
    false,
  );

  const tracked = trustapWebhookEventSchema.parse({
    ...paidEvent,
    code: "tx.tracked",
    target_preview: {
      ...paidEvent.target_preview,
      status: "tracked",
      tracking: { carrier: "usps", tracking_code: "123" },
    },
  });
  assert.equal(tracked.target_preview.tracking.carrier, "usps");
});

test("dispatches events and asserts exhaustiveness at runtime", async () => {
  const seen = [];
  const noop = () => {};
  const handlers = createWebhookHandlers({
    "tx.cancelled": noop, "tx.claimed": noop, "tx.payment_failed": noop,
    "tx.paid": (e) => { seen.push(e.target_id); },
    "tx.payment_review_flagged": noop, "tx.funds_refunded": noop,
    "tx.payment_accepted": noop, "tx.handover_confirmed": noop,
    "tx.funds_released": noop, "tx.refund_issued": noop,
    "tx.delivered": noop, "tx.complained": noop, "tx.tracked": noop,
  });
  await handlers(trustapWebhookEventSchema.parse(paidEvent));
  assert.deepEqual(seen, [tx]);
  assert.throws(() => handlers({ code: "nope" }), /Unhandled webhook event code/);
  assert.throws(() => assertNever("x"), /Unhandled webhook event/);
});

test("createWebhookHandlers narrows event types", () => {
  const file = "/virtual/check.ts";
  const source = `
import { createWebhookHandlers, type TrustapWebhookEvent } from "./dist/index.js";
declare const event: TrustapWebhookEvent;
const n = () => {};
const handlers = createWebhookHandlers({
  "tx.cancelled": n, "tx.claimed": n, "tx.payment_failed": n,
  "tx.paid": (e) => { const id: string = e.target_id; void id; },
  "tx.payment_review_flagged": n, "tx.funds_refunded": n,
  "tx.payment_accepted": n, "tx.handover_confirmed": n,
  "tx.funds_released": n, "tx.refund_issued": n, "tx.delivered": n,
  "tx.complained": (e) => {
    const d: string | undefined = e.target_preview?.complaint?.description;
    const c = e.target_preview?.delivery_complaint?.category;
    const id: string = e.target_id;
    void d; void c; void id;
  },
  "tx.tracked": (e) => {
    const c: string | undefined = e.target_preview?.tracking?.carrier;
    void c;
  },
});
export async function run() { await handlers(event); }
`;
  const root = new URL("..", import.meta.url).pathname;
  const options = {
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
  };
  const host = ts.createCompilerHost(options);
  const read = host.readFile.bind(host);
  const real = host.fileExists.bind(host);
  const path = root + "check.ts";
  host.readFile = (f) => (f === path ? source : read(f));
  host.fileExists = (f) => f === path || real(f);
  const sf = ts.createSourceFile(path, source, ts.ScriptTarget.ES2022, true);
  const getSource = host.getSourceFile.bind(host);
  host.getSourceFile = (f, ...a) => (f === path ? sf : getSource(f, ...a));
  const program = ts.createProgram([path], options, host);
  const diags = ts.getPreEmitDiagnostics(program);
  assert.deepEqual(
    diags.map((d) => ts.flattenDiagnosticMessageText(d.messageText, "\n")),
    [],
  );
});
