import type { PodMessageInput } from '../ai/types.ts';

export type QueryIntent =
  | 'greeting'
  | 'simple_qa'
  | 'followup'
  | 'explanation'
  | 'math_stem'
  | 'coding'
  | 'study_workspace'
  | 'multi_request'
  | 'research';

export type QueryComplexity = 'simple' | 'standard' | 'complex';

export type StudyCommandKind =
  | 'none'
  | 'plan_day'
  | 'revise_today'
  | 'weakest_topics'
  | 'weekly_summary'
  | 'explain_mistake'
  | 'teacher_explain';

export interface QueryUnderstanding {
  intent: QueryIntent;
  complexity: QueryComplexity;
  thinkingLevel: 'minimal' | 'low';
  needsStudySnapshot: boolean;
  isFollowUp: boolean;
  hasMultipleRequests: boolean;
  isVoiceFriendly: boolean;
  likelyHasTyposOrFragments: boolean;
  teacherMode: boolean;
  studyCommand: StudyCommandKind;
  lengthDirective: string;
}

const GREETING_RE =
  /^(?:hi+|hello+|hey+|hii+|namaste|namaskar|good\s+(?:morning|afternoon|evening|night)|how\s+are\s+you|who\s+are\s+you|what(?:'s| is)\s+your\s+name|kaise\s+ho|kya\s+haal|haan\s*ji|sup)[?!.\s]*$/i;

const FOLLOWUP_RE =
  /^(?:why|how|example|another\s+example|more\s+examples?|tell\s+me\s+more|go\s+on|continue|next|summarize|in\s+short|short\s+me|aur\s+batao|ek\s+example|iska\s+matlab|samjha\s+do|phir|fir|detail\s+mein|explain\s+(?:more|again|this|that|it|step\s*\d+)|what\s+about\s+.{1,36}|and\s+.{1,36}|uska\s+.{1,36}|ye\s+kaise)[?!.\s]*$/i;

const SIMPLE_QA_RE =
  /^(?:what\s+is\s+(?:the\s+)?(?:capital|symbol|unit|formula|si\s+unit|value|definition|meaning)\b|define\s+|who\s+(?:discovered|invented|wrote)\b|when\s+did\b|state\s+(?:ohm|newton|lenz|fleming|snell|mendel))/i;

const MATH_STEM_RE =
  /(?:\b(?:solve|derive|derivation|prove|proof|equation|quadratic|trigonometr|integral|differentiate|calculate|numerical|resistance|ohm|lens|mirror|refraction|molality|molarity|stoichiometry|balance\s+the\s+equation|ph\s+of|circuit|area\s+of|volume\s+of|probability|ap\b|arithmetic\s+progression|triangle|theorem)\b|[=+\-*/^√∑∫])/i;

const CODING_RE =
  /(?:\b(?:code|python|javascript|typescript|react|html|css|sql|algorithm|function|loop|recursion|bug|error|debug|program|array|api|json|regex|git|compile|syntax)\b|```)/i;

const STUDY_WORKSPACE_RE =
  /(?:\b(?:my\s+(?:progress|study|plan|schedule|tasks?|revisions?|exams?|marks?|scores?|tests?|target|goal|subjects?|chapters?|weak|focus|timer|today|weekly|mistakes?)|meri\s+(?:padhai|study|taiyari|galti)|mera\s+(?:progress|target|test|exam|schedule)|aaj\s+(?:kya\s+padhu|kitna\s+padha|kya\s+revise)|revision\s+plan|study\s+plan|weak(?:est)?\s+topics?|test\s+analysis|weekly\s+(?:progress|summary|report))\b)/i;

const PLAN_COMMAND_RE =
  /(?:\b(?:plan\s+my\s+(?:study\s+)?day|schedule\s+my\s+(?:day|study)|make\s+(?:a\s+)?(?:daily\s+)?study\s+plan|aaj\s+ka\s+(?:study\s+)?plan|meri\s+padhai\s+plan)\b|आज\s+का\s+स्टडी\s+प्लान)/i;

const REVISE_COMMAND_RE =
  /(?:\b(?:what\s+should\s+i\s+revise|revise\s+today|due\s+revisions?|aaj\s+kya\s+revise\s+karu|revision\s+queue)\b|आज\s+क्या\s+रिवाइज)/i;

const WEAKNESS_COMMAND_RE =
  /(?:\b(?:find\s+my\s+weak(?:est)?\s+topics?|weak(?:est)?\s+(?:subjects?|chapters?|topics?)|where\s+am\s+i\s+weak|kahan\s+weak\s+hoon|kamzor\s+topics?)\b|कमजोर\s+टॉपिक)/i;

const WEEKLY_COMMAND_RE =
  /(?:\b(?:summari[sz]e\s+my\s+weekly\s+progress|weekly\s+(?:progress|summary|report)|is\s+hafte\s+ki\s+padhai|weekly\s+intelligence)\b|साप्ताहिक\s+रिपोर्ट)/i;

const MISTAKE_COMMAND_RE =
  /(?:\b(?:explain\s+(?:this|my)\s+mistake|why\s+did\s+i\s+get\s+this\s+wrong|repeated\s+mistakes?|galti\s+samjhao)\b)/i;

const TEACHER_EXPLAIN_RE =
  /(?:\b(?:teach\s+me|like\s+(?:a|an)\s+teacher|step\s*by\s*step|beginner\s+friendly|simple\s+words|with\s+analogy|quiz\s+me\s+after)\b|सरल\s+भाषा|टीचर\s+की\s+तरह)/i;

const MULTI_REQUEST_RE =
  /(?:\band\s+also\b|\bplus\b|\balso\s+(?:explain|tell|give|compare|write|list)\b|\baur\s+(?:ye\s+bhi|iske\s+sath|batao|samjhao)\b|\b[12]\)\s+|\bfirstly\b.*\bsecondly\b|\bdifference\s+between\b)/i;

const BRIEF_HINT_RE =
  /\b(?:brief|briefly|short|in\s+short|one\s+line|quick|quickly|crisp|tldr|short\s+mein|chota|sanxipt|संक्षेप|छोटे\s+में)\b/i;

const DEEP_EXPLAIN_RE =
  /\b(?:in\s+detail|step\s*by\s*step|comprehensive|deep|elaborate|full\s+explanation|all\s+types|complete\s+chapter|board\s+exam\s+notes|vistar|विस्तार|पूरा\s+समझाओ)\b/i;

function detectStudyCommand(latest: string): StudyCommandKind {
  if (PLAN_COMMAND_RE.test(latest)) return 'plan_day';
  if (REVISE_COMMAND_RE.test(latest)) return 'revise_today';
  if (WEAKNESS_COMMAND_RE.test(latest)) return 'weakest_topics';
  if (WEEKLY_COMMAND_RE.test(latest)) return 'weekly_summary';
  if (MISTAKE_COMMAND_RE.test(latest)) return 'explain_mistake';
  if (TEACHER_EXPLAIN_RE.test(latest)) return 'teacher_explain';
  return 'none';
}

/**
 * Fast (<1ms) deterministic query understanding analyzer.
 * Detects user intent, complexity, follow-ups, multi-requests, voice/informal style,
 * Teacher Mode, Phase 8 commands, and whether personal Study OS context is relevant.
 */
export function analyzeQueryUnderstanding(params: {
  messages: PodMessageInput[];
  voiceOrigin?: boolean;
  teacherMode?: boolean;
  researchPerformed?: boolean;
}): QueryUnderstanding {
  const latest = params.messages[params.messages.length - 1]?.text.trim() ?? '';
  const lower = latest.toLowerCase();
  const wordCount = latest.split(/\s+/).filter(Boolean).length;
  const questionMarks = (latest.match(/\?/g) ?? []).length;

  const studyCommand = detectStudyCommand(latest);
  const teacherMode = Boolean(params.teacherMode) || studyCommand === 'teacher_explain';

  const isGreeting = GREETING_RE.test(latest) && wordCount <= 10;
  const isFollowUp =
    params.messages.length >= 2 &&
    (FOLLOWUP_RE.test(latest) ||
      (wordCount <= 7 && /\b(this|that|it|above|previous|iska|uska|ye|wo|same|next)\b/i.test(latest)));

  const hasMultipleRequests =
    questionMarks >= 2 || MULTI_REQUEST_RE.test(latest) || (latest.includes('\n') && wordCount > 12);

  const isCoding = CODING_RE.test(latest);
  const isMathStem = MATH_STEM_RE.test(latest);
  const needsStudySnapshot =
    STUDY_WORKSPACE_RE.test(latest) ||
    (studyCommand !== 'none' && studyCommand !== 'teacher_explain');
  const wantsBrief = BRIEF_HINT_RE.test(latest) || (Boolean(params.voiceOrigin) && !teacherMode);
  const wantsDeep = DEEP_EXPLAIN_RE.test(latest) || teacherMode;

  // Detect common informal fragments or likely STT homophone / clipped phrases
  const likelyHasTyposOrFragments =
    wordCount <= 5 ||
    /[?]{2,}/.test(latest) ||
    /\b(?:smjhao|btao|bta|krdo|kardo|kya\s*h|pls|plz|ques|ans|chp|ch\b)\b/i.test(lower);

  let intent: QueryIntent = 'explanation';
  const isSimpleDefinition =
    !wantsDeep &&
    !hasMultipleRequests &&
    !/[=+*/^√∑∫]|\b(?:solve|derive|derivation|prove|proof|calculate|numerical)\b/i.test(latest) &&
    (SIMPLE_QA_RE.test(latest) || (wordCount <= 8 && /^(?:what\s+is|define|kya\s+hai)\b/i.test(latest)));

  if (isGreeting) {
    intent = 'greeting';
  } else if (params.researchPerformed) {
    intent = 'research';
  } else if (needsStudySnapshot) {
    intent = 'study_workspace';
  } else if (isCoding) {
    intent = 'coding';
  } else if (teacherMode) {
    intent = isMathStem ? 'math_stem' : 'explanation';
  } else if (isSimpleDefinition) {
    intent = 'simple_qa';
  } else if (isMathStem) {
    intent = 'math_stem';
  } else if (hasMultipleRequests) {
    intent = 'multi_request';
  } else if (isFollowUp) {
    intent = 'followup';
  } else if (wordCount <= 9 && !wantsDeep) {
    intent = 'simple_qa';
  }

  let complexity: QueryComplexity = 'standard';
  if (
    intent === 'greeting' ||
    intent === 'simple_qa' ||
    (intent === 'followup' && !wantsDeep && !hasMultipleRequests && !isMathStem && !isCoding)
  ) {
    complexity = 'simple';
  } else if (
    wantsDeep ||
    hasMultipleRequests ||
    isCoding ||
    (isMathStem && wordCount >= 10) ||
    intent === 'study_workspace' ||
    params.researchPerformed
  ) {
    complexity = 'complex';
  }

  // Minimal thinking avoids pre-output latency on greetings, simple Q&A, and crisp follow-ups
  const thinkingLevel: 'minimal' | 'low' =
    complexity === 'simple' || (wantsBrief && !isMathStem && !isCoding) ? 'minimal' : 'low';

  let lengthDirective =
    'Give a clear, well-structured, concise explanation calibrated to the question.';
  if (intent === 'greeting') {
    lengthDirective = 'Reply naturally in 1–2 warm, concise sentences.';
  } else if (teacherMode) {
    lengthDirective =
      'AI TEACHER MODE: Teach step-by-step in clear, patient language: (1) Big-picture idea & everyday analogy, (2) Core rule/formula or key steps, (3) 1 short worked example or board-exam tip, (4) 1 quick check-for-understanding question for the student.';
  } else if (studyCommand === 'plan_day' || studyCommand === 'revise_today' || studyCommand === 'weakest_topics' || studyCommand === 'weekly_summary') {
    lengthDirective =
      'STUDY INTELLIGENCE RESPONSE: Ground every subject, chapter, mark, and minute strictly in the provided STUDY OS snapshot. Use clean scannable sections and clearly note that the student can review/approve any proposed plan action in their workspace.';
  } else if (params.voiceOrigin && complexity !== 'complex') {
    lengthDirective =
      'VOICE CONVERSATION: Respond in clean, natural spoken prose (2–4 crisp sentences) without heavy formatting so it reads aloud smoothly.';
  } else if (wantsBrief || intent === 'simple_qa') {
    lengthDirective =
      'Give a direct, crisp answer (2–4 sentences or tight key points) without unnecessary preamble.';
  } else if (intent === 'followup') {
    lengthDirective =
      'FOLLOW-UP TURN: Answer directly building on prior turns — do NOT repeat definitions or steps already explained earlier.';
  } else if (hasMultipleRequests) {
    lengthDirective =
      'MULTI-PART REQUEST: Address every part clearly using short labeled sub-sections or numbered points so nothing is missed.';
  } else if (intent === 'math_stem' || intent === 'coding') {
    lengthDirective =
      'Teach step-by-step with exact formulas/code and highlight any common exam/runtime pitfall concisely.';
  }

  return {
    intent,
    complexity,
    thinkingLevel,
    needsStudySnapshot,
    isFollowUp,
    hasMultipleRequests,
    isVoiceFriendly: Boolean(params.voiceOrigin),
    likelyHasTyposOrFragments,
    teacherMode,
    studyCommand,
    lengthDirective,
  };
}
