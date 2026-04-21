import { RedditTargetingScout } from './RedditScout';

async function main() {
  try {
    // 1. Instantiates scout utilizing the robust defaults created previously 
    //    (perfect for mapping across GTM segments)
    const scout = new RedditTargetingScout();

    // 2. DYNAMIC PATH 1: Instead of hardcoded setups or defaults, 
    //    let's dynamically find the top 5 communities discussing our topic natively!
    console.log("🔍 Running Dynamic Auto-Configuration for target topic...");
    await scout.autoConfigure('software as a service startup', 5);

    // 3. Kick off report parallel generator
    const report = await scout.generateReport();

    // 4. Output explicit raw JSON map 
    console.log(JSON.stringify(report, null, 2));

  } catch (error) {
    // 5. Hard Crash Fallback - Global Error Catcher
    console.error(JSON.stringify({
      error: 'CRITICAL_SYSTEM_FAILURE',
      message: error instanceof Error ? error.message : String(error)
    }, null, 2));
    process.exit(1);
  }
}

main();
