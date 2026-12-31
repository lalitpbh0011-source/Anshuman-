import type {
  DetectedLanguage,
  LanguageContinuitySource,
  PodLanguagePreference,
  PodMessageInput,
} from './types.ts';

const DEVANAGARI_WORD_RE = /[\u0900-\u097F]+/g;
const LATIN_WORD_RE = /[A-Za-z]+/g;

// Specific, high-precision Roman Hindi / Hinglish vocabulary & conversational particles.
// Ambiguous short words that are also common English words ("in", "to", "do", "is", "me", "no", "so", "he", "we", "be")
// are excluded or handled via multi-word context patterns to avoid English false positives.
const STRONG_HINGLISH_MARKERS = new Set([
  'kya',
  'kyaa',
  'kaise',
  'kese',
  'kaisa',
  'kaisi',
  'kyu',
  'kyun',
  'kyon',
  'samjhao',
  'smjhao',
  'samjha',
  'samajh',
  'smjh',
  'samjho',
  'samjhana',
  'batao',
  'btao',
  'btado',
  'batado',
  'bataiye',
  'bata',
  'padhai',
  'padhna',
  'padhao',
  'padho',
  'padh',
  'bhai',
  'bhaiya',
  'yaar',
  'dost',
  'dosto',
  'nahi',
  'nhi',
  'nahin',
  'haan',
  'hanji',
  'mera',
  'meri',
  'mere',
  'tumhara',
  'tumhari',
  'tum',
  'aap',
  'aapka',
  'aapki',
  'hum',
  'humko',
  'hamein',
  'humein',
  'karo',
  'kijiye',
  'karni',
  'karna',
  'krna',
  'kardo',
  'krdo',
  'karein',
  'karke',
  'hota',
  'hoti',
  'hote',
  'hain',
  'hai',
  'raha',
  'rahi',
  'rahe',
  'abhi',
  'aaj',
  'kal',
  'bahut',
  'bahot',
  'zyada',
  'jyada',
  'thoda',
  'thora',
  'accha',
  'achha',
  'acha',
  'thik',
  'theek',
  'koi',
  'kuch',
  'kuchh',
  'baat',
  'sawal',
  'jawab',
  'iska',
  'iski',
  'iske',
  'uska',
  'uski',
  'uske',
  'kiska',
  'kiski',
  'kiske',
  'mujhe',
  'mujhko',
  'chahiye',
  'chaahiye',
  'matlab',
  'jaise',
  'lekin',
  'magar',
  'kyunki',
  'kyuki',
  'isliye',
  'phir',
  'fir',
  'wala',
  'wali',
  'wale',
  'mein',
  'aur',
  'shukriya',
  'dhanyavaad',
  'namaste',
  'asani',
  'asaan',
  'aasan',
  'saral',
  'bhasha',
  'bilkul',
  'zaroor',
  'zarur',
  'madad',
  'yeh',
  'woh',
  'pehle',
  'baad',
  'sahi',
  'galat',
  'khojo',
  'dhoondo',
  'dhundo',
  'dikhao',
  'likho',
  'suno',
  'bolo',
  'seedha',
  'chalo',
  'jisme',
  'jisse',
  'jiska',
  'agar',
  'bina',
  'sath',
  'saath',
  'baare',
  'bare',
  'tarah',
  'waise',
  'kitna',
  'kitne',
  'kitni',
  'kaun',
  'kahan',
  'kab',
  'sabse',
  'sirf',
  'btana',
  'bta',
  'btao',
  'btado',
  'smjhna',
  'smjh',
  'smjha',
  'dikhado',
  'nikalo',
  'hal',
  'qki',
  'kyuki',
  'kyonki',
  'samjha',
  'chahiye',
]);

// Light grammatical markers that confirm Hinglish when paired with another Hindi token or phrase
const CONTEXTUAL_HINGLISH_PARTICLES = new Set([
  'ka',
  'ki',
  'ke',
  'ko',
  'se',
  'pe',
  'par',
  'tha',
  'thi',
  'the',
  'ek',
  'ye',
  'wo',
  'kar',
  'kr',
  'ho',
  'na',
  'hi',
  'bhi',
  'toh',
]);

const HINGLISH_PHRASE_PATTERNS: readonly RegExp[] = [
  /\b(kya|kaise|kyun|kyu|kab|kahan|kitna)\s+(hai|hain|hota|hoti|kar|kare|karo|batao)\b/i,
  /\b(ke|ki|ka|ko)\s+(baare|bare|liye|saath|sath|tarah|example|steps?|formula)\b/i,
  /\b(kar|kr|bata|samjha|padh|likh)\s+(do|de|dena|diya|raha|rahi|lo)\b/i,
  /\b(mein|me)\s+(samjhao|batao|likho|explain|sikhao)\b/i,
  /\b(nahi|nhi)\s+(aaya|aata|samajh|pata|hota|mil)\b/i,
];

// Explicit user language directive patterns inside messages (English, Roman Hindi, or Devanagari)
const EXPLICIT_HINDI_PATTERNS: readonly RegExp[] = [
  /\b(?:in|into|to|use)\s+(?:pure\s+|simple\s+|easy\s+|basic\s+|natural\s+|clear\s+)?hindi\b/i,
  /\bhindi\s+(?:mein|me|main|bhasha|language)\s*(?:mein|me)?\s*(?:batao|samjhao|likho|explain|answer|reply|bolo|do)?\b/i,
  /\b(?:switch|change|reply|answer|explain|speak|write|translate)\s+(?:this\s+)?(?:in|to|into)\s+(?:easy\s+|simple\s+)?hindi\b/i,
  /(?:हिंदी|हिन्दी)\s*(?:में|मे)/,
  /सरल\s*हिंदी/,
];

const EXPLICIT_HINGLISH_PATTERNS: readonly RegExp[] = [
  /\b(?:in|into|to|use)\s+(?:easy\s+|simple\s+|natural\s+)?hinglish\b/i,
  /\bhinglish\s+(?:mein|me|main)\b/i,
  /\b(?:mix(?:ed)?\s+hindi\s+(?:and\s+)?english|hindi\s+in\s+english\s+(?:letters|script)|roman\s+hindi)\b/i,
  /\b(?:switch|change|reply|answer|explain|speak|write)\s+(?:this\s+)?(?:in|to|into)\s+hinglish\b/i,
];

const EXPLICIT_ENGLISH_PATTERNS: readonly RegExp[] = [
  /\b(?:in|into|to|use)\s+(?:pure\s+|simple\s+|easy\s+|clear\s+|natural\s+)?english\b/i,
  /\benglish\s+(?:mein|me|main|language)\b/i,
  /\b(?:switch|change|reply|answer|explain|speak|write)\s+(?:this\s+)?(?:in|to|into)\s+english\b/i,
  /(?:अंग्रेजी|अंग्रेज़ी|इंग्लिश)\s*(?:में|मे)/,
];

// Short/neutral follow-up cues where conversational language memory should persist
const FOLLOWUP_ENGLISH_CUES_RE =
  /^(?:give\s+(?:me\s+)?(?:an\s+)?example|one\s+more(?:\s+example)?|more\s+examples?|tell\s+me\s+more|explain\s+(?:more|again|simply|that|this|step\s*\d+)|why(?:\s+so)?|how(?:\s+does\s+that\s+work)?|what\s+about\s+.{1,24}|summarize(?:\s+that)?|short\s+summary|in\s+short|next|continue|go\s+on|okay|ok|yes|yeah|thanks|thank\s+you|got\s+it|can\s+you\s+elaborate|elaborate|another\s+one|practice\s+questions?|aur\s+batao|ek\s+aur|short\s+mein|detail\s+mein)[?!.\s]*$/i;

export interface TextLanguageAnalysis {
  detectedLanguage: DetectedLanguage;
  explicitRequestedLanguage: DetectedLanguage | null;
  scriptProfile: 'latin' | 'devanagari' | 'mixed';
  mixedDevanagariEnglish: boolean;
  confidence: 'high' | 'medium' | 'low';
  devanagariWordCount: number;
  latinWordCount: number;
  hinglishSignalCount: number;
}

export interface ContextualLanguageResolution {
  detectedLanguage: DetectedLanguage;
  continuitySource: LanguageContinuitySource;
  analysis: TextLanguageAnalysis;
}

function normalizeRomanSpellingVariant(token: string): string {
  // Collapse elongated vowels/consonants common in casual Roman Hindi (e.g. "yaarr" -> "yaar", "kyaa" -> "kya")
  return token
    .replace(/([a-z])\1{2,}/g, '$1$1')
    .replace(/aa+/g, 'a')
    .replace(/ee+/g, 'i')
    .replace(/oo+/g, 'u');
}

export function detectExplicitLanguageRequest(text: string): DetectedLanguage | null {
  const trimmed = text.trim();
  if (!trimmed) return null;

  // Check Hinglish before Hindi so "Hinglish" never falsely triggers "Hindi"
  for (const re of EXPLICIT_HINGLISH_PATTERNS) {
    if (re.test(trimmed)) return 'hinglish';
  }
  for (const re of EXPLICIT_HINDI_PATTERNS) {
    if (re.test(trimmed)) return 'hi';
  }
  for (const re of EXPLICIT_ENGLISH_PATTERNS) {
    if (re.test(trimmed)) return 'en';
  }
  return null;
}

export function analyzeTextLanguage(rawText: string): TextLanguageAnalysis {
  const trimmed = rawText.trim();
  const explicitRequestedLanguage = detectExplicitLanguageRequest(trimmed);

  const devMatches = trimmed.match(DEVANAGARI_WORD_RE) ?? [];
  const latinWordsRaw = trimmed.match(LATIN_WORD_RE) ?? [];
  const devanagariWordCount = devMatches.length;
  const latinWordCount = latinWordsRaw.length;

  const scriptProfile: TextLanguageAnalysis['scriptProfile'] =
    devanagariWordCount > 0 && latinWordCount > 0
      ? 'mixed'
      : devanagariWordCount > 0
        ? 'devanagari'
        : 'latin';

  const mixedDevanagariEnglish = devanagariWordCount > 0 && latinWordCount > 0;

  let strongHits = 0;
  let particleHits = 0;

  for (const word of latinWordsRaw) {
    const lower = word.toLowerCase();
    const normalized = normalizeRomanSpellingVariant(lower);
    if (STRONG_HINGLISH_MARKERS.has(lower) || STRONG_HINGLISH_MARKERS.has(normalized)) {
      strongHits += 1;
    } else if (
      CONTEXTUAL_HINGLISH_PARTICLES.has(lower) ||
      CONTEXTUAL_HINGLISH_PARTICLES.has(normalized)
    ) {
      particleHits += 1;
    }
  }

  let phraseHits = 0;
  for (const pattern of HINGLISH_PHRASE_PATTERNS) {
    if (pattern.test(trimmed)) phraseHits += 1;
  }

  const hinglishSignalCount =
    strongHits + phraseHits * 2 + (strongHits > 0 || phraseHits > 0 ? particleHits : 0);

  if (explicitRequestedLanguage) {
    return {
      detectedLanguage: explicitRequestedLanguage,
      explicitRequestedLanguage,
      scriptProfile,
      mixedDevanagariEnglish,
      confidence: 'high',
      devanagariWordCount,
      latinWordCount,
      hinglishSignalCount,
    };
  }

  if (devanagariWordCount > 0) {
    // Mixed Devanagari + English (e.g., "मुझे electricity का chapter समझाओ।") stays Hindi (Devanagari)
    // unless Latin Hinglish markers heavily outnumber Devanagari words.
    const mostlyRomanHinglishWithOneDevWord =
      devanagariWordCount === 1 && latinWordCount >= 6 && strongHits >= 2;
    return {
      detectedLanguage: mostlyRomanHinglishWithOneDevWord ? 'hinglish' : 'hi',
      explicitRequestedLanguage: null,
      scriptProfile,
      mixedDevanagariEnglish,
      confidence: 'high',
      devanagariWordCount,
      latinWordCount,
      hinglishSignalCount,
    };
  }

  if (latinWordCount === 0) {
    return {
      detectedLanguage: 'en',
      explicitRequestedLanguage: null,
      scriptProfile: 'latin',
      mixedDevanagariEnglish: false,
      confidence: 'low',
      devanagariWordCount: 0,
      latinWordCount: 0,
      hinglishSignalCount: 0,
    };
  }

  const strongRatio = strongHits / latinWordCount;
  const isHinglish =
    strongHits >= 2 ||
    phraseHits >= 1 ||
    (strongHits === 1 && (particleHits >= 1 || latinWordCount <= 6 || strongRatio >= 0.2));

  if (isHinglish) {
    return {
      detectedLanguage: 'hinglish',
      explicitRequestedLanguage: null,
      scriptProfile: 'latin',
      mixedDevanagariEnglish: false,
      confidence: strongHits >= 2 || phraseHits >= 1 ? 'high' : 'medium',
      devanagariWordCount: 0,
      latinWordCount,
      hinglishSignalCount,
    };
  }

  return {
    detectedLanguage: 'en',
    explicitRequestedLanguage: null,
    scriptProfile: 'latin',
    mixedDevanagariEnglish: false,
    confidence: latinWordCount >= 4 ? 'high' : 'low',
    devanagariWordCount: 0,
    latinWordCount,
    hinglishSignalCount,
  };
}

export function detectSingleTextLanguage(text: string): DetectedLanguage {
  return analyzeTextLanguage(text).detectedLanguage;
}

function isNeutralFollowUp(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return true;
  if (FOLLOWUP_ENGLISH_CUES_RE.test(trimmed)) return true;
  const words = trimmed.split(/\s+/).filter(Boolean);
  // Short conversational continuation ("example?", "why?", "step 2?", "details please")
  return words.length <= 3;
}

/**
 * Resolves the target response language for the current turn:
 * 1. Explicit UI language preference ('en' | 'hi' | 'hinglish') always wins.
 * 2. Explicit in-message language directive ("Explain in Hindi") immediately sets the language.
 * 3. Direct detection from the latest user message (Hindi / Hinglish / clear English switch).
 * 4. Conversational language memory from prior assistant & user turns for short/neutral follow-ups.
 */
export function resolveReplyLanguageContextual(
  preference: PodLanguagePreference,
  messages: PodMessageInput[]
): ContextualLanguageResolution {
  const userMessages = messages.filter((m) => m.role === 'user');
  const latest = userMessages[userMessages.length - 1];
  const latestAnalysis = latest ? analyzeTextLanguage(latest.text) : analyzeTextLanguage('');

  if (preference !== 'auto') {
    return {
      detectedLanguage: preference,
      continuitySource: 'manual_preference',
      analysis: latestAnalysis,
    };
  }

  if (latestAnalysis.explicitRequestedLanguage) {
    return {
      detectedLanguage: latestAnalysis.explicitRequestedLanguage,
      continuitySource: 'explicit_command',
      analysis: latestAnalysis,
    };
  }

  if (latestAnalysis.detectedLanguage === 'hi' || latestAnalysis.detectedLanguage === 'hinglish') {
    return {
      detectedLanguage: latestAnalysis.detectedLanguage,
      continuitySource: 'current_message',
      analysis: latestAnalysis,
    };
  }

  // If latest text looks English/neutral, check whether it's a follow-up in an active Hindi/Hinglish conversation.
  if (latest && isNeutralFollowUp(latest.text) && messages.length >= 2) {
    // Prefer the language the assistant actually responded in most recently, or prior user messages.
    for (let i = messages.length - 2; i >= Math.max(0, messages.length - 6); i -= 1) {
      const turn = messages[i];
      const priorAnalysis = analyzeTextLanguage(turn.text);
      if (priorAnalysis.explicitRequestedLanguage) {
        return {
          detectedLanguage: priorAnalysis.explicitRequestedLanguage,
          continuitySource: 'conversation_memory',
          analysis: latestAnalysis,
        };
      }
      if (priorAnalysis.detectedLanguage === 'hi' || priorAnalysis.detectedLanguage === 'hinglish') {
        return {
          detectedLanguage: priorAnalysis.detectedLanguage,
          continuitySource: 'conversation_memory',
          analysis: latestAnalysis,
        };
      }
      // If an earlier assistant turn already spoke clear English, preserve English continuity.
      if (turn.role === 'assistant' && priorAnalysis.detectedLanguage === 'en' && priorAnalysis.confidence === 'high') {
        break;
      }
    }
  }

  return {
    detectedLanguage: latestAnalysis.detectedLanguage,
    continuitySource: latest ? 'current_message' : 'default',
    analysis: latestAnalysis,
  };
}
