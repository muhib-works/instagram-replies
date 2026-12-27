// Byte Buddy Instagram keyword replies.
// Someone comments a keyword on a post -> they get a DM (private reply) + a short public reply.
// If a DM has more parts, the next part is sent when they reply to the DM.
// Stateless: a comment counts as handled once @bytebuddydev has replied to it.
//
// Env: IG_TOKEN (system-user token), DRY_RUN=1 to only print what would happen.

import { readFileSync, existsSync } from 'node:fs';

const API = 'https://graph.facebook.com/v23.0/';
const DRY = !!process.env.DRY_RUN;
const MAX_ACTIONS = 25;          // per run, keeps us far below Meta limits
const DAY = 24 * 3600 * 1000;

let token = process.env.IG_TOKEN;
if (!token && existsSync(new URL('.env', import.meta.url))) {
  token = readFileSync(new URL('.env', import.meta.url), 'utf8').match(/IG_TOKEN=(\S+)/)?.[1];
}
if (!token) throw new Error('IG_TOKEN missing');

const rules = JSON.parse(readFileSync(new URL('rules.json', import.meta.url), 'utf8')).rules.filter((r) => r.enabled !== false);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pause = () => sleep(DRY ? 0 : 2000 + Math.random() * 3000);
const pick = (a) => a[Math.floor(Math.random() * a.length)];

async function api(path, { method = 'GET', body, tok = token } = {}) {
  const url = API + path + (path.includes('?') ? '&' : '?') + 'access_token=' + tok;
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json();
  if (json.error) {
    const e = new Error(`${json.error.code}/${json.error.error_subcode ?? '-'}: ${json.error.message}`);
    e.meta = json.error;
    throw e;
  }
  return json;
}

async function all(path) {
  const out = [];
  let page = await api(path);
  for (;;) {
    out.push(...(page.data ?? []));
    if (!page.paging?.next || out.length > 500) break;
    page = await (await fetch(page.paging.next)).json();
  }
  return out;
}

const norm = (s) => (s ?? '').toLowerCase().normalize('NFKD');
const hasKeyword = (text, kws) =>
  kws.some((k) => new RegExp(`(^|[^a-z0-9])${norm(k)}([^a-z0-9]|$)`).test(norm(text)));

let actions = 0;
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

// --- setup -----------------------------------------------------------------
const pages = await api('me/accounts?fields=id,name,access_token,instagram_business_account{id,username}');
const page = pages.data.find((p) => p.instagram_business_account);
if (!page) throw new Error('No Page with a linked Instagram account');
const pageTok = page.access_token;
const ig = page.instagram_business_account;
const me = ig.username.toLowerCase();
log(`@${ig.username} via Page "${page.name}"${DRY ? '  [DRY RUN]' : ''}`);

async function sendDM(recipient, text) {
  if (DRY) return log('   DM ->', JSON.stringify(recipient), text.slice(0, 60).replace(/\n/g, ' ') + '…');
  await api(`${page.id}/messages`, { method: 'POST', tok: pageTok, body: { recipient, message: { text } } });
}

// --- 1. new keyword comments ------------------------------------------------
const media = (await api(`${ig.id}/media?fields=id,caption,timestamp,permalink&limit=30`)).data
  // Meta only allows a private reply within 7 days of the comment; older posts can't get new DMs anyway.
  .filter((m) => Date.now() - Date.parse(m.timestamp) < 60 * DAY);

for (const m of media) {
  const live = rules.filter((r) => !r.post || norm(m.caption).includes(norm(r.post)));
  if (!live.length) continue;
  const comments = await all(`${m.id}/comments?fields=id,text,username,timestamp,replies{username}&limit=50`);
  for (const c of comments) {
    if (actions >= MAX_ACTIONS) break;
    if (norm(c.username) === me) continue;
    if (Date.now() - Date.parse(c.timestamp) > 7 * DAY) continue;
    if ((c.replies?.data ?? []).some((r) => norm(r.username) === me)) continue; // already handled
    const rule = live.find((r) => hasKeyword(c.text, r.keywords));
    if (!rule) continue;

    log(`@${c.username} on "${(m.caption ?? '').slice(0, 30)}…": "${c.text.slice(0, 50)}" -> ${rule.name}`);
    try {
      await sendDM({ comment_id: c.id }, rule.dm[0]);
    } catch (e) {
      log('   DM failed:', e.message);
      // 10/2534022 = already private-replied (e.g. by ManyChat). Anything else: retry next run.
      if (!/2534022|already/i.test(e.message)) continue;
    }
    await pause();
    const reply = pick(rule.publicReplies);
    if (DRY) log('   reply ->', reply);
    else await api(`${c.id}/replies`, { method: 'POST', body: { message: reply } });
    actions++;
    await pause();
  }
}

// --- 2. "MORE" replies inside DMs -> next part --------------------------------
const multi = rules.filter((r) => r.dm.length > 1);
if (multi.length) {
  const key = (t) => norm(t).replace(/\s+/g, ' ').slice(0, 60);
  const parts = new Map();
  for (const r of multi) r.dm.forEach((t, i) => parts.set(key(t), { r, i }));

  const convos = await api(
    `${page.id}/conversations?platform=instagram&fields=participants,updated_time,messages.limit(6){message,from,created_time}&limit=25`,
    { tok: pageTok },
  );
  for (const cv of convos.data ?? []) {
    if (actions >= MAX_ACTIONS) break;
    if (Date.now() - Date.parse(cv.updated_time) > DAY) continue;
    const msgs = cv.messages?.data ?? []; // newest first
    const latest = msgs[0];
    if (!latest || norm(latest.from?.username) === me) continue; // we spoke last
    const ours = msgs.find((x) => norm(x.from?.username) === me);
    const hit = ours && parts.get(key(ours.message));
    if (!hit || hit.i >= hit.r.dm.length - 1) continue;
    const user = cv.participants.data.find((p) => norm(p.username) !== me);
    log(`@${user?.username} replied "${(latest.message ?? '').slice(0, 30)}" -> ${hit.r.name} part ${hit.i + 2}`);
    try {
      await sendDM({ id: user.id }, hit.r.dm[hit.i + 1]);
      actions++;
    } catch (e) {
      log('   DM failed:', e.message);
    }
    await pause();
  }
}

log(`done, ${actions} action(s)`);
