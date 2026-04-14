import { NextResponse } from "next/server";

import { HttpError, getErrorMessage } from "@/lib/http-error";
import { normalizeLanguageLabel } from "@/lib/language-classifier";
import {
  addTracksToSpotifyPlaylist,
  createSpotifyPlaylist,
} from "@/lib/spotify";
import { getValidSpotifyAccessToken } from "@/lib/spotify-session";
import type {
  CreatePlaylistsResponse,
  CreatedPlaylistSummary,
  GroupedTracks,
} from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type PlaylistCreateGroup = {
  language: string;
  trackUris: string[];
  trackCount: number;
};

function parseBasePlaylistName(value: unknown): string {
  if (typeof value !== "string") {
    return "Language Sorted";
  }

  const trimmed = value.trim();
  return trimmed || "Language Sorted";
}

function parseGroups(groupedTracksValue: unknown): PlaylistCreateGroup[] {
  if (
    !groupedTracksValue ||
    typeof groupedTracksValue !== "object" ||
    Array.isArray(groupedTracksValue)
  ) {
    throw new HttpError(400, "`groupedTracks` must be an object.");
  }

  const groups = groupedTracksValue as GroupedTracks;
  const parsedGroups: PlaylistCreateGroup[] = [];

  for (const [rawLanguage, tracks] of Object.entries(groups)) {
    if (!Array.isArray(tracks) || tracks.length === 0) {
      continue;
    }

    const trackUris = Array.from(
      new Set(
        tracks
          .map((track) => track?.uri)
          .filter((uri): uri is string => typeof uri === "string" && Boolean(uri)),
      ),
    );

    if (trackUris.length === 0) {
      continue;
    }

    parsedGroups.push({
      language: normalizeLanguageLabel(rawLanguage),
      trackUris,
      trackCount: trackUris.length,
    });
  }

  if (parsedGroups.length === 0) {
    throw new HttpError(
      400,
      "No playlist groups with valid Spotify track URIs were found.",
    );
  }

  return parsedGroups;
}

function buildPlaylistName(baseName: string, language: string): string {
  const raw = `${baseName} - ${language}`;
  return raw.length > 100 ? raw.slice(0, 100) : raw;
}

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const payload = await request.json().catch(() => {
      throw new HttpError(400, "Request body must be valid JSON.");
    });

    if (!payload || typeof payload !== "object") {
      throw new HttpError(400, "Request body must be a JSON object.");
    }

    const groupedTracksValue = (payload as { groupedTracks?: unknown }).groupedTracks;
    const basePlaylistName = parseBasePlaylistName(
      (payload as { playlistName?: unknown }).playlistName,
    );
    const groups = parseGroups(groupedTracksValue);

    const accessToken = await getValidSpotifyAccessToken();

    const createdPlaylists: CreatedPlaylistSummary[] = [];
    const skippedLanguages: string[] = [];

    for (const group of groups) {
      if (group.trackUris.length === 0) {
        skippedLanguages.push(group.language);
        continue;
      }

      const playlistName = buildPlaylistName(basePlaylistName, group.language);
      const createdPlaylist = await createSpotifyPlaylist(accessToken, {
        name: playlistName,
        description: `Created by Spotify Language Sorter. Language group: ${group.language}.`,
      });

      await addTracksToSpotifyPlaylist(
        accessToken,
        createdPlaylist.id,
        group.trackUris,
      );

      createdPlaylists.push({
        id: createdPlaylist.id,
        name: createdPlaylist.name,
        language: group.language,
        trackCount: group.trackCount,
        url: createdPlaylist.url,
      });
    }

    const response: CreatePlaylistsResponse = {
      createdPlaylists,
      skippedLanguages,
    };

    return NextResponse.json(response);
  } catch (error) {
    const status = error instanceof HttpError ? error.status : 500;
    return NextResponse.json({ error: getErrorMessage(error) }, { status });
  }
}
