import { isIP } from "node:net"
import { randomUUID } from "node:crypto"
import { decryptSecret, encryptSecret } from "./crypto"
import { badRequest, conflict, notFound } from "./errors"
import type { GatewayStore } from "./store"
import { isLoopbackAddress, isPrivateAddress, isUnsafeAddress } from "./workspace-url"

export const MODEL_PROVIDER_KINDS = [
  "openai-compatible",
  "anthropic",
  "google",
  "azure-openai",
  "ollama",
  "custom",
] as const
export type ModelProviderKind = (typeof MODEL_PROVIDER_KINDS)[number]

export type ModelProvider = {
  id: string
  tenantId: string
  name: string
  kind: ModelProviderKind
  baseUrl: string | null
  hasApiKey: boolean
  models: string[]
  defaultModel: string | null
  enabled: boolean
  createdBy: string
  createdAt: number
  updatedAt: number
}

export type WorkspaceModelRoute = {
  workspaceId: string
  providerId: string
  model: string
  updatedBy: string
  updatedAt: number
}

export type UrlPolicy = {
  allowLoopback: boolean
  allowInsecure: boolean
  allowPrivateRanges: boolean
}

type ProviderRow = {
  id: string
  tenant_id: string
  name: string
  kind: string
  base_url: string | null
  api_key_encrypted: string | null
  models: string
  default_model: string | null
  enabled: number
  created_by: string
  created_at: number
  updated_at: number
}

type RouteRow = {
  workspace_id: string
  provider_id: string
  model: string
  updated_by: string
  updated_at: number
}

const METADATA_HOSTS = new Set([
  "metadata",
  "metadata.google.internal",
  "metadata.google.internal.",
  "instance-data",
  "metadata.azure.internal",
])

export function isModelProviderKind(value: unknown): value is ModelProviderKind {
  return typeof value === "string" && (MODEL_PROVIDER_KINDS as readonly string[]).includes(value)
}

export function parseModelProviderKind(value: unknown): ModelProviderKind {
  if (!isModelProviderKind(value)) {
    throw badRequest(`Provider kind must be one of: ${MODEL_PROVIDER_KINDS.join(", ")}.`)
  }
  return value
}

function parseProviderName(value: unknown): string {
  if (typeof value !== "string") throw badRequest("Provider name is required.")
  const name = value.trim().replace(/[\u0000-\u001f\u007f]/g, "")
  if (name.length < 1 || name.length > 80) throw badRequest("Provider name must contain 1 to 80 characters.")
  return name
}

export function parseModelList(value: unknown): string[] {
  if (!Array.isArray(value)) throw badRequest("models must be an array of model IDs.")
  if (value.length === 0 || value.length > 200) throw badRequest("models must contain 1 to 200 model IDs.")
  const models: string[] = []
  const seen = new Set<string>()
  for (const entry of value) {
    if (typeof entry !== "string") throw badRequest("Each model ID must be a string.")
    const model = entry.trim()
    if (model.length < 1 || model.length > 200 || /[\u0000-\u001f\u007f]/.test(model)) {
      throw badRequest("Each model ID must contain 1 to 200 printable characters.")
    }
    if (seen.has(model)) continue
    seen.add(model)
    models.push(model)
  }
  return models
}

function parseModelId(value: unknown, models: string[], fallback?: string | null): string | null {
  if (value === undefined) return fallback ?? null
  if (value === null || value === "") return null
  if (typeof value !== "string") throw badRequest("defaultModel must be a model ID string.")
  const model = value.trim()
  if (!models.includes(model)) throw badRequest("defaultModel must be one of the configured models.")
  return model
}

export function validateModelBaseUrl(value: unknown, policy: UrlPolicy): string | null {
  if (value === undefined || value === null || value === "") return null
  if (typeof value !== "string") throw badRequest("baseUrl must be a string.")
  let url: URL
  try {
    url = new URL(value.trim())
  } catch {
    throw badRequest("baseUrl is not a valid URL.")
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw badRequest("baseUrl must use http or https.")
  if (url.username || url.password) throw badRequest("Do not put credentials in baseUrl.")
  if (url.search || url.hash) throw badRequest("baseUrl must not contain a query or fragment.")
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "")
  if (!host || METADATA_HOSTS.has(host)) throw badRequest("That baseUrl host is not allowed.")
  if (isIP(host)) {
    if (isUnsafeAddress(host)) throw badRequest("That baseUrl address is not allowed.")
    if (isPrivateAddress(host) && !policy.allowPrivateRanges) throw badRequest("Private baseUrl addresses are disabled.")
    if (isLoopbackAddress(host) && !policy.allowLoopback) throw badRequest("Loopback baseUrl addresses are disabled.")
  }
  if (url.protocol === "http:" && !policy.allowInsecure && !isLoopbackAddress(host) && !isPrivateAddress(host)) {
    throw badRequest("Remote baseUrl values must use HTTPS.")
  }
  const path = url.pathname.replace(/\/+$/, "")
  if (path.includes("..")) throw badRequest("The baseUrl path is not allowed.")
  url.pathname = path || "/"
  return url.toString().replace(/\/$/, "")
}

function parseApiKey(value: unknown): string | null {
  if (value === undefined || value === null || value === "") return null
  if (typeof value !== "string") throw badRequest("apiKey must be a string.")
  const key = value.trim()
  if (key.length > 4096 || /[\u0000-\u001f\u007f]/.test(key)) throw badRequest("apiKey contains invalid characters.")
  return key
}

function parseBooleanField(value: unknown, label: string, fallback: boolean): boolean {
  if (value === undefined) return fallback
  if (typeof value !== "boolean") throw badRequest(`${label} must be true or false.`)
  return value
}

function toProvider(row: ProviderRow): ModelProvider {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    name: row.name,
    kind: isModelProviderKind(row.kind) ? row.kind : "custom",
    baseUrl: row.base_url,
    hasApiKey: Boolean(row.api_key_encrypted),
    models: parseStoredModels(row.models),
    defaultModel: row.default_model,
    enabled: Number(row.enabled) !== 0,
    createdBy: row.created_by,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  }
}

function parseStoredModels(value: string): string[] {
  try {
    const parsed = JSON.parse(value) as unknown
    return Array.isArray(parsed) ? parsed.filter((entry): entry is string => typeof entry === "string") : []
  } catch {
    return []
  }
}

export function modelProviderView(provider: ModelProvider): Record<string, unknown> {
  return {
    id: provider.id,
    tenantId: provider.tenantId,
    name: provider.name,
    kind: provider.kind,
    baseUrl: provider.baseUrl,
    hasApiKey: provider.hasApiKey,
    models: provider.models,
    defaultModel: provider.defaultModel,
    enabled: provider.enabled,
    createdBy: provider.createdBy,
    createdAt: provider.createdAt,
    updatedAt: provider.updatedAt,
  }
}

export async function createModelProvider(
  store: GatewayStore,
  encryptionKey: Buffer,
  input: {
    tenantId: string
    name: unknown
    kind: unknown
    baseUrl?: unknown
    apiKey?: unknown
    models: unknown
    defaultModel?: unknown
    enabled?: unknown
    createdBy: string
    policy: UrlPolicy
  },
): Promise<ModelProvider> {
  const kind = parseModelProviderKind(input.kind)
  const name = parseProviderName(input.name)
  const baseUrl = validateModelBaseUrl(input.baseUrl, input.policy)
  if ((kind === "openai-compatible" || kind === "azure-openai" || kind === "ollama") && !baseUrl) {
    throw badRequest(`baseUrl is required for ${kind} providers.`)
  }
  const models = parseModelList(input.models)
  const defaultModel = parseModelId(input.defaultModel, models, models[0])
  const apiKey = parseApiKey(input.apiKey)
  const enabled = parseBooleanField(input.enabled, "enabled", true)
  const id = randomUUID()
  const at = Date.now()
  await store.database.execute(
    `INSERT INTO model_providers
       (id, tenant_id, name, kind, base_url, api_key_encrypted, models, default_model, enabled, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      input.tenantId,
      name,
      kind,
      baseUrl,
      apiKey ? encryptSecret(encryptionKey, apiKey) : null,
      JSON.stringify(models),
      defaultModel,
      enabled ? 1 : 0,
      input.createdBy,
      at,
      at,
    ],
  )
  const created = await findModelProvider(store, id)
  if (!created) throw new Error("Created model provider could not be read back.")
  return created
}

export async function findModelProvider(store: GatewayStore, id: string): Promise<ModelProvider | undefined> {
  const rows = await store.database.query<ProviderRow>("SELECT * FROM model_providers WHERE id = ? LIMIT 1", [id])
  return rows[0] ? toProvider(rows[0]) : undefined
}

export async function listModelProviders(store: GatewayStore, tenantId: string): Promise<ModelProvider[]> {
  const rows = await store.database.query<ProviderRow>(
    "SELECT * FROM model_providers WHERE tenant_id = ? ORDER BY created_at ASC",
    [tenantId],
  )
  return rows.map(toProvider)
}

export async function updateModelProvider(
  store: GatewayStore,
  encryptionKey: Buffer,
  provider: ModelProvider,
  patch: {
    name?: unknown
    kind?: unknown
    baseUrl?: unknown
    apiKey?: unknown
    models?: unknown
    defaultModel?: unknown
    enabled?: unknown
  },
  policy: UrlPolicy,
): Promise<ModelProvider> {
  const kind = patch.kind === undefined ? provider.kind : parseModelProviderKind(patch.kind)
  const name = patch.name === undefined ? provider.name : parseProviderName(patch.name)
  const baseUrl = patch.baseUrl === undefined ? provider.baseUrl : validateModelBaseUrl(patch.baseUrl, policy)
  const models = patch.models === undefined ? provider.models : parseModelList(patch.models)
  const defaultModel =
    patch.defaultModel === undefined
      ? provider.defaultModel && models.includes(provider.defaultModel)
        ? provider.defaultModel
        : models[0]
      : parseModelId(patch.defaultModel, models, models[0])
  const enabled = parseBooleanField(patch.enabled, "enabled", provider.enabled)
  if ((kind === "openai-compatible" || kind === "azure-openai" || kind === "ollama") && !baseUrl) {
    throw badRequest(`baseUrl is required for ${kind} providers.`)
  }
  let encrypted: string | null | undefined
  if (patch.apiKey !== undefined) {
    const apiKey = parseApiKey(patch.apiKey)
    encrypted = apiKey ? encryptSecret(encryptionKey, apiKey) : null
  }
  if (encrypted === undefined) {
    const rows = await store.database.query<{ api_key_encrypted: string | null }>(
      "SELECT api_key_encrypted FROM model_providers WHERE id = ? LIMIT 1",
      [provider.id],
    )
    encrypted = rows[0]?.api_key_encrypted ?? null
  }
  await store.database.execute(
    `UPDATE model_providers
        SET name = ?, kind = ?, base_url = ?, api_key_encrypted = ?, models = ?, default_model = ?, enabled = ?, updated_at = ?
      WHERE id = ?`,
    [
      name,
      kind,
      baseUrl,
      encrypted,
      JSON.stringify(models),
      defaultModel,
      enabled ? 1 : 0,
      Date.now(),
      provider.id,
    ],
  )
  const updated = await findModelProvider(store, provider.id)
  if (!updated) throw notFound("Model provider not found.")
  return updated
}

export async function deleteModelProvider(store: GatewayStore, providerId: string): Promise<void> {
  await store.database.execute("DELETE FROM workspace_model_routes WHERE provider_id = ?", [providerId])
  await store.database.execute("DELETE FROM model_providers WHERE id = ?", [providerId])
}

/** Decrypts an API key only for a server-side provider call; never return it over HTTP. */
export function revealModelApiKey(encryptionKey: Buffer, providerId: string, encrypted: string): string {
  try {
    return decryptSecret(encryptionKey, encrypted)
  } catch {
    throw new Error(`The API key for model provider ${providerId} could not be opened.`)
  }
}

export async function setWorkspaceModelRoute(
  store: GatewayStore,
  input: { workspaceId: string; providerId: string; model: unknown; updatedBy: string; workspaceTenantId?: string },
): Promise<WorkspaceModelRoute> {
  const provider = await findModelProvider(store, input.providerId)
  if (!provider) throw notFound("Model provider not found.")
  if (!provider.enabled) throw conflict("That model provider is disabled.")
  if (!input.workspaceTenantId || input.workspaceTenantId !== provider.tenantId) {
    throw badRequest("The model provider belongs to a different tenant than the workspace.")
  }
  if (typeof input.model !== "string" || !provider.models.includes(input.model.trim())) {
    throw badRequest("model must be one of the provider's configured models.")
  }
  const model = input.model.trim()
  const at = Date.now()
  await store.database.execute(
    `INSERT INTO workspace_model_routes (workspace_id, provider_id, model, updated_by, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (workspace_id) DO UPDATE SET
       provider_id = excluded.provider_id, model = excluded.model, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
    [input.workspaceId, provider.id, model, input.updatedBy, at],
  )
  return { workspaceId: input.workspaceId, providerId: provider.id, model, updatedBy: input.updatedBy, updatedAt: at }
}

export async function findWorkspaceModelRoute(
  store: GatewayStore,
  workspaceId: string,
): Promise<(WorkspaceModelRoute & { provider: ModelProvider | null }) | undefined> {
  const rows = await store.database.query<RouteRow>(
    "SELECT * FROM workspace_model_routes WHERE workspace_id = ? LIMIT 1",
    [workspaceId],
  )
  const row = rows[0]
  if (!row) return undefined
  const provider = await findModelProvider(store, row.provider_id)
  return {
    workspaceId: row.workspace_id,
    providerId: row.provider_id,
    model: row.model,
    updatedBy: row.updated_by,
    updatedAt: Number(row.updated_at),
    provider: provider ?? null,
  }
}

export async function clearWorkspaceModelRoute(store: GatewayStore, workspaceId: string): Promise<void> {
  await store.database.execute("DELETE FROM workspace_model_routes WHERE workspace_id = ?", [workspaceId])
}
