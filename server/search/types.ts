export type ResearchMode = 'auto' | 'quick' | 'deep' | 'official' | 'compare' | 'learn';

export type SearchDecisionAction =
  | 'direct'
  | 'live_search'
  | 'multi_source'
  | 'official_docs'
  | 'unverifiable';

export type SearchIntentCategory =
  | 'general_knowledge'
  | 'cbse_official'
  | 'software_version'
  | 'programming_docs'
  | 'science_research'
  | 'news_events'
  | 'comparison'
  | 'learning_resource'
  | 'private_or_realtime_unverifiable';

export type FreshnessBadge =
  | 'updated_today'
  | 'published_recently'
  | 'retrieved_just_now'
  | 'historical'
  | 'date_unavailable';

export interface SearchResultItem {
  id: string;
  index: number;
  title: string;
  url: string;
  domain: string;
  snippet: string;
  publishedAt?: string;
  publishedLabel?: string;
  retrievedAt: string;
  freshness: FreshnessBadge;
  providerId: string;
  providerLabel: string;
  isOfficial: boolean;
  authorityScore: number;
  relevanceScore: number;
  extractedExcerpt?: string;
  pageFetched?: boolean;
}

export interface SearchConnectorQuery {
  query: string;
  mode: ResearchMode;
  intent: SearchIntentCategory;
  maxResults: number;
  signal: AbortSignal;
}

export interface RawSearchHit {
  title: string;
  url: string;
  snippet: string;
  publishedAt?: string;
  providerId: string;
  providerLabel: string;
  isOfficialHint?: boolean;
  authorityBoost?: number;
  extractedExcerpt?: string;
}

export interface SearchConnector {
  readonly id: string;
  readonly label: string;
  readonly requiresApiKey: boolean;
  isAvailable(): boolean;
  supports(intent: SearchIntentCategory, mode: ResearchMode): boolean;
  search(params: SearchConnectorQuery): Promise<RawSearchHit[]>;
}

export interface SearchDecision {
  action: SearchDecisionAction;
  effectiveMode: ResearchMode;
  intent: SearchIntentCategory;
  queries: string[];
  timeSensitive: boolean;
  reason: string;
}

export interface ResearchBundle {
  performed: boolean;
  status: 'ok' | 'skipped' | 'no_results' | 'unavailable' | 'unverifiable';
  action: SearchDecisionAction;
  mode: ResearchMode;
  intent: SearchIntentCategory;
  queries: string[];
  sources: SearchResultItem[];
  conflictDetected: boolean;
  conflictNote: string | null;
  cached: boolean;
  retrievedAt: string;
  connectorIdsUsed: string[];
  unavailableReason?: string;
}
