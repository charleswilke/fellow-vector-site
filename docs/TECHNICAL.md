# Fellow Vector — Technical Notes

## Stack

- **Astro 7** — static site generator, no framework adapter needed
- **Pure CSS** — no Tailwind, no CSS modules, scoped styles in `.astro` files + `global.css`
- **TypeScript** — used in Astro component `<script>` blocks
- **Fonts** — WOFF2 files under `public/fonts/`. `BaseLayout.astro` preloads VT323 and Share Tech Mono. Instrument Serif and Besley load on demand.
- **Vercel** — auto-deploys on push to `main`

---

## Key Files

| File | Purpose |
|------|---------|
| `src/layouts/BaseLayout.astro` | HTML shell, all meta/OG tags, font loading, CRTIntro |
| `src/styles/global.css` | Design tokens, global resets, persistent CRT effects |
| `src/components/CRTIntro.astro` | Subtle first-visit navigation accent |
| `src/components/Nav.astro` | Fixed navigation with four equal-width tactile keys |
| `src/components/Footer.astro` | Footer with keyboard links, bulb artwork and email |

---

## CRT Intro Animation

`CRTIntro.astro` adds a silent, 2.2-second phosphor sweep beneath the navigation.
Content stays visible and interactive throughout the sweep.

- Plays once per 30 days: `localStorage` key `fv_intro_seen` holds an expiry timestamp.
- Existing expiry timestamps from the old intro remain valid.
- Skipped on `/book` and under `prefers-reduced-motion`, even with `?intro`.
- `?intro` replays the accent elsewhere for review. The old audio variants are no longer used.
- Storage failures never block the page; the accent can run without persistence.
- The animation attribute is removed after 2.3 seconds.

---

## Persistent CRT Overlays

`body::before` (vignette) and `body::after` (scanlines) are `position: fixed` overlays.
They sit at z-index 9000–9001, above page content, and do not intercept input.
Scanlines are one pixel tall at four-pixel intervals, at 4.5% opacity. The fixed
`.crt-glass` layer sits behind the content at z-index 0 and supplies static window
reflections. Main content and footer sit at z-index 1.

The shared `--nav-height` token controls main-content padding, sticky sidebars, and
anchor offsets. The header stays 88px high at every width. At 640px and below,
a native `<details>` menu opens a floating two-by-two keyboard tray. Closed links
are excluded from keyboard navigation by the disclosure element. Escape returns
focus to its summary; outside presses, link activation, keyboard focus leaving
the menu, and breakpoint changes close the tray. Reduced motion skips rollout.
Ordinary mobile link activation waits 85ms before closing and navigating so its
key animation remains visible. Modified clicks and alternate link targets retain
native navigation, and reduced motion skips the delay. Closing the menu cancels
any pending delayed navigation.

**iOS safe area:** The overlays use explicit `top/left/right/bottom` instead of `inset`
and `bottom: env(safe-area-inset-bottom, 0)` to prevent a gap at the bottom on iPhone.
The meta viewport tag uses `viewport-fit=cover` to enable safe area support.

---

## RSS Feed

`SubstackFeed.astro` loads `/api/feed` and renders full reading cards on Writing or
compact paper notes on About. Styles live in `src/styles/feed.css` because the
post markup is created at runtime. Loading and error states preserve an archive
link; hidden states must remain hidden despite the list's flex/grid styling.

In production, Vercel runs `api/feed.js`. The `local-feed-preview` Astro integration
in `astro.config.mjs` adapts that same handler to the local dev server. It runs only
in the dev-server setup hook and uses the same upstream RSS, parser, and reader links.

## Throw More Clay Interest List

`/clay` is the series page and `/clay/interest` collects interest while seats aren't on sale.
At 860px and below the form comes before the brief and previews. The form is first
in the markup so the tab order follows the mobile layout.

The page sends JSON to `POST /api/interest`. The Vercel Function validates the
fields, rejects a filled `website` trap and forwards only the three answers to the
existing Google Form. The server requests English and checks for Google's default
“Your response has been recorded.” message. Keep the default confirmation text.
A changed message, a closed form, a redirect or a timeout leaves the fields intact
and offers email as a fallback. A timeout can happen after Google accepts a response.
There are no automatic retries. The function logs no answers and needs no credentials.

Without JavaScript, native validation and a direct POST display Google's own result.
The form URL and field IDs in `src/data/clay-form.js` serve both paths. Recheck the
IDs against the public form after editing its questions. Keep the form open to anyone
without sign-in or automatic email collection.

`npm run dev` runs the same function and sends real submissions. The static preview
doesn't run functions. Use `npm test` for offline tests with simulated responses.

The series page emits an EducationEvent with three subevents from
`src/data/clay-evenings.ts`. Check the UTC offset, capacity, price and dates when
scheduling a new cohort. The January sessions use Central Standard Time (UTC−06).

## Image Backgrounds

Use responsive `Image` elements for section art and `getImage` for CSS textures.
The homepage note switches to a small-screen label via `picture`. The Clay receipt
uses two resolutions in `image-set()` and stretches only the paper between its edges.
The About portrait's clipped bands share the photo's `srcset` and `sizes`.

For CTA sections that butt up against the footer: remove `margin-top` from `#site-footer`
in `Footer.astro`. The footer's `border-top` handles visual separation.

---

## Adding a New Page

1. Create `src/pages/[name].astro`
2. Import and use `BaseLayout` with `title` and `description` props
3. Follow the page hero pattern (see `DESIGN.md`)
4. Add shared navigation links to `src/data/nav-links.ts` when appropriate.
5. Run `npm run check`.

---

## Automated checks

`npm run check` builds the site, checks local links and fragments in the generated
HTML, measures every built image and runs the signup tests. GitHub Actions runs
the same command on pushes and pull requests. The per-file ceiling is 200 KiB.
Tighter budgets for the Clay receipt, faceplate, wheel texture and mobile label
live in `scripts/check-site.mjs`. Check the artwork at phone and desktop widths
before changing a limit.

## Deployment

Vercel is connected to the GitHub repo `charleswilke/fellow-vector-site`.
Every push to `main` triggers an automatic redeploy. No manual deploy steps needed.

Custom domain: `fellowvector.com` (registered at GoDaddy)
DNS: A record → `76.76.21.21`, CNAME `www` → `cname.vercel-dns.com`

---

## Known Gotchas

- **Don't combine `filter` and `transform` in the same CSS keyframe animation** — iOS WebKit
  will either skip the animation or leave the element in a broken state.
- **`animationend` is unreliable on iOS** — always add a timeout fallback.
- **The `scripts/og-template.html` file is not deployed** — it's a dev utility for
  regenerating the OG image. It's safe to ignore in production.
- **CRLF warnings on commit** — normal on Windows, harmless. Git is configured to handle
  line ending conversion automatically.
