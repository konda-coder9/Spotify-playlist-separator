export interface FriendlyErrorMessage {
  title: string;
  action?: string;
}

export function getSpotifyAuthErrorMessage(
  code: string | null | undefined,
): FriendlyErrorMessage | null {
  if (!code || code === "none") {
    return null;
  }

  switch (code) {
    case "state_mismatch":
      return {
        title: "Spotify login verification failed.",
        action:
          "Start login again from the home page and avoid opening the callback URL directly.",
      };
    case "token_exchange_failed":
      return {
        title: "Spotify sign-in could not be completed.",
        action:
          "Check Client ID/Secret and Redirect URI settings, then login again.",
      };
    case "missing_code_or_state":
      return {
        title: "Spotify callback was opened without login data.",
        action:
          "Use the Login with Spotify button instead of opening /api/spotify/callback manually.",
      };
    case "access_denied":
      return {
        title: "Spotify permissions were not granted.",
        action: "Approve the requested scopes and try login again.",
      };
    default:
      return {
        title: "Spotify returned an authentication error.",
        action: `Error code: ${code}`,
      };
  }
}

export function getWorkflowErrorMessage(
  rawError: string,
  operation: "analyze" | "create",
): FriendlyErrorMessage {
  if (rawError.includes("Spotify session is missing or expired")) {
    return {
      title: "Your Spotify login expired.",
      action: "Go back to home and login with Spotify again.",
    };
  }

  if (
    rawError.includes("Could not extract a Spotify playlist ID") ||
    rawError.includes("Please provide a valid Spotify playlist URL")
  ) {
    return {
      title: "The playlist link is invalid.",
      action:
        "Paste a full Spotify playlist URL like https://open.spotify.com/playlist/<id>.",
    };
  }

  if (rawError.includes("Missing environment variable: OPENAI_API_KEY")) {
    return {
      title: "OpenAI key is missing in server config.",
      action: "Set OPENAI_API_KEY in .env.local and restart the dev server.",
    };
  }

  if (
    rawError.includes("Missing environment variable: SPOTIFY_CLIENT_ID") ||
    rawError.includes("Missing environment variable: SPOTIFY_CLIENT_SECRET") ||
    rawError.includes("Missing environment variable: SPOTIFY_REDIRECT_URI")
  ) {
    return {
      title: "Spotify app credentials are missing in server config.",
      action:
        "Set SPOTIFY_CLIENT_ID, SPOTIFY_CLIENT_SECRET, and SPOTIFY_REDIRECT_URI in .env.local and restart the dev server.",
    };
  }

  if (rawError.includes("status 401")) {
    return {
      title: "Spotify rejected this request (401).",
      action:
        "Login again and confirm your Spotify app Redirect URI and credentials are correct.",
    };
  }

  if (rawError.includes("status 403")) {
    return {
      title: "Spotify denied access to this playlist (403).",
      action:
        "In Development Mode, use a playlist you own or collaborate on. Then login again and retry.",
    };
  }

  if (
    rawError.includes("Playlist access denied in Development Mode") &&
    rawError.includes("Logged-in user:")
  ) {
    return {
      title: "Spotify blocked this playlist for the logged-in account.",
      action:
        "Check Technical details below to compare Logged-in user and Playlist owner IDs.",
    };
  }

  if (rawError.includes("Spotify 403 while reading playlist items.")) {
    return {
      title: "Spotify blocked playlist item access for this app session.",
      action:
        "Open Technical details to compare loggedInUser and playlistOwner, then re-login and retry with a playlist owned by that logged-in user.",
    };
  }

  if (rawError.includes("Spotify 403 at stage=profile")) {
    return {
      title: "Spotify blocked access to the logged-in user profile.",
      action:
        "Re-login and grant all scopes (including user-read-private), then verify this user is allowed for the app in Development Mode.",
    };
  }

  if (rawError.includes("Spotify 403 at stage=metadata")) {
    return {
      title: "Spotify blocked access before playlist items were fetched.",
      action:
        "Verify the logged-in account is allowlisted for this app and retry with a playlist visible to that account.",
    };
  }

  if (rawError.includes("Spotify 403 at stage=items")) {
    return {
      title: "Spotify blocked playlist item access for this app session.",
      action:
        "Use a playlist owned by the logged-in user, then re-login and retry. Open Technical details to verify IDs.",
    };
  }

  if (rawError.includes("status 404")) {
    return {
      title: "Playlist not found (404).",
      action: "Check that the playlist URL is correct and still exists.",
    };
  }

  if (rawError.includes("No playlist groups with valid Spotify track URIs")) {
    return {
      title: "No valid tracks were available to create playlists.",
      action:
        "Re-run analysis with a playlist that contains standard Spotify tracks (not only local or unavailable tracks).",
    };
  }

  if (rawError.includes("Classification failed for this track")) {
    return {
      title: "Language analysis partially failed.",
      action: "Check your OpenAI API key and usage limits, then try again.",
    };
  }

  if (operation === "analyze") {
    return {
      title: "Playlist analysis failed.",
      action: "Review the technical details and try again after fixing the issue.",
    };
  }

  return {
    title: "Playlist creation failed.",
    action: "Review the technical details and try again after fixing the issue.",
  };
}
