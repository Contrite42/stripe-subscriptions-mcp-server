#!/usr/bin/env node
/**
 * Stripe Subscriptions MCP Server
 *
 * Subscription-lifecycle tools for the Stripe API: list customers, list
 * subscriptions, upgrade/downgrade plan, cancel, list invoices, issue refunds.
 *
 * Get a key at https://dashboard.stripe.com/apikeys (start with a restricted
 * key scoped to subscriptions + customers + invoices).
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const KEY = process.env.STRIPE_SECRET_KEY;
if (!KEY) {
  console.error("STRIPE_SECRET_KEY env var is required");
  process.exit(1);
}

const BASE = "https://api.stripe.com/v1";

async function api(
  path: string,
  init: { method?: string; body?: Record<string, unknown> } = {}
): Promise<unknown> {
  const method = init.method ?? "GET";
  const headers: Record<string, string> = {
    Authorization: `Bearer ${KEY}`,
    Accept: "application/json",
  };
  let body: BodyInit | undefined;
  let url = `${BASE}${path}`;

  if (method === "GET" && init.body) {
    const qp = new URLSearchParams();
    flatten(init.body, "", qp);
    url += (path.includes("?") ? "&" : "?") + qp.toString();
  } else if (init.body) {
    const qp = new URLSearchParams();
    flatten(init.body, "", qp);
    body = qp.toString();
    headers["Content-Type"] = "application/x-www-form-urlencoded";
  }

  const res = await fetch(url, { method, headers, body });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Stripe ${method} ${path}: ${res.status} ${text.slice(0, 400)}`);
  }
  return JSON.parse(text);
}

// Stripe expects PHP-style brackets for nested objects/arrays
function flatten(v: unknown, prefix: string, out: URLSearchParams) {
  if (v === undefined || v === null) return;
  if (Array.isArray(v)) {
    v.forEach((x, i) => flatten(x, `${prefix}[${i}]`, out));
  } else if (typeof v === "object") {
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
      flatten(val, prefix ? `${prefix}[${k}]` : k, out);
    }
  } else {
    out.append(prefix, String(v));
  }
}

const ok = (p: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(p, null, 2) }] });

const server = new McpServer({ name: "stripe-subscriptions-mcp-server", version: "0.1.0" });

server.registerTool(
  "list_customers",
  {
    title: "List customers",
    description: "Paginated list of customers. `email` and `created.gte`/`created.lte` filters supported.",
    inputSchema: {
      limit: z.number().int().min(1).max(100).optional(),
      email: z.string().optional(),
      starting_after: z.string().optional(),
    },
  },
  async (args) => ok(await api("/customers", { body: args }))
);

server.registerTool(
  "get_customer",
  {
    title: "Get customer detail",
    description: "Full customer object including default payment method, balance, and metadata.",
    inputSchema: { customer_id: z.string() },
  },
  async ({ customer_id }) => ok(await api(`/customers/${encodeURIComponent(customer_id)}`))
);

server.registerTool(
  "list_subscriptions",
  {
    title: "List subscriptions",
    description: "All subscriptions matching filters. Common: filter by status=active, by customer.",
    inputSchema: {
      customer: z.string().optional(),
      status: z.enum(["active", "past_due", "unpaid", "canceled", "incomplete", "trialing", "all"]).optional(),
      price: z.string().optional(),
      limit: z.number().int().min(1).max(100).optional(),
    },
  },
  async (args) => ok(await api("/subscriptions", { body: args }))
);

server.registerTool(
  "change_subscription_plan",
  {
    title: "Upgrade or downgrade subscription",
    description:
      "Swap the price on the first subscription item. `proration_behavior` controls billing: 'create_prorations' (default), 'none', 'always_invoice'.",
    inputSchema: {
      subscription_id: z.string(),
      new_price_id: z.string(),
      proration_behavior: z.enum(["create_prorations", "none", "always_invoice"]).optional(),
    },
  },
  async ({ subscription_id, new_price_id, proration_behavior }) => {
    const sub = (await api(`/subscriptions/${encodeURIComponent(subscription_id)}`)) as {
      items: { data: Array<{ id: string }> };
    };
    const itemId = sub.items.data[0].id;
    return ok(
      await api(`/subscriptions/${encodeURIComponent(subscription_id)}`, {
        method: "POST",
        body: {
          items: [{ id: itemId, price: new_price_id }],
          proration_behavior: proration_behavior ?? "create_prorations",
        },
      })
    );
  }
);

server.registerTool(
  "cancel_subscription",
  {
    title: "Cancel subscription",
    description:
      "Cancel a subscription. If `at_period_end=true`, customer keeps access until next renewal; otherwise immediate.",
    inputSchema: {
      subscription_id: z.string(),
      at_period_end: z.boolean().optional(),
    },
  },
  async ({ subscription_id, at_period_end }) => {
    if (at_period_end) {
      return ok(
        await api(`/subscriptions/${encodeURIComponent(subscription_id)}`, {
          method: "POST",
          body: { cancel_at_period_end: true },
        })
      );
    }
    return ok(
      await api(`/subscriptions/${encodeURIComponent(subscription_id)}`, { method: "DELETE" })
    );
  }
);

server.registerTool(
  "list_invoices",
  {
    title: "List invoices",
    description: "Invoices, filterable by customer + status.",
    inputSchema: {
      customer: z.string().optional(),
      subscription: z.string().optional(),
      status: z.enum(["draft", "open", "paid", "uncollectible", "void"]).optional(),
      limit: z.number().int().min(1).max(100).optional(),
    },
  },
  async (args) => ok(await api("/invoices", { body: args }))
);

server.registerTool(
  "refund_payment",
  {
    title: "Refund a payment",
    description:
      "Issue a refund against a charge or payment intent. Omit `amount` for full refund; otherwise pass cents.",
    inputSchema: {
      charge: z.string().optional(),
      payment_intent: z.string().optional(),
      amount: z.number().int().nonnegative().optional(),
      reason: z.enum(["duplicate", "fraudulent", "requested_by_customer"]).optional(),
    },
  },
  async (args) => {
    if (!args.charge && !args.payment_intent) throw new Error("provide charge or payment_intent");
    return ok(await api("/refunds", { method: "POST", body: args }));
  }
);

server.registerTool(
  "subscription_mrr",
  {
    title: "Calculate current MRR",
    description:
      "Sum the monthly-normalized recurring revenue across all active subscriptions. Yearly plans contribute /12.",
    inputSchema: {},
  },
  async () => {
    const subs = (await api("/subscriptions", { body: { status: "active", limit: 100 } })) as {
      data: Array<{
        items: { data: Array<{ price: { unit_amount: number; recurring: { interval: string; interval_count: number } }; quantity?: number }> };
      }>;
      has_more: boolean;
    };
    let mrrCents = 0;
    for (const s of subs.data) {
      for (const item of s.items.data) {
        const cents = item.price.unit_amount * (item.quantity ?? 1);
        const interval = item.price.recurring?.interval ?? "month";
        const count = item.price.recurring?.interval_count ?? 1;
        const monthly =
          interval === "year"
            ? cents / (12 * count)
            : interval === "month"
            ? cents / count
            : interval === "week"
            ? (cents / count) * 4.333
            : interval === "day"
            ? (cents / count) * 30
            : cents;
        mrrCents += monthly;
      }
    }
    return ok({
      mrr_usd: Math.round(mrrCents) / 100,
      active_subscription_count: subs.data.length,
      has_more: subs.has_more,
      note: subs.has_more
        ? "Result truncated at 100 active subs. Real MRR is higher."
        : "Complete count.",
    });
  }
);

const transport = new StdioServerTransport();
await server.connect(transport);
console.error("stripe-subscriptions-mcp-server running on stdio");
