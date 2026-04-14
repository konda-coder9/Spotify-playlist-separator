import { NextResponse } from "next/server";

import { getErrorMessage } from "@/lib/http-error";
import {
  createSpotifyOauthState,
  getSpotifyAuthorizationUrl,
} from "@/lib/spotify";
import { setSpotifyOauthState } from "@/lib/spotify-session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(): Promise<NextResponse> {
  try {
    const state = createSpotifyOauthState();
    await setSpotifyOauthState(state);

    return NextResponse.redirect(getSpotifyAuthorizationUrl(state));
  } catch (error) {
    return NextResponse.json(
      { error: getErrorMessage(error) },
      { status: 500 },
    );
  }
}
