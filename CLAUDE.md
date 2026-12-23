# CLAUDE.md — Personalised Meal Planner by Apurv

## Project overview
- Personalized 7-day AI meal planner for adults
- Collects age, gender, height, weight, activity level, goal → calculates BMR & TDEE (Mifflin-St Jeor)
- User picks diet type (vegetarian/vegan/non-veg), meat exclusions, allergies, and 1–3 favorite cuisines
- Calls Claude API (Haiku 4.5) to generate a full 7-day meal plan with recipes, ingredients, instructions, and macros
- Users can download the plan as a PDF (jsPDF via CDN)
- Pure HTML/CSS/JS — single file: `index.html`
- No framework, no build step, no npm

## Live URL
- **https://meals.apurvchaturvedi.me** (custom subdomain, primary)
- Fallback: https://mealplanner-ai.netlify.app (redirects to primary)
- DNS: CNAME `meals` → `mealplanner-ai.netlify.app` at Squarespace Domains; HTTPS via Netlify Let's Encrypt (auto-renews)
- Hosted on Netlify, connected to GitHub for auto-deploy on push

## GitHub
- Repo: https://github.com/Apurv-Chaturvedi/AI-Health
- Branch: `main`
- Push to main → Netlify auto-deploys within ~30 seconds

## Deploy process
- Netlify is linked to GitHub repo (set up via app.netlify.com → Link to Git)
- Any `git push` to `main` triggers automatic redeploy
- Manual deploy via Netlify API (zip upload) also works for static files but does NOT process serverless functions

## Architecture
```
AI Health/
├── index.html                       # Entire frontend (HTML + CSS + JS inline)
├── netlify.toml                     # Netlify config — functions dir
├── _headers                         # Content-Type + X-Frame-Options for iframe embedding
├── netlify/
│   └── edge-functions/
│       └── generate.js              # Edge function — streams Claude API response to client
└── CLAUDE.md
```

## Email gate (lead capture) — added 2026-12
- Results show Day 1 + BMR/TDEE free; days 2–7 tabs and the PDF button are locked (🔒) until an email is entered
- Submits via fetch (urlencoded POST to `/`) to **Netlify Forms**, form name `meal-plan-lead`
- Hidden static `<form data-netlify="true">` at the bottom of `index.html` defines the fields so Netlify detects the form at deploy
- **Form detection must be enabled** in Netlify: Site configuration → Forms → Enable form detection, then redeploy
- Fields stored: email, marketing_consent (yes/no — optional tickbox, unticked by default), goal, diet, cuisines, source (embed/direct + referrer)
- Never stored: height, weight, age (health data — keep it out)
- Honeypot field `bot-field` (`netlify-honeypot`) drops bot submissions
- Unlock remembered per browser in localStorage (`mp_unlocked`)
- After unlock: coaching CTA linking to `COACH_URL` (https://apurvchaturvedi.me/coach, `target=_top` so it escapes iframes). Set `COACH_URL = ''` to hide it
- `PRIVACY_URL` constant: set it to show a privacy-notice link under the form
- Only email people who ticked marketing_consent = yes

## Edge function (API proxy)
- **Security (2026-12):** the client sends only `{ profile: {...} }`; the prompt, model and max_tokens are fixed server-side. Inputs are whitelisted/range-checked (400 on anything else)
- Origin allowlist: meals.apurvchaturvedi.me, apurvchaturvedi.me, mealplanner-ai.netlify.app (+ deploy previews), localhost — others get 403
- Best-effort rate limit: 5 plans/hour per IP (in-memory per edge isolate, not global). Real cost ceiling = monthly spend limit in the Anthropic console
- `netlify/edge-functions/generate.js` — Netlify Edge Function (Deno runtime), true streaming
- Replaces the old `netlify/functions/generate.mjs` (regular functions had 10s timeout that cut responses)
- Anthropic API key accessed via `Deno.env.get('ANTHROPIC_API_KEY')`
- Client calls `/.netlify/functions/generate` — routed via `export const config = { path: '...' }`
- No npm dependencies — uses native Deno fetch and Web Streams API
- Calls Anthropic with `stream: true` → reads SSE events → extracts `text_delta` chunks → pipes plain text to client
- Frontend reads complete response with `await res.text()` then parses JSON
- Edge functions run at CDN edge nodes with no meaningful timeout ceiling for streaming

## API / AI
- Provider: **Anthropic Claude** (console.anthropic.com) — paid tier, $20 credits
- Model: `claude-haiku-4-5` (~$0.015 per meal plan request)
- Endpoint: `https://api.anthropic.com/v1/messages`
- Key stored in: Netlify env var `ANTHROPIC_API_KEY` (site: 6add3a7d-a920-4abd-ae5a-d0a9770738f3)
- Key format: `sk-ant-...`
- `max_tokens`: 8192 (full 7-day plan needs this — 4096 causes truncated JSON)

## BMR / TDEE logic
- Formula: Mifflin-St Jeor
  - Male:   `(10 × kg) + (6.25 × cm) - (5 × age) + 5`
  - Female: `(10 × kg) + (6.25 × cm) - (5 × age) - 161`
  - Other:  `(10 × kg) + (6.25 × cm) - (5 × age) - 78`
- Activity multipliers: sedentary 1.2, light 1.375, moderate 1.55, very 1.725
- Goals:
  - Maintain: TDEE
  - Lose weight: TDEE − 300 cal (sustainable deficit, ~0.3 kg/week)
  - Build muscle: TDEE + 300 cal
- TDEE caveat shown on results: estimates vary ±200–300 cal

## Brand (rebrand 2026-12)
- Styled in Apurv's brand, matching apurvchaturvedi.me: ivory ground, forest accent, rust for one phrase per headline, brass for small rules
- Fonts from Google Fonts: Newsreader (headlines), Hanken Grotesk (body), IBM Plex Mono (labels and numbers)
- Colour tokens are CSS custom properties at the top of `<style>`, with a dark theme (prefers-color-scheme or `data-theme="dark"`)
- Square corners (2px), hairlines not shadows, no emoji as icons (cuisines are numbered, locks and expanders are inline line icons)
- Peace-sign mark is an inline SVG `<symbol id="peace">`; the favicon is the seal (ivory hand on a forest circle) as a data URI
- Copy is in Apurv's voice, British spelling; BMR/TDEE are labelled "At rest" / "With activity" / "Your target"
- `PREVIEW` constant must stay `false` here. It is `true` only in the private claude.ai preview copy (sample plan, nothing sent)

## App header
- Displays as: peace mark + `Apurv Chaturvedi` (top-left, sticky)
- Tagline: `Meal planner` (top-right, mono label; hidden on phones)

## 4-step UI flow
1. **Profile** — age, gender, height (ft/in or cm), weight (lbs or kg), activity level, goal
2. **Diet** — vegetarian / vegan / non-veg; meat exclusions; allergies
3. **Cuisines** — pick 1–3 from 12 options (previously required exactly 3)
4. **Results** — loading state → 7-day plan with day tabs, macro summary, expandable meal cards, PDF download

## Cuisine selection
- Min 1, max 3 cuisines — user can proceed with just 1 selected
- Cards lock (greyed out) once 3 are selected
- Cards show a mono number (01–12) and the name; no emoji or flags (flag emojis render as country codes on Windows/Chrome/Edge)

## PDF download
- Uses jsPDF loaded via CDN (`https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js`)
- Generates multi-page A4 PDF client-side
- Includes: profile summary, all 7 days, per-day macros, all meals with ingredients + instructions
- Styled in brand colours (forest header band, Times for headings as the nearest built-in serif); filename `Apurv-Chaturvedi-7-day-meal-plan.pdf`
- Footer shows site URL and page numbers
- All text passed through `safe()` helper to strip non-Latin-1 chars (emojis) — jsPDF Helvetica font only supports U+0000–U+00FF; emojis throw in Chrome/Edge
- Uses blob URL + synchronous `a.click()` — avoids jsPDF's internal `setTimeout` which loses user gesture context in Chrome
- `URL.revokeObjectURL` delayed 2s so browser has time to start download
- Old Edge: `navigator.msSaveBlob` fallback

## PDF in Notion / sandboxed iframes
- Notion sandboxes embeds without `allow-downloads` — file downloads are blocked by the browser
- When iframe is detected (`window.self !== window.top`), button label changes to "↗ View PDF in new tab"
- Clicking opens the PDF as a blob URL in a new browser tab — user saves with Ctrl+S / Cmd+S
- Nothing can be done to force a download from inside Notion — this is Notion's policy

## Embedding in Notion / Super
- Notion: type `/embed` → paste `https://meals.apurvchaturvedi.me`
- `_headers` file sets `X-Frame-Options: ALLOWALL` and `Content-Security-Policy: frame-ancestors *`
- `Content-Type: text/html` is also forced via `_headers` (required — Netlify zip deploys defaulted to text/plain)

## Netlify account details
- Account slug: `apurv-chaturvedi29`
- Site ID: `6add3a7d-a920-4abd-ae5a-d0a9770738f3`
- Personal access token: stored in chat history (regenerate at app.netlify.com → User settings → Applications)
- Local project linked to Netlify site via `npx netlify-cli link --id 6add3a7d-a920-4abd-ae5a-d0a9770738f3`
- Netlify CLI available via `npx netlify-cli` (no global install needed)
- To set env vars from terminal: `npx netlify-cli env:set KEY value`
- To redeploy from terminal: `npx netlify-cli deploy --prod --build false`

## Provider migration history
| Date | Provider | Model | Reason |
|------|----------|-------|--------|
| Launch | Gemini API | — | Free tier had 0 quota on this Google account — abandoned |
| Early | Groq | llama-3.3-70b-versatile | Free tier (14,400 req/day) hit limit quickly from testers |
| 2026-06-29 | **Anthropic Claude** | claude-haiku-4-5 | Switched to paid tier ($20 credits, ~$0.015/request) — no daily cap |

## Gotchas
- Gemini API (all `AQ.` format keys) had limit: 0 on free tier for this Google account — switched to Groq
- Groq free tier (14,400 req/day) was exhausted by early testers — switched to Claude paid tier
- Netlify zip deploy API does NOT process serverless functions — must use Git-connected deploy OR `npx netlify-cli deploy --prod`
- GitHub push protection blocks commits containing API keys — never hardcode keys in source
- jsPDF CDN must be loaded before the `<script>` block that calls `window.jspdf`
- `timeout = 26` under `[functions]` in netlify.toml is INVALID syntax — caused 502 on all requests; removed
- Regular Netlify functions (v1 and v2) are buffered by CDN and cut off at 10s free-plan timeout — use Edge Functions for streaming
- Edge functions use Deno: `Deno.env.get('KEY')` not `process.env.KEY`
- `export const config = { path: '/.netlify/functions/generate' }` routes edge function to the regular functions URL path
- jsPDF only supports Latin-1 (U+0000–U+00FF) with default fonts — emojis in meal text throw in Chrome/Edge; strip with `safe()` before `doc.text()`
- jsPDF's `doc.save()` uses `setTimeout(() => a.click(), 0)` internally — loses user gesture context in Chrome; use blob URL + direct synchronous click instead
- Flag emojis don't render on Windows (Chrome/Edge) — show as two-letter codes (IN, GR); use food emojis instead
- Notion sandboxes iframes without `allow-downloads`; downloads silently blocked — detect with `window.self !== window.top` and open blob URL in new tab
- After adding a new Netlify env var, must trigger a redeploy for it to take effect
- `max_tokens: 4096` truncates a full 7-day plan mid-JSON — use 8192

## Code style
- Everything inline in `index.html` — `<style>` and `<script>` tags, no external files except jsPDF CDN
- No frameworks, no npm, no build step
- CSS custom properties for all colors/radii/shadows
- Validate all inputs before proceeding to next step; show inline error messages
- Round BMR/TDEE to whole numbers with `.toLocaleString()` for display
