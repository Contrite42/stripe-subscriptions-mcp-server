# Stripe Subscriptions MCP Server

Drive Stripe subscription operations from Claude Desktop, Cursor, Cline, or any MCP-compatible client. Eight tools focused on the subscription lifecycle: customers, subscriptions, plan changes, cancellations, invoices, refunds, and an MRR calculator.

Built for indie SaaS operators who want to run subscription support, billing changes, and revenue inspection without leaving their AI client.

## What you get

- 8 production-ready MCP tools
- Single-file TypeScript source (`src/index.ts`) you can fork, audit, or extend
- Install snippets for Claude Desktop, Cursor, and Cline
- MIT licensed - use commercially, no attribution required

## Tools

| Tool | Purpose |
|---|---|
| `list_customers` | Paginated customer list with email + date filters |
| `get_customer` | Full customer detail with default payment method |
| `list_subscriptions` | Filter by customer, status, price |
| `change_subscription_plan` | Upgrade / downgrade with proration control |
| `cancel_subscription` | Immediate OR at-period-end cancellation |
| `list_invoices` | Filter by customer, subscription, status |
| `refund_payment` | Full or partial refund of charge / payment intent |
| `subscription_mrr` | Calculate current monthly recurring revenue (yearly plans normalized) |

## Install

### 1. Build

```bash
npm install
npm run build
```

### 2. Get a Stripe key

`https://dashboard.stripe.com/apikeys` — create a restricted key with these scopes for safety:
- Customers (read + write)
- Subscriptions (read + write)
- Invoices (read)
- Refunds (write)
- Payment Intents (read)

### 3. Wire it in

#### Claude Desktop / Cursor / Cline

```json
{
  "mcpServers": {
    "stripe-subs": {
      "command": "node",
      "args": ["/absolute/path/to/stripe-subscriptions-mcp-server/build/index.js"],
      "env": {
        "STRIPE_SECRET_KEY": "sk_live_..."
      }
    }
  }
}
```

(Claude Desktop config: `~/Library/Application Support/Claude/claude_desktop_config.json` or `%APPDATA%\Claude\claude_desktop_config.json`. Cursor: `~/.cursor/mcp.json`.)

## Usage examples

> "What's my current MRR?"
> Calls `subscription_mrr`.

> "Customer at alice@example.com is asking to downgrade. List their subscriptions, then change the active one to price_xyz with end-of-period proration."
> Chains `list_customers` -> `list_subscriptions` -> `change_subscription_plan`.

> "Refund the last charge for subscription sub_abc."
> Chains `list_invoices` -> `refund_payment`.

> "Show me all past_due subscriptions."
> Calls `list_subscriptions` with status filter.

## Safety

- Start with a `sk_test_` key in development. Switch to live only when you trust the workflow.
- Use a restricted key. Avoid root keys; they're a blast-radius risk.
- The MCP server runs locally — your key never leaves your machine except to call Stripe's API.

## License

MIT. Modify, redistribute, resell as part of a bigger product, no attribution required.
