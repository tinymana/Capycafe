# Asset map

The source art (supplied, unmodified) is in `art/source/`. The web versions are generated into `public/assets/` by `python3 scripts/prepare-art.py` (needs Pillow). Re-run it after replacing any source file.

| Web asset | From | Used for | If missing |
| --- | --- | --- | --- |
| `title-plate.jpg` | `start-screen-concept.png`, left part only (no painted buttons or logo) | Main menu background. The buttons and logo are live HTML on top | Turquoise→pink gradient |
| `logo.webp`, `logo.png` | `logo-transparent.png` | Main menu logo | "Capy Café" in the display font |
| `results-plate.jpg` | `promo-sunset-cheers.png`, painted logo cropped out | Results screen | Sky gradient |
| `loading-plate.jpg` | `promo-blender-splash.png`, painted logo cropped out | Connecting / co-op / status screens | Sky gradient |
| `avatar-capy.webp` | start-screen concept | Blender station | Brown circle with "C" |
| `avatar-partner.webp` | start-screen concept (coral bow) | Counter station | Coral circle with "C" |
| `avatar-dottie.webp` | `promo-blend-serve-decorate.png` (duck) | Customer Dottie | Yellow circle with "D" |
| `avatar-shelly.webp` | `promo-customer-queue.png` (turtle) | Customer Shelly | Green circle with "S" |
| `avatar-bunbun.webp` | `promo-customer-queue.png` (bunny) | Customer Bun-Bun | Pink circle with "B" |
| `og-image.jpg`, `icon-192.png`, `apple-touch-icon.png` | promo / logo / Capy | Link previews and home-screen icon | — |

The café stand, ingredients, cups, coins and all décor items are drawn in code (`src/art.ts`) in a low-poly style that matches the promo art. They never go missing, and the décor slots can later be swapped for painted art.

Placeholder names in the game, which can be changed in `shared/data.ts`: customers **Dottie** (duck), **Shelly** (turtle) and **Bun-Bun** (bunny). The six recipes are Berry Mango Splash, Strawberry Sunrise, Mango Tango, Banana Breeze, Piña Cooler and Coco Berry Cloud.

Fonts: Lilita One and Nunito (SIL OFL), bundled through `@fontsource`. Sound effects are synthesized live with Web Audio, so there are no audio files.
