// The game's systems, in install order. Each exports `plugin(data)`: a function
// that returns an engine plugin, given the game's data files (death lines...).
import * as reputation from './reputation.js';
import * as persuasion from './persuasion.js';
import * as deaths from './deaths.js';
import * as banter from './banter.js';
import * as synergy from './synergy.js';
import * as shops from './shops.js';
import * as recruitment from './recruitment.js';
import * as travel from './travel.js';

export const systems = [reputation, persuasion, deaths, banter, synergy, shops, recruitment, travel];
