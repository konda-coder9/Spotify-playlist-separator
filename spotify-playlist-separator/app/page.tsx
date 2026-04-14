import Link from "next/link";
import { getSpotifyAuthErrorMessage } from "@/lib/ui-errors";

type HomeProps = {
  searchParams?:
    | Promise<Record<string, string | string[] | undefined>>
    | Record<string, string | string[] | undefined>;
};

function getSingleQueryValue(value: string | string[] | undefined): string | null {
  if (typeof value === "string") {
    return value;
  }

  if (Array.isArray(value) && value.length > 0) {
    return value[0] ?? null;
  }

  return null;
}

export default async function Home({ searchParams }: HomeProps) {
  const resolvedSearchParams = (await searchParams) ?? {};
  const connected = getSingleQueryValue(resolvedSearchParams.connected) === "1";
  const spotifyError = getSingleQueryValue(resolvedSearchParams.spotify_error);
  const authErrorMessage = getSpotifyAuthErrorMessage(spotifyError);

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-6 py-10 sm:py-16">
      <section className="rounded-3xl border border-zinc-200 bg-white p-6 shadow-sm sm:p-10">
        <p className="text-sm font-semibold uppercase tracking-wide text-emerald-700">
          Spotify Language Sorter
        </p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight text-zinc-900 sm:text-4xl">
          Split one playlist into language-wise playlists
        </h1>
        <p className="mt-4 text-sm leading-6 text-zinc-700 sm:text-base">
          Connect Spotify, paste a playlist URL, review language-grouped songs, and
          create only the group playlists that have tracks.
        </p>

        <div className="mt-7 flex flex-wrap items-center gap-3">
          <a
            href="/api/spotify/login"
            className="rounded-lg bg-zinc-900 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-zinc-700"
          >
            Login with Spotify
          </a>
          <Link
            href="/results"
            className="rounded-lg border border-zinc-300 px-4 py-2.5 text-sm font-medium text-zinc-700 transition hover:border-zinc-400 hover:text-zinc-900"
          >
            Go to results
          </Link>
        </div>

        {connected ? (
          <p className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
            Spotify connected successfully.
          </p>
        ) : null}

        {authErrorMessage ? (
          <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
            <p className="font-medium">{authErrorMessage.title}</p>
            {authErrorMessage.action ? (
              <p className="mt-1 text-rose-700">{authErrorMessage.action}</p>
            ) : null}
          </div>
        ) : null}
      </section>

      <section className="mt-6 rounded-3xl border border-zinc-200 bg-white p-6 shadow-sm sm:p-10">
        <h2 className="text-lg font-semibold text-zinc-900">Analyze a playlist</h2>
        <p className="mt-2 text-sm text-zinc-600">
          Paste a Spotify playlist URL, then continue to results.
        </p>

        <form action="/results" method="get" className="mt-5 space-y-4">
          <label
            htmlFor="playlistUrl"
            className="block text-sm font-medium text-zinc-700"
          >
            Playlist URL
          </label>
          <input
            id="playlistUrl"
            name="playlistUrl"
            type="url"
            required
            placeholder="https://open.spotify.com/playlist/..."
            className="w-full rounded-xl border border-zinc-300 px-4 py-3 text-sm outline-none transition focus:border-zinc-500"
          />
          <button
            type="submit"
            className="rounded-lg bg-emerald-700 px-5 py-2.5 text-sm font-medium text-white transition hover:bg-emerald-600"
          >
            Analyze in results page
          </button>
        </form>
      </section>
    </main>
  );
}
