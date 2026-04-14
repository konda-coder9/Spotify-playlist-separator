import { NextRequest, NextResponse } from "next/server";

import { exchangeCodeForSpotifyTokens, getAppUrl } from "@/lib/spotify";
import {
  consumeSpotifyOauthState,
  saveSpotifySession,
  clearSpotifySession,
} from "@/lib/spotify-session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function buildHomeRedirectUrl(searchParams: Record<string, string>): URL {
  const target = new URL("/", getAppUrl());
  for (const [key, value] of Object.entries(searchParams)) {
    target.searchParams.set(key, value);
  }

  return target;
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  const error = request.nextUrl.searchParams.get("error");
  const code = request.nextUrl.searchParams.get("code");
  const state = request.nextUrl.searchParams.get("state");

  if (error) {
    await clearSpotifySession();
    return NextResponse.redirect(
      buildHomeRedirectUrl({ spotify_error: error, connected: "0" }),
    );
  }

  if (!code || !state) {
    return NextResponse.redirect(
      buildHomeRedirectUrl({
        spotify_error: "missing_code_or_state",
        connected: "0",
      }),
    );
  }

  const expectedState = await consumeSpotifyOauthState();
  if (!expectedState || expectedState !== state) {
    await clearSpotifySession();
    return NextResponse.redirect(
      buildHomeRedirectUrl({ spotify_error: "state_mismatch", connected: "0" }),
    );
  }

  try {
    const tokenGrant = await exchangeCodeForSpotifyTokens(code);
    await saveSpotifySession(tokenGrant);

    return NextResponse.redirect(
      buildHomeRedirectUrl({ connected: "1", spotify_error: "none" }),
    );
  } catch {
    await clearSpotifySession();
    return NextResponse.redirect(
      buildHomeRedirectUrl({
        spotify_error: "token_exchange_failed",
        connected: "0",
      }),
    );
  }
}
