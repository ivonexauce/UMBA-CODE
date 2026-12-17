export type GatewayErrorCode =
  | "bad_request"
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "conflict"
  | "rate_limited"
  | "payload_too_large"
  | "unsupported_media_type"
  | "origin_rejected"
  | "csrf_rejected"
  | "workspace_offline"
  | "workspace_timeout"
  | "workspace_auth_failed"
  | "workspace_error"
  | "endpoint_not_allowed"
  | "quota_exceeded"
  | "billing_disabled"
  | "not_configured"
  | "sso_error"
  | "internal_error"

export class GatewayError extends Error {
  readonly status: number
  readonly code: GatewayErrorCode

  constructor(status: number, code: GatewayErrorCode, message: string) {
    super(message)
    this.name = "GatewayError"
    this.status = status
    this.code = code
  }
}

export function badRequest(message: string): GatewayError {
  return new GatewayError(400, "bad_request", message)
}

export function unauthorized(message = "Sign in to continue."): GatewayError {
  return new GatewayError(401, "unauthorized", message)
}

export function forbidden(message = "You do not have permission to do that."): GatewayError {
  return new GatewayError(403, "forbidden", message)
}

export function notFound(message = "Not found."): GatewayError {
  return new GatewayError(404, "not_found", message)
}

export function conflict(message: string): GatewayError {
  return new GatewayError(409, "conflict", message)
}

export function quotaExceeded(message = "Quota exceeded."): GatewayError {
  return new GatewayError(429, "quota_exceeded", message)
}
