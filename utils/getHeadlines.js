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

// Format a single post as a markdown list item.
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
  console.log('start fetching headlines')
  try {
    // end of the date
    const endTime = Math.round(new Date(date).getTime() / 1000);
    // 1 hour before start of the date (save missed posts)
    const startTime = Math.round(new Date(date).getTime() / 1000) - (25 * 60 * 60);

    // Fetch 40 candidates to have buffer after filtering out dang-merged
    // duplicates and moderator-killed posts. We need at least 20 survivors
    // for the main list plus up to 5 for the flagged list.
    const res = await axios.get(`https://hn.algolia.com/api/v1/search?numericFilters=created_at_i>${startTime},created_at_i<${endTime}&hitsPerPage=40`);
    const candidates = res.data.hits;

    // Check each candidate for dang merge comments AND dead status in parallel.
    const checks = await Promise.all(
      candidates.map(async (obj) => ({
        ...obj,
        mergeTarget: await findDangMergeTarget(obj.objectID),
        isDead: await checkIfDead(obj.objectID)
      }))
    );

    // Separate into three groups:
    // - merged: dang marked as duplicate (excluded entirely)
    // - flagged: killed by moderators (shown separately, up to 5)
    // - active: neither merged nor dead (main list, top 20)
    const active = checks.filter(obj => !obj.mergeTarget && !obj.isDead);
    const flagged = checks.filter(obj => !obj.mergeTarget && obj.isDead);

    const top20 = active.slice(0, 20);
    const top5Flagged = flagged.slice(0, 5);

    const mainContents = top20
      .map((obj, i) => formatPost(obj, i))
      .join('\n');

    let flaggedContents = '';
    if (top5Flagged.length > 0) {
      flaggedContents = `\n---\n\n**Killed by moderators** (flagged, brigaded, or rule violations):\n\n` +
        top5Flagged
          .map((obj, i) => formatPost(obj, i))
          .join('\n');
    }

    return mainContents + flaggedContents;
  } catch (error) {
    console.log(error);
    throw error
  }

}

module.exports = getHeadlines;


// getHeadlines(new Date())
