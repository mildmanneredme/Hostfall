# A-T8: post chain

Shots are `npm run shots -- --zoom close,battle --factions kilnborn,skein --soldiers 3000` on software GL (emulated: same pixels as a GPU up to filtering, timings are not device timings). `close-<preset>.jpg` and `battle-<preset>.jpg` for Low, Medium and High.

## What it is
- **Low**: no post pass, no render target. Tone mapping (ACES) is in the materials, as before. Low has no grade (the grade lives in the post pass).
- **Medium** (`render/post/postPipeline.ts`): the scene goes to one multisampled HDR target; a quarter-resolution buffer takes the bright pixels (13 taps with a soft knee, so the wide kernel is the blur); one combined pass tone maps, applies the split-tone grade, adds the bloom, vignettes and encodes to sRGB. Two full-screen triangles per frame. Bloom threshold is 1.0 in HDR, so only emissives (embers, furnace glow) and sun glints bloom.
- **High** (`render/post/highChain.ts`): scene render into a multisampled HDR target with a depth texture, GTAO from that depth (normals are rebuilt from depth, so the units' own shaders never meet an override material), bloom, the same grade as Medium as a shader pass, SMAA on the encoded result. Built on three's post-processing addons.
- **Lazy load**: the High chain and the addons are a dynamic `import()` in `render/stage.ts`, split into their own chunk (`vite.config.ts` keeps them out of the `three` and `engine` groups). Until the chunk arrives the frame goes through Medium's pass, then the chain replaces it. `stage.postReady()` resolves when the final path is in place; the bench waits for it so High is measured with the chain.
- **Grade as data**: `grade` in the light preset (cool shadows, warm highlights, saturation 1.08, vignette 0.4). Bloom strength is per quality preset (Medium 0.12, High 0.35).
- **Scene budgets exclude the post passes**: each pipeline reports the draws it added (`overhead`), so `stats()` reads the same terrain and soldier numbers on every preset.
- **Debug counter**: `stage.postPasses()` is 0 on Low, 2 on Medium, 20 on High (render, mark, GTAO 3, bloom 12, grade, SMAA 3). e2e `post.spec.ts` checks it per preset, and that Low and Medium never request the High chunk.

## Bundle
| | Gzipped |
| --- | --- |
| Entry (budget 250 KB) | 190.7 KB (was 184 KB after A-T5; the rest of the growth is A-T9 and the Medium bloom) |
| `highChain` chunk (High only) | 50.4 KB |

## Numbers (emulated, software GL, about 20% noise; triangles are exact)
| Scene | Calls | Triangles (max) | Budget |
| --- | --- | --- | --- |
| pan Medium, Compact | 20 | 474k | 600k |
| clash Medium Close, 2,000 soldiers | 14 | 152k | 600k |
| pan Low | 15 | 171k | 300k |
| pan High | 20 | 572k | none |

Frame times on software GL (Medium 314 ms, High 1,001 ms in `pan`) only show the relative cost of the chain on a CPU rasteriser. They are not device timings.

## Not done / needs a device
- Optional ink outline and tilt-shift: not built (they would need to show under 0.5 ms on the desktop reference first).
- GTAO radius, bloom strength and the grade are first passes by eye. High's GTAO is subtle in these shots; it needs a GPU to judge at full resolution.
- Real-device cost of the High chain (GTAO, 12 bloom passes at full resolution on a 2x display) is unmeasured.
- Low has no grade, by design (no post pass).
