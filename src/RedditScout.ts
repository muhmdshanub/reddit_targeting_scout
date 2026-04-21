import {
  TargetingConfig,
  FilterOptions,
  RedditPost,
  ScoredPost,
  TargetingReport,
  ReportSummary,
  RawRedditListing,
  RawRedditPost,
  PostIntent,
  EngagementTier,
  ScoreBreakdown,
  SearchOptions,
} from './types';

const DEFAULT_CONFIG: TargetingConfig = {
  subreddits: [],  // Automatically populated via autoConfigure()
  keywords: [],    // Automatically populated via autoConfigure()
  filters: {
    minEngagement: 10,
    timeframe: 'week',
    maxAgeDays: 30,
    excludeNSFW: true,
  },
};

// ─── Intent detection regex patterns ─────────────────────────────────────────

const INTENT_PATTERNS: Record<Exclude<PostIntent, 'general'>, RegExp> = {
  question: /\b(how|what|where|which|why|is there|does|can i|should i)\b.*\?/i,
  problem: /\b(struggling|failing|broken|not working|issue|help|problem|stuck|can't|cannot)\b/i,
  comparison: /\b(vs\.?|versus|compared to|better than|alternative|review|difference between)\b/i,
  showcase: /\b(built|launched|created|sharing|show hn|just released|i made|we built)\b/i,
};

// ─── RedditTargetingScout ─────────────────────────────────────────────────────

export class RedditTargetingScout {
  private config: TargetingConfig;
  private readonly USER_AGENT = 'RedditTargetingScout/1.0 (GTM tool)';
  private readonly BASE_URL = 'https://www.reddit.com';
  private readonly FETCH_LIMIT = 100;
  private readonly TIMEOUT_MS = 10_000;

  constructor(defaultConfig?: Partial<TargetingConfig>) {
    this.config = {
      ...DEFAULT_CONFIG,
      ...defaultConfig,
      filters: { ...DEFAULT_CONFIG.filters, ...defaultConfig?.filters },
    };
  }

  /**
   * Automatically configures targeting parameters by dynamically querying Reddit's subreddits native search.
   * Path 1: Eliminates the need for hardcoded strings or expensive AI integrations.
   */
  async autoConfigure(topic: string, limit: number = 5): Promise<void> {
    try {
      const url = `https://www.reddit.com/subreddits/search.json?q=${encodeURIComponent(topic)}&limit=${limit}`;
      const response = await fetch(url, {
        headers: { 'User-Agent': 'Node/RedditTargetingScout 1.0 (Testing)' }
      });
      
      if (!response.ok) {
        throw new Error(`Auto-configure API failed: ${response.statusText} (${response.status})`);
      }
      
      const json: any = await response.json();
      const subreddits: string[] = [];
      
      if (json.data && json.data.children) {
         json.data.children.forEach((child: any) => {
             if (child.data && child.data.display_name) {
                 subreddits.push(child.data.display_name);
             }
         });
      }

      if (subreddits.length === 0) {
         throw new Error(`No communities found indexing topic: ${topic}`);
      }

      // Automatically construct keyword trees using latent topical strings natively
      const keywords = [...new Set([
        topic,
        ...topic.split(' ').filter(word => word.length > 3)
      ])];

      // Override current targeting matrices dynamically!
      this.setTargeting({ subreddits, keywords });
      
    } catch (err) {
       console.error(`\n⚠️ [RedditScout] Auto-configure dynamic path failed for "${topic}": ${err instanceof Error ? err.message : String(err)}\nFalling back to configured defaults.`);
    }
  }

  // ─── 1. setTargeting ───────────────────────────────────────────────────────

  /**
   * Configure subreddits, keywords, and filters.
   * Merges with current config so callers can update a subset.
   */
  setTargeting(config: Partial<TargetingConfig>): void {
    if (config.subreddits !== undefined && config.subreddits.length === 0) {
      throw new Error('subreddits array must not be empty');
    }
    if (config.keywords !== undefined && config.keywords.length === 0) {
      throw new Error('keywords array must not be empty');
    }

    this.config = {
      ...this.config,
      ...config,
      filters: { ...this.config.filters, ...config.filters },
    };
  }

  // ─── 2. fetchSubredditPosts ────────────────────────────────────────────────

  /**
   * Fetches up to FETCH_LIMIT posts from a single subreddit.
   * Handles errors seamlessly and respects rate limits.
   */
  async fetchSubredditPosts(subreddit: string): Promise<RedditPost[]> {
    try {
      await new Promise(resolve => setTimeout(resolve, 300));
      const url = `${this.BASE_URL}/r/${encodeURIComponent(subreddit)}.json?limit=${this.FETCH_LIMIT}`;
      const listing = await this.fetchListing(url);
      
      const posts = this.parseRedditListing(listing);
      if (posts.length === 0) {
        console.warn(`[RedditScout] Warning: No posts found in r/${subreddit}.`);
      }
      return posts;
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      const contextualError = new Error(`Error fetching r/${subreddit}: ${msg}`);
      throw contextualError; // Let generateReport catch and log it in the report errors array
    }
  }

  // ─── 3. searchPosts ────────────────────────────────────────────────────────

  /**
   * Complex Reddit search supporting timeframes, subreddits and Keyword exclusions.
   * Handles delays naturally and bounds rate limits safely.
   */
  async searchPosts(
    query: string,
    options?: SearchOptions,
  ): Promise<RedditPost[]> {
    try {
      // Small delay respects rate limits per instructions
      await new Promise(resolve => setTimeout(resolve, 300));

      const timeframe = options?.timeframe ?? this.config.filters.timeframe ?? 'week';
      const sort = options?.sort ?? 'relevance';
      
      const params = new URLSearchParams({
        q: query,
        sort: sort,
        t: timeframe,
        limit: String(this.FETCH_LIMIT),
        type: 'link',     // returns posts, not comments
      });

      if (options?.subreddit) {
        params.append('restrict_sr', '1');
      }

      // Base URL path handling for specific subreddits vs global
      const baseUrlParam = options?.subreddit 
        ? `${this.BASE_URL}/r/${encodeURIComponent(options.subreddit)}/search.json`
        : `${this.BASE_URL}/search.json`;
      
      const url = `${baseUrlParam}?${params.toString()}`;
      const listing = await this.fetchListing(url);
      
      let posts = this.parseRedditListing(listing);
      
      // Keyword inclusion/exclusion filter
      if (options?.includeKeywords && options.includeKeywords.length > 0) {
        posts = posts.filter(post => 
          options.includeKeywords!.some(kw => 
            post.title.toLowerCase().includes(kw.toLowerCase()) || 
            post.selftext.toLowerCase().includes(kw.toLowerCase())
          )
        );
      }
      
      if (options?.excludeKeywords && options.excludeKeywords.length > 0) {
        posts = posts.filter(post => 
          !options.excludeKeywords!.some(kw => 
            post.title.toLowerCase().includes(kw.toLowerCase()) || 
            post.selftext.toLowerCase().includes(kw.toLowerCase())
          )
        );
      }

      if (posts.length === 0) {
        console.warn(`[RedditScout] Warning: No posts found for query "${query}".`);
      }

      return posts;
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      const targetUrlSegment = options?.subreddit ? `/r/${options.subreddit}/search` : `/search`;
      const contextualError = new Error(`Error strictly querying ${targetUrlSegment} for "${query}": ${msg}`);
      throw contextualError;
    }
  }

  // ─── 4. scorePost ─────────────────────────────────────────────────────────

  /**
   * Scores a post 0-100 to evaluate GTM engagement value:
   *   1. Keyword relevance (40 pts)
   *   2. Audience engagement (35 pts)
   *   3. Recency (15 pts)
   *   4. Subreddit fit (10 pts)
   */
  scorePost(post: RedditPost): ScoredPost {
    const keywords = this.config.keywords;
    
    const matchedKeywords = keywords.filter(kw =>
      post.title.toLowerCase().includes(kw.toLowerCase()) || 
      post.selftext.toLowerCase().includes(kw.toLowerCase()),
    );
    
    const intent = this.detectIntent(post.title, post.selftext);

    const scoring: ScoreBreakdown = {
      keywordScore: this.keywordMatchScore(post.title, post.selftext, keywords),
      engagementScore: this.engagementScore(post.score, post.numComments),
      recencyScore: this.recencyScore(post.createdUtc),
      subredditScore: this.subredditScore(post.subreddit),
    };

    const relevanceScore = Math.min(
      100,
      scoring.keywordScore +
        scoring.engagementScore +
        scoring.recencyScore +
        scoring.subredditScore
    );

    const engagementOpportunity: EngagementTier =
      relevanceScore >= 70 ? 'high'
      : relevanceScore >= 40 ? 'medium'
      : 'low';

    return {
      ...post,
      relevanceScore,
      matchedKeywords,
      intent,
      engagementOpportunity,
      scoring,
    };
  }

  // ─── 5. generateReport ────────────────────────────────────────────────────

  /**
   * Full pipeline:
   *  1. Fetch all subreddits in parallel (Promise.allSettled)
   *  2. Search all keywords in parallel (Promise.allSettled)
   *  3. Deduplicate by post.id
   *  4. Apply filters
   *  5. Score each post
   *  6. Sort DESC by relevanceScore
   *  7. Return TargetingReport
   */
  async generateReport(): Promise<TargetingReport> {
    const postMap = new Map<string, RedditPost>();
    const errors: string[] = [];

    // Case 7: Empty keyword list check
    if (!this.config.keywords || this.config.keywords.length === 0) {
       errors.push("Optimization Error: Keyword list is empty, unable to detect robust intent.");
    }

    // ── Parallel subreddit fetches ──────────────────────────────────────────
    const subredditResults = await Promise.allSettled(
      this.config.subreddits.map(sub => this.fetchSubredditPosts(sub)),
    );

    subredditResults.forEach(result => {
      if (result.status === 'fulfilled') {
        result.value.forEach(post => postMap.set(post.id, post));
      } else {
        errors.push((result.reason as Error).message);
      }
    });

    // ── Parallel keyword searches ───────────────────────────────────────────
    if (this.config.keywords && this.config.keywords.length > 0) {
      const searchResults = await Promise.allSettled(
        this.config.keywords.map(kw => this.searchPosts(kw)),
      );

      searchResults.forEach(result => {
        if (result.status === 'fulfilled') {
          result.value.forEach(post => postMap.set(post.id, post)); // dedup by id
        } else {
          errors.push((result.reason as Error).message);
        }
      });
    }

    // ── Apply filters ───────────────────────────────────────────────────────
    const filtered = [...postMap.values()].filter(post =>
      this.applyFilters(post, this.config.filters),
    );

    // ── Score all posts ─────────────────────────────────────────────────────
    const scored: ScoredPost[] = filtered
      .map(post => this.scorePost(post))
      .sort((a, b) => b.relevanceScore - a.relevanceScore); // highest first

    // ── Build summary ───────────────────────────────────────────────────────
    const totalScoreSum = scored.reduce((sum, p) => sum + p.relevanceScore, 0);
    const avgScore = scored.length > 0 ? totalScoreSum / scored.length : 0;
    
    // Evaluate topSubreddit based on occurrence volume of top posts
    const topScore = scored.length > 0 ? scored[0].relevanceScore : 0;
    const topSubreddit = scored.length > 0 ? scored[0].subreddit : 'none';

    // Case 8: Zero posts after filtering
    if (scored.length === 0) {
      errors.push("Filtering isolated all elements: Zero posts remained after applying configuration filters/keywords.");
    }

    return {
      timestamp: new Date().toISOString(),
      config: this.config,
      totalPostsAnalyzed: postMap.size,
      topOpportunities: scored.slice(0, 10),
      posts: scored,
      summary: {
        avgScore: Math.round(avgScore * 10) / 10,
        topScore,
        topSubreddit
      },
      errors
    };
  }

  // ─── Private Helpers ──────────────────────────────────────────────────────

  /**
   * Makes a GET request to a Reddit listing URL with timeout + User-Agent.
   * Throws descriptive errors for 404, 429, and other HTTP failures.
   */
  private async fetchListing(url: string): Promise<RawRedditListing> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.TIMEOUT_MS);

    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: { 'User-Agent': this.USER_AGENT },
      });

      if (res.status === 404) throw new Error('Subreddit not found (404)'); // Case 1
      if (res.status === 429) throw new Error('Rate limited by Reddit (429)'); // Case 2
      if (res.status === 403) throw new Error('Subreddit is private or banned (403)');
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);

      // Case 5: Malformed JSON response
      try {
        return (await res.json()) as RawRedditListing;
      } catch (jsonErr) {
        throw new Error('Malformed JSON response from Reddit API');
      }
    } catch (err) {
      if ((err as Error).name === 'AbortError') {
        throw new Error(`Request timed out after ${this.TIMEOUT_MS}ms (Connection err)`); // Case 3
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Normalizes raw Reddit API children into RedditPost objects
   * Includes structural validation to ignore missing field components.
   */
  private parseRedditListing(listing: RawRedditListing): RedditPost[] {
    if (!listing?.data?.children) return [];

    return listing.data.children
      .filter(child => child.kind === 't3') // t3 = post
      .map(child => this.normalizePost(child.data))
      .filter((post): post is RedditPost => post !== null);
  }

  private normalizePost(raw: RawRedditPost): RedditPost | null {
    // Case 6: Missing required fields in post data
    if (!raw.id || !raw.title || !raw.subreddit || raw.score === undefined) {
      return null;
    }
    
    return {
      id: raw.id,
      title: raw.title,
      author: raw.author,
      subreddit: raw.subreddit,
      selftext: raw.selftext ?? '',
      score: raw.score,
      numComments: raw.num_comments,
      createdUtc: raw.created_utc,
      permalink: `https://reddit.com${raw.permalink}`,
      url: raw.url,
      isSelf: raw.is_self,
      isNSFW: raw.over_18,
      flair: raw.link_flair_text ?? undefined,
    };
  }

  /**
   * Applies TargetingConfig filters — returns true if the post passes.
   */
  private applyFilters(post: RedditPost, filters: FilterOptions): boolean {
    if (filters.excludeNSFW && post.isNSFW) return false;
    if (filters.minScore !== undefined && post.score < filters.minScore) return false;
    if (filters.minComments !== undefined && post.numComments < filters.minComments) return false;
    if (filters.minEngagement !== undefined && (post.score + post.numComments) < filters.minEngagement) return false;
    if (filters.postType === 'text' && !post.isSelf) return false;
    if (filters.postType === 'link' && post.isSelf) return false;
    
    if (filters.maxAgeDays !== undefined) {
      const ageInDays = (Date.now() / 1000 - post.createdUtc) / (24 * 3600);
      if (ageInDays > filters.maxAgeDays) return false;
    }

    return true;
  }

  /**
   * Detects the primary intent of a post from its title and body text.
   * Tested in order: question → problem → comparison → showcase → general.
   */
  private detectIntent(title: string, body: string): PostIntent {
    const combined = `${title} ${body}`;
    for (const [intent, pattern] of Object.entries(INTENT_PATTERNS) as [
      Exclude<PostIntent, 'general'>,
      RegExp,
    ][]) {
      if (pattern.test(combined)) return intent;
    }
    return 'general';
  }

  /**
   * Keyword relevance (40 points max)
   * Exact match with whole word targeting.
   */
  private keywordMatchScore(title: string, body: string, keywords: string[]): number {
    if (!keywords || keywords.length === 0) return 0;
    
    const combinedText = `${title} ${body}`.toLowerCase();
    
    // Exact match = Full string includes the keyword exactly
    // Partial = Text contains individual words from the keyword
    
    let hasExact = false;
    let hasPartial = false;
    
    for (const kw of keywords) {
      const lowerKw = kw.toLowerCase();
      if (combinedText.includes(lowerKw)) {
        hasExact = true;
        break; // Max score achieved
      }
      
      const words = lowerKw.split(/\s+/);
      const partialMatch = words.some(w => combinedText.includes(w));
      if (partialMatch) {
         hasPartial = true;
      }
    }
    
    if (hasExact) return 40;
    if (hasPartial) return 20;
    return 0;
  }

  /**
   * Audience engagement (35 points max)
   * Formula: (upvotes + comments*2) / max_seen * 35
   */
  private engagementScore(score: number, comments: number): number {
    const rawEngagement = Math.max(0, score) + (Math.max(0, comments) * 2);
    // Assuming an arbitrary high max_seen benchmark for the formula (e.g. 500)
    // In a production scaling environment, max_seen could be computed iteratively.
    const maxSeen = 500; 
    
    const calculated = (rawEngagement / maxSeen) * 35;
    return Math.min(35, Math.ceil(calculated));
  }

  /**
   * Recency decay scoring (15 points max)
   */
  private recencyScore(createdUtc: number): number {
    const ageDays = (Date.now() / 1000 - createdUtc) / 86400; // 86400 secs in a day
    if (ageDays <= 7) return 15;
    if (ageDays <= 14) return 10;
    return 5;
  }

  /**
   * Subreddit fit (10 points max)
   */
  private subredditScore(subreddit: string): number {
    const sub = subreddit.toLowerCase();
    
    // List of target subreddits
    const highFit = ['seo', 'webdev', 'content_marketing', 'digital_marketing', 'blogging'];
    const mediumFit = ['writingwithai', 'startups', 'sideproject', 'artificial', 'marketing'];
    
    if (highFit.includes(sub)) return 10;
    if (mediumFit.includes(sub)) return 5;
    return 0; // Low-fit
  }
}
