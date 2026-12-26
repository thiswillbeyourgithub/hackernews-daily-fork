const getHeadlines = require('./utils/getHeadlines');
const issue = require('./utils/issue');

// GITHUB_REPOSITORY is set automatically by GitHub Actions as "owner/repo".
// Reading it from the environment means this works on any fork without
// hardcoding a username.
const [owner, repo] = process.env.GITHUB_REPOSITORY.split('/');

// run every day at 00:01 UTC
const run = async (date) => {
  const contents = await getHeadlines(date);
  console.log(contents)
  const res = await issue.open({
    owner,
    repo,
    title: `Hacker News Daily Top 20 @${new Date(date).toISOString().slice(0, 10)}`,
    body: contents
  });

  const issueNumber = res.data.number;

  await issue.lock({
    owner,
    repo,
    issueNumber,
  });
}

run(new Date())
  .catch(err => {
    console.error(err);
    // Exit non-zero so the GitHub Actions step is marked as failed.
    // Node.js 12 doesn't do this automatically for unhandled rejections.
    process.exit(1);
  });
