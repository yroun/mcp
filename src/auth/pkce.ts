import { createHash } from "node:crypto";

/**
 * Pure OAuth-flow building blocks — extracted from oauth.ts so the
 * security-sensitive assembly (PKCE derivation, authorize URL, expiry
 * skew, rotation persistence) is unit-testable without sockets,
 * browsers, or clocks. oauth.ts keeps only the I/O.
 */

export const b64url = (buf: Buffer): string =>
  buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** RFC 7636 §4.2 — code_challenge = BASE64URL(SHA256(ASCII(verifier))). */
export function challengeS256(verifier: string): string {
  return b64url(createHash("sha256").update(verifier, "ascii").digest());
}

export interface AuthorizeUrlParams {
  oauthBase: string;
  clientId: string;
  redirectUri: string;
  scopes: readonly string[];
  state: string;
  codeChallenge: string;
}

export function buildAuthorizeUrl(p: AuthorizeUrlParams): string {
  return (
    `${p.oauthBase}/oauth/authorize` +
    `?client_id=${encodeURIComponent(p.clientId)}` +
    `&response_type=code` +
    `&redirect_uri=${encodeURIComponent(p.redirectUri)}` +
    `&scope=${encodeURIComponent(p.scopes.join(" "))}` +
    `&state=${p.state}` +
    `&code_challenge=${p.codeChallenge}` +
    `&code_challenge_method=S256`
  );
}

/** 60s-skew expiry decision — refresh BEFORE the server clock says no. */
export function isExpiringSoon(expMs: number, nowMs: number, skewMs = 60_000): boolean {
  return nowMs > expMs - skewMs;
}

export interface TokenGrant {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
}

export interface RotatedTokens {
  access: string;
  refresh: string;
  exp: number;
  scope?: string;
}

/**
 * Rotation persistence policy: the server issues a NEW refresh on every
 * grant (single-use rotation) — always adopt it; keep the previous
 * refresh only if (unexpectedly) none came back. Missing expires_in
 * falls back to the server's standard 1h.
 */
export function rotateTokens(grant: TokenGrant, nowMs: number, prevRefresh?: string): RotatedTokens {
  return {
    access: grant.access_token,
    refresh: grant.refresh_token ?? prevRefresh ?? "",
    exp: nowMs + (grant.expires_in ?? 3600) * 1000,
    scope: grant.scope,
  };
}

/** What a refresh_token grant came back with, reduced to what the verdict reads. */
export type RefreshOutcome =
  | { kind: "threw" }
  | { kind: "response"; status: number; error?: string };

export type RefreshVerdict = "END_SESSION" | "RETRY_LATER";

/**
 * Does a failed refresh end the session? Only the authorization server
 * saying the grant itself is dead does: 400 invalid_grant (RFC 6749
 * section 5.2), which server-oauth answers for an unknown, revoked or
 * replayed refresh token. A 401 there means client authentication (RFC
 * 6749 section 5.2), never a refused grant. Everything else (offline,
 * timeout, 429, 5xx, a malformed 200) is "could not get a verdict", so the tokens stay and the next call retries; ending
 * the session there signed an offline laptop out while its grant stood
 * (root CLAUDE.md, Authorization Boundary Mandate rule 10). The same case
 * table drives the extension's copy: refresh-verdict-cases.json.
 */
export function refreshVerdict(outcome: RefreshOutcome): RefreshVerdict {
  if (outcome.kind === "response" && outcome.status === 400 && outcome.error === "invalid_grant") {
    return "END_SESSION";
  }
  return "RETRY_LATER";
}
