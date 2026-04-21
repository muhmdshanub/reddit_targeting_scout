// ─── Filter & Config ────────────────────────────────────────────────────────

export interface FilterOptions {
  minScore?: number;
  minComments?: number;
  minEngagement?: number;
  timeframe?: 'hour' | 'day' | 'week' | 'month' | 'year' | 'all';
  postType?: 'text' | 'link' | 'all';
  excludeNSFW?: boolean;
  maxAgeDays?: number;
}

export interface TargetingConfig {
  subreddits: string[];
  keywords: string[];
  filters: FilterOptions;
}

export interface SearchOptions extends Partial<FilterOptions> {
  sort?: 'relevance' | 'hot' | 'new' | 'top' | 'comments';
  subreddit?: string;
  includeKeywords?: string[];
  excludeKeywords?: string[];
}

// ─── Reddit Post (normalized from raw API) ──────────────────────────────────

export interface RedditPost {
  id: string;
  title: string;
  author: string;
  subreddit: string;
  selftext: string;
  score: number;
  numComments: number;
  createdUtc: number;      // unix timestamp
  permalink: string;
  url: string;
  isSelf: boolean;
  isNSFW: boolean;
  flair?: string;
}

// ─── Raw Reddit API shapes ───────────────────────────────────────────────────

export interface RawRedditPost {
  id: string;
  title: string;
  author: string;
  subreddit: string;
  selftext: string;
  score: number;
  num_comments: number;
  created_utc: number;
  permalink: string;
  url: string;
  is_self: boolean;
  over_18: boolean;
  link_flair_text?: string;
}

export interface RawRedditListing {
  kind: string;
  data: {
    children: Array<{ kind: string; data: RawRedditPost }>;
    after: string | null;
  };
}

// ─── Scoring ─────────────────────────────────────────────────────────────────

export type PostIntent = 'question' | 'problem' | 'comparison' | 'showcase' | 'general';
export type EngagementTier = 'high' | 'medium' | 'low';

export interface ScoreBreakdown {
  keywordScore: number;      // 0, 20, or 40
  engagementScore: number;   // 0–35
  recencyScore: number;      // 5, 10, or 15
  subredditScore: number;    // 0, 5, or 10
}

export interface ScoredPost extends RedditPost {
  relevanceScore: number;
  matchedKeywords: string[];
  intent: PostIntent;
  engagementOpportunity: EngagementTier;
  scoring: ScoreBreakdown;
}

// ─── Report ──────────────────────────────────────────────────────────────────

export interface ReportSummary {
  avgScore: number;
  topScore: number;
  topSubreddit: string;
}

export interface TargetingReport {
  timestamp: string;
  config: TargetingConfig;
  totalPostsAnalyzed: number;
  topOpportunities: ScoredPost[];
  posts: ScoredPost[];
  summary: ReportSummary;
  errors: string[];
}
