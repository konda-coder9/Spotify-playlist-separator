import { cookies } from "next/headers";

import { HttpError } from "@/lib/http-error";
import {
  refreshSpotifyAccessToken,
  type SpotifyTokenGrant,
} from "@/lib/spotify";

const ACCESS_TOKEN_COOKIE = "spotify_access_token";
const REFRESH_TOKEN_COOKIE = "spotify_refresh_token";
const EXPIRES_AT_COOKIE = "spotify_expires_at";
const OAUTH_STATE_COOKIE = "spotify_oauth_state";

const REFRESH_BUFFER_MS = 60_000;
const DEFAULT_REFRESH_TOKEN_MAX_AGE = 60 * 60 * 24 * 30;

function isProduction(): boolean {
  return process.env.NODE_ENV === "production";
}

function parseExpiresAt(value: string | undefined): number | null {
  if (!value) {
    return null;
  }

  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return null;
  }

  return parsed;
}

async function writeSpotifySession(session: {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}): Promise<void> {
  const cookieStore = await cookies();
  const expiresAt = Date.now() + session.expiresIn * 1000;
  const accessTokenMaxAge = Math.max(60, Math.floor(session.expiresIn));

  const options = {
    httpOnly: true,
    secure: isProduction(),
    sameSite: "lax" as const,
    path: "/",
  };

  cookieStore.set(ACCESS_TOKEN_COOKIE, session.accessToken, {
    ...options,
    maxAge: accessTokenMaxAge,
  });
  cookieStore.set(REFRESH_TOKEN_COOKIE, session.refreshToken, {
    ...options,
    maxAge: DEFAULT_REFRESH_TOKEN_MAX_AGE,
  });
  cookieStore.set(EXPIRES_AT_COOKIE, String(expiresAt), {
    ...options,
    maxAge: DEFAULT_REFRESH_TOKEN_MAX_AGE,
  });
}

export async function saveSpotifySession(
  tokenGrant: SpotifyTokenGrant,
): Promise<void> {
  if (!tokenGrant.refreshToken) {
    throw new HttpError(
      500,
      "Spotify login did not return a refresh token. Reconnect Spotify and try again.",
    );
  }

  await writeSpotifySession({
    accessToken: tokenGrant.accessToken,
    refreshToken: tokenGrant.refreshToken,
    expiresIn: tokenGrant.expiresIn,
  });
}

export async function clearSpotifySession(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(ACCESS_TOKEN_COOKIE);
  cookieStore.delete(REFRESH_TOKEN_COOKIE);
  cookieStore.delete(EXPIRES_AT_COOKIE);
}

export async function setSpotifyOauthState(state: string): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(OAUTH_STATE_COOKIE, state, {
    httpOnly: true,
    secure: isProduction(),
    sameSite: "lax",
    path: "/",
    maxAge: 600,
  });
}

export async function consumeSpotifyOauthState(): Promise<string | null> {
  const cookieStore = await cookies();
  const value = cookieStore.get(OAUTH_STATE_COOKIE)?.value ?? null;
  cookieStore.delete(OAUTH_STATE_COOKIE);
  return value;
}

export async function getValidSpotifyAccessToken(): Promise<string> {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get(ACCESS_TOKEN_COOKIE)?.value;
  const refreshToken = cookieStore.get(REFRESH_TOKEN_COOKIE)?.value;
  const expiresAt = parseExpiresAt(cookieStore.get(EXPIRES_AT_COOKIE)?.value);

  if (accessToken && expiresAt && expiresAt > Date.now() + REFRESH_BUFFER_MS) {
    return accessToken;
  }

  if (!refreshToken) {
    throw new HttpError(
      401,
      "Spotify session is missing or expired. Please sign in with Spotify again.",
    );
  }

  const refreshed = await refreshSpotifyAccessToken(refreshToken);
  await writeSpotifySession({
    accessToken: refreshed.accessToken,
    refreshToken: refreshed.refreshToken ?? refreshToken,
    expiresIn: refreshed.expiresIn,
  });

  return refreshed.accessToken;
}
