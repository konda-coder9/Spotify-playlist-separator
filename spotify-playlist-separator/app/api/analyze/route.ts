import { NextResponse } from "next/server";

import { HttpError, getErrorMessage } from "@/lib/http-error";
import {
  classifyTracksByLanguage,
  groupTracksByLanguage,
} from "@/lib/language-classifier";
import {
  extractSpotifyPlaylistId,
  fetchSpotifyCurrentUserId,
  fetchSpotifyPlaylistMetadata,
  fetchSpotifyPlaylistTracks,
} from "@/lib/spotify";
import { getValidSpotifyAccessToken } from "@/lib/spotify-session";
import type { AnalyzeResponse } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type PlaylistMetadata = {
  id: string;
  name: string;
  ownerId: string | null;
  collaborative: boolean;
};

function parsePlaylistUrl(payload: unknown): string {
  if (!payload || typeof payload !== "object") {
    throw new HttpError(400, "Request body must be a JSON object.");
  }

  const rawPlaylistUrl = (payload as { playlistUrl?: unknown }).playlistUrl;
  if (typeof rawPlaylistUrl !== "string" || !rawPlaylistUrl.trim()) {
    throw new HttpError(400, "Please provide a valid Spotify playlist URL.");
  }

  return rawPlaylistUrl.trim();
}

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const payload = await request.json().catch(() => {
      throw new HttpError(400, "Request body must be valid JSON.");
    });

    const playlistUrl = parsePlaylistUrl(payload);
    const playlistId = extractSpotifyPlaylistId(playlistUrl);
    if (!playlistId) {
      throw new HttpError(
        400,
        "Could not extract a Spotify playlist ID from the provided URL.",
      );
    }

    const accessToken = await getValidSpotifyAccessToken();

    let currentUserId: string | null = null;
    try {
      currentUserId = await fetchSpotifyCurrentUserId(accessToken);
    } catch (error) {
      if (error instanceof HttpError && error.status === 403) {
        // Some development-mode app configurations can block /me while playlist
        // endpoints remain usable. Continue with best-effort flow.
        currentUserId = null;
      } else {
        throw error;
      }
    }

    let playlistMetadata: PlaylistMetadata = {
      id: playlistId,
      name: "Spotify Playlist",
      ownerId: null,
      collaborative: false,
    };
    let metadataBlocked = false;
    try {
      playlistMetadata = await fetchSpotifyPlaylistMetadata(accessToken, playlistId);
    } catch (error) {
      if (error instanceof HttpError && error.status === 403) {
        metadataBlocked = true;
      } else {
        throw error;
      }
    }

    if (
      currentUserId &&
      playlistMetadata.ownerId &&
      playlistMetadata.ownerId !== currentUserId &&
      !playlistMetadata.collaborative
    ) {
      throw new HttpError(
        403,
        `Playlist access denied in Development Mode. Logged-in user: ${currentUserId}. Playlist owner: ${playlistMetadata.ownerId}.`,
      );
    }

    let tracks;
    try {
      tracks = await fetchSpotifyPlaylistTracks(accessToken, playlistId);
    } catch (error) {
      if (error instanceof HttpError && error.status === 403) {
        throw new HttpError(
          403,
          `Spotify 403 at stage=items. loggedInUser=${currentUserId ?? "unknown (profile blocked)"}, playlistOwner=${playlistMetadata.ownerId ?? "unknown"}, collaborative=${String(playlistMetadata.collaborative)}, playlistId=${playlistId}, metadataBlocked=${String(metadataBlocked)}. This is usually Development Mode access restriction, allowlist, or scope grant issue.`,
        );
      }

      throw error;
    }
    const analyzedTracks = await classifyTracksByLanguage(tracks);
    const groupedTracks = groupTracksByLanguage(analyzedTracks);

    const response: AnalyzeResponse = {
      playlistId: playlistMetadata.id,
      playlistName: playlistMetadata.name,
      totalTracks: analyzedTracks.length,
      groupedTracks,
    };

    return NextResponse.json(response);
  } catch (error) {
    const status = error instanceof HttpError ? error.status : 500;
    return NextResponse.json({ error: getErrorMessage(error) }, { status });
  }
}
