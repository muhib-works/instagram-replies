# Byte Buddy Instagram keyword replies

Comment a keyword on a post → the commenter gets a DM (Meta "private reply") and a short public reply.
If a DM has several parts, the next part goes out when they reply to the DM (e.g. "MORE").

- `rules.json` — one entry per post: `post` (text from the caption), `keywords`, `publicReplies`, `dm` parts (max 1000 chars each). `"enabled": false` turns a rule off.
- `replies.mjs` — no dependencies, Node 18+. Stateless: a comment is done once @bytebuddydev has replied to it.
- Token: a system user in business portfolio bakardev, app "Byte Buddy Replies" (2492683531541438), never expires. Stored in `.env` (git-ignored) as `IG_TOKEN=...`; never commit it.
- `DRY_RUN=1 node replies.mjs` prints what it would do.

Limits from Meta: one private reply per comment, only within 7 days of the comment; after the user replies, 24 h to send more.

## Running
- This laptop: Windows Task Scheduler task "ByteBuddy IG Replies" runs `run-hidden.vbs` every 5 min, output in `replies.log`.
  Stop: `Unregister-ScheduledTask -TaskName "ByteBuddy IG Replies"`.
- Cloud (optional): push to a public GitHub repo, add secret `IG_TOKEN`, `.github/workflows/replies.yml` runs every 5 min.
