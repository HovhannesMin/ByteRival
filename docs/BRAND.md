# Auriqade brand guidelines

Auriqade combines **Aura**, **IQ**, and **Academy**. The wordmark reads **auriqade.** The primary line is **A New Dimension of Learning**. Brand copy also includes **Intelligence Through Education**, **Think Without Boundaries.**, and **Learn. Play. Code. Grow.**

## Neural Network identity

The mark uses the approved hexagon, six nodes, crossing connections, rounded coding module and angle brackets with a slash. Use the horizontal lockup for navigation, stacked for centered compositions, the isolated symbol where space is limited, and the simplified favicon at 16–32 px. Use the light-surface or dark-surface variant for contrast. Keep an outer margin at least one node diameter wide. The monospace-inspired path wordmark is original lettering and stays sharp without a font download.

The complete kit is in [public/brand](../public/brand). It includes SVG artwork, ICO/favicon SVG, 192- and 512-pixel application icons, and a 1200 × 630 social preview. Use `node scripts/build-brand-assets.mjs` to recreate the generated brand and course art.

## Aurora Experience

| Role | Light | Dark |
| --- | --- | --- |
| Background / secondary | `#F5F3FF` / `#EBE8FA` | `#131326` / `#1A1B32` |
| Surface / elevated | `#FFFFFF` / `#FFFFFF` | `#22233D` / `#2D2F4D` |
| Primary / secondary accent | `#6356B7` / `#A73973` | `#A3B5FF` / `#FF91BF` |
| Neural mint | `#167A63` | `#75E9C7` |
| Text / secondary / muted | `#252342` / `#555572` / `#676985` | `#F4F0FF` / `#B9BAD3` / `#A4A7C4` |
| Border | `#DCD9EF` | `#393B58` |

Use spacing, labels, icons, and focus outlines to reinforce semantic color. Staff surfaces prioritize readable tables, charts, and fields. Aurora ribbons and connected nodes identify the landing, join, live scenes, and celebration surfaces. Keep the canonical answer colors and symbols tied to the supplied answer identity. Rank remains visible alongside medal color.

DM Sans for interface text and Space Grotesk for display and numbers are bundled from the existing Fontsource packages. Noto Sans Armenian is self-hosted and used for Armenian glyphs, including translated headings and form labels. Code uses the existing monospaced rendering. System, Light, and Dark persist browser-locally. Saved room colors still tint live scenes in either interface mode.

Controls use 150 ms transitions, dialogs approximately 230 ms, and scene entrances approximately 360 ms. The logo draws once and settles. Background artwork is static, and podium confetti is finite. The OS reduced-motion setting and existing in-app reduction controls constrain motion.

## Asset provenance

| Asset | Provenance and distribution |
| --- | --- |
| Neural Network symbol, wordmark, Aurora field and spark, social card, course illustrations | Original vector artwork authored in this release from the owner-supplied geometry and visual brief. Reproducible from `scripts/build-brand-assets.mjs`. |
| DM Sans, Space Grotesk | Existing local Fontsource packages, including the upstream SIL OFL license files. |
| Noto Sans Armenian | [Noto Project via Google Fonts](https://github.com/google/fonts/tree/main/ofl/notosansarmenian). [Bundled SIL Open Font License](../public/brand/fonts/OFL-Noto-Sans-Armenian.txt). |
| Interface icons | Existing Lucide dependency under its upstream ISC license. |
| Characters | Existing original legacy vectors and MIT-licensed Microsoft Fluent PNGs. The files, IDs, and mappings are unchanged. The [existing provenance note](../public/assets/emoji/SOURCE.md) records the 44 selectable assets and reserved ID. |
| Audio and lecturer uploads | Existing synthesized audio and privately stored lecturer media. Lecturer-provided assets retain their original ownership. |

Originality is part of review. New assets use Auriqade geometry, local authoring and typography. External design screenshots, proprietary emoji packs and independent product artwork are excluded.
