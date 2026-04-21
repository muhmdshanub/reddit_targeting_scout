// Debug test to see what ts-jest returns for the module
const mod = require('../src/RedditScout');
console.log('Module keys:', Object.keys(mod));
console.log('Module:', mod);

test('debug - module exports', () => {
  expect(typeof mod.RedditTargetingScout).toBe('function');
});
