import { RedditTargetingScout } from '../src/RedditScout';
import { RedditPost, TargetingConfig } from '../src/types';

// ─── Native Fetch Mocking ─────────────────────────────────────────────────────

global.fetch = jest.fn();

beforeEach(() => {
  (global.fetch as jest.Mock).mockClear();
});

// ─── Fixtures & Helpers ───────────────────────────────────────────────────────

function makeRawPost(overrides: any = {}) {
  return {
    kind: 't3',
    data: {
      id: 'test1234',
      title: 'A sample Reddit Thread',
      author: 'someone',
      subreddit: 'SEO',
      selftext: 'This is the body of the thread.',
      score: 100,
      num_comments: 50,
      created_utc: Math.floor(Date.now() / 1000) - 3600, // 1h ago
      permalink: '/r/SEO/comments/test1234/',
      url: 'https://reddit.com/r/SEO/comments/test1234/',
      is_self: true,
      over_18: false,
      ...overrides
    }
  };
}

function makePost(overrides: Partial<RedditPost> = {}): RedditPost {
  return {
    id: 'test123',
    title: 'Default test post',
    author: 'testuser',
    subreddit: 'SEO',
    selftext: '',
    score: 10,
    numComments: 5,
    createdUtc: Math.floor(Date.now() / 1000) - 3600,
    permalink: 'https://reddit.com/r/SEO/comments/test123',
    url: 'https://reddit.com/r/SEO/comments/test123',
    isSelf: true,
    isNSFW: false,
    ...overrides,
  };
}

const TEST_CONFIG: TargetingConfig = {
  subreddits: ['SEO', 'Blogging'],
  keywords: ['AI writing', 'SEO tool'],
  filters: { minScore: 0, excludeNSFW: true, postType: 'all', timeframe: 'week' },
};

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('RedditTargetingScout', () => {

  // ─── 1. setTargeting() ──────────────────────────────────────────────────────
  describe('setTargeting()', () => {
    it('stores and updates config correctly', () => {
      const scout = new RedditTargetingScout();
      scout.setTargeting(TEST_CONFIG);
      const report = scout['config']; // checking private property internally 
      
      expect(report.subreddits).toEqual(['SEO', 'Blogging']);
      expect(report.keywords).toContain('AI writing');
      
      // Update config
      scout.setTargeting({ subreddits: ['marketing'] });
      expect(scout['config'].subreddits).toEqual(['marketing']);
    });

    it('throws if subreddits array is empty', () => {
      const scout = new RedditTargetingScout();
      expect(() => scout.setTargeting({ subreddits: [] })).toThrow('subreddits array must not be empty');
    });
  });

  // ─── 2. scorePost() ─────────────────────────────────────────────────────────
  describe('scorePost()', () => {
    let scout: any;

    beforeEach(() => {
      scout = new RedditTargetingScout(TEST_CONFIG);
    });

    it('scores High relevance post correctly (all keywords match, high engagement, recent, high-fit sub)', () => {
      const post = makePost({
        title: 'The best AI writing assistant and SEO tool',
        selftext: 'Using AI writing guarantees success.',
        score: 5000,
        numComments: 1000,
        createdUtc: Math.floor(Date.now() / 1000) - 3600, // < 7 days
        subreddit: 'SEO', // High fit (10)
      });
      const scored = scout.scorePost(post);
      
      // Breakdown logic checks:
      expect(scored.scoring.keywordScore).toBe(40);
      expect(scored.scoring.engagementScore).toBeGreaterThanOrEqual(30); 
      expect(scored.scoring.recencyScore).toBe(15);
      expect(scored.scoring.subredditScore).toBe(10);
      
      expect(scored.relevanceScore).toBeGreaterThanOrEqual(95);
      expect(scored.engagementOpportunity).toBe('high');
    });

    it('scores Low relevance post correctly (no keywords, low engagement, old, low-fit sub)', () => {
      const post = makePost({
        title: 'Nothing to see here',
        score: 0,
        numComments: 0,
        createdUtc: Math.floor(Date.now() / 1000) - 30 * 24 * 3600, // > 14 days
        subreddit: 'cats', // Low fit (0)
      });
      const scored = scout.scorePost(post);
      
      expect(scored.scoring.keywordScore).toBe(0);
      expect(scored.scoring.engagementScore).toBe(0);
      expect(scored.scoring.recencyScore).toBe(5);
      expect(scored.scoring.subredditScore).toBe(0);
      expect(scored.relevanceScore).toBe(5);
      expect(scored.engagementOpportunity).toBe('low');
    });
  });

  // ─── 3. fetchSubredditPosts() ───────────────────────────────────────────────
  describe('fetchSubredditPosts()', () => {
    let scout: any;

    beforeEach(() => {
      scout = new RedditTargetingScout(TEST_CONFIG);
    });

    it('executes successful fetch and parses Reddit post correctly', async () => {
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          kind: 'Listing',
          data: {
            children: [makeRawPost({ title: 'Mocked API Post' })]
          }
        }),
      });

      const posts = await scout.fetchSubredditPosts('SEO');
      expect(global.fetch).toHaveBeenCalledTimes(1);
      
      // Type/data mapping checks
      expect(Array.isArray(posts)).toBe(true);
      expect(posts.length).toBe(1);
      expect(posts[0].title).toBe('Mocked API Post');
      expect(posts[0].score).toBe(100);
      expect(posts[0].author).toBe('someone');
    });

    it('rejects natively for invalid subreddit (404 Error)', async () => {
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: false,
        status: 404,
      });

      await expect(
        scout.fetchSubredditPosts('fake_subreddit_missing')
      ).rejects.toThrow('Error fetching r/fake_subreddit_missing: Subreddit not found (404)');
    });

    it('rejects for rate limiting (429 Error)', async () => {
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: false,
        status: 429,
      });

      await expect(
        scout.fetchSubredditPosts('SEO')
      ).rejects.toThrow('Error fetching r/SEO: Rate limited by Reddit (429)');
    });

    it('returns empty array when Reddit has no posts matching JSON pattern', async () => {
      // Missing data.children structure or empty 
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ kind: 'Listing', data: { children: [] } }),
      });

      const posts = await scout.fetchSubredditPosts('SEO');
      expect(posts).toEqual([]);
    });
  });

  // ─── 4. generateReport() ────────────────────────────────────────────────────
  describe('generateReport()', () => {
    let scout: any;

    beforeEach(() => {
      scout = new RedditTargetingScout(TEST_CONFIG);
    });

    it('returns properly structured report avoiding crashes using mocked data', async () => {
      // We have 2 subreddits ('SEO', 'Blogging') and 2 keywords ('AI writing', 'SEO tool')
      // Let's mock all 4 distinct network fetches:
      
      (global.fetch as jest.Mock).mockImplementation((url: string) => {
        // Return 200 with standard post
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
             kind: 'Listing',
             data: {
               children: [makeRawPost({ 
                 id: Math.random().toString(), 
                 title: 'AI writing is amazing',
                 subreddit: 'SEO'
               })]
             }
          }),
        });
      });

      const report = await scout.generateReport();

      // Assert structural guarantees requested:
      expect(report).toHaveProperty('timestamp');
      expect(typeof report.timestamp).toBe('string');
      expect(report).toHaveProperty('config');
      
      expect(report.totalPostsAnalyzed).toBeGreaterThanOrEqual(0);
      
      // Scores must be naturally bounded
      report.posts.forEach((post: any) => {
        expect(post.relevanceScore).toBeGreaterThanOrEqual(0);
        expect(post.relevanceScore).toBeLessThanOrEqual(100);
      });

      // Posts array is strictly sorted DESC
      for(let i = 1; i < report.posts.length; i++) {
        expect(report.posts[i].relevanceScore).toBeLessThanOrEqual(report.posts[i-1].relevanceScore);
      }

      // Assert summary metrics
      expect(report.summary).toHaveProperty('avgScore');
      expect(report.summary).toHaveProperty('topScore');
      expect(report.summary).toHaveProperty('topSubreddit');
    });

    it('handles global errors dynamically without crashing execution', async () => {
        // Mock a 404 for subreddits and 429 for searching
        (global.fetch as jest.Mock).mockImplementation((url: string) => {
          if (url.includes('/r/')) {
            return Promise.resolve({ ok: false, status: 404 });
          }
          return Promise.resolve({ ok: false, status: 429 });
        });
        
        const report = await scout.generateReport();
        
        // Assert Execution survived safely
        expect(report.errors.length).toBeGreaterThan(0);
        expect(report.posts).toEqual([]); // No data mapped successfully
        expect(report.summary.topSubreddit).toBe('none');
    });
  });
});
