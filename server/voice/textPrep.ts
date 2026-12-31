import { analyzeTextLanguage } from '../ai/language.ts';
import type { VoiceId, VoiceLanguage } from './types.ts';

export interface DetectedSpeechLocale {
  speechLang: 'en-US' | 'en-IN' | 'hi-IN';
  detectedLanguage: 'en' | 'hi' | 'hinglish';
}

/**
 * Resolves the optimal neural TTS locale while keeping voice identity consistent.
 * - Hindi (Devanagari): 'hi-IN'
 * - Hinglish with Hindi/Roman-Hindi tokens or Devanagari: 'hi-IN' (verified via live audio+STT testing to
 *   pronounce both Hindi words and embedded English technical terms naturally without English-only distortion)
 * - Pure English chunk inside a Hinglish reply: 'en-IN' (Indian English cadence)
 * - English: 'en-US'
 */
export function detectSpeechLocale(
  text: string,
  hint: VoiceLanguage = 'auto'
): DetectedSpeechLocale {
  const analysis = analyzeTextLanguage(text);

  if (analysis.devanagariWordCount > 0 || hint === 'hi') {
    return {
      speechLang: 'hi-IN',
      detectedLanguage: hint === 'hinglish' ? 'hinglish' : 'hi',
    };
  }

  if (hint === 'hinglish') {
    return {
      speechLang: analysis.hinglishSignalCount > 0 ? 'hi-IN' : 'en-IN',
      detectedLanguage: 'hinglish',
    };
  }

  if (analysis.detectedLanguage === 'hinglish') {
    return { speechLang: 'hi-IN', detectedLanguage: 'hinglish' };
  }

  if (hint === 'en') {
    return { speechLang: 'en-US', detectedLanguage: 'en' };
  }

  return { speechLang: 'en-US', detectedLanguage: 'en' };
}

/**
 * Strips Markdown, citation brackets, URLs, and symbols into clean spoken prose
 * localized to English, Hindi, or Hinglish while preserving natural punctuation pauses.
 */
export function normalizeTextForSpeech(
  rawText: string,
  targetLanguage: 'en' | 'hi' | 'hinglish' = 'en'
): string {
  if (!rawText || typeof rawText !== 'string') return '';

  let text = rawText.replace(/\r\n?/g, '\n');
  const isHindi = targetLanguage === 'hi';

  // Summarize fenced code blocks briefly instead of reading raw punctuation
  const codeBlockNote = isHindi
    ? ' (स्क्रीन पर कोड उदाहरण देखें।) '
    : targetLanguage === 'hinglish'
      ? ' (Screen par code example dekhein.) '
      : ' (See the code example on screen.) ';
  text = text.replace(/```[\w-]*\n[\s\S]*?```/g, codeBlockNote);

  // Convert Markdown links [label](url) -> label
  text = text.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/gi, '$1');

  // Remove bare http(s) URLs so voice does not spell out long query strings
  text = text.replace(/https?:\/\/[^\s)]+/gi, '');

  // Remove numeric citation markers like [1] or [1, 2]
  text = text.replace(/\[\d+(?:\s*,\s*\d+)*\]/g, '');

  // Unwrap inline code ticks and Markdown emphasis markers
  text = text.replace(/`([^`]+)`/g, '$1');
  text = text.replace(/\*\*([^*]+)\*\*/g, '$1');
  text = text.replace(/__([^_]+)__/g, '$1');
  text = text.replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s.,!?;:)]|$)/g, '$1$2');
  text = text.replace(/(^|[\s(])_([^_\n]+)_(?=[\s.,!?;:)]|$)/g, '$1$2');
  text = text.replace(/~~([^~]+)~~/g, '$1');

  // Clean Markdown table separator rows and pipe delimiters
  text = text.replace(/^\s*\|?(?:\s*:?-{2,}:?\s*\|)+\s*$/gm, '');
  text = text.replace(/\|/g, ', ');

  // Clean headings and blockquotes
  text = text.replace(/^\s{0,3}#{1,6}\s+/gm, '');
  text = text.replace(/^\s*>\s?/gm, '');

  // Turn list markers into natural sentence rhythm
  text = text.replace(/^\s*[-*•]\s+/gm, '');
  text = text.replace(/^\s*(\d+)[.)]\s+/gm, '$1. ');

  // Naturalize common academic/science symbols and abbreviations in the active language
  if (isHindi) {
    text = text
      .replace(/\be\.g\.,?\s*/gi, 'उदाहरण के लिए, ')
      .replace(/\bi\.e\.,?\s*/gi, 'अर्थात् ')
      .replace(/\betc\.(?=\s|$|[),])/gi, 'इत्यादि')
      .replace(/\bvs\.?(?=\s)/gi, 'बनाम')
      .replace(/°C\b/g, ' डिग्री सेल्सियस')
      .replace(/°F\b/g, ' डिग्री फारेनहाइट')
      .replace(/\bkm\/h\b/gi, 'किलोमीटर प्रति घंटा')
      .replace(/\bm\/s\b/gi, 'मीटर प्रति सेकंड')
      .replace(/\s*->\s*|\s*→\s*/g, ' से बनता है ')
      .replace(/\s*=>\s*/g, ' का अर्थ है ')
      .replace(/\s*>=\s*|\s*≥\s*/g, ' से बड़ा या बराबर ')
      .replace(/\s*<=\s*|\s*≤\s*/g, ' से छोटा या बराबर ')
      .replace(/\s*!=\s*|\s*≠\s*/g, ' के बराबर नहीं ');
  } else {
    text = text
      .replace(/\be\.g\.,?\s*/gi, 'for example, ')
      .replace(/\bi\.e\.,?\s*/gi, 'that is, ')
      .replace(/\betc\.(?=\s|$|[),])/gi, 'and so on')
      .replace(/\bvs\.?(?=\s)/gi, 'versus')
      .replace(/°C\b/g, ' degrees Celsius')
      .replace(/°F\b/g, ' degrees Fahrenheit')
      .replace(/\bkm\/h\b/gi, 'kilometres per hour')
      .replace(/\bm\/s\b/gi, 'metres per second')
      .replace(/\s*->\s*|\s*→\s*/g, ' leads to ')
      .replace(/\s*=>\s*/g, ' implies ')
      .replace(/\s*>=\s*|\s*≥\s*/g, ' greater than or equal to ')
      .replace(/\s*<=\s*|\s*≤\s*/g, ' less than or equal to ')
      .replace(/\s*!=\s*|\s*≠\s*/g, ' not equal to ');
  }

  // Strip stray markdown formatting artifacts
  text = text.replace(/[*_~#^]/g, '');

  // Ensure line breaks without terminal punctuation sound like natural pauses
  const lines = text
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .map((line) => (/([.!?।॥,:;])$/.test(line) ? line : `${line}${isHindi ? '।' : '.'}`));

  text = lines.join(' ');
  text = text.replace(/\s+([.,!?;:])/g, '$1').replace(/\s{2,}/g, ' ').trim();

  return text;
}

export function buildSpeechStyleHint(
  locale: DetectedSpeechLocale,
  voiceId: VoiceId
): string {
  const voiceTone =
    voiceId === 'Fenrir'
      ? 'grounded, steady, and articulate'
      : voiceId === 'Puck'
        ? 'friendly, upbeat, and engaging'
        : voiceId === 'Kore' || voiceId === 'Zephyr'
          ? 'clear, warm, and encouraging'
          : 'warm, calm, reassuring, and natural male';

  if (locale.detectedLanguage === 'hi') {
    return `Speak in a ${voiceTone} conversational voice using natural Indian Hindi pronunciation, smooth pauses at punctuation, and accurate pronunciation of English scientific or technical terms.`;
  }

  if (locale.detectedLanguage === 'hinglish') {
    return `Speak in a ${voiceTone} conversational Hinglish and Indian English voice, blending Hindi words and English academic terms seamlessly with natural rhythm and zero robotic stiffness.`;
  }

  return `Speak in a ${voiceTone} conversational voice with human-like rhythm, clear articulation of academic terms, and natural pauses at punctuation.`;
}
