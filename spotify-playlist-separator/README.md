# Spotify Language Sorter

Next.js app that:
- lets a user connect Spotify with Authorization Code Flow
- analyzes playlist tracks using OpenAI structured outputs
- groups tracks by detected language dynamically
- creates one Spotify playlist per non-empty language group

## Local setup

1. Install dependencies:

```bash
npm install
```

2. Create `.env.local`:

```env
OPENAI_API_KEY=your_openai_key
SPOTIFY_CLIENT_ID=your_spotify_client_id
SPOTIFY_CLIENT_SECRET=your_spotify_client_secret
SPOTIFY_REDIRECT_URI=http://127.0.0.1:3000/api/spotify/callback
APP_URL=http://127.0.0.1:3000
```

3. In Spotify for Developers, create an app and add this Redirect URI exactly:

`http://127.0.0.1:3000/api/spotify/callback`

4. Start the app:

```bash
npm run dev
```

Open `http://127.0.0.1:3000`.

## Routes

- `/` home page with Spotify login + playlist URL form
- `/results` results UI for grouped tracks and playlist creation
- `/api/spotify/login` starts Spotify OAuth
- `/api/spotify/callback` exchanges code for token and stores session cookies
- `/api/analyze` fetches tracks + classifies language using OpenAI Responses API `text.format`
- `/api/create-playlists` creates one playlist per non-empty language group

## Spotify scopes

The app requests:
- `playlist-read-private`
- `playlist-read-collaborative`
- `playlist-modify-private`
- `playlist-modify-public`
- `user-read-private`

## Dev mode note

If Spotify returns `403` while reading playlist items, test with a playlist you own
or collaborate on. In Spotify Development Mode, access to playlist contents can be
restricted for other playlists.

## OpenAI fallback mode

If `OPENAI_API_KEY` is missing or your OpenAI quota is exceeded, analysis will
automatically fall back to a local hybrid heuristic classifier. This keeps the app
usable, but language accuracy is lower than OpenAI classification.

Local fallback pipeline:
1. Unicode script detection (Telugu/Hindi/Tamil/Malayalam/Kannada).
2. Transliteration keyword scoring for English-script metadata.
3. Artist and album prior scoring (known language-linked names/hints).
4. Character n-gram language model scoring.
5. Confidence + margin thresholds; weak predictions become `Unknown`.
