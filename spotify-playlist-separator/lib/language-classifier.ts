import OpenAI from "openai";

import { HttpError, getErrorMessage } from "@/lib/http-error";
import type {
  AnalyzedTrack,
  GroupedTracks,
  LanguageClassification,
  PlaylistTrack,
} from "@/lib/types";

const OPENAI_MODEL = "gpt-5.2";
const BATCH_SIZE = 20;
const BATCH_CONCURRENCY = 2;

const CLASSIFICATION_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["classifications"],
  properties: {
    classifications: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["index", "language", "confidence", "reason"],
        properties: {
          index: { type: "integer", minimum: 0 },
          language: { type: "string" },
          confidence: { type: "number", minimum: 0, maximum: 1 },
          reason: { type: "string" },
        },
      },
    },
  },
} satisfies Record<string, unknown>;

type IndexedTrack = {
  index: number;
  track: PlaylistTrack;
};

type RawBatchClassification = {
  index: number;
  language: string;
  confidence: number;
  reason: string;
};

function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }
  return chunks;
}

function createOpenAiClient(): OpenAI {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    throw new HttpError(
      500,
      "Missing environment variable: OPENAI_API_KEY. Falling back to local heuristic classification.",
    );
  }

  return new OpenAI({ apiKey });
}

function isLikelyQuotaError(error: unknown): boolean {
  const message = getErrorMessage(error).toLowerCase();
  return (
    message.includes("insufficient_quota") ||
    message.includes("quota") ||
    message.includes("billing_hard_limit_reached") ||
    message.includes("rate limit")
  );
}

const LOCAL_CONFIDENCE_THRESHOLD = 0.4;
const LOCAL_MARGIN_THRESHOLD = 0.08;

const LOCAL_LANGUAGES = [
  "Telugu",
  "Hindi",
  "Tamil",
  "Malayalam",
  "Kannada",
  "English",
] as const;

type LocalLanguage = (typeof LOCAL_LANGUAGES)[number];

const SCRIPT_PATTERNS: Record<Exclude<LocalLanguage, "English">, RegExp> = {
  Telugu: /[\u0C00-\u0C7F]/g,
  Hindi: /[\u0900-\u097F]/g,
  Tamil: /[\u0B80-\u0BFF]/g,
  Malayalam: /[\u0D00-\u0D7F]/g,
  Kannada: /[\u0C80-\u0CFF]/g,
};

const TRANSLITERATION_LEXICON: Record<
  LocalLanguage,
  Array<{ term: string; weight: number }>
> = {
  Telugu: [
    { term: "nuvvu", weight: 1.6 },
    { term: "ninnu", weight: 1.5 },
    { term: "prema", weight: 1.3 },
    { term: "pilla", weight: 1.2 },
    { term: "amma", weight: 1.1 },
    { term: "babu", weight: 1.0 },
    { term: "samyavaragamana", weight: 1.6 },
    { term: "butta", weight: 1.2 },
    { term: "bomma", weight: 1.2 },
    { term: "ramulo", weight: 1.3 },
    { term: "saranga", weight: 1.1 },
    { term: "nachavule", weight: 1.5 },
  ],
  Hindi: [
    { term: "dil", weight: 1.2 },
    { term: "ishq", weight: 1.4 },
    { term: "pyaar", weight: 1.2 },
    { term: "pyar", weight: 1.2 },
    { term: "zindagi", weight: 1.3 },
    { term: "yaari", weight: 1.1 },
    { term: "mohabbat", weight: 1.5 },
    { term: "safar", weight: 1.0 },
    { term: "channa", weight: 1.3 },
    { term: "mereya", weight: 1.2 },
    { term: "chashma", weight: 1.5 },
    { term: "chasma", weight: 1.5 },
    { term: "kala", weight: 1.0 },
    { term: "kaala", weight: 1.0 },
    { term: "balam", weight: 1.1 },
    { term: "sanam", weight: 1.1 },
    { term: "sajna", weight: 1.1 },
    { term: "mehndi", weight: 1.2 },
    { term: "rang", weight: 0.9 },
    { term: "tum", weight: 1.0 },
    { term: "ho", weight: 0.6 },
  ],
  Tamil: [
    { term: "anbe", weight: 1.4 },
    { term: "kadhal", weight: 1.5 },
    { term: "naan", weight: 1.1 },
    { term: "unna", weight: 1.2 },
    { term: "vaa", weight: 0.8 },
    { term: "thala", weight: 1.3 },
    { term: "kolaveri", weight: 1.7 },
    { term: "kanave", weight: 1.2 },
    { term: "uyire", weight: 1.2 },
    { term: "thalli", weight: 1.0 },
    { term: "vaathi", weight: 1.3 },
    { term: "enna", weight: 1.0 },
  ],
  Malayalam: [
    { term: "malare", weight: 1.8 },
    { term: "darshana", weight: 1.4 },
    { term: "pavizha", weight: 1.5 },
    { term: "mazha", weight: 1.4 },
    { term: "manikya", weight: 1.2 },
    { term: "ambili", weight: 1.2 },
    { term: "mizhiyil", weight: 1.3 },
    { term: "nenjame", weight: 1.2 },
    { term: "kattu", weight: 1.0 },
    { term: "thirike", weight: 1.3 },
    { term: "ente", weight: 1.0 },
  ],
  Kannada: [
    { term: "anisutide", weight: 1.8 },
    { term: "ninnindale", weight: 1.6 },
    { term: "jotheyali", weight: 1.5 },
    { term: "belageddu", weight: 1.4 },
    { term: "yaare", weight: 1.2 },
    { term: "kannada", weight: 1.3 },
    { term: "hudugi", weight: 1.2 },
    { term: "preethse", weight: 1.2 },
    { term: "ninagaagi", weight: 1.4 },
    { term: "kushi", weight: 1.0 },
    { term: "male", weight: 0.9 },
  ],
  English: [
    { term: "love", weight: 0.9 },
    { term: "night", weight: 0.8 },
    { term: "heart", weight: 0.8 },
    { term: "dream", weight: 0.9 },
    { term: "baby", weight: 0.8 },
    { term: "dance", weight: 0.8 },
    { term: "forever", weight: 0.9 },
    { term: "story", weight: 0.8 },
    { term: "light", weight: 0.8 },
    { term: "sky", weight: 0.7 },
    { term: "lonely", weight: 0.8 },
  ],
};

const ARTIST_PRIORS: Record<LocalLanguage, Array<{ term: string; weight: number }>> =
  {
    Telugu: [
      { term: "sid sriram", weight: 1.3 },
      { term: "devi sri prasad", weight: 1.6 },
      { term: "thaman", weight: 1.4 },
      { term: "ss thaman", weight: 1.5 },
      { term: "anurag kulkarni", weight: 1.4 },
      { term: "ram miriyala", weight: 1.3 },
      { term: "mangli", weight: 1.1 },
      { term: "singer geetha madhuri", weight: 1.2 },
      { term: "kala bhairava", weight: 1.3 },
      { term: "mm keeravani", weight: 1.4 },
    ],
    Hindi: [
      { term: "arijit singh", weight: 1.8 },
      { term: "shreya ghoshal", weight: 1.7 },
      { term: "pritam", weight: 1.6 },
      { term: "vishal mishra", weight: 1.4 },
      { term: "jubin nautiyal", weight: 1.4 },
      { term: "atif aslam", weight: 1.4 },
      { term: "sonu nigam", weight: 1.3 },
      { term: "mohit chauhan", weight: 1.3 },
      { term: "sunidhi chauhan", weight: 1.3 },
      { term: "amaal mallik", weight: 1.2 },
      { term: "tanishk bagchi", weight: 1.3 },
      { term: "mithoon", weight: 1.2 },
      { term: "sachet tandon", weight: 1.2 },
      { term: "parampara tandon", weight: 1.2 },
      { term: "neha kakkar", weight: 1.2 },
      { term: "badshah", weight: 1.1 },
      { term: "yo yo honey singh", weight: 1.1 },
      { term: "kk", weight: 0.8 },
      { term: "rahat fateh ali khan", weight: 1.2 },
    ],
    Tamil: [
      { term: "anirudh ravichander", weight: 1.8 },
      { term: "dhanush", weight: 1.3 },
      { term: "sidsriram", weight: 1.2 },
      { term: "sid sriram", weight: 1.2 },
      { term: "gv prakash", weight: 1.4 },
      { term: "santhosh narayanan", weight: 1.5 },
      { term: "a r rahman", weight: 1.5 },
      { term: "harris jayaraj", weight: 1.4 },
      { term: "yuvan shankar raja", weight: 1.4 },
      { term: "vijay antony", weight: 1.1 },
    ],
    Malayalam: [
      { term: "sushin shyam", weight: 1.7 },
      { term: "jakes bejoy", weight: 1.5 },
      { term: "shaan rahman", weight: 1.4 },
      { term: "hesham abdul wahab", weight: 1.4 },
      { term: "vineeth sreenivasan", weight: 1.3 },
      { term: "sooraj santhosh", weight: 1.1 },
      { term: "najim arshad", weight: 1.1 },
    ],
    Kannada: [
      { term: "vijay prakash", weight: 1.3 },
      { term: "vasuki vaibhav", weight: 1.5 },
      { term: "charan raj", weight: 1.4 },
      { term: "arjun janya", weight: 1.4 },
      { term: "ajaneesh loknath", weight: 1.5 },
      { term: "raghu dixit", weight: 1.2 },
      { term: "anchit", weight: 0.8 },
    ],
    English: [
      { term: "ed sheeran", weight: 1.4 },
      { term: "taylor swift", weight: 1.4 },
      { term: "coldplay", weight: 1.3 },
      { term: "the weeknd", weight: 1.3 },
      { term: "dua lipa", weight: 1.2 },
      { term: "imagine dragons", weight: 1.2 },
    ],
  };

const ALBUM_HINTS: Record<LocalLanguage, Array<{ term: string; weight: number }>> =
  {
    Telugu: [
      { term: "tollywood", weight: 1.3 },
      { term: "telugu", weight: 1.6 },
      { term: "pushpa", weight: 1.1 },
      { term: "ala vaikunthapurramuloo", weight: 1.3 },
      { term: "rrr", weight: 0.7 },
    ],
    Hindi: [
      { term: "bollywood", weight: 1.6 },
      { term: "hindi", weight: 1.6 },
      { term: "original motion picture soundtrack", weight: 0.5 },
      { term: "ost", weight: 0.3 },
    ],
    Tamil: [
      { term: "kollywood", weight: 1.5 },
      { term: "tamil", weight: 1.6 },
      { term: "leo", weight: 0.5 },
      { term: "master", weight: 0.4 },
    ],
    Malayalam: [
      { term: "mollywood", weight: 1.5 },
      { term: "malayalam", weight: 1.6 },
      { term: "premam", weight: 0.8 },
      { term: "hridayam", weight: 0.8 },
    ],
    Kannada: [
      { term: "sandalwood", weight: 1.5 },
      { term: "kannada", weight: 1.6 },
      { term: "kgf", weight: 1.0 },
      { term: "kantara", weight: 1.0 },
    ],
    English: [
      { term: "remastered", weight: 0.4 },
      { term: "deluxe", weight: 0.3 },
      { term: "live", weight: 0.3 },
    ],
  };

const NGRAM_SEED_DATA: Record<LocalLanguage, string[]> = {
  Telugu: [
    "samajavaragamana",
    "inkem inkem inkem kavale",
    "butta bomma",
    "ramulo ramulaa",
    "seetha kalyanam",
    "ninnu kori",
    "nee kannu neeli samudram",
    "em sandeham ledu",
    "evare",
    "sirivennela",
    "nuvvunte naa jathaga",
    "raaga sudha rasa",
    "prema vennela",
    "manasa manasa",
    "pilla ra",
  ],
  Hindi: [
    "tum hi ho",
    "channa mereya",
    "kal ho naa ho",
    "raabta",
    "ae dil hai mushkil",
    "kabira",
    "kesariya",
    "zinda",
    "tujh mein rab dikhta hai",
    "apna bana le",
    "humdard",
    "bekhayali",
    "dil diya gallan",
    "raanjhanaa",
    "zindagi do pal ki",
  ],
  Tamil: [
    "munbe vaa",
    "why this kolaveri di",
    "vaathi coming",
    "rowdy baby",
    "anbe en anbe",
    "kanave kanave",
    "nenjukkul peidhidum",
    "thalapathy",
    "adada mazhaida",
    "uyire uyire",
    "ennadi maayavi nee",
    "sodakku mela",
    "new york nagaram",
    "osaana",
    "naan pizhaippeno",
  ],
  Malayalam: [
    "malare",
    "darshana",
    "pavizha mazha",
    "thaniye mizhikal",
    "arike pozhiyum",
    "uyiril thodum",
    "manikya malaraya poovi",
    "ponveene",
    "ormakal",
    "mazhaye thoomazhaye",
    "ente kannil ninakkai",
    "parayuvaan",
    "cherathukal",
    "thirike njan",
    "kaathirunnu kaathirunnu",
  ],
  Kannada: [
    "anisutide yaako indu",
    "ninnindale",
    "jotheyali jothe jotheyali",
    "belageddu",
    "yaare yaare neenu",
    "ninagagi",
    "male nintu hoda mele",
    "nee sanihake bandre",
    "kushi kushi",
    "naguva nayana",
    "preethse preethse",
    "kannada naadina",
    "huduga hudugi",
    "ee sanje yakagide",
    "usire usire",
  ],
  English: [
    "shape of you",
    "blinding lights",
    "someone like you",
    "perfect",
    "let her go",
    "rolling in the deep",
    "night changes",
    "counting stars",
    "love story",
    "stay with me",
    "dancing in the dark",
    "i can see the lights",
    "heart of gold",
    "dream on",
    "all of me",
  ],
};

type ScoreMap = Record<LocalLanguage, number>;

const NGRAM_PROFILES = buildNgramProfiles();

function blankScores(): ScoreMap {
  return {
    Telugu: 0,
    Hindi: 0,
    Tamil: 0,
    Malayalam: 0,
    Kannada: 0,
    English: 0,
  };
}

function normalizeLatinText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeCompact(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function containsTerm(
  paddedText: string,
  compactText: string,
  term: string,
): boolean {
  const normalized = normalizeLatinText(term);
  const compactTerm = normalizeCompact(term);

  if (normalized && paddedText.includes(` ${normalized} `)) {
    return true;
  }

  if (compactTerm.length >= 5 && compactText.includes(compactTerm)) {
    return true;
  }

  return false;
}

function detectExplicitLanguageHint(text: string): LanguageClassification | null {
  const lower = text.toLowerCase();

  const hintMap: Array<{ pattern: RegExp; language: LocalLanguage }> = [
    { pattern: /\b(telugu|telegu)\b/, language: "Telugu" },
    { pattern: /\b(hindi|bollywood)\b/, language: "Hindi" },
    { pattern: /\b(tamil|kollywood)\b/, language: "Tamil" },
    { pattern: /\b(malayalam|mollywood)\b/, language: "Malayalam" },
    { pattern: /\b(kannada|sandalwood)\b/, language: "Kannada" },
    { pattern: /\b(english)\b/, language: "English" },
  ];

  for (const { pattern, language } of hintMap) {
    if (pattern.test(lower)) {
      return {
        language,
        confidence: 0.97,
        reason: `Detected explicit language hint in metadata: ${language}.`,
      };
    }
  }

  return null;
}

function countPatternMatches(text: string, pattern: RegExp): number {
  const matches = text.match(pattern);
  return matches ? matches.length : 0;
}

function detectScriptLanguage(text: string): LanguageClassification | null {
  const scriptScores = Object.entries(SCRIPT_PATTERNS).map(([language, pattern]) => {
    const count = countPatternMatches(text, pattern);
    return { language: language as Exclude<LocalLanguage, "English">, count };
  });

  const best = scriptScores.reduce<{ language: Exclude<LocalLanguage, "English">; count: number }>(
    (acc, current) => (current.count > acc.count ? current : acc),
    { language: "Telugu", count: 0 },
  );

  const total = scriptScores.reduce((sum, item) => sum + item.count, 0);
  if (best.count === 0 || total === 0) {
    return null;
  }

  const dominance = best.count / total;
  const confidence = Math.min(0.99, 0.84 + dominance * 0.15);

  return {
    language: best.language,
    confidence,
    reason: `Detected native ${best.language} script in metadata (dominance ${Math.round(
      dominance * 100,
    )}%).`,
  };
}

function scoreTransliterationKeywords(latinText: string): ScoreMap {
  const padded = ` ${latinText} `;
  const compact = normalizeCompact(latinText);
  const scores = blankScores();

  for (const language of LOCAL_LANGUAGES) {
    for (const entry of TRANSLITERATION_LEXICON[language]) {
      if (containsTerm(padded, compact, entry.term)) {
        scores[language] += entry.weight;
      }
    }
  }

  return scores;
}

function scoreArtistPriors(artists: string[]): ScoreMap {
  const scores = blankScores();
  const artistText = normalizeLatinText(artists.join(" "));
  const compact = normalizeCompact(artists.join(" "));

  if (!artistText) {
    return scores;
  }

  const padded = ` ${artistText} `;
  for (const language of LOCAL_LANGUAGES) {
    for (const entry of ARTIST_PRIORS[language]) {
      if (containsTerm(padded, compact, entry.term)) {
        scores[language] += entry.weight;
      }
    }
  }

  return scores;
}

function scoreAlbumHints(album: string): ScoreMap {
  const scores = blankScores();
  const albumText = normalizeLatinText(album);
  const compact = normalizeCompact(album);
  if (!albumText) {
    return scores;
  }

  const padded = ` ${albumText} `;
  for (const language of LOCAL_LANGUAGES) {
    for (const entry of ALBUM_HINTS[language]) {
      if (containsTerm(padded, compact, entry.term)) {
        scores[language] += entry.weight;
      }
    }
  }

  return scores;
}

function buildNgramProfiles(): Record<LocalLanguage, Map<string, number>> {
  const profiles = {} as Record<LocalLanguage, Map<string, number>>;

  for (const language of LOCAL_LANGUAGES) {
    const merged = NGRAM_SEED_DATA[language].join(" ");
    const normalized = normalizeLatinText(merged);
    profiles[language] = buildNgramVector(normalized);
  }

  return profiles;
}

function buildNgramVector(text: string, n = 3): Map<string, number> {
  const vector = new Map<string, number>();
  if (!text) {
    return vector;
  }

  const padded = ` ${text} `;
  for (let index = 0; index <= padded.length - n; index += 1) {
    const gram = padded.slice(index, index + n);
    if (!/[a-z0-9]/.test(gram)) {
      continue;
    }

    vector.set(gram, (vector.get(gram) ?? 0) + 1);
  }

  return vector;
}

function cosineSimilarity(a: Map<string, number>, b: Map<string, number>): number {
  if (a.size === 0 || b.size === 0) {
    return 0;
  }

  let dot = 0;
  let normA = 0;
  let normB = 0;

  for (const value of a.values()) {
    normA += value * value;
  }
  for (const value of b.values()) {
    normB += value * value;
  }
  if (normA === 0 || normB === 0) {
    return 0;
  }

  for (const [key, value] of a.entries()) {
    const other = b.get(key);
    if (other) {
      dot += value * other;
    }
  }

  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

function scoreNgramSimilarity(latinText: string): ScoreMap {
  const scores = blankScores();
  if (!latinText) {
    return scores;
  }

  const sample = buildNgramVector(latinText);
  for (const language of LOCAL_LANGUAGES) {
    scores[language] = cosineSimilarity(sample, NGRAM_PROFILES[language]);
  }

  return scores;
}

function normalizeScores(scores: ScoreMap): ScoreMap {
  const normalized = blankScores();
  const total = LOCAL_LANGUAGES.reduce((sum, language) => {
    const positive = Math.max(0, scores[language]);
    return sum + positive;
  }, 0);

  if (total <= 0) {
    return normalized;
  }

  for (const language of LOCAL_LANGUAGES) {
    normalized[language] = Math.max(0, scores[language]) / total;
  }

  return normalized;
}

function pickTopTwo(scores: ScoreMap): {
  topLanguage: LocalLanguage;
  topScore: number;
  secondScore: number;
} {
  const ordered = [...LOCAL_LANGUAGES]
    .map((language) => ({ language, score: scores[language] }))
    .sort((a, b) => b.score - a.score);

  return {
    topLanguage: ordered[0]?.language ?? "English",
    topScore: ordered[0]?.score ?? 0,
    secondScore: ordered[1]?.score ?? 0,
  };
}

function classifyTrackLocally(track: PlaylistTrack): LanguageClassification {
  const text = `${track.name} ${track.artists.join(" ")} ${track.album}`.trim();

  const explicitHint = detectExplicitLanguageHint(text);
  if (explicitHint) {
    return explicitHint;
  }

  // 1) Native script detection
  const scriptClassification = detectScriptLanguage(text);
  if (scriptClassification) {
    return scriptClassification;
  }

  const latinText = normalizeLatinText(text);
  if (!latinText) {
    return {
      language: "Unknown",
      confidence: 0.2,
      reason: "No usable language signal found in metadata.",
    };
  }

  // 2) Transliteration keyword scoring
  const keywordRawScores = scoreTransliterationKeywords(latinText);
  const keywordScores = normalizeScores(keywordRawScores);

  // 3) Character n-gram classifier
  const ngramRawScores = scoreNgramSimilarity(latinText);
  const ngramScores = normalizeScores(ngramRawScores);

  // Additional signal: artist priors
  const artistRawScores = scoreArtistPriors(track.artists);
  const artistScores = normalizeScores(artistRawScores);

  // Additional signal: album hints
  const albumRawScores = scoreAlbumHints(track.album);
  const albumScores = normalizeScores(albumRawScores);

  const blendedScores = blankScores();
  for (const language of LOCAL_LANGUAGES) {
    blendedScores[language] =
      keywordScores[language] * 0.38 +
      ngramScores[language] * 0.28 +
      artistScores[language] * 0.28 +
      albumScores[language] * 0.06;
  }

  const { topLanguage, topScore, secondScore } = pickTopTwo(blendedScores);
  const margin = topScore - secondScore;

  // 4) Confidence threshold with Unknown fallback
  if (topScore < LOCAL_CONFIDENCE_THRESHOLD || margin < LOCAL_MARGIN_THRESHOLD) {
    return {
      language: "Unknown",
      confidence: Math.max(0.22, topScore),
      reason:
        "Signals were weak or ambiguous across languages; classified as Unknown.",
    };
  }

  const confidence = Math.min(0.9, 0.4 + topScore * 0.45 + margin * 0.45);

  return {
    language: topLanguage,
    confidence,
    reason: `Heuristic model: keyword=${keywordScores[topLanguage].toFixed(
      2,
    )}, ngram=${ngramScores[topLanguage].toFixed(
      2,
    )}, artist=${artistScores[topLanguage].toFixed(
      2,
    )}, album=${albumScores[topLanguage].toFixed(2)}, margin=${margin.toFixed(2)}.`,
  };
}

function classifyTracksLocally(tracks: PlaylistTrack[]): AnalyzedTrack[] {
  return tracks.map((track) => {
    const local = classifyTrackLocally(track);
    return {
      ...track,
      language: normalizeLanguageLabel(local.language),
      confidence: normalizeConfidence(local.confidence),
      reason: local.reason,
    };
  });
}

export function normalizeLanguageLabel(value: string): string {
  const normalized = value.trim();
  if (!normalized) {
    return "Unknown";
  }

  const lower = normalized.toLowerCase();
  if (
    lower === "unknown" ||
    lower === "undetermined" ||
    lower === "uncertain" ||
    lower === "n/a" ||
    lower === "na"
  ) {
    return "Unknown";
  }

  return normalized
    .split(/\s+/)
    .map((word) => word[0].toUpperCase() + word.slice(1).toLowerCase())
    .join(" ");
}

function normalizeConfidence(value: number): number {
  if (!Number.isFinite(value)) {
    return 0.5;
  }

  if (value < 0) {
    return 0;
  }

  if (value > 1) {
    return 1;
  }

  return Number(value.toFixed(2));
}

function parseBatchResponse(outputText: string): RawBatchClassification[] {
  const parsed = JSON.parse(outputText) as unknown;
  if (!parsed || typeof parsed !== "object") {
    throw new Error("OpenAI response was not an object.");
  }

  const classifications = (parsed as { classifications?: unknown }).classifications;
  if (!Array.isArray(classifications)) {
    throw new Error("OpenAI response did not include a classifications array.");
  }

  const validItems: RawBatchClassification[] = [];

  for (const entry of classifications) {
    if (!entry || typeof entry !== "object") {
      continue;
    }

    const index = (entry as { index?: unknown }).index;
    const language = (entry as { language?: unknown }).language;
    const confidence = (entry as { confidence?: unknown }).confidence;
    const reason = (entry as { reason?: unknown }).reason;

    if (
      typeof index !== "number" ||
      typeof language !== "string" ||
      typeof confidence !== "number" ||
      typeof reason !== "string"
    ) {
      continue;
    }

    validItems.push({ index, language, confidence, reason });
  }

  return validItems;
}

async function classifyBatch(
  client: OpenAI,
  batch: IndexedTrack[],
): Promise<Map<number, LanguageClassification>> {
  const promptPayload = batch.map(({ index, track }) => ({
    index,
    track_name: track.name,
    artist_names: track.artists.join(", "),
    album_name: track.album,
  }));

  const response = await client.responses.create({
    model: OPENAI_MODEL,
    temperature: 0,
    instructions:
      "Classify the likely primary language for each song. Use a single language name like Telugu, Hindi, Tamil, Malayalam, Kannada, English, or Unknown. If the evidence is weak, return Unknown. Confidence must be between 0 and 1.",
    input: `Classify these songs and return one entry per index:\n${JSON.stringify(
      promptPayload,
    )}`,
    text: {
      format: {
        type: "json_schema",
        name: "playlist_language_batch",
        strict: true,
        schema: CLASSIFICATION_SCHEMA,
      },
    },
  });

  const outputText = response.output_text?.trim();
  if (!outputText) {
    throw new Error("OpenAI did not return text output for classification.");
  }

  const rawClassifications = parseBatchResponse(outputText);
  const classificationMap = new Map<number, LanguageClassification>();

  for (const classification of rawClassifications) {
    classificationMap.set(classification.index, {
      language: normalizeLanguageLabel(classification.language),
      confidence: normalizeConfidence(classification.confidence),
      reason: classification.reason.trim() || "No reason provided.",
    });
  }

  return classificationMap;
}

async function processWithConcurrency<T>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  if (items.length === 0) {
    return;
  }

  let cursor = 0;
  const workerCount = Math.max(1, Math.min(concurrency, items.length));

  const runners = Array.from({ length: workerCount }, async () => {
    while (true) {
      const nextIndex = cursor;
      cursor += 1;

      if (nextIndex >= items.length) {
        return;
      }

      await worker(items[nextIndex]);
    }
  });

  await Promise.all(runners);
}

function fallbackClassification(reason: string): LanguageClassification {
  return {
    language: "Unknown",
    confidence: 0,
    reason,
  };
}

export async function classifyTracksByLanguage(
  tracks: PlaylistTrack[],
): Promise<AnalyzedTrack[]> {
  if (tracks.length === 0) {
    return [];
  }

  let client: OpenAI | null = null;
  try {
    client = createOpenAiClient();
  } catch {
    return classifyTracksLocally(tracks);
  }

  if (!client) {
    return classifyTracksLocally(tracks);
  }
  const indexedTracks: IndexedTrack[] = tracks.map((track, index) => ({
    index,
    track,
  }));

  const batches = chunkArray(indexedTracks, BATCH_SIZE);
  const classifications = new Map<number, LanguageClassification>();

  await processWithConcurrency(batches, BATCH_CONCURRENCY, async (batch) => {
    try {
      const batchClassifications = await classifyBatch(client, batch);
      for (const [index, classification] of batchClassifications.entries()) {
        classifications.set(index, classification);
      }
    } catch (error) {
      if (isLikelyQuotaError(error)) {
        for (const item of batch) {
          const local = classifyTrackLocally(item.track);
          classifications.set(item.index, local);
        }
        return;
      }

      const reason = `Classification failed for this track: ${getErrorMessage(
        error,
      )}`;
      for (const item of batch) {
        classifications.set(item.index, fallbackClassification(reason));
      }
    }
  });

  return tracks.map((track, index) => {
    const classification =
      classifications.get(index) ??
      fallbackClassification("Classification output was missing for this track.");

    return {
      ...track,
      language: normalizeLanguageLabel(classification.language),
      confidence: normalizeConfidence(classification.confidence),
      reason: classification.reason,
    };
  });
}

export function groupTracksByLanguage(tracks: AnalyzedTrack[]): GroupedTracks {
  const grouped: GroupedTracks = {};

  for (const track of tracks) {
    const language = normalizeLanguageLabel(track.language);
    const normalizedTrack: AnalyzedTrack = {
      ...track,
      language,
    };

    if (!grouped[language]) {
      grouped[language] = [];
    }

    grouped[language].push(normalizedTrack);
  }

  return grouped;
}
