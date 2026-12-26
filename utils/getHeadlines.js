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

const getHeadlines = async (date) => {
  console.log('start fetching headlines')
  try {
    // end of the date
    const endTime = Math.round(new Date(date).getTime() / 1000);
    // 1 hour before start of the date (save missed posts)
    const startTime = Math.round(new Date(date).getTime() / 1000) - (25 * 60 * 60);
    const res = await axios.get(`https://hn.algolia.com/api/v1/search?numericFilters=created_at_i>${startTime},created_at_i<${endTime}`);
    const top10Objs = res.data.hits.slice(0, 20);
    // console.log(top10Objs)
    const contents = top10Objs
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
