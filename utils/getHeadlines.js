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

const getHeadlines = async (date) => {
  console.log('start fetching headlines')
  try {
    // end of the date
    const endTime = Math.round(new Date(date).getTime() / 1000);
    // 1 hour before start of the date (save missed posts)
    const startTime = Math.round(new Date(date).getTime() / 1000) - (25 * 60 * 60);

    // Fetch 30 candidates to have buffer after filtering out dang-merged duplicates.
    // The Algolia default hitsPerPage is 20, so we need to ask for more explicitly.
    const res = await axios.get(`https://hn.algolia.com/api/v1/search?numericFilters=created_at_i>${startTime},created_at_i<${endTime}&hitsPerPage=30`);
    const candidates = res.data.hits;

    // Check each candidate for dang merge comments in parallel to keep it fast.
    const checks = await Promise.all(
      candidates.map(async (obj) => ({
        ...obj,
        mergeTarget: await findDangMergeTarget(obj.objectID)
      }))
    );

    // Filter out posts that dang marked as duplicates, then take top 20.
    const top20Objs = checks
      .filter(obj => !obj.mergeTarget)
      .slice(0, 20);

    const contents = top20Objs
      .map((obj, i) => {
        let { title, created_at, url, author, points, objectID, num_comments } = obj;
        if(!url) url = `https://news.ycombinator.com/item?id=${objectID}`;
        const domain = getDomain(url);
        const domainStr = domain ? ` (${domain})` : '';

        return `${i + 1}. **[${title}](${url})**${domainStr}
${points} points by [${author}](https://news.ycombinator.com/user?id=${author}) ${timeago.format(created_at)} | [${num_comments} comments](https://news.ycombinator.com/item?id=${objectID})

`;
      })
      .join('');


    return `${contents}
<p  align="right"><a href="https://github.com/sponsors/timqian"> <i>❤️ Sponsor the author</i></a> </p>
`;
  } catch (error) {
    console.log(error);
    throw error
  }

}

module.exports = getHeadlines;


// getHeadlines(new Date())
