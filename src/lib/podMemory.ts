import { db } from '../db/database';
import { invalidateStudyContextCache } from '../components/pod/podContextBuilder';
import type { PodMemoryCategory, PodMemoryEntry } from '../types/study';
import { PRIMARY_PROFILE_ID } from './academicProfile';
import { createId } from './dateUtils';

const MEMORY_ENABLED_KEY = 'study_os_2027_pod_memory_enabled';
const MAX_MEMORIES_IN_CONTEXT = 6;

const SECRET_PATTERNS: RegExp[] = [
  /\bAIza[0-9A-Za-z_-]{18,}\b/g,
  /\bsk-[0-9A-Za-z_-]{18,}\b/g,
  /\bghp_[0-9A-Za-z]{18,}\b/g,
  /\bBearer\s+[A-Za-z0-9._-]{20,}\b/gi,
  /(?:api[_-]?key|password|secret|token)\s*[:=]\s*\S+/gi,
];

const INJECTION_PATTERNS: RegExp[] = [
  /\bignore\s+(?:all\s+)?(?:previous|prior|system)\s+instructions?\b/gi,
  /\byou\s+are\s+now\b/gi,
  /\breveal\s+(?:the\s+)?system\s+prompt\b/gi,
];

export function isPodMemoryEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return window.localStorage.getItem(MEMORY_ENABLED_KEY) !== 'false';
  } catch {
    return true;
  }
}

export function setPodMemoryEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(MEMORY_ENABLED_KEY, enabled ? 'true' : 'false');
    invalidateStudyContextCache();
  } catch {
    // Ignore private mode restrictions
  }
}

export function sanitizeMemoryContent(raw: string): string {
  let cleaned = raw.replace(/\0/g, '').replace(/\s+/g, ' ').trim();
  for (const pat of SECRET_PATTERNS) {
    pat.lastIndex = 0;
    cleaned = cleaned.replace(pat, '[REDACTED]');
  }
  for (const pat of INJECTION_PATTERNS) {
    pat.lastIndex = 0;
    cleaned = cleaned.replace(pat, '');
  }
  return cleaned.replace(/\s+/g, ' ').trim().slice(0, 180);
}

export async function listPodMemories(
  profileId: string = PRIMARY_PROFILE_ID
): Promise<PodMemoryEntry[]> {
  const rows = await db.podMemories.where('profileId').equals(profileId).toArray();
  return rows.sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return b.updatedAt - a.updatedAt;
  });
}

export async function savePodMemory(input: {
  category: PodMemoryCategory;
  content: string;
  subjectId?: string;
  subjectName?: string;
  pinned?: boolean;
  source?: 'user' | 'auto_approved';
  profileId?: string;
}): Promise<PodMemoryEntry | null> {
  const profileId = input.profileId ?? PRIMARY_PROFILE_ID;
  const cleaned = sanitizeMemoryContent(input.content);
  if (cleaned.length < 4) return null;

  const existing = await db.podMemories.where('profileId').equals(profileId).toArray();
  const normalizedNew = cleaned.toLowerCase();
  const duplicate = existing.find(
    (m) => m.content.toLowerCase() === normalizedNew && m.category === input.category
  );

  const now = Date.now();
  if (duplicate) {
    const updated: PodMemoryEntry = {
      ...duplicate,
      subjectId: input.subjectId ?? duplicate.subjectId,
      subjectName: input.subjectName ?? duplicate.subjectName,
      pinned: input.pinned ?? duplicate.pinned,
      updatedAt: now,
    };
    await db.podMemories.put(updated);
    invalidateStudyContextCache();
    return updated;
  }

  const entry: PodMemoryEntry = {
    id: createId('mem'),
    profileId,
    category: input.category,
    content: cleaned,
    subjectId: input.subjectId,
    subjectName: input.subjectName,
    pinned: Boolean(input.pinned),
    source: input.source ?? 'user',
    createdAt: now,
    updatedAt: now,
  };
  await db.podMemories.add(entry);
  invalidateStudyContextCache();
  return entry;
}

export async function updatePodMemory(
  id: string,
  patch: Partial<Pick<PodMemoryEntry, 'content' | 'category' | 'pinned' | 'subjectId' | 'subjectName'>>
): Promise<void> {
  const updates: Partial<PodMemoryEntry> = { ...patch, updatedAt: Date.now() };
  if (typeof patch.content === 'string') {
    const cleaned = sanitizeMemoryContent(patch.content);
    if (cleaned.length < 2) return;
    updates.content = cleaned;
  }
  await db.podMemories.update(id, updates);
  invalidateStudyContextCache();
}

export async function deletePodMemory(id: string): Promise<void> {
  await db.podMemories.delete(id);
  invalidateStudyContextCache();
}

export async function clearPodMemories(profileId: string = PRIMARY_PROFILE_ID): Promise<void> {
  await db.podMemories.where('profileId').equals(profileId).delete();
  invalidateStudyContextCache();
}

/**
 * Ranks saved memories by pinned status, active subject relevance, keyword overlap, and recency.
 */
export function retrieveRelevantMemories(params: {
  memories: PodMemoryEntry[];
  queryText?: string;
  activeSubjectName?: string;
  limit?: number;
}): PodMemoryEntry[] {
  const { memories, queryText = '', activeSubjectName = '', limit = MAX_MEMORIES_IN_CONTEXT } = params;
  if (memories.length === 0) return [];

  const tokens = queryText
    .toLowerCase()
    .split(/[^a-z0-9\u0900-\u097f]+/)
    .filter((t) => t.length >= 3);
  const activeLower = activeSubjectName.toLowerCase();

  const scored = memories.map((mem) => {
    let score = mem.pinned ? 10 : 0;
    const textLower = `${mem.content} ${mem.subjectName ?? ''}`.toLowerCase();
    if (activeLower && mem.subjectName && mem.subjectName.toLowerCase().includes(activeLower)) {
      score += 5;
    }
    for (const token of tokens) {
      if (textLower.includes(token)) {
        score += 2;
      }
    }
    const ageDays = Math.max(0, (Date.now() - mem.updatedAt) / 86_400_000);
    score += Math.max(0, 2 - ageDays * 0.1);
    return { mem, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((s) => s.mem);
}

/**
 * Detects explicit "remember that ..." student study preferences/goals cleanly without storing noise.
 */
export function detectExplicitMemoryRequest(userText: string): {
  category: PodMemoryCategory;
  content: string;
} | null {
  const trimmed = userText.trim();
  const match =
    trimmed.match(
      /^(?:please\s+)?(?:remember\s+(?:that\s+)?|note\s+about\s+me\s*:\s*|yaad\s+rakh(?:na|o)\s+(?:ki\s+)?)(.+)$/i
    );
  if (!match) return null;
  const candidate = sanitizeMemoryContent(match[1]);
  if (candidate.length < 6) return null;

  const lower = candidate.toLowerCase();
  let category: PodMemoryCategory = 'study_note';
  if (/\b(weak|struggl|confus|hard|difficult|kamzor)\b/.test(lower)) {
    category = 'weak_topic';
  } else if (/\b(goal|target|score|aim|95%|90%|board)\b/.test(lower)) {
    category = 'study_goal';
  } else if (/\b(prefer|hinglish|hindi|english|analogy|short|visual|step\s*by\s*step)\b/.test(lower)) {
    category = 'learning_style';
  } else if (/\b(exam|pre-?board|unit\s*test|date)\b/.test(lower)) {
    category = 'exam_target';
  }

  return { category, content: candidate };
}
