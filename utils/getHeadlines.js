const axios = require('axios');
const timeago = require('timeago.js');

// Extract a clean domain (without www.) from a URL for display purposes.
// Returns null if the URL is invalid.
const getDomain = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
};

// When dang (HN moderator) notices a duplicate submission, he comments on the
// duplicate post with a link pointing to the canonical post. This function
// fetches a post's full comment tree from Algolia and searches for such a comment.
// Returns the canonical item ID if this post was merged, null otherwise.
// Fails open (returns null) if the comment fetch fails, so a network hiccup
// never silently drops a legitimate post.
const findDangMergeTarget = async (objectID) => {
  try {
    const res = await axios.get(`https://hn.algolia.com/api/v1/items/${objectID}`);

    // Recursively search through the nested comment tree for dang comments
    // containing a link to another HN item.
    const searchComments = (comments) => {
      for (const comment of comments || []) {
        if (comment.author === 'dang' && comment.text) {
          const match = comment.text.match(/news\.ycombinator\.com\/item\?id=(\d+)/);
          if (match) return match[1];
        }
        const childResult = searchComments(comment.children);
        if (childResult) return childResult;
      }
      return null;
    };

    return searchComments(res.data.children);
  } catch (error) {
    console.log(`Failed to check comments for ${objectID}: ${error.message}`);
    return null;
  }
};

// Check if a post was killed by HN moderators (flagged, brigaded, spam, etc.)
// via the official HN Firebase API, which exposes a 'dead' field on each item.
// Returns true if the post is dead, false otherwise.
// Fails open (returns false) on fetch errors to avoid silently dropping posts.
const checkIfDead = async (objectID) => {
  try {
    const res = await axios.get(`https://hacker-news.firebaseio.com/v0/item/${objectID}.json`);
    return res.data.dead === true || res.data.deleted === true;
  } catch (error) {
    console.log(`Failed to check dead status for ${objectID}: ${error.message}`);
    return false;
  }
};

// Scrape the Quality News /best page for their quality-adjusted ranking.
// QN shows the current front-page snapshot (not a 24h digest) with additional
// metrics: upvoteRate (how much more/less likely users upvote vs average) and
// rank delta (difference between raw rank and actual rank, indicating penalties
// or boosts from flags, anti-brigading, or moderator actions).
//
// Returns { stories: [...], error: string | null }.
// Stories are in QN's display order. Each story has:
//   objectID, title, url, domain, upvoteRate, rankDelta, rankDeltaDir,
//   points, author, age, numComments
const fetchQualityNews = async () => {
  try {
    const res = await axios.get('https://news.social-protocols.org/best', {
      headers: {
        'User-Agent': 'hackernews-daily-fork/1.0 (personal digest script; contact: repo owner)'
      },
      timeout: 15000
    });

    const html = res.data;
    const stories = [];

    // Each story is in an <li id="{itemID}"> block. Extract them in order.
    // We use a regex to find each <li> block and then parse fields within it.
    const liRegex = /<li id="(\d+)">([\s\S]*?)<\/li>/g;
    let match;

    while ((match = liRegex.exec(html)) !== null) {
      const objectID = match[1];
      const block = match[2];

      // Title and URL
      const titleMatch = block.match(/<a class="story-title" href="([^"]+)">([^<]+)<\/a>/);
      if (!titleMatch) continue;
      const url = titleMatch[1];
      const title = titleMatch[2].replace(/&amp;/g, '&').replace(/&#x27;/g, "'").replace(/&quot;/g, '"');

      // Domain
      const domainMatch = block.match(/class="story-domain">\(<a[^>]*>([^<]+)<\/a>\)/);
      const domain = domainMatch ? domainMatch[1] : getDomain(url);

      // Upvote rate (e.g., ×4.79)
      const rateMatch = block.match(/class="upvoterate"[^>]*>\s*×([\d.]+)/);
      const upvoteRate = rateMatch ? parseFloat(rateMatch[1]) : null;

      // Rank delta: class is "delta over-ranked" or "delta under-ranked"
      // over-ranked = boosted above raw rank, under-ranked = penalized
      const deltaMatch = block.match(/class="delta (over-ranked|under-ranked)">\s*(\d+)/);
      let rankDelta = null;
      let rankDeltaDir = null;
      if (deltaMatch) {
        rankDeltaDir = deltaMatch[1] === 'over-ranked' ? 'over' : 'under';
        rankDelta = parseInt(deltaMatch[2], 10);
      }

      // Points and author
      const pointsMatch = block.match(/(\d+) points by <a href="[^"]*user\?id=([^"]+)"/);
      const points = pointsMatch ? parseInt(pointsMatch[1], 10) : null;
      const author = pointsMatch ? pointsMatch[2] : null;

      // Age (from the title attribute of the timestamp link, or the text)
      const ageMatch = block.match(/title="([^"]+)">\s*([^<]+)\s*<\/a>/);
      const age = ageMatch ? ageMatch[2].trim() : null;

      // Comments
      const commentsMatch = block.match(/(\d+)&nbsp;comments/);
      const numComments = commentsMatch ? parseInt(commentsMatch[1], 10) : 0;

      stories.push({
        objectID,
        title,
        url,
        domain,
        upvoteRate,
        rankDelta,
        rankDeltaDir,
        points,
        author,
        age,
        numComments
      });
    }

    if (stories.length === 0) {
      return { stories: [], error: 'QN scrape returned 0 stories (HTML structure may have changed)' };
    }

    return { stories, error: null };
  } catch (error) {
    return { stories: [], error: `Failed to fetch Quality News: ${error.message}` };
  }
};

// Format a Quality News story as a markdown list item.
// Includes upvoteRate and rank delta metrics that QN provides.
const formatQNPost = (story, index) => {
  const domainStr = story.domain ? ` (${story.domain})` : '';

  // Build metrics string: upvoteRate and rank delta
  const metrics = [];
  if (story.upvoteRate !== null) {
    metrics.push(`×${story.upvoteRate}`);
  }
  if (story.rankDelta !== null && story.rankDeltaDir) {
    const arrow = story.rankDeltaDir === 'over' ? '▲' : '▼';
    metrics.push(`${arrow}${story.rankDelta}`);
  }
  const metricsStr = metrics.length > 0 ? ` \`${metrics.join(' ')}\`` : '';

  const pointsStr = story.points !== null ? `${story.points} points` : '';
  const authorStr = story.author ? ` by [${story.author}](https://news.ycombinator.com/user?id=${story.author})` : '';
  const ageStr = story.age ? ` ${story.age}` : '';
  const commentsStr = `[${story.numComments} comments](https://news.ycombinator.com/item?id=${story.objectID})`;

  return `${index + 1}. **[${story.title}](${story.url})**${domainStr}${metricsStr}
${pointsStr}${authorStr}${ageStr} | ${commentsStr}
`;
};

// Format a single Algolia post as a markdown list item.
const formatPost = (obj, index) => {
  let { title, created_at, url, author, points, objectID, num_comments } = obj;
  if(!url) url = `https://news.ycombinator.com/item?id=${objectID}`;
  const domain = getDomain(url);
  const domainStr = domain ? ` (${domain})` : '';

  return `${index + 1}. **[${title}](${url})**${domainStr}
${points} points by [${author}](https://news.ycombinator.com/user?id=${author}) ${timeago.format(created_at)} | [${num_comments} comments](https://news.ycombinator.com/item?id=${objectID})
`;
};

const getHeadlines = async (date) => {
  console.log('start fetching headlines');
  const errors = [];

  // --- Fetch Quality News /best (current snapshot) ---
  const qnResult = await fetchQualityNews();
  if (qnResult.error) {
    errors.push(qnResult.error);
    console.log(`QN error: ${qnResult.error}`);
  }
  const qnStories = qnResult.stories;
  const qnTop20 = qnStories.slice(0, 20);
  // Set of all QN story IDs (entire /best page, not just top 20) for dedup
  const qnAllIds = new Set(qnStories.map(s => s.objectID));

  // --- Fetch Algolia last 24h ---
  const endTime = Math.round(new Date(date).getTime() / 1000);
  const startTime = Math.round(new Date(date).getTime() / 1000) - (25 * 60 * 60);

  let algoliaCandidates = [];
  try {
    const res = await axios.get(`https://hn.algolia.com/api/v1/search?numericFilters=created_at_i>${startTime},created_at_i<${endTime}&hitsPerPage=40`);
    algoliaCandidates = res.data.hits;
  } catch (error) {
    errors.push(`Failed to fetch Algolia: ${error.message}`);
    console.log(`Algolia error: ${error.message}`);
  }

  // --- Check Algolia candidates for dang merges and dead status ---
  const checks = await Promise.all(
    algoliaCandidates.map(async (obj) => ({
      ...obj,
      mergeTarget: await findDangMergeTarget(obj.objectID),
      isDead: await checkIfDead(obj.objectID)
    }))
  );

  // Separate Algolia results into groups
  const active = checks.filter(obj => !obj.mergeTarget && !obj.isDead);
  const flagged = checks.filter(obj => !obj.mergeTarget && obj.isDead);

  // Secondary list: Algolia active posts NOT in QN's /best page at all
  const hnOnly = active.filter(obj => !qnAllIds.has(obj.objectID));
  const top20HnOnly = hnOnly.slice(0, 20);
  const top5Flagged = flagged.slice(0, 5);

  // --- Build the issue body ---
  const parts = [];

  // Header explaining the two lists
  parts.push(`> **List 1** is a real-time snapshot from [Quality News](https://news.social-protocols.org/best), showing their quality-adjusted ranking. \`×N\` = upvoteRate (how much more/less likely users upvoted vs average). \`▲N\` = ranked higher than raw score (boosted), \`▼N\` = ranked lower (penalized by flags/moderators).`);
  parts.push(`>`);
  parts.push(`> **List 2** shows posts from the last 24 hours (via Algolia) that are not currently on Quality News /best.`);
  parts.push('');

  // List 1: Quality News top 20
  if (qnTop20.length > 0) {
    parts.push('## Top 20 on Quality News (current snapshot)');
    parts.push('');
    parts.push(qnTop20.map((s, i) => formatQNPost(s, i)).join('\n'));
    parts.push('');
  }

  // List 2: HN last 24h not on QN
  if (top20HnOnly.length > 0) {
    parts.push('## Also on HN (last 24h, not on Quality News)');
    parts.push('');
    parts.push(top20HnOnly.map((obj, i) => formatPost(obj, i)).join('\n'));
    parts.push('');
  }

  // Killed by moderators
  if (top5Flagged.length > 0) {
    parts.push('---');
    parts.push('');
    parts.push('**Killed by moderators** (flagged, brigaded, or rule violations):');
    parts.push('');
    parts.push(top5Flagged.map((obj, i) => formatPost(obj, i)).join('\n'));
    parts.push('');
  }

  // Errors section
  if (errors.length > 0) {
    parts.push('---');
    parts.push('');
    parts.push('**Errors during this run:**');
    parts.push('');
    for (const err of errors) {
      parts.push(`- ${err}`);
    }
    parts.push('');
  }

  return parts.join('\n');
}

module.exports = getHeadlines;


// getHeadlines(new Date())
