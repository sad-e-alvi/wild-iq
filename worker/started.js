'use strict';
/**
 * started.js — workflow ka pehla qadam: dashboard ko batao ke robot jaag gaya.
 * ffmpeg install mein 1–2 minute lagte hain; is ke baghair kaam utni der "Queued" dikhta aur atka hua lagta tha.
 * Ghalti par chup rehta hai (asal kaam worker/run.js karta hai).
 */
const { ENV, log } = require('./lib/core');
const Sys = require('./lib/system');

const id = ENV.DX_JOB;
const run_url = ENV.GITHUB_RUN_ID ? `https://github.com/${ENV.GITHUB_REPOSITORY}/actions/runs/${ENV.GITHUB_RUN_ID}` : '';
(async () => {
  if (!id) return;
  // jo kaam dashboard se roka ja chuka ho (Stop) use "running" nahi karte: sirf run ka link likh dete hain
  await Sys.patchJob(id, (j) => (j.stopped ? { run_url } : { status: 'running', started_at: new Date().toISOString(), run_url, note: 'Setting up the robot (1–2 minute)' }));
  log('started', id);
})().catch((e) => log('started', e.message));
