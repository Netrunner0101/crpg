/** The game's own saved state lives in engine.state.eotw, so save()/load() keep it. */
export function gameState(engine) {
  return (engine.state.eotw ??= {});
}

/** The engine's `eotw` API object that every system adds to. */
export function api(engine) {
  return (engine.eotw ??= {});
}
