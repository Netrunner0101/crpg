#!/usr/bin/env node
/**
 * Balance report: the bot plays the whole game on every difficulty.
 *   node games/endoftheworld/balance.js [seeds=20] [difficulties=story,easy,normal,hard]
 * For each difficulty: how many runs reach an ending, where the others fall,
 * how many companions die on the way, and the hero's final level.
 */
import { createGame } from './index.js';
import * as play from './playthrough.js';

const CHAPTERS = [
  ['Bunker', play.playBunker], ['Podium', play.playPodium], ['Reelsville', play.playReelsville],
  ['Clickburg', play.playClickburg], ['FortBytes', play.playFortBytes], ['Lab', play.playLab], ['Facility', play.playFacility],
];

export async function runOnce(seed, difficulty) {
  const engine = await createGame({ seed, difficulty });
  let deaths = 0;
  engine.events.on('entity:died', ({ entity }) => { if (entity.controller === 'player') deaths += 1; });
  for (const [name, fn] of CHAPTERS) {
    try { fn(engine); } catch (e) { return { seed, ok: false, fell: name, reason: e.message, deaths, level: engine.leader?.level }; }
  }
  return { seed, ok: !!engine.state.story?.ended, fell: null, deaths, level: engine.leader.level, ending: engine.state.story?.ended };
}

export async function report(seeds = 20, difficulties = ['story', 'easy', 'normal', 'hard']) {
  const out = {};
  for (const d of difficulties) {
    const runs = [];
    for (let s = 1; s <= seeds; s++) runs.push(await runOnce(s, d));
    const ok = runs.filter((r) => r.ok);
    const fell = {};
    for (const r of runs) if (!r.ok) fell[r.fell] = (fell[r.fell] ?? 0) + 1;
    out[d] = {
      completed: `${ok.length}/${runs.length}`,
      rate: ok.length / runs.length,
      fell,
      deathsPerRun: +(runs.reduce((n, r) => n + r.deaths, 0) / runs.length).toFixed(2),
      finalLevel: ok.length ? +(ok.reduce((n, r) => n + r.level, 0) / ok.length).toFixed(1) : null,
      winningSeeds: ok.map((r) => r.seed),
    };
  }
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const seeds = Number(process.argv[2] ?? 20);
  const diffs = (process.argv[3] ?? 'story,easy,normal,hard').split(',');
  const r = await report(seeds, diffs);
  for (const [d, x] of Object.entries(r)) {
    console.log(`${d.padEnd(7)} completed ${x.completed.padEnd(6)} deaths/run ${String(x.deathsPerRun).padEnd(5)} level ${x.finalLevel ?? '-'}  fell: ${JSON.stringify(x.fell)}`);
  }
}
