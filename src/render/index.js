// Renderers: views that draw a *scene* (plain data) on a <canvas>.
// Kept out of src/index.js so the engine core stays free of DOM code.
export { AsciiRenderer } from './AsciiRenderer.js';
export { IsoRenderer } from './IsoRenderer.js';
export { sceneFromEngine, sceneFromMapSpec, entityKind } from './scene.js';
export * from './iso.js';
export { drawModel, MODEL_PRESETS, SHAPES, PATTERNS, normalizeShape, defaultModel } from './model.js';
