# Asset map

The source art (supplied, unmodified) is in `art/source/`. The web versions are generated into `public/assets/` by `python3 scripts/prepare-art.py` (needs Pillow). Re-run it after replacing any source file.

| Web asset | From | Used for | If missing |
| --- | --- | --- | --- |
| `title-plate.jpg` | `start-screen-concept.png`, left part only (no painted buttons or logo) | Main menu background. The buttons and logo are live HTML on top | Turquoise→pink gradient |
| `logo.webp`, `logo.png` | `logo-transparent.png` | Main menu logo | "Capy Café" in the display font |
| `results-plate.jpg` | `promo-sunset-cheers.png`, painted logo cropped out | Results screen | Sky gradient |
| `loading-plate.jpg` | `promo-blender-splash.png`, painted logo cropped out | Connecting / co-op / status screens | Sky gradient |
| `staff-capy.webp`, `staff-partner.webp` | **Capy Kart 3D capybara**, rendered by `npm run art:capys` | Capy and his partner behind the counter in the café scene (Capy shakes along while blending) | Empty counter |
| `avatar-capy.webp`, `avatar-partner.webp` | **Capy Kart 3D capybara** head shots | Station tabs, co-op seats, partner bar | Blue / peach circle with "C" |
| `avatar-dottie.webp` | `promo-blend-serve-decorate.png` (duck) | Customer Dottie | Yellow circle with "D" |
| `avatar-shelly.webp` | `promo-customer-queue.png` (turtle) | Customer Shelly | Green circle with "S" |
| `avatar-bunbun.webp` | `promo-customer-queue.png` (bunny) | Customer Bun-Bun | Pink circle with "B" |
| `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `apple-touch-icon.png` | **Capy Kart 3D capybara** on turquoise | Home-screen app icon (`manifest.webmanifest`) | — |
| `og-image.jpg` | promo | Link previews | — |

**Capy Kart capys.** `tools/capy-render/capy3d/` is a copy of Capy Kart's capybara model (`tinymana/capykart` `src/render/capy.ts`, `patterns.ts`, `materials.ts`, and the look types), the same way Capy Fish shares it. `tools/capy-render/render.ts` dresses it as the café capys: Capy in the red hibiscus shirt with black angular shades, gold chain and a teal apron, and his partner with a coral bow, yellow hibiscus and coral apron. `npm run art:capys` renders the pictures in headless Chrome, so the game ships small WebP images and no 3D engine. If the Capy Kart model changes, copy the files again and re-run the command.

The café stand, ingredients, cups, coins and all décor items are drawn in code (`src/art.ts`) in a low-poly style that matches the promo art. They never go missing, and the décor slots can later be swapped for painted art.

Placeholder names in the game, which can be changed in `shared/data.ts`: customers **Dottie** (duck), **Shelly** (turtle) and **Bun-Bun** (bunny). The six recipes are Berry Mango Splash, Strawberry Sunrise, Mango Tango, Banana Breeze, Piña Cooler and Coco Berry Cloud.

Fonts: Lilita One and Nunito (SIL OFL), bundled through `@fontsource`. Sound effects are synthesized live with Web Audio, so there are no audio files.
