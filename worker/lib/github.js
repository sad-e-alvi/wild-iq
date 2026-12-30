'use strict';
/**
 * github.js — dashboard (Vercel) se robot (GitHub Actions) chalana: workflow_dispatch.
 * Vercel env: GH_TOKEN (fine-grained PAT: Actions read+write, Contents read), GH_REPO ("usman-sheikh-dev/sad-e-alvi"), GH_REF (main).
 */
const { ENV, MOCK, fetchRetry, errText, UserError } = require('./core');

const WORKFLOW = 'run.yml';
const ready = () => MOCK || Boolean(ENV.GH_TOKEN && ENV.GH_REPO);
const headers = () => ({ authorization: `Bearer ${ENV.GH_TOKEN}`, accept: 'application/vnd.github+json', 'user-agent': 'sad-e-alvi', 'x-github-api-version': '2022-11-28' });

/** inputs: { action, video, idea, topic, line } (sab string) */
async function dispatch(inputs) {
  if (MOCK) return { ok: true, mock: true };
  if (!ready()) throw new UserError('Robot juri nahi: Netlify ki keys mein GH_TOKEN aur GH_REPO lagayein, phir dobara deploy.', 428);
  const clean = Object.fromEntries(Object.entries(inputs).filter(([, v]) => v != null && v !== '').map(([k, v]) => [k, String(v)]));
  const res = await fetchRetry(`https://api.github.com/repos/${ENV.GH_REPO}/actions/workflows/${WORKFLOW}/dispatches`, {
    method: 'POST', headers: { ...headers(), 'content-type': 'application/json' }, body: JSON.stringify({ ref: ENV.GH_REF || 'main', inputs: clean }),
  }, 'GitHub');
  if (!res.ok) throw new Error(`GitHub: ${await errText(res)}`);
  return { ok: true };
}

/** Taza runs (status dikhane ke liye) */
async function runs(limit = 6) {
  if (!ready() || MOCK) return [];
  const res = await fetchRetry(`https://api.github.com/repos/${ENV.GH_REPO}/actions/workflows/${WORKFLOW}/runs?per_page=${limit}`, { headers: headers() }, 'GitHub');
  if (!res.ok) return [];
  const j = await res.json();
  return (j.workflow_runs || []).map((r) => ({ id: r.id, status: r.status, conclusion: r.conclusion, url: r.html_url, at: r.created_at, event: r.event, title: r.display_title }));
}

/**
 * Chalti hui run rok do (dashboard ka "Stop"). GH_TOKEN ko "Actions: Read and write" chahiye (wahi jo run chalane ko chahiye).
 * Wapas: { ok: true } run ruk rahi hai · { ok: true, gone: true } run pehle hi khatam thi / nahi mili (kuch rokne ko nahi)
 *        { ok: false, why } GitHub ne mana kiya — phir bhi robot agle qadam se pehle "stopped" ka nishan dekh kar ruk jata hai.
 */
async function cancel(runId, { post = fetchRetry } = {}) {
  if (!/^\d+$/.test(String(runId || ''))) return { ok: false, why: 'run ka number nahi mila' };
  if (MOCK && post === fetchRetry) return { ok: true, mock: true };
  if (!ready()) return { ok: false, why: 'GH_TOKEN / GH_REPO nahi lage' };
  try {
    const res = await post(`https://api.github.com/repos/${ENV.GH_REPO}/actions/runs/${runId}/cancel`, { method: 'POST', headers: headers(), timeout: 15e3 }, 'GitHub', 2);
    if (res.ok) return { ok: true }; // GitHub: 202 Accepted
    if (res.status === 409 || res.status === 404) return { ok: true, gone: true }; // 409: run chal nahi rahi (khatam ho chuki)
    return { ok: false, why: await errText(res) };
  } catch (e) {
    return { ok: false, why: e.message };
  }
}

/**
 * Kya yeh run GitHub par khatam ho chuki hai? Dashboard "robot masroof hai" keh kar inkaar karne se pehle poochta hai
 * (api/index.js closeIfDead): mari hui run (cancel, 150 minute ki had, ffmpeg install fail) ka kaam "running" hi likha
 * reh jata hai. Ek hi request, 6 second ki had, dobara koshish nahi.
 * Wapas: { ended: true, conclusion } sirf jab GitHub saaf kahe "completed"; har doosri surat (chal rahi hai, token nahi,
 * GitHub ne jawab nahi diya, koi ghalti) { ended: false } — tab inkaar hi hota hai.
 */
async function runEnded(runId, { get = fetchRetry } = {}) {
  if (!/^\d+$/.test(String(runId || ''))) return { ended: false };
  if (MOCK && get === fetchRetry) return { ended: false };
  if (!ready()) return { ended: false };
  try {
    const res = await get(`https://api.github.com/repos/${ENV.GH_REPO}/actions/runs/${runId}`, { headers: headers(), timeout: 6e3 }, 'GitHub', 1);
    if (!res.ok) return { ended: false };
    const j = await res.json();
    return j && j.status === 'completed' ? { ended: true, conclusion: String(j.conclusion || '') } : { ended: false };
  } catch {
    return { ended: false };
  }
}

/**
 * Is mahine (UTC, GitHub ka billing mahina) ke Actions minutes ka andaza (2026-12-20, malik: "github min … dashboard mai").
 * Har mukammal run: shuru se khatam tak, upar ki taraf poore minute (GitHub har job ko upar gol karta hai; hamari har run
 * ka ek job). Private repo, free plan: 2,000 minute. Wapas { month, used, limit, left, runs, running } ya null.
 */
async function minutes({ get = fetchRetry, now = Date.now() } = {}) {
  if (MOCK) return { month: new Date(now).toISOString().slice(0, 7), used: 1720, limit: 2000, left: 280, runs: 185, running: 0, mock: true };
  if (!ready()) return null;
  const month = new Date(now).toISOString().slice(0, 7);
  let used = 0;
  let n = 0;
  let running = 0;
  for (let page = 1; page <= 5; page++) {
    const res = await get(`https://api.github.com/repos/${ENV.GH_REPO}/actions/runs?per_page=100&page=${page}&created=${month}-01..${month}-31`, { headers: headers() }, 'GitHub');
    if (!res.ok) return null;
    const list = (await res.json()).workflow_runs || [];
    for (const x of list) {
      if (!x.run_started_at) continue;
      if (x.status !== 'completed') {
        running++;
        continue;
      }
      used += Math.max(1, Math.ceil((Date.parse(x.updated_at) - Date.parse(x.run_started_at)) / 60e3));
      n++;
    }
    if (list.length < 100) break;
  }
  const limit = Number(ENV.GH_MINUTES_LIMIT) || 2000;
  return { month, used, limit, left: Math.max(0, limit - used), runs: n, running };
}

module.exports = { dispatch, runs, cancel, runEnded, ready, minutes };
