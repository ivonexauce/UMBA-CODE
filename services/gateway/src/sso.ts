import { createPublicKey, randomUUID, verify as verifySignature, type JsonWebKey } from "node:crypto"
import { decryptSecret, encryptSecret, hashPassword, randomToken, safeEqualText, sha256 } from "./crypto"
import { badRequest, forbidden, GatewayError, notFound } from "./errors"
import { parseEmail } from "./http"
import type { User } from "./store"
import { isLoopbackAddress } from "./workspace-url"
import type { GatewayStore } from "./store"

export type SsoProvider = {
  id: string
  name: string
  issuer: string
  clientId: string
  hasClientSecret: boolean
  scopes: string[]
  allowedDomains: string[]
  defaultRole: "member" | "viewer"
  autoProvision: boolean
  allowUnverifiedEmail: boolean
  enabled: boolean
  createdAt: number
  updatedAt: number
}

type ProviderRow = {
  id: string
  name: string
  issuer: string
  client_id: string
  client_secret: string
  scopes: string
  allowed_domains: string
  default_role: string
  auto_provision: number
  allow_unverified_email: number
  enabled: number
  created_at: number
  updated_at: number
}

type LoginStateRow = {
  state_hash: string
  provider_id: string
  nonce: string
  code_verifier_encrypted: string
  redirect_uri: string
  return_to: string
  expires_at: number
  created_at: number
}

type OidcMetadata = {
  issuer: string
  authorizationEndpoint: string
  tokenEndpoint: string
  jwksUri: string
}

type Jwks = { keys: Array<Record<string, unknown>> }

type DiscoveryCacheEntry = { expiresAt: number; metadata: OidcMetadata }
type JwksCacheEntry = { expiresAt: number; jwks: Jwks }

const DISCOVERY_TTL_MS = 5 * 60 * 1000
const JWKS_TTL_MS = 5 * 60 * 1000
const STATE_TTL_MS = 10 * 60 * 1000
const IDP_TIMEOUT_MS = 10_000
const discoveryCache = new Map<string, DiscoveryCacheEntry>()
const jwksCache = new Map<string, JwksCacheEntry>()

const SSO_ROLES = ["member", "viewer"] as const
type SsoRole = (typeof SSO_ROLES)[number]

function isSsoRole(value: unknown): value is SsoRole {
  return typeof value === "string" && (SSO_ROLES as readonly string[]).includes(value)
}

function parseProviderName(value: unknown): string {
  if (typeof value !== "string") throw badRequest("SSO provider name is required.")
  const name = value.trim().replace(/[\u0000-\u001f\u007f]/g, "")
  if (name.length < 1 || name.length > 80) throw badRequest("SSO provider name must contain 1 to 80 characters.")
  return name
}

function parseIssuer(value: unknown): string {
  if (typeof value !== "string") throw badRequest("issuer is required.")
  let url: URL
  try {
    url = new URL(value.trim())
  } catch {
    throw badRequest("issuer must be an absolute URL.")
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw badRequest("issuer must use https.")
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "")
  if (url.protocol === "http:" && !isLoopbackAddress(host)) throw badRequest("issuer must use HTTPS (except loopback development IdPs).")
  if (url.username || url.password) throw badRequest("issuer must not contain credentials.")
  if (url.search || url.hash) throw badRequest("issuer must not contain a query or fragment.")
  return url.toString().replace(/\/$/, "")
}

function parseClientId(value: unknown): string {
  if (typeof value !== "string") throw badRequest("clientId is required.")
  const clientId = value.trim()
  if (clientId.length < 1 || clientId.length > 200 || /[\u0000-\u001f\u007f]/.test(clientId)) {
    throw badRequest("clientId must contain 1 to 200 printable characters.")
  }
  return clientId
}

function parseClientSecret(value: unknown): string {
  if (typeof value !== "string") throw badRequest("clientSecret is required.")
  if (value.length < 1 || value.length > 4096 || /[\u0000-\u001f\u007f]/.test(value)) {
    throw badRequest("clientSecret must contain 1 to 4096 printable characters.")
  }
  return value
}

function parseScopes(value: unknown): string[] {
  if (value === undefined) return ["openid", "email", "profile"]
  const entries = Array.isArray(value) ? value : typeof value === "string" ? value.split(/\s+/) : undefined
  if (!entries) throw badRequest("scopes must be an array of strings or a space-separated string.")
  const scopes: string[] = []
  for (const entry of entries) {
    if (typeof entry !== "string") throw badRequest("Each scope must be a string.")
    const scope = entry.trim()
    if (!scope) continue
    if (!/^[A-Za-z0-9._:/-]{1,80}$/.test(scope)) throw badRequest("scopes contains an invalid scope value.")
    if (!scopes.includes(scope)) scopes.push(scope)
  }
  if (scopes.length === 0 || scopes.length > 30) throw badRequest("scopes must contain 1 to 30 values.")
  if (!scopes.includes("openid")) throw badRequest("scopes must include openid.")
  return scopes
}

function parseAllowedDomains(value: unknown): string[] {
  if (value === undefined || value === null || value === "") return []
  const entries = Array.isArray(value) ? value : typeof value === "string" ? value.split(/[\s,]+/) : undefined
  if (!entries) throw badRequest("allowedDomains must be an array of domains.")
  const domains: string[] = []
  for (const entry of entries) {
    if (typeof entry !== "string") throw badRequest("Each allowed domain must be a string.")
    const domain = entry.trim().toLowerCase().replace(/^@/, "")
    if (!domain) continue
    if (domain.length > 253 || !/^[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?$/.test(domain) || domain.includes("..")) {
      throw badRequest("allowedDomains contains an invalid domain.")
    }
    if (!domains.includes(domain)) domains.push(domain)
  }
  if (domains.length > 50) throw badRequest("allowedDomains supports at most 50 domains.")
  return domains
}

function parseDefaultRole(value: unknown): SsoRole {
  if (value === undefined) return "member"
  if (!isSsoRole(value)) throw badRequest("defaultRole must be member or viewer.")
  return value
}

function parseBoolean(value: unknown, label: string, fallback: boolean): boolean {
  if (value === undefined) return fallback
  if (typeof value !== "boolean") throw badRequest(`${label} must be true or false.`)
  return value
}

function parseStringArray(value: string): string[] {
  try {
    const parsed = JSON.parse(value) as unknown
    return Array.isArray(parsed) ? parsed.filter((entry): entry is string => typeof entry === "string") : []
  } catch {
    return []
  }
}

function toProvider(row: ProviderRow): SsoProvider {
  const role = isSsoRole(row.default_role) ? row.default_role : "member"
  return {
    id: row.id,
    name: row.name,
    issuer: row.issuer,
    clientId: row.client_id,
    hasClientSecret: Boolean(row.client_secret),
    scopes: parseStringArray(row.scopes),
    allowedDomains: parseStringArray(row.allowed_domains),
    defaultRole: role,
    autoProvision: Number(row.auto_provision) !== 0,
    allowUnverifiedEmail: Number(row.allow_unverified_email) !== 0,
    enabled: Number(row.enabled) !== 0,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  }
}

export function ssoProviderView(provider: SsoProvider): Record<string, unknown> {
  return {
    id: provider.id,
    name: provider.name,
    issuer: provider.issuer,
    clientId: provider.clientId,
    hasClientSecret: provider.hasClientSecret,
    scopes: provider.scopes,
    allowedDomains: provider.allowedDomains,
    defaultRole: provider.defaultRole,
    autoProvision: provider.autoProvision,
    allowUnverifiedEmail: provider.allowUnverifiedEmail,
    enabled: provider.enabled,
    createdAt: provider.createdAt,
    updatedAt: provider.updatedAt,
  }
}

export async function createSsoProvider(
  store: GatewayStore,
  encryptionKey: Buffer,
  input: Record<string, unknown>,
): Promise<SsoProvider> {
  const name = parseProviderName(input.name)
  const issuer = parseIssuer(input.issuer)
  const clientId = parseClientId(input.clientId)
  const clientSecret = parseClientSecret(input.clientSecret)
  const scopes = parseScopes(input.scopes)
  const allowedDomains = parseAllowedDomains(input.allowedDomains)
  const defaultRole = parseDefaultRole(input.defaultRole)
  const autoProvision = parseBoolean(input.autoProvision, "autoProvision", true)
  const allowUnverifiedEmail = parseBoolean(input.allowUnverifiedEmail, "allowUnverifiedEmail", false)
  const enabled = parseBoolean(input.enabled, "enabled", true)
  const id = randomUUID()
  const at = Date.now()
  await store.database.execute(
    `INSERT INTO sso_providers
       (id, name, issuer, client_id, client_secret, scopes, allowed_domains, default_role,
        auto_provision, allow_unverified_email, enabled, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      name,
      issuer,
      clientId,
      encryptSecret(encryptionKey, clientSecret),
      JSON.stringify(scopes),
      JSON.stringify(allowedDomains),
      defaultRole,
      autoProvision ? 1 : 0,
      allowUnverifiedEmail ? 1 : 0,
      enabled ? 1 : 0,
      at,
      at,
    ],
  )
  const created = await findSsoProvider(store, id)
  if (!created) throw new Error("Created SSO provider could not be read back.")
  return created
}

export async function findSsoProvider(store: GatewayStore, id: string): Promise<SsoProvider | undefined> {
  const rows = await store.database.query<ProviderRow>("SELECT * FROM sso_providers WHERE id = ? LIMIT 1", [id])
  return rows[0] ? toProvider(rows[0]) : undefined
}

export async function listSsoProviders(store: GatewayStore): Promise<SsoProvider[]> {
  const rows = await store.database.query<ProviderRow>("SELECT * FROM sso_providers ORDER BY created_at ASC")
  return rows.map(toProvider)
}

export async function updateSsoProvider(
  store: GatewayStore,
  encryptionKey: Buffer,
  provider: SsoProvider,
  input: Record<string, unknown>,
): Promise<SsoProvider> {
  const name = input.name === undefined ? provider.name : parseProviderName(input.name)
  const issuer = input.issuer === undefined ? provider.issuer : parseIssuer(input.issuer)
  const clientId = input.clientId === undefined ? provider.clientId : parseClientId(input.clientId)
  const scopes = input.scopes === undefined ? provider.scopes : parseScopes(input.scopes)
  const allowedDomains = input.allowedDomains === undefined ? provider.allowedDomains : parseAllowedDomains(input.allowedDomains)
  const defaultRole = input.defaultRole === undefined ? provider.defaultRole : parseDefaultRole(input.defaultRole)
  const autoProvision = parseBoolean(input.autoProvision, "autoProvision", provider.autoProvision)
  const allowUnverifiedEmail = parseBoolean(
    input.allowUnverifiedEmail,
    "allowUnverifiedEmail",
    provider.allowUnverifiedEmail,
  )
  const enabled = parseBoolean(input.enabled, "enabled", provider.enabled)
  let secret: string | undefined
  if (input.clientSecret !== undefined) secret = encryptSecret(encryptionKey, parseClientSecret(input.clientSecret))
  if (secret === undefined) {
    const rows = await store.database.query<{ client_secret: string }>(
      "SELECT client_secret FROM sso_providers WHERE id = ? LIMIT 1",
      [provider.id],
    )
    secret = rows[0]?.client_secret
    if (!secret) throw new Error("SSO client secret is missing.")
  }
  await store.database.execute(
    `UPDATE sso_providers
        SET name = ?, issuer = ?, client_id = ?, client_secret = ?, scopes = ?, allowed_domains = ?,
            default_role = ?, auto_provision = ?, allow_unverified_email = ?, enabled = ?, updated_at = ?
      WHERE id = ?`,
    [
      name,
      issuer,
      clientId,
      secret,
      JSON.stringify(scopes),
      JSON.stringify(allowedDomains),
      defaultRole,
      autoProvision ? 1 : 0,
      allowUnverifiedEmail ? 1 : 0,
      enabled ? 1 : 0,
      Date.now(),
      provider.id,
    ],
  )
  const updated = await findSsoProvider(store, provider.id)
  if (!updated) throw notFound("SSO provider not found.")
  return updated
}

export async function deleteSsoProvider(store: GatewayStore, providerId: string): Promise<void> {
  await store.database.execute("DELETE FROM oidc_login_states WHERE provider_id = ?", [providerId])
  await store.database.execute("DELETE FROM user_identities WHERE provider_id = ?", [providerId])
  await store.database.execute("DELETE FROM sso_providers WHERE id = ?", [providerId])
}

function parseHttpUrl(value: unknown, label: string): string {
  if (typeof value !== "string") throw new GatewayError(502, "sso_error", `The identity provider returned an invalid ${label}.`)
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new GatewayError(502, "sso_error", `The identity provider returned an invalid ${label}.`)
  }
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "")
  if (url.protocol !== "https:" && !(url.protocol === "http:" && isLoopbackAddress(host))) {
    throw new GatewayError(502, "sso_error", `The identity provider ${label} must use HTTPS.`)
  }
  if (url.username || url.password) throw new GatewayError(502, "sso_error", `The identity provider ${label} contains credentials.`)
  return url.toString()
}

export async function discoverOidc(
  provider: SsoProvider,
  fetchImpl: typeof fetch = fetch,
  now = Date.now(),
): Promise<OidcMetadata> {
  const cached = discoveryCache.get(provider.issuer)
  if (cached && cached.expiresAt > now) return cached.metadata
  const discoveryUrl = `${provider.issuer}/.well-known/openid-configuration`
  let response: Response
  try {
    response = await fetchImpl(discoveryUrl, {
      headers: { accept: "application/json" },
      redirect: "manual",
      signal: AbortSignal.timeout(IDP_TIMEOUT_MS),
    })
  } catch {
    throw new GatewayError(502, "sso_error", "The identity provider metadata could not be loaded.")
  }
  if (response.status !== 200) throw new GatewayError(502, "sso_error", "The identity provider metadata could not be loaded.")
  let document: unknown
  try {
    document = await response.json()
  } catch {
    throw new GatewayError(502, "sso_error", "The identity provider metadata is not valid JSON.")
  }
  if (!document || typeof document !== "object" || Array.isArray(document)) {
    throw new GatewayError(502, "sso_error", "The identity provider metadata is invalid.")
  }
  const record = document as Record<string, unknown>
  if (typeof record.issuer !== "string" || record.issuer.replace(/\/$/, "") !== provider.issuer) {
    throw new GatewayError(502, "sso_error", "The identity provider issuer does not match its metadata.")
  }
  const metadata: OidcMetadata = {
    issuer: provider.issuer,
    authorizationEndpoint: parseHttpUrl(record.authorization_endpoint, "authorization_endpoint"),
    tokenEndpoint: parseHttpUrl(record.token_endpoint, "token_endpoint"),
    jwksUri: parseHttpUrl(record.jwks_uri, "jwks_uri"),
  }
  discoveryCache.set(provider.issuer, { expiresAt: now + DISCOVERY_TTL_MS, metadata })
  return metadata
}

async function fetchJwks(jwksUri: string, fetchImpl: typeof fetch, now: number): Promise<Jwks> {
  const cached = jwksCache.get(jwksUri)
  if (cached && cached.expiresAt > now) return cached.jwks
  let response: Response
  try {
    response = await fetchImpl(jwksUri, {
      headers: { accept: "application/json" },
      redirect: "manual",
      signal: AbortSignal.timeout(IDP_TIMEOUT_MS),
    })
  } catch {
    throw new GatewayError(502, "sso_error", "The identity provider signing keys could not be loaded.")
  }
  if (response.status !== 200) throw new GatewayError(502, "sso_error", "The identity provider signing keys could not be loaded.")
  let document: unknown
  try {
    document = await response.json()
  } catch {
    throw new GatewayError(502, "sso_error", "The identity provider signing keys are not valid JSON.")
  }
  const keys =
    document && typeof document === "object" && !Array.isArray(document) && Array.isArray((document as Record<string, unknown>).keys)
      ? ((document as Record<string, unknown>).keys as unknown[]).filter(
          (entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === "object" && !Array.isArray(entry),
        )
      : []
  if (keys.length === 0) throw new GatewayError(502, "sso_error", "The identity provider has no signing keys.")
  const jwks = { keys }
  jwksCache.set(jwksUri, { expiresAt: now + JWKS_TTL_MS, jwks })
  return jwks
}

function hashForAlg(alg: string): string | undefined {
  if (alg === "RS256" || alg === "ES256") return "sha256"
  if (alg === "RS384" || alg === "ES384") return "sha384"
  if (alg === "RS512" || alg === "ES512") return "sha512"
  return undefined
}

function verifyJwtSignature(token: string, jwks: Jwks): { header: Record<string, unknown>; payload: Record<string, unknown> } {
  const parts = token.split(".")
  if (parts.length !== 3) throw new GatewayError(401, "sso_error", "The identity provider returned a malformed ID token.")
  let header: unknown
  let payload: unknown
  let signature: Buffer
  try {
    header = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"))
    payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"))
    signature = Buffer.from(parts[2], "base64url")
  } catch {
    throw new GatewayError(401, "sso_error", "The identity provider returned a malformed ID token.")
  }
  if (!header || typeof header !== "object" || Array.isArray(header)) throw new GatewayError(401, "sso_error", "The ID token header is invalid.")
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new GatewayError(401, "sso_error", "The ID token payload is invalid.")
  const headerRecord = header as Record<string, unknown>
  const alg = typeof headerRecord.alg === "string" ? headerRecord.alg : ""
  const hash = hashForAlg(alg)
  if (!hash) throw new GatewayError(401, "sso_error", "The ID token algorithm is not allowed.")
  const kid = typeof headerRecord.kid === "string" ? headerRecord.kid : ""
  const candidates = jwks.keys.filter((key) => {
    const keyAlg = typeof key.alg === "string" ? key.alg : undefined
    const keyType = typeof key.kty === "string" ? key.kty : undefined
    if (alg.startsWith("RS") && keyType !== "RSA") return false
    if (alg.startsWith("ES") && keyType !== "EC") return false
    if (keyAlg && keyAlg !== alg) return false
    if (kid && typeof key.kid === "string" && key.kid !== kid) return false
    return true
  })
  const candidatesToTry = kid
    ? candidates
    : jwks.keys.filter((key) => (typeof key.kty === "string" ? key.kty === (alg.startsWith("RS") ? "RSA" : "EC") : false))
  const signingInput = Buffer.from(`${parts[0]}.${parts[1]}`)
  const verified = candidatesToTry.some((jwk) => {
    try {
      const keyObject = createPublicKey({ key: jwk as unknown as JsonWebKey, format: "jwk" })
      if (alg.startsWith("RS")) return verifySignature(hash, signingInput, keyObject, signature)
      return verifySignature(hash, signingInput, { key: keyObject, dsaEncoding: "ieee-p1363" }, signature)
    } catch {
      return false
    }
  })
  if (!verified) throw new GatewayError(401, "sso_error", "The ID token signature is invalid.")
  return { header: headerRecord, payload: payload as Record<string, unknown> }
}

function validateClaims(
  payload: Record<string, unknown>,
  provider: SsoProvider,
  expectedNonce: string,
  now: number,
): { subject: string; email: string; emailVerified: boolean } {
  const issuer = typeof payload.iss === "string" ? payload.iss.replace(/\/$/, "") : ""
  if (issuer !== provider.issuer) throw new GatewayError(401, "sso_error", "The ID token issuer is invalid.")
  const audience = Array.isArray(payload.aud) ? payload.aud : [payload.aud]
  if (!audience.some((entry) => entry === provider.clientId)) {
    throw new GatewayError(401, "sso_error", "The ID token audience is invalid.")
  }
  if (typeof payload.azp === "string" && payload.azp !== provider.clientId) {
    throw new GatewayError(401, "sso_error", "The ID token authorized party is invalid.")
  }
  const expires = typeof payload.exp === "number" ? payload.exp : NaN
  if (!Number.isFinite(expires) || expires * 1000 <= now) throw new GatewayError(401, "sso_error", "The ID token has expired.")
  if (typeof payload.iat === "number" && payload.iat * 1000 > now + 5 * 60 * 1000) {
    throw new GatewayError(401, "sso_error", "The ID token was issued in the future.")
  }
  if (typeof payload.nonce !== "string" || !safeEqualText(payload.nonce, expectedNonce)) {
    throw new GatewayError(401, "sso_error", "The ID token nonce is invalid.")
  }
  if (typeof payload.sub !== "string" || payload.sub.length < 1 || payload.sub.length > 255) {
    throw new GatewayError(401, "sso_error", "The ID token subject is missing.")
  }
  let email: string
  try {
    email = parseEmail(payload.email)
  } catch {
    throw new GatewayError(401, "sso_error", "The identity provider did not return a valid email address.")
  }
  const emailVerified = payload.email_verified === true || payload.email_verified === "true"
  if (!emailVerified && !provider.allowUnverifiedEmail) {
    throw new GatewayError(401, "sso_error", "The identity provider has not verified that email address.")
  }
  if (provider.allowedDomains.length > 0) {
    const domain = email.split("@")[1] ?? ""
    if (!provider.allowedDomains.includes(domain)) {
      throw new GatewayError(403, "sso_error", "That email domain is not allowed for this SSO provider.")
    }
  }
  return { subject: payload.sub, email, emailVerified }
}

function sanitizeReturnTo(value: unknown): string {
  if (value === undefined || value === null || value === "") return "/"
  if (typeof value !== "string") throw badRequest("returnTo must be a relative path.")
  const target = value.trim()
  if (target.length > 500 || !target.startsWith("/") || target.startsWith("//") || target.includes("\\") || /[\u0000-\u001f\u007f]/.test(target)) {
    throw badRequest("returnTo must be a relative path on this origin.")
  }
  return target
}

function validateRedirectUri(value: unknown): string {
  if (typeof value !== "string") throw badRequest("redirectUri is required.")
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw badRequest("redirectUri must be an absolute URL.")
  }
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "")
  if (url.protocol !== "https:" && !(url.protocol === "http:" && isLoopbackAddress(host))) {
    throw badRequest("redirectUri must use HTTPS (except loopback development).")
  }
  if (url.username || url.password) throw badRequest("redirectUri must not contain credentials.")
  if (url.hash) throw badRequest("redirectUri must not contain a fragment.")
  return url.toString()
}

export async function beginSsoLogin(
  store: GatewayStore,
  encryptionKey: Buffer,
  provider: SsoProvider,
  input: { redirectUri: string; returnTo?: unknown; fetchImpl?: typeof fetch; now?: number },
): Promise<{ url: string; expiresAt: number; state: string }> {
  if (!provider.enabled) throw forbidden("That SSO provider is disabled.")
  const now = input.now ?? Date.now()
  const metadata = await discoverOidc(provider, input.fetchImpl, now)
  const redirectUri = validateRedirectUri(input.redirectUri)
  const returnTo = sanitizeReturnTo(input.returnTo)
  const state = randomToken(32)
  const nonce = randomToken(32)
  const verifier = randomToken(48)
  const challenge = sha256(verifier)
  const expiresAt = now + STATE_TTL_MS
  await store.database.execute("DELETE FROM oidc_login_states WHERE expires_at <= ?", [now])
  await store.database.execute(
    `INSERT INTO oidc_login_states
       (state_hash, provider_id, nonce, code_verifier_encrypted, redirect_uri, return_to, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [sha256(state), provider.id, nonce, encryptSecret(encryptionKey, verifier), redirectUri, returnTo, expiresAt, now],
  )
  const authorizationUrl = new URL(metadata.authorizationEndpoint)
  authorizationUrl.searchParams.set("response_type", "code")
  authorizationUrl.searchParams.set("client_id", provider.clientId)
  authorizationUrl.searchParams.set("redirect_uri", redirectUri)
  authorizationUrl.searchParams.set("scope", provider.scopes.join(" "))
  authorizationUrl.searchParams.set("state", state)
  authorizationUrl.searchParams.set("nonce", nonce)
  authorizationUrl.searchParams.set("code_challenge", challenge)
  authorizationUrl.searchParams.set("code_challenge_method", "S256")
  return { url: authorizationUrl.toString(), expiresAt, state }
}

export type SsoCompletion = {
  user: User
  token: string
  csrf: string
  expiresAt: number
  returnTo: string
  provider: SsoProvider
}

export async function completeSsoLogin(
  store: GatewayStore,
  encryptionKey: Buffer,
  input: {
    provider: SsoProvider
    code: string
    state: string
    redirectUri: string
    fetchImpl?: typeof fetch
    now?: number
    sessionTtlMs: number
    clientIp?: string
    userAgent?: string
  },
): Promise<SsoCompletion> {
  const now = input.now ?? Date.now()
  const fetchImpl = input.fetchImpl ?? fetch
  if (!input.provider.enabled) throw forbidden("That SSO provider is disabled.")
  if (!input.code || input.code.length > 4096) throw badRequest("The authorization code is missing.")
  if (!input.state || input.state.length > 512) throw badRequest("The authorization state is missing.")
  const redirectUri = validateRedirectUri(input.redirectUri)
  const rows = await store.database.query<LoginStateRow>(
    "SELECT * FROM oidc_login_states WHERE state_hash = ? LIMIT 1",
    [sha256(input.state)],
  )
  const row = rows[0]
  if (!row) throw new GatewayError(400, "sso_error", "The SSO login state is unknown or already used.")
  await store.database.execute("DELETE FROM oidc_login_states WHERE state_hash = ?", [row.state_hash])
  if (row.provider_id !== input.provider.id) throw new GatewayError(400, "sso_error", "The SSO login state belongs to another provider.")
  if (Number(row.expires_at) <= now) throw new GatewayError(400, "sso_error", "The SSO login state has expired.")
  if (row.redirect_uri !== redirectUri) throw new GatewayError(400, "sso_error", "The SSO redirect URI does not match the login state.")
  const verifier = decryptSecret(encryptionKey, row.code_verifier_encrypted)
  const metadata = await discoverOidc(input.provider, fetchImpl, now)

  let secret: string
  const secretRows = await store.database.query<{ client_secret: string }>(
    "SELECT client_secret FROM sso_providers WHERE id = ? LIMIT 1",
    [input.provider.id],
  )
  if (!secretRows[0]) throw new GatewayError(403, "sso_error", "The SSO provider no longer exists.")
  try {
    secret = decryptSecret(encryptionKey, secretRows[0].client_secret)
  } catch {
    throw new GatewayError(500, "internal_error", "The SSO client secret could not be opened.")
  }
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code: input.code,
    redirect_uri: redirectUri,
    client_id: input.provider.clientId,
    client_secret: secret,
    code_verifier: verifier,
  })
  let tokenResponse: Response
  try {
    tokenResponse = await fetchImpl(metadata.tokenEndpoint, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body,
      redirect: "manual",
      signal: AbortSignal.timeout(IDP_TIMEOUT_MS),
    })
  } catch {
    throw new GatewayError(502, "sso_error", "The identity provider token endpoint could not be reached.")
  }
  if (tokenResponse.status !== 200) {
    throw new GatewayError(401, "sso_error", "The identity provider rejected the authorization code.")
  }
  let tokenDocument: unknown
  try {
    tokenDocument = await tokenResponse.json()
  } catch {
    throw new GatewayError(502, "sso_error", "The identity provider token response is not valid JSON.")
  }
  const idToken =
    tokenDocument && typeof tokenDocument === "object" && !Array.isArray(tokenDocument)
      ? (tokenDocument as Record<string, unknown>).id_token
      : undefined
  if (typeof idToken !== "string" || idToken.length > 32_768) {
    throw new GatewayError(401, "sso_error", "The identity provider did not return an ID token.")
  }
  const jwks = await fetchJwks(metadata.jwksUri, fetchImpl, now)
  const { payload } = verifyJwtSignature(idToken, jwks)
  const claims = validateClaims(payload, input.provider, row.nonce, now)

  const identityRows = await store.database.query<{ user_id: string }>(
    "SELECT user_id FROM user_identities WHERE provider_id = ? AND subject = ? LIMIT 1",
    [input.provider.id, claims.subject],
  )
  let user: User | undefined
  const identityUserId = identityRows[0]?.user_id
  if (identityUserId) {
    user = await store.findUserById(identityUserId)
    if (!user) throw new GatewayError(401, "sso_error", "The SSO identity is not linked to an active account.")
    if (user.disabled) throw forbidden("That account is disabled.")
    await store.database.execute(
      "UPDATE user_identities SET email = ?, last_login_at = ? WHERE provider_id = ? AND subject = ?",
      [claims.email, now, input.provider.id, claims.subject],
    )
  } else {
    const existing = await store.findUserByEmail(claims.email)
    if (existing) {
      if (existing.disabled) throw forbidden("That account is disabled.")
      if (!claims.emailVerified) {
        throw new GatewayError(403, "sso_error", "An account with that email already exists. Verify the email at the identity provider first.")
      }
      user = existing
    } else if (input.provider.autoProvision) {
      const passwordHash = await hashPassword(randomToken(32))
      user = await store.createUser({
        email: claims.email,
        name: claims.email.split("@")[0] ?? claims.email,
        passwordHash,
        role: input.provider.defaultRole,
      })
    } else {
      throw new GatewayError(403, "sso_error", "No account is provisioned for that identity. Ask an administrator to invite you.")
    }
    await store.database.execute(
      `INSERT INTO user_identities (provider_id, subject, user_id, email, created_at, last_login_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (provider_id, subject) DO UPDATE SET email = excluded.email, last_login_at = excluded.last_login_at`,
      [input.provider.id, claims.subject, user.id, claims.email, now, now],
    )
  }

  const token = randomToken(32)
  const csrf = randomToken(32)
  const expiresAt = now + input.sessionTtlMs
  await store.createAuthSession({
    tokenHash: sha256(token),
    csrfHash: sha256(csrf),
    userId: user.id,
    expiresAt,
    ip: input.clientIp ?? "",
    userAgent: (input.userAgent ?? "sso").slice(0, 512),
  })
  return { user, token, csrf, expiresAt, returnTo: row.return_to, provider: input.provider }
}

/** Test seam: clear process-level OIDC metadata/key caches between isolated tests. */
export function clearSsoCaches(): void {
  discoveryCache.clear()
  jwksCache.clear()
}

export function ssoErrorCode(error: unknown): string {
  return error instanceof GatewayError ? error.code : "internal_error"
}
