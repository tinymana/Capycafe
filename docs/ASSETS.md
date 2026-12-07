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

Fonts: Lilita One and Nunito (SIL OFL), bundled through `@fontsource`.

## Audio

All supplied by the CD and processed by `python3 scripts/prepare-audio.py <folder of downloads>` (needs ffmpeg). Sound effects keep every take (the game plays a random one, never the same twice in a row), are trimmed, levelled to the same peak and saved as mono 96 kbps. Songs are re-encoded to 128 kbps stereo at matched loudness, with trailing silence cut so they loop cleanly.

| Game sound | ElevenLabs file | Takes | Plays when |
| --- | --- | --- | --- |
| `tap` | Soft bubbly pop | 4 | Buttons, tabs, picking up a drink |
| `fruit_drop` / `ice_drop` | Juicy piece of fruit / Two ice cubes | 3 / 4 | Adding fruit / ice to the blender |
| `fruit_remove` | Quick cartoon pluck | 4 | Taking an ingredient out, Clear |
| `blend` | Countertop smoothie | 4 | Blend |
| `drink_ready` | Cheerful sparkle chime | 4 | A smoothie lands in the pickup tray |
| `customer_arrive` | Small shell wind chime | 4 | A new customer walks up |
| `greet` | Friendly two-note ukulele | 4 | Greeting a customer |
| `tip_coins` | Handful of small gold coins | 4 | Serving a drink (tips) |
| `oops` | Gentle friendly boop | 4 | Wrong recipe, wrong customer |
| `bell` | Small brass service bell | 4 | Your partner rings the bell |
| `partner_join` | Happy door chime | 4 | Your partner joins the co-op room |
| `pause` | Soft descending two-note | 4 | Co-op shift pauses for a reconnect |
| `shift_complete` | Short celebratory fanfare | 4 | Shift done |
| `buy` / `equip` | Cash register / Soft wooden thunk | 4 / 4 | Buying / putting out décor |
| `amb_beach` | Tropical beach cafe (take 3, made into a seamless loop) | 1 | Quietly under shifts and decorating (follows the sound switch) |

If a recording can't load, a small synthesized version plays instead.

| Song | Suno file | Screens |
| --- | --- | --- |
| `music/theme.mp3` | Capy Café (vocal theme) | Main menu, results |
| `music/shift.mp3` | Tropical Cafe Groove | Shifts (solo and co-op) |
| `music/decorate.mp3` | Lazy Afternoon | Decorate Café |
| `music/lobby.mp3` | Patiently Plucking | Play With Friends, co-op lobby, connecting |

Music and sound effects have separate switches (🎵 and 🔊), saved on the device.

## Website (`site/assets/`)

Screenshots (`blend`, `serve`, `decorate`, `coop`, `lobby`, `phones`) are taken from the real game by `npm run site:shots` and framed by `tools/site-compose.py`. `hero.webp` is the customer-queue promo with its painted logo cropped off. Ingredient and cup drawings in `menu/` come from the game's art kit (`npx tsx tools/export-svgs.ts`). `tinymana.webp` is the official Tiny Mana Studios logo, the same file Capy Kart uses. Fonts are bundled, so the site loads nothing from other sites.
