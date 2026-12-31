/**
 * Pure text chunking helpers for incremental / progressive TTS playback.
 */

const ABBREVIATIONS = new Set([
  'e.g.',
  'i.e.',
  'etc.',
  'vs.',
  'dr.',
  'mr.',
  'mrs.',
  'ms.',
  'prof.',
  'st.',
  'no.',
  'fig.',
  'ch.',
  'sec.',
  'eq.',
  'approx.',
]);

const FIRST_STREAM_CHUNK_MIN_CHARS = 56;
const MIN_STREAM_CHUNK_CHARS = 420;
const TARGET_FULL_CHUNK_CHARS = 950;
const MAX_FULL_CHUNK_CHARS = 1400;

export function sanitizeChunkForDisplayOrSpeech(raw: string): string {
  return raw
    .replace(/```[\w-]*\n[\s\S]*?```/g, ' See the code example on screen. ')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/gi, '$1')
    .replace(/https?:\/\/[^\s)]+/gi, '')
    .replace(/\[\d+(?:\s*,\s*\d+)*\]/g, '')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*[-*•]\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function isAbbreviationEnding(textBeforeEnd: string): boolean {
  const match = textBeforeEnd.match(/([A-Za-z.]{2,10})\s*$/);
  if (!match) return false;
  return ABBREVIATIONS.has(match[1].toLowerCase());
}

function isNumericDecimalOrList(text: string, idx: number): boolean {
  if (text[idx] !== '.') return false;
  const prev = text[idx - 1] ?? '';
  const next = text[idx + 1] ?? '';
  if (/\d/.test(prev) && /\d/.test(next)) return true;
  // Numbered list prefix like "1. " at start of line
  const before = text.slice(Math.max(0, idx - 4), idx + 1);
  if (/(?:^|\n)\s*\d{1,2}\.$/.test(before)) return true;
  return false;
}

/**
 * Extracts completed sentence chunks from an actively streaming AI response buffer
 * without emitting incomplete fragments or mid-code-block text.
 * Uses a low threshold (56 chars) on the first chunk so TTS begins speaking immediately,
 * then batches subsequent sentences cleanly to avoid unnecessary API calls.
 */
export function extractReadySpeechChunks(
  buffer: string,
  isFirstChunk = false
): {
  chunks: string[];
  remainder: string;
} {
  const activeMin = () =>
    isFirstChunk && chunks.length === 0 ? FIRST_STREAM_CHUNK_MIN_CHARS : MIN_STREAM_CHUNK_CHARS;

  // Pause extraction if inside an unclosed fenced code block
  const fenceMatches = buffer.match(/```/g);
  if (fenceMatches && fenceMatches.length % 2 === 1) {
    const lastFenceIdx = buffer.lastIndexOf('```');
    const beforeFence = buffer.slice(0, lastFenceIdx);
    const cleanedBefore = sanitizeChunkForDisplayOrSpeech(beforeFence);
    const minNeeded = isFirstChunk ? FIRST_STREAM_CHUNK_MIN_CHARS : MIN_STREAM_CHUNK_CHARS;
    if (cleanedBefore.length >= minNeeded) {
      return {
        chunks: [cleanedBefore],
        remainder: buffer.slice(lastFenceIdx),
      };
    }
    return { chunks: [], remainder: buffer };
  }

  const chunks: string[] = [];
  let sliceStart = 0;

  for (let i = 0; i < buffer.length; i += 1) {
    const ch = buffer[i];

    // Paragraph break flush only once chunk meets active minimum length
    if (ch === '\n' && buffer[i + 1] === '\n') {
      const candidateRaw = buffer.slice(sliceStart, i);
      const cleaned = sanitizeChunkForDisplayOrSpeech(candidateRaw);
      if (cleaned.length >= activeMin()) {
        chunks.push(cleaned);
        sliceStart = i + 2;
        i += 1;
        continue;
      }
    }

    if (ch === '.' || ch === '!' || ch === '?' || ch === '।' || ch === '॥') {
      const next = buffer[i + 1];
      if (next !== undefined && !/[\s"')\]*`]/.test(next)) {
        continue;
      }
      if (isNumericDecimalOrList(buffer, i)) {
        continue;
      }
      const candidateRaw = buffer.slice(sliceStart, i + 1);
      if (isAbbreviationEnding(candidateRaw)) {
        continue;
      }

      const cleaned = sanitizeChunkForDisplayOrSpeech(candidateRaw);
      if (cleaned.length >= activeMin()) {
        chunks.push(cleaned);
        sliceStart = i + 1;
      }
    }
  }

  return {
    chunks,
    remainder: buffer.slice(sliceStart),
  };
}

/**
 * Splits a full finished message into natural sentence-bounded chunks for fast
 * first-audio playback + seamless queued continuation.
 */
export function splitFullMessageIntoSpeechChunks(fullText: string): string[] {
  const cleanedFull = sanitizeChunkForDisplayOrSpeech(fullText);
  if (!cleanedFull) return [];
  if (cleanedFull.length <= TARGET_FULL_CHUNK_CHARS) {
    return [cleanedFull];
  }

  // Split along sentence endings cleanly (including Devanagari danda/double-danda)
  const rawSentences = cleanedFull
    .split(/(?<=[.!?।॥])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  let current = '';

  for (const sentence of rawSentences) {
    if (sentence.length > MAX_FULL_CHUNK_CHARS) {
      if (current) {
        chunks.push(current);
        current = '';
      }
      // Split overly long sentence along clause boundaries
      const clauses = sentence.split(/(?<=[,;:])\s+/);
      let sub = '';
      for (const clause of clauses) {
        if (sub && sub.length + 1 + clause.length > TARGET_FULL_CHUNK_CHARS) {
          chunks.push(sub);
          sub = clause;
        } else {
          sub = sub ? `${sub} ${clause}` : clause;
        }
      }
      if (sub) chunks.push(sub);
      continue;
    }

    if (current && current.length + 1 + sentence.length > TARGET_FULL_CHUNK_CHARS) {
      chunks.push(current);
      current = sentence;
    } else {
      current = current ? `${current} ${sentence}` : sentence;
    }
  }

  if (current) {
    chunks.push(current);
  }

  return chunks;
}

const CLIENT_DEVANAGARI_RE = /[\u0900-\u097F]/;
const CLIENT_HINGLISH_MARKERS = new Set([
  'kya',
  'hai',
  'hain',
  'kaise',
  'kyun',
  'kyu',
  'samjhao',
  'samajh',
  'batao',
  'karo',
  'karna',
  'nahi',
  'nhi',
  'haan',
  'mein',
  'mera',
  'meri',
  'tum',
  'aap',
  'hum',
  'yaar',
  'bhai',
  'dost',
  'wala',
  'wali',
  'wale',
  'accha',
  'theek',
  'aur',
  'lekin',
  'kyunki',
  'matlab',
  'jaise',
  'chahiye',
  'jisme',
  'hota',
  'hoti',
  'hote',
]);

/**
 * Infers chunk-level speech language so mixed Hinglish/Hindi responses route
 * Devanagari/Roman-Hindi sentences cleanly while pure English sentences keep English cadence.
 */
export function inferChunkSpeechLanguage(
  chunkText: string,
  fallbackLanguage: 'auto' | 'en' | 'hi' | 'hinglish'
): 'auto' | 'en' | 'hi' | 'hinglish' {
  if (CLIENT_DEVANAGARI_RE.test(chunkText)) {
    return 'hi';
  }
  const tokens = chunkText
    .toLowerCase()
    .replace(/[^a-z\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  let hits = 0;
  for (const tok of tokens) {
    if (CLIENT_HINGLISH_MARKERS.has(tok)) hits += 1;
  }
  if (hits >= 2 || (hits === 1 && tokens.length <= 6)) {
    return 'hinglish';
  }
  if (fallbackLanguage === 'hinglish') {
    return 'hinglish';
  }
  return fallbackLanguage;
}
