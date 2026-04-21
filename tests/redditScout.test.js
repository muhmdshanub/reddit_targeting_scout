const RedditScout = require('../src/redditScout');

// Mock Reddit API response so tests work without network access
const MOCK_SUBREDDIT_RESPONSE = {
  kind: 'Listing',
  data: {
    after: 't3_mock5',
    dist: 3,
    children: [
      {
        kind: 't3',
        data: {
          title: 'How to build a modern JavaScript project in 2026',
          score: 150,
          author: 'jsdev',
          num_comments: 25,
          created_utc: Math.floor(Date.now() / 1000) - 3600,
          permalink: '/r/javascript/comments/mock001/modern_js_project/',
          subreddit: 'javascript',
          selftext: 'A guide to setting up a modern JS project with all the tooling',
          url: 'https://example.com/modern-js',
          id: 'mock001'
        }
      },
      {
        kind: 't3',
        data: {
          title: 'Understanding async/await patterns',
          score: 80,
          author: 'asyncexpert',
          num_comments: 12,
          created_utc: Math.floor(Date.now() / 1000) - 7200,
          permalink: '/r/javascript/comments/mock002/async_await_patterns/',
          subreddit: 'javascript',
          selftext: 'Deep dive into async patterns in JavaScript',
          url: 'https://example.com/async-await',
          id: 'mock002'
        }
      },
      {
        kind: 't3',
        data: {
          title: 'New framework comparison: performance benchmarks',
          score: 45,
          author: 'benchmarkguy',
          num_comments: 8,
          created_utc: Math.floor(Date.now() / 1000) - 14400,
          permalink: '/r/javascript/comments/mock003/framework_benchmarks/',
          subreddit: 'javascript',
          selftext: '',
          url: 'https://example.com/benchmarks',
          id: 'mock003'
        }
      }
    ]
  }
};

let originalFetch;

beforeEach(() => {
  originalFetch = global.fetch;
  global.fetch = jest.fn((url) => {
    const urlStr = typeof url === 'string' ? url : url.toString();
    if (urlStr.includes('reddit.com')) {
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve(JSON.parse(JSON.stringify(MOCK_SUBREDDIT_RESPONSE)))
      });
    }
    if (originalFetch) return originalFetch(url);
    return Promise.resolve({ ok: false, status: 500, json: () => Promise.resolve({}) });
  });
});

afterEach(() => {
  global.fetch = originalFetch;
});

describe('Reddit Scout - Public Tests', () => {
  let scout;

  beforeEach(() => {
    scout = new RedditScout();
  });

  test('fetchSubredditPosts returns an array of posts', async () => {
    const posts = await scout.fetchSubredditPosts('javascript');
    expect(Array.isArray(posts)).toBe(true);
    expect(posts.length).toBeGreaterThan(0);
    expect(posts[0]).toHaveProperty('title');
    expect(posts[0]).toHaveProperty('score');
  }, 15000);

  test('scorePost returns a number between 0 and 100', () => {
    const post = {
      title: 'Best AI blogging tools for SEO in 2026',
      score: 100,
      num_comments: 30,
      author: 'founder',
      created_utc: Date.now() / 1000 - 3600,
      subreddit: 'startups',
      selftext: 'Looking for an AI tool that writes SEO blog posts',
      permalink: '/r/startups/comments/abc/test/'
    };
    const result = scout.scorePost(post);
    expect(typeof result).toBe('number');
    expect(result).toBeGreaterThanOrEqual(0);
    expect(result).toBeLessThanOrEqual(100);
  });

  test('setTargeting rejects empty subreddit list', () => {
    expect(() => {
      scout.setTargeting({ subreddits: [], keywords: ['test'] });
    }).toThrow();
  });
});
