#!/usr/bin/env node
// Validate every EndOfTheWorld content file with src/core/Validate.js.
//   node games/endoftheworld/validate.js     (exit code 1 on problems)
import { validateModule } from '../../src/index.js';
import { createGame, CONTENT } from './index.js';

const engine = await createGame({ seed: 1 });
const problems = validateModule(engine);
for (const p of problems) console.log(`  ✗ ${p}`);
console.log(problems.length ? `${problems.length} problem(s)` : `EndOfTheWorld content OK (${CONTENT.length} files)`);
process.exit(problems.length ? 1 : 0);
