"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import type {
  AnalyzeResponse,
  CreatePlaylistsResponse,
  CreatedPlaylistSummary,
} from "@/lib/types";
import { getWorkflowErrorMessage } from "@/lib/ui-errors";

function formatConfidence(value: number): string {
  if (!Number.isFinite(value)) {
    return "0%";
  }

  return `${Math.round(value * 100)}%`;
}

export default function ResultsPage() {
  const searchParams = useSearchParams();
  const playlistUrl = (searchParams.get("playlistUrl") ?? "").trim();

  const [result, setResult] = useState<AnalyzeResponse | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);

  const [isCreating, setIsCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createdPlaylists, setCreatedPlaylists] = useState<CreatedPlaylistSummary[]>(
    [],
  );

  useEffect(() => {
    if (!playlistUrl) {
      return;
    }

    const controller = new AbortController();
    setIsAnalyzing(true);
    setAnalyzeError(null);
    setResult(null);
    setCreatedPlaylists([]);

    fetch("/api/analyze", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ playlistUrl }),
      signal: controller.signal,
    })
      .then(async (response) => {
        const payload = (await response.json().catch(() => null)) as
          | AnalyzeResponse
          | { error?: string }
          | null;

        if (!response.ok) {
          throw new Error(payload?.error ?? "Failed to analyze playlist.");
        }

        setResult(payload as AnalyzeResponse);
      })
      .catch((error: unknown) => {
        if (
          error &&
          typeof error === "object" &&
          "name" in error &&
          (error as { name: string }).name === "AbortError"
        ) {
          return;
        }

        const message =
          error instanceof Error
            ? error.message
            : "Failed to analyze playlist due to an unknown error.";
        setAnalyzeError(message);
      })
      .finally(() => {
        setIsAnalyzing(false);
      });

    return () => {
      controller.abort();
    };
  }, [playlistUrl]);

  const sortedLanguageGroups = useMemo(() => {
    if (!result) {
      return [];
    }

    return Object.entries(result.groupedTracks).sort((a, b) => {
      if (b[1].length !== a[1].length) {
        return b[1].length - a[1].length;
      }

      return a[0].localeCompare(b[0]);
    });
  }, [result]);

  const analyzeFriendlyError = useMemo(() => {
    if (!analyzeError) {
      return null;
    }
    return getWorkflowErrorMessage(analyzeError, "analyze");
  }, [analyzeError]);

  const createFriendlyError = useMemo(() => {
    if (!createError) {
      return null;
    }
    return getWorkflowErrorMessage(createError, "create");
  }, [createError]);

  async function handleCreatePlaylists() {
    if (!result) {
      return;
    }

    setIsCreating(true);
    setCreateError(null);

    try {
      const response = await fetch("/api/create-playlists", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          playlistName: result.playlistName,
          groupedTracks: result.groupedTracks,
        }),
      });

      const payload = (await response.json().catch(() => null)) as
        | CreatePlaylistsResponse
        | { error?: string }
        | null;

      if (!response.ok) {
        throw new Error(payload?.error ?? "Failed to create playlists.");
      }

      setCreatedPlaylists((payload as CreatePlaylistsResponse).createdPlaylists);
    } catch (error) {
      setCreateError(
        error instanceof Error
          ? error.message
          : "Failed to create playlists due to an unknown error.",
      );
    } finally {
      setIsCreating(false);
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col px-6 py-10 sm:py-16">
      <section className="rounded-3xl border border-zinc-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
              Analysis Results
            </p>
            <h1 className="mt-1 text-2xl font-semibold text-zinc-900 sm:text-3xl">
              Playlist grouped by language
            </h1>
          </div>
          <Link
            href="/"
            className="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 transition hover:border-zinc-400 hover:text-zinc-900"
          >
            Back to home
          </Link>
        </div>

        {!playlistUrl ? (
          <div className="mt-6 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            Add a `playlistUrl` query param first, for example:
            <br />
            <code className="mt-1 inline-block rounded bg-amber-100 px-2 py-1 text-xs">
              /results?playlistUrl=https://open.spotify.com/playlist/...
            </code>
          </div>
        ) : null}

        {playlistUrl ? (
          <p className="mt-4 truncate text-xs text-zinc-500">Source: {playlistUrl}</p>
        ) : null}

        {isAnalyzing ? (
          <p className="mt-6 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900">
            Analyzing playlist and classifying track languages...
          </p>
        ) : null}

        {analyzeFriendlyError && analyzeError ? (
          <div className="mt-6 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900">
            <p className="font-medium">{analyzeFriendlyError.title}</p>
            {analyzeFriendlyError.action ? (
              <p className="mt-1 text-rose-800">{analyzeFriendlyError.action}</p>
            ) : null}
            <details className="mt-2 text-xs text-rose-700">
              <summary className="cursor-pointer">Technical details</summary>
              <p className="mt-1 break-words">{analyzeError}</p>
            </details>
          </div>
        ) : null}
      </section>

      {result ? (
        <>
          <section className="mt-6 rounded-3xl border border-zinc-200 bg-white p-6 shadow-sm sm:p-8">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-lg font-semibold text-zinc-900">
                  {result.playlistName}
                </h2>
                <p className="mt-1 text-sm text-zinc-600">
                  Total tracks analyzed: {result.totalTracks}
                </p>
              </div>
              <button
                type="button"
                onClick={handleCreatePlaylists}
                disabled={isCreating || sortedLanguageGroups.length === 0}
                className="rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-emerald-600 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isCreating ? "Creating playlists..." : "Create playlists on Spotify"}
              </button>
            </div>

            {createFriendlyError && createError ? (
              <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900">
                <p className="font-medium">{createFriendlyError.title}</p>
                {createFriendlyError.action ? (
                  <p className="mt-1 text-rose-800">{createFriendlyError.action}</p>
                ) : null}
                <details className="mt-2 text-xs text-rose-700">
                  <summary className="cursor-pointer">Technical details</summary>
                  <p className="mt-1 break-words">{createError}</p>
                </details>
              </div>
            ) : null}

            {createdPlaylists.length > 0 ? (
              <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3">
                <p className="text-sm font-medium text-emerald-900">
                  Created {createdPlaylists.length} playlists:
                </p>
                <ul className="mt-2 space-y-1 text-sm text-emerald-900">
                  {createdPlaylists.map((playlist) => (
                    <li key={playlist.id}>
                      <a
                        href={playlist.url}
                        target="_blank"
                        rel="noreferrer"
                        className="underline"
                      >
                        {playlist.name}
                      </a>{" "}
                      ({playlist.trackCount} tracks)
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </section>

          <section className="mt-6 grid gap-4 sm:grid-cols-2">
            {sortedLanguageGroups.map(([language, tracks]) => (
              <article
                key={language}
                className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-base font-semibold text-zinc-900">{language}</h3>
                  <span className="rounded-full bg-zinc-100 px-2.5 py-1 text-xs font-medium text-zinc-700">
                    {tracks.length} tracks
                  </span>
                </div>

                <ul className="mt-4 space-y-3">
                  {tracks.map((track, index) => (
                    <li key={`${language}-${track.id ?? track.name}-${index}`}>
                      <p className="text-sm font-medium text-zinc-900">{track.name}</p>
                      <p className="text-xs text-zinc-600">
                        {track.artists.join(", ") || "Unknown Artist"}
                        {track.album ? ` • ${track.album}` : ""}
                      </p>
                      <p className="mt-1 text-xs text-zinc-500">
                        Confidence: {formatConfidence(track.confidence)} • Reason:{" "}
                        {track.reason}
                      </p>
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </section>
        </>
      ) : null}
    </main>
  );
}
