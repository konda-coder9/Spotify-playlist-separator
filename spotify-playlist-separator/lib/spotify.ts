import { randomBytes } from "node:crypto";

import { HttpError } from "@/lib/http-error";
import type { PlaylistTrack } from "@/lib/types";

const SPOTIFY_ACCOUNTS_BASE = "https://accounts.spotify.com";
const SPOTIFY_API_BASE = "https://api.spotify.com/v1";

export const SPOTIFY_SCOPES = [
  "playlist-read-private",
  "playlist-read-collaborative",
  "playlist-modify-private",
  "playlist-modify-public",
  "user-read-private",
] as const;

interface SpotifyTokenResponse {
  access_token: string;
  expires_in: number;
  refresh_token?: string;
  error?: string;
  error_description?: string;
}

interface SpotifyPlaylistMetadataResponse {
  id: string;
  name: string;
  collaborative?: boolean;
  owner?: {
    id?: string;
  };
}

interface SpotifyProfileResponse {
  id: string;
}

interface SpotifyPlaylistTrackArtist {
  name: string;
}

interface SpotifyPlaylistTrackAlbum {
  name: string;
}

interface SpotifyPlaylistTrackItem {
  id: string | null;
  uri: string | null;
  name: string;
  artists: SpotifyPlaylistTrackArtist[];
  album: SpotifyPlaylistTrackAlbum | null;
  type: string;
  is_local?: boolean;
}

interface SpotifyPlaylistTracksPage {
  items: Array<{
    item: SpotifyPlaylistTrackItem | null;
  }>;
  next: string | null;
}

interface SpotifyCreatePlaylistResponse {
  id: string;
  name: string;
  external_urls?: {
    spotify?: string;
  };
}

interface SpotifyApiErrorBody {
  error?:
    | string
    | {
        status?: number;
        message?: string;
      };
}

export interface SpotifyTokenGrant {
  accessToken: string;
  expiresIn: number;
  refreshToken?: string;
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new HttpError(500, `Missing environment variable: ${name}`);
  }

  return value;
}

function basicAuthHeader(clientId: string, clientSecret: string): string {
  return Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
}

function sanitizePlaylistName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) {
    return "Language Sorted Playlist";
  }

  return trimmed.length > 100 ? trimmed.slice(0, 100) : trimmed;
}

async function parseJsonSafely<T>(response: Response): Promise<T | null> {
  try {
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

function extractSpotifyErrorMessage(
  status: number,
  payload: SpotifyApiErrorBody | null,
  requestUrl: string,
): string {
  let baseMessage = `Spotify request failed with status ${status}.`;

  if (payload?.error) {
    if (typeof payload.error === "string") {
      baseMessage = payload.error;
    } else if (payload.error.message) {
      baseMessage = payload.error.message;
    }
  }

  if (
    status === 403 &&
    requestUrl.includes("/playlists/") &&
    requestUrl.includes("/items")
  ) {
    return `${baseMessage} In Spotify Development Mode, playlist items are often available only for playlists you own or collaborate on.`;
  }

  return baseMessage;
}

async function spotifyApiRequest<T>(
  accessToken: string,
  url: string,
  init: RequestInit = {},
): Promise<T> {
  const response = await fetch(url, {
    ...init,
    cache: "no-store",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...init.headers,
    },
  });

  if (!response.ok) {
    const payload = await parseJsonSafely<SpotifyApiErrorBody>(response);
    throw new HttpError(
      response.status,
      extractSpotifyErrorMessage(response.status, payload, url),
    );
  }

  return response.json() as Promise<T>;
}

export function getAppUrl(): string {
  return process.env.APP_URL ?? "http://localhost:3000";
}

export function createSpotifyOauthState(): string {
  return randomBytes(16).toString("hex");
}

export function getSpotifyAuthorizationUrl(state: string): string {
  const clientId = requireEnv("SPOTIFY_CLIENT_ID");
  const redirectUri = requireEnv("SPOTIFY_REDIRECT_URI");

  const url = new URL(`${SPOTIFY_ACCOUNTS_BASE}/authorize`);
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("scope", SPOTIFY_SCOPES.join(" "));
  url.searchParams.set("state", state);
  url.searchParams.set("show_dialog", "true");

  return url.toString();
}

async function spotifyTokenRequest(
  body: URLSearchParams,
): Promise<SpotifyTokenGrant> {
  const clientId = requireEnv("SPOTIFY_CLIENT_ID");
  const clientSecret = requireEnv("SPOTIFY_CLIENT_SECRET");

  const response = await fetch(`${SPOTIFY_ACCOUNTS_BASE}/api/token`, {
    method: "POST",
    cache: "no-store",
    headers: {
      Authorization: `Basic ${basicAuthHeader(clientId, clientSecret)}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: body.toString(),
  });

  const payload = await parseJsonSafely<SpotifyTokenResponse>(response);
  if (!response.ok || !payload?.access_token || !payload.expires_in) {
    const message =
      payload?.error_description ??
      payload?.error ??
      `Spotify token exchange failed with status ${response.status}.`;
    throw new HttpError(response.status, message);
  }

  return {
    accessToken: payload.access_token,
    expiresIn: payload.expires_in,
    refreshToken: payload.refresh_token,
  };
}

export async function exchangeCodeForSpotifyTokens(
  code: string,
): Promise<SpotifyTokenGrant> {
  const redirectUri = requireEnv("SPOTIFY_REDIRECT_URI");

  const body = new URLSearchParams();
  body.set("grant_type", "authorization_code");
  body.set("code", code);
  body.set("redirect_uri", redirectUri);

  return spotifyTokenRequest(body);
}

export async function refreshSpotifyAccessToken(
  refreshToken: string,
): Promise<SpotifyTokenGrant> {
  const body = new URLSearchParams();
  body.set("grant_type", "refresh_token");
  body.set("refresh_token", refreshToken);

  return spotifyTokenRequest(body);
}

export function extractSpotifyPlaylistId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) {
    return null;
  }

  const directIdMatch = trimmed.match(/^[a-zA-Z0-9]{22}$/);
  if (directIdMatch) {
    return directIdMatch[0];
  }

  const uriMatch = trimmed.match(/^spotify:playlist:([a-zA-Z0-9]{22})$/);
  if (uriMatch) {
    return uriMatch[1];
  }

  try {
    const parsed = new URL(trimmed);
    const pathMatch = parsed.pathname.match(/\/playlist\/([a-zA-Z0-9]{22})/);
    if (pathMatch) {
      return pathMatch[1];
    }
  } catch {
    return null;
  }

  return null;
}

export async function fetchSpotifyPlaylistMetadata(
  accessToken: string,
  playlistId: string,
): Promise<{
  id: string;
  name: string;
  ownerId: string | null;
  collaborative: boolean;
}> {
  const url = new URL(`${SPOTIFY_API_BASE}/playlists/${playlistId}`);
  url.searchParams.set("fields", "id,name,collaborative,owner(id)");

  const data = await spotifyApiRequest<SpotifyPlaylistMetadataResponse>(
    accessToken,
    url.toString(),
  );

  return {
    id: data.id,
    name: sanitizePlaylistName(data.name ?? "Language Sorted Playlist"),
    ownerId: data.owner?.id ?? null,
    collaborative: Boolean(data.collaborative),
  };
}

export async function fetchSpotifyCurrentUserId(
  accessToken: string,
): Promise<string> {
  const data = await spotifyApiRequest<SpotifyProfileResponse>(
    accessToken,
    `${SPOTIFY_API_BASE}/me`,
  );

  if (!data.id) {
    throw new HttpError(500, "Spotify user profile did not include a user ID.");
  }

  return data.id;
}

export async function fetchSpotifyPlaylistTracks(
  accessToken: string,
  playlistId: string,
): Promise<PlaylistTrack[]> {
  const url = new URL(`${SPOTIFY_API_BASE}/playlists/${playlistId}/items`);
  url.searchParams.set("limit", "100");
  url.searchParams.set(
    "fields",
    "items(item(id,uri,name,artists(name),album(name),type,is_local)),next",
  );

  const tracks: PlaylistTrack[] = [];
  let nextPage: string | null = url.toString();

  while (nextPage) {
    const page = await spotifyApiRequest<SpotifyPlaylistTracksPage>(
      accessToken,
      nextPage,
    );

    for (const item of page.items) {
      const track = item.item;
      if (!track || track.type !== "track" || track.is_local) {
        continue;
      }

      tracks.push({
        id: track.id,
        uri: track.uri,
        name: track.name ?? "Unknown Track",
        artists: track.artists?.map((artist) => artist.name).filter(Boolean) ?? [],
        album: track.album?.name ?? "",
      });
    }

    nextPage = page.next;
  }

  return tracks;
}

export async function createSpotifyPlaylist(
  accessToken: string,
  params: { name: string; description: string },
): Promise<{ id: string; name: string; url: string }> {
  const payload = {
    name: sanitizePlaylistName(params.name),
    description: params.description,
    public: false,
  };

  const data = await spotifyApiRequest<SpotifyCreatePlaylistResponse>(
    accessToken,
    `${SPOTIFY_API_BASE}/me/playlists`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    },
  );

  return {
    id: data.id,
    name: data.name,
    url: data.external_urls?.spotify ?? `https://open.spotify.com/playlist/${data.id}`,
  };
}

export async function addTracksToSpotifyPlaylist(
  accessToken: string,
  playlistId: string,
  trackUris: string[],
): Promise<void> {
  const uniqueUris = Array.from(new Set(trackUris.filter(Boolean)));

  for (let index = 0; index < uniqueUris.length; index += 100) {
    const chunk = uniqueUris.slice(index, index + 100);
    await spotifyApiRequest<unknown>(
      accessToken,
      `${SPOTIFY_API_BASE}/playlists/${playlistId}/items`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ uris: chunk }),
      },
    );
  }
}
