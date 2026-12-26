const { Octokit } = require("@octokit/core");

// Use GITHUB_TOKEN, which GitHub Actions provides automatically.
// This token can create and lock issues on the repo the workflow runs on.
// No GitHub App registration or secrets needed, works on any fork.
const octokit = new Octokit({
  auth: process.env.GITHUB_TOKEN,
});

const open = async ({owner, repo, title, body}) => {
  try {
    console.log('opening issue');
    const res = await octokit.request('POST /repos/{owner}/{repo}/issues', {
      owner,
      repo,
      title,
      body,
    });
    console.log('opened');
    return res;
  } catch (error) {
    console.log(error);
    throw error;
  }
}

const lock = async ({owner, repo, issueNumber}) => {
  console.log('locking issue');
  await octokit.request('PUT /repos/{owner}/{repo}/issues/{issue_number}/lock', {
    owner: owner,
    repo: repo,
    issue_number: issueNumber,
    lock_reason: 'resolved'
  });
  console.log('locked');
}

module.exports = {
  open,
  lock,
}
