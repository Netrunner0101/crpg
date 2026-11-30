# EndOfTheWorld

A post-apocalyptic CRPG soaked in cinema, built on this engine. Grim, immoral, darkly funny.

WW3 happened in 2026. It is now 2050. The rich, the politicians, the entertainers and the soldiers survived. Every scientist died. Tech and food survived too, but nobody understands the tech. A nuclear bunker opens and you walk out. Find out why the scientists died and the idiots did not.

```bash
npm start            # then open http://localhost:8080/games/endoftheworld/web/
npm run eotw:validate
npm run eotw:balance  # the bot plays the whole game on every difficulty
```

Default difficulty is **Hard**; Story, Easy and Normal are on the title screen.

Balance (40 seeds, the bot plays everything): Story, Easy and Normal 40/40; Hard 37/40, with the losses spread over the tutorial, a hub boss and the finale.

## Story

1. **Act 1: Bunker 101.** Wake up, pick your pre-war occupation at the cryo terminal, clear the rats, shut up the turret, open the blast door, meet Dex, take the bus to Podium.
2. **Act 2: the four hubs, in any order.** Each has a ruler with a secret, one main quest with three endings, three side quests, a vendor, a place to rest and a scientist clue.
3. **Act 3: the Abandoned Lab** opens with 3 of the 4 clues: the conspiracy.
4. **Finale: the Hidden Facility.** The twist, Dr. Ada Null, and the final choice: destroy the scientists, join them, or expose them. Hub results and dead companions change the epilogue.

| Hub | Ruler (secret) | Main quest | Side quests | Endings |
|---|---|---|---|---|
| Podium (politicians) | President Chip Blusterman (spin doctor VD Vancey runs the town) | The Great Debate: win the Debate Arena without being exposed | the 24-year filibuster, Dirty Money, Approval Pending | take control, expose Vancey, burn the senate |
| Reelsville (cinema) | CEO Maximilian Cutt (the executions are real) | Explosion 10: The Final Cut | the stolen reel, Cast of Dozens, Stunt Double Trouble | become the star, shut it down, take it over |
| Clickburg (influencers) | Kayleigh Vibe (it's all fake; mutants live under the stage) | Going Live in the basement | the Rad Water Challenge, the giveaway trap, Cancel Culture | take the audience, free the mutants, make Kayleigh go dark |
| Fort Bytes (tech soldiers) | General Ironside Hack (a coup against everyone) | Operation Reboot | SENTRY-9, Black-Market Tech, Boot-Camp Trial | join the coup, sabotage it, take command |

Companions (2 synergy tags, a support partner, a personal quest and 8 to 10 banter lines each): Dex Hollis (techsoldier), Roxy Vale (smoothblade), Dr. Candy Rush (medic), Rex Hardcastle (techsoldier tank), Skyler Swipe (hypecaster), Gerald Formsworth (medic). Background Guy #4 can be hired as an eighth.

## Rules: `rulesets/eotw.js`

A copy of Heroic d20 with the same math (1d20 + bonus ≥ defense, edge and setback, criticals, bleeding out) and new data: six attributes; eight skills (Gunnery, Tech, Persuasion, Deceit, Stealth, Medicine, Brawling, Street Smarts); classes techsoldier, smoothblade, medic, hypecaster; origins comedian (+1 charm), politician (+1 wits), soldier (+1 might) with `origin_*` dialogue tags; damage types ballistic, energy, blunt, fire, radiation, embarrassment; level cap 10. It also announces deaths with an `entity:died` event.

## Systems: `systems/`

Each is an engine plugin that hooks the EventBus and keeps its saved state in `engine.state.eotw`. JS access is through `engine.eotw.*`.

| System | Content uses | JS |
|---|---|---|
| reputation | `{type:'rep', faction, amount}`; `rep('cinema')`, `friendly(f)`, `hostile(f)` | `rep.add`, `rep.get`, `rep.standing` |
| persuasion points | `{type:'pp', amount}`, `{type:'spendPP'}`; `pp()`; checks add `spentPP()` | `pp.add`, `pp.spend` |
| funny deaths | `content/death_lines.json`, template `meta.quips` | event `eotw:deathline` |
| banter | template `meta.banter`; `randomBanter(target)` | |
| synergy | template `meta.synergyTags`, `meta.supportPartner`; `supportRank(a, b)`, `comboReady(self)` | `synergy.rank`, `synergy.pairs` |
| shops | vendor `items` + `meta.shop {buyMult, sellMult, faction}`; `{type:'buy', item}`, `{type:'openShop'}`; `price()`, `canBuy()` | `shops.buy`, `.sell`, `.barter` |
| recruitment | ordinary `joinParty`; `partySize()`, `activeCount()` | `party.active`, `.activate`, `.bench`, `.swap` |
| travel | `content/travel.json` destinations; `{type:'travel', to}`; `here()`, `clues()`, `dead(id)` | `travel.destinations`, `.go` |

Rules worth knowing: reputation is -10..+10, hostile at -5 (vendors refuse), friendly at +5 (discounts, free rest). One persuasion point gives +2 to one Persuasion or Deceit roll. Allies who share a synergy tag get +1 to hit next to each other, bonded pairs also get edge, and support rank A unlocks Combo Strike. Eight party slots, four active; reserves skip fights and get half XP; late recruits start at 80% of the hero's XP.

## Files

- `content/*.json`: the game as engine modules (`core`, `companions`, `bunker`, `podium`, `reelsville`, `clickburg`, `fortbytes`, `lab`, `facility`, `travel`) plus `death_lines.json`.
- `index.js`: `createGame({ seed, difficulty = 'hard', heroClass })`.
- `bot.js`, `playthrough.js`: a bot that plays the whole game (`playGame(engine)`), copied from the Ashfall bot.
- `balance.js`: completion rate, where runs fail, deaths and final level per difficulty.
- `validate.js`: `src/core/Validate.js` over all content.
- `web/`: the browser player.
