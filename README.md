# Hacker News Daily Top 20 posts

Personal fork of [headllines/hackernews-daily](https://github.com/headllines/hackernews-daily) with custom modifications. Runs daily at 7:30 AM Paris time via GitHub Actions, opens an issue on this repo, and sends an email notification to watchers.

## Changes from upstream

- **Top 20** posts instead of 10
- **Domain** shown next to each title, e.g. `**Title**(url) (example.com)`
- **Duplicate filtering**: detects when dang merges a repost into the canonical thread and skips the duplicate
- **Killed posts section**: lists up to 5 posts that moderators killed (flagged, brigaded, spam) below the main list
- **Quality News integration**: List 1 scrapes [Quality News](https://news.social-protocols.org/best) for their quality-adjusted ranking with upvoteRate (`×N`) and rank delta (`▲`/`▼`) metrics. List 2 shows HN last-24h posts not on QN.
- **No sponsor link** in the issue body
- **GITHUB_TOKEN auth** instead of the upstream GitHub App, so it works on any fork without registering an app
- **7:30 AM Paris time** year-round via cron + conditional DST sleep
- **Manual trigger** available in the Actions tab for testing
- **Error reporting**: failures (QN scrape, Algolia fetch, etc.) are listed in an Errors section in the issue

## How does it work

1. GitHub Actions runs daily at 5:30 UTC
2. A sleep step adjusts for Paris DST (sleeps 1h in winter, none in summer)
3. Scrapes [Quality News](https://news.social-protocols.org/best) for their current quality-adjusted top stories (List 1)
4. Fetches top 40 HN posts from the last 25 hours via Algolia API
5. Filters out dang-merged duplicates and checks each post's `dead` status via HN Firebase API
6. List 2 = Algolia posts not currently on QN /best
7. Opens an issue with both lists plus any killed posts and errors
8. Lock the issue; watchers get an email notification

## Acknowledgments

Original project by [timqian](https://github.com/timqian) and [leadream](https://github.com/leadream). Uses the [Algolia HN API](https://hn.algolia.com/) and the [HN Firebase API](https://github.com/HackerNews/API).

Fork modifications made with [Mistral Vibe](https://mistral.ai/products/vibe).
