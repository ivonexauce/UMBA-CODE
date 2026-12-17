import { randomUUID } from "node:crypto"
import { badRequest, GatewayError } from "./errors"
import { PLAN_CATALOG, isTenantPlan, updateTenant, type Tenant, type TenantPlan } from "./tenancy"
import type { GatewayStore } from "./store"

export type BillingMode = "disabled" | "sandbox"

export type BillingAccount = {
  tenantId: string
  provider: string
  mode: BillingMode
  plan: TenantPlan
  status: string
  createdAt: number
  updatedAt: number
}

export type BillingCheckout = {
  id: string
  tenantId: string
  plan: TenantPlan
  amountCents: number
  currency: string
  status: string
  provider: string
  mode: BillingMode
  createdBy: string
  createdAt: number
  completedAt: number | null
}

type AccountRow = {
  tenant_id: string
  provider: string
  mode: string
  plan: string
  status: string
  created_at: number
  updated_at: number
}

type CheckoutRow = {
  id: string
  tenant_id: string
  plan: string
  amount_cents: number
  currency: string
  status: string
  provider: string
  mode: string
  created_by: string
  created_at: number
  completed_at: number | null
}

function toMode(value: string): BillingMode {
  return value === "sandbox" ? "sandbox" : "disabled"
}

function toAccount(row: AccountRow): BillingAccount {
  return {
    tenantId: row.tenant_id,
    provider: row.provider,
    mode: toMode(row.mode),
    plan: isTenantPlan(row.plan) ? row.plan : "sandbox",
    status: row.status,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  }
}

function toCheckout(row: CheckoutRow): BillingCheckout {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    plan: isTenantPlan(row.plan) ? row.plan : "sandbox",
    amountCents: Number(row.amount_cents),
    currency: row.currency,
    status: row.status,
    provider: row.provider,
    mode: toMode(row.mode),
    createdBy: row.created_by,
    createdAt: Number(row.created_at),
    completedAt: row.completed_at === null ? null : Number(row.completed_at),
  }
}

export async function ensureBillingAccount(
  store: GatewayStore,
  tenant: Tenant,
  mode: BillingMode,
  now = Date.now(),
): Promise<BillingAccount> {
  const existing = await store.database.query<AccountRow>(
    "SELECT * FROM billing_accounts WHERE tenant_id = ? LIMIT 1",
    [tenant.id],
  )
  if (!existing[0]) {
    await store.database.execute(
      `INSERT INTO billing_accounts (tenant_id, provider, mode, plan, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'active', ?, ?)`,
      [tenant.id, "sandbox", mode, tenant.plan, now, now],
    )
  } else {
    await store.database.execute(
      "UPDATE billing_accounts SET provider = ?, mode = ?, plan = ?, status = ?, updated_at = ? WHERE tenant_id = ?",
      ["sandbox", mode, tenant.plan, existing[0].status === "active" ? "active" : existing[0].status, now, tenant.id],
    )
  }
  const rows = await store.database.query<AccountRow>(
    "SELECT * FROM billing_accounts WHERE tenant_id = ? LIMIT 1",
    [tenant.id],
  )
  if (!rows[0]) throw new Error("Billing account could not be read back.")
  return toAccount(rows[0])
}

export async function getBillingState(
  store: GatewayStore,
  tenant: Tenant,
  mode: BillingMode,
  now = Date.now(),
): Promise<Record<string, unknown>> {
  const enabled = mode === "sandbox"
  const account = await ensureBillingAccount(store, tenant, mode, now)
  const rows = await store.database.query<CheckoutRow>(
    "SELECT * FROM billing_checkouts WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 20",
    [tenant.id],
  )
  const events = await store.database.query<{
    id: string
    type: string
    provider_event_id: string
    detail: string
    at: number
  }>("SELECT id, type, provider_event_id, detail, at FROM billing_events WHERE tenant_id = ? ORDER BY at DESC LIMIT 20", [
    tenant.id,
  ])
  return {
    tenantId: tenant.id,
    mode: enabled ? "sandbox" : "disabled",
    enabled,
    sandbox: enabled,
    livePayments: false,
    notice: enabled
      ? "Sandbox billing only. Checkouts are simulated locally and never contact a payment provider."
      : "Billing is disabled. No payment provider is configured.",
    plans: Object.values(PLAN_CATALOG),
    account,
    checkouts: rows.map(toCheckout),
    events: events.map((event) => ({
      id: event.id,
      type: event.type,
      providerEventId: event.provider_event_id,
      at: Number(event.at),
    })),
  }
}

export async function sandboxCheckout(
  store: GatewayStore,
  input: { tenant: Tenant; plan: unknown; actorId: string; mode: BillingMode; now?: number },
): Promise<{ checkout: BillingCheckout; tenant: Tenant; simulated: true }> {
  if (input.mode !== "sandbox") {
    throw new GatewayError(403, "billing_disabled", "Billing is disabled in this deployment. No charge was made.")
  }
  if (!isTenantPlan(input.plan)) throw badRequest("plan must be sandbox, team or enterprise.")
  const plan: TenantPlan = input.plan
  const now = input.now ?? Date.now()
  const id = randomUUID()
  const definition = PLAN_CATALOG[plan]
  await store.database.execute(
    `INSERT INTO billing_checkouts
       (id, tenant_id, plan, amount_cents, currency, status, provider, mode, created_by, created_at, completed_at)
     VALUES (?, ?, ?, ?, ?, 'succeeded', 'sandbox', 'sandbox', ?, ?, ?)`,
    [id, input.tenant.id, plan, definition.pricePerMonthCents, definition.currency, input.actorId, now, now],
  )
  await store.database.execute(
    `INSERT INTO billing_events (id, tenant_id, type, provider_event_id, detail, at)
     VALUES (?, ?, 'checkout.succeeded', ?, ?, ?)`,
    [
      randomUUID(),
      input.tenant.id,
      `sandbox_${id}`,
      JSON.stringify({ plan, amountCents: definition.pricePerMonthCents, currency: definition.currency, simulated: true }),
      now,
    ],
  )
  const updatedTenant = await updateTenant(store, input.tenant, { plan })
  const rows = await store.database.query<CheckoutRow>("SELECT * FROM billing_checkouts WHERE id = ? LIMIT 1", [id])
  if (!rows[0]) throw new Error("Created checkout could not be read back.")
  return { checkout: toCheckout(rows[0]), tenant: updatedTenant, simulated: true }
}
