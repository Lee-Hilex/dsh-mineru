# dsh-mineru — Agent Guide

## Plugin overview

Bundle-style DSH plugin that exposes MinerU document parsing to the model:
PDF/Word/PPT/Excel/HTML/images → structured Markdown. Two API modes, picked
automatically (or forced via the `mode` argument):

- **precision** — official mineru.net API v4, requires a MinerU token (≤200 MB,
  ≤200 pages, batch ≤200 URLs / ≤50 upload links, Zip output with `full.md` +
  JSON + optional docx/html/latex). A request asking for more than 200 pages is
  split by `page_ranges` automatically for **workspace PDFs** only (the local
  page count must be readable); URL sources, non-PDF formats and the tokenless
  Agent path stay single-request;
- **agent** — token-free Agent lightweight API v1 (≤10 MB, ≤20 pages, single
  file, Markdown-only).

Tools: `mineru_activate` (progressive bootstrap), `mineru_parse`,
`mineru_batch_parse`, `mineru_task`, plus the `mineru-tools` skill. The Web
profile also gets a settings card, tool-result cards and an HTTP surface under
`/plugin/mineru/*`.

## Key conventions

- **Bundle form**: `cordis.patch.yml` inserts one plugin row; `package.json`
  carries `dsh.bundle.patch`. No source patches to DSH staging.
- **Host half** (`lib/*.js`): plain ESM JavaScript, no build step. `node --check
  lib/*.js` is the syntax gate; `npm test` runs the vitest suite.
- **Browser half** (`lib/client.js`): single-file bundle registered through
  `window.__ModuleLoader__.load({ id: "dsh-mineru", factory })`. The `id` must
  stay `dsh-mineru` and the bundle must register — the host rejects clients
  that load without registering.
- **Settings**: two host seams, selected in `apply()` by feature detection:
  - DSH 0.1.5 (`typeof ctx.settings.register === 'function'`): register the
    `'mineru'` namespace through the legacy scope seam (`base: config`,
    `applies: 'live'`, `validate: validateConfig`) and read/write via the scope.
  - DSH 2.x (no `register` — calling it throws `TypeError` and aborts the whole
    activation): the card is derived from the exported `Config`, keyed by the
    profile entry id (`settingsNamespace(ctx)`), and only `meta.volatile` fields
    are offered. Every field is marked live with `live()` from `lib/config.js`,
    which prefers `.volatile()` and falls back to `.extra('volatile', true)` on
    schemastery < 3.18.4, because a profile can hoist an older copy. Live fields
    arrive in `apply(ctx, config)` as volatile references: read them through
    `plainConfig(config)` on every access (`state.getCfg()`), never once at load.
  Config resolves schema defaults < composition base < the profile entry patch;
  the MinerU token VALUE lives in DSH Credentials under `tokenCredential`
  (default `MINERU_API_TOKEN`), never in settings or composition files.
- **Peers**: the six `@deepseek-ai/dsh-*` host peers are `>=0.1.5-rc.1` with
  no upper bound (DSH evaluates them with `includePrerelease`, so future
  prereleases pass too); development host packages are pinned to `0.3.0-rc.2`.
  Test admission with the real `evaluatePluginCompatibility`
  from `dsh-app-boot`, because mocked services cannot validate installation.
- **Commits**: `<type>: <English description>`; docs ride with the code change
  in the same commit. See CONTRIBUTING.md and RELEASE.md (the release SOP is
  mandatory — version, CHANGELOG and bilingual README ship together).
- **Client theming**: emphasis/accents use
  `--dsw-alias-brand-primary-new-colorprimary-new-color` (brand blue in both
  themes). Never use `--dsw-alias-brand-primary` as a background or color — the
  platform binds it to near-black (light) / near-white (dark) *foreground*,
  which produced white-on-white buttons in dark mode (issue #3).
- **Client i18n**: all user-facing strings live in the `zh`/`en` dictionaries
  registered as `dsh-mineru` with `ctx.locale`; components read them through
  `T(key, vars)`. Fall back to the `zh` dict when the locale service is absent.

## File responsibilities

| File | Role |
|------|------|
| `lib/index.js` | Cordis entry: `name = 'mineru'`, `inject = ['tools','skills','settings','credentials']`, `Config` (Schemastery), `apply()` — resolves the live config and settings namespace, limiters, artifact store, tools/skill, HTTP surface |
| `lib/config.js` | `CONFIG_SCHEMA` (every field marked live), `live`, `plainConfig`, `unwrapField`, `DEFAULTS`, `validateConfig`, `resolveLoadConfig`, extension/language/model constants |
| `lib/mineru-client.js` | `MineruClient` (official v4 + agent v1, 429 retry, polling, download), `RateLimiter`, `DailyCounter`, `MineruError`, `resolveOptions`, `effectiveModelFor` |
| `lib/tools.js` | `defineTool` definitions: `buildActivateTool`, `buildParseTool`, `buildBatchTool`, `buildTaskTool`, `buildAgentTools`; `mineru_parse` splits an over-limit precision request (`planChunking` + `runChunkedParse`) and merges the chunks |
| `lib/page-ranges.js` | Pure `page_ranges` parsing, negative-index resolution and per-request split planning |
| `lib/pdf-pages.js` | Pure best-effort local PDF page count (page-tree `/Count`, `/Type /Page` leaves, deflate object streams); reports `pages: null` rather than guessing |
| `lib/chunk-merge.js` | Pure merge helpers: subset `page_idx` back to the original page, `full.md` stitching with a provenance line per chunk |
| `lib/run-state.js` | Pure chunk-resume state: composite cache key, `decideRunResume` (fresh/reuse/resume), spec-aligned chunk map, snapshot `.complete.json` read/write |
| `lib/skill.js` | `mineru-tools` skill content (model-facing usage guide, limits, error-code table) |
| `lib/artifacts.js` | Per-run artifact dirs under `<workspace>/.dsh-mineru/artifacts/`, metadata, HMAC-signed preview URLs, file-name/run-name sanitization |
| `lib/zip.js` | Dependency-free ZIP reader (STORED/DEFLATE, traversal-safe, byte caps) for MinerU result archives |
| `lib/anchors.js` | Pure page-anchored Markdown: maps a request-relative `page_idx` back to the original page (through the requested page list, so discrete `pageRanges` stay correct) and renders `content_list.json` into the opt-in `document.md`; also parses `pageRanges` specs |
| `lib/http.js` | Web host surface: `/plugin/mineru/config`, `/credential`, `/test-token`, `/test-agent`, `/artifacts/*` |
| `lib/client.js` | Browser bundle: settings section (`settings.section` + `settings.section.icon`), tool-result cards (`tool.call.toolview`), zh/en dictionaries; no `settings.plugins.tab` (slot removed in DSH 0.2.2-rc.3) |
| `tests/*.spec.js` | Vitest specs: most mock host services; `dsh-compat.spec.js` boots actual DSH 0.3.0-rc.2 services and loopback HTTP, `client.spec.js` exercises the browser factory in a VM, and `zero-quota-e2e.spec.js` runs the real client + orchestration against the fetch-level fake cloud |
| `tests/helpers/` | Test-only helpers: hand-built valid ZIP + minimal PDF + page-spec expansion (`zip.js`), and the fetch-injected fake cloud with call counters and fault injection (`fake-cloud.js`) |
| `tests/fixtures/real-bcgm-6p/` | Real MinerU `content_list.json` (6-page public-domain sample), pinned `expected-document.md` generated by this project's renderer, and provenance `NOTICE.md` for the byte-exact replay test |

## Commands

```sh
node --check lib/*.js     # syntax gate for every lib change
npm test                  # vitest run (npm install first)
npm run test:compat       # actual DSH 0.3.0-rc.2 Loader/settings/tools, no cloud quota
npm pack --dry-run        # preview the shipped tarball (26 files expected)
```

Release flow: RELEASE.md (version bump → CHANGELOG + bilingual README sync →
`npm pack` → local verification → English commit + tag `vX.Y.Z` + push →
GitHub Release → `npm publish`). npm publishing needs the account's EOTP
web-auth (non-interactive terminals cannot complete it — see RELEASE.md).

## Adding a new tool

1. Define it in `lib/tools.js` with `defineTool({ name, description,
   parameters, output: { schema, render }, timeoutMs, execute })`.
2. Honor `exec.signal` at every await point; map API errors to actionable
   `MineruError` codes (see `mineru-client.js`).
3. Register it in `buildAgentTools(state)` (or adjust the activation flow in
   `lib/index.js`); update the `mineru-tools` skill content in `lib/skill.js`
   and the tool tables in `README.md` / `README.zh.md` in the same commit.
4. Add a unit test under `tests/` for the pure logic (option resolution,
   error mapping, output rendering).

## MinerU API gotchas

- HTML files only work in precision mode and are force-pinned to
  `MinerU-HTML`; agent mode rejects `.html/.htm/.doc/.ppt/.xls`.
- `pageRanges` (precision) accepts comma-separated ranges and negative
  indexes like `"2--2"`; agent mode uses a single `pageRange` like `"1-10"`.
- Rate limits are enforced client-side too: submissions 50/min shared across
  submit endpoints, queries 1000/min, 5000 files/day (HTML ≤100/day);
  HTTP 429 is retried with `Retry-After` backoff.
- MinerU cannot fetch walled URLs (github/aws S3 etc.); local files are
  preferred — upload paths, never inline bytes, and reuse the workspace
  artifact store.
- Batch results may contain per-file failures; surface them per row instead of
  failing the whole call.

## Known traps

- `settingsNamespace()` no longer exists in `@deepseek-ai/dsh-settings` ≥0.1.5;
  the local `settingsNamespace(ctx)` helper resolves the profile entry id
  instead, and `'mineru'` is only its fallback.
- `ctx.settings.register` was removed in DSH 2.x. Calling it throws
  `TypeError: ctx.settings.register is not a function` **before** any tool or
  skill is registered, so the whole plugin goes dead — and because the client
  half still mounts, the settings card then fails with
  `Failed to execute 'json' on 'Response': Unexpected end of JSON input`
  (`/plugin/mineru/config` is not mounted, and the host answers unmounted routes
  with `404` and an empty body). Never re-introduce it.
- The client bundle must start by registering with
  `window.__ModuleLoader__.load` — a plain ESM bundle silently breaks the Web
  profile.
- `--dsw-alias-brand-primary` is a foreground token (near-black/near-white),
  not an accent — see the theming convention above.
- Keep the six `@deepseek-ai/dsh-*` peer ranges unbounded (`>=0.1.5-rc.1`) so
  the plugin is admitted on current and future DSH lines. DSH evaluates them
  with `includePrerelease`. New runtime lines still require integration
  validation against the real host packages.
- `settings.plugins.tab` was removed in DSH 0.2.2-rc.3; never re-register it.
  Keep the standalone `settings.section` + `settings.section.icon`
  registrations (they also surface the panel on the Plugins page).
- DSH 0.3 web routes default to `auth: "required"`; compatibility tests without
  the connection login register a `webserver/authorize` listener. The 0.3 test
  host also needs `dsh-tool-registry-native`, `dsh-session-store` +
  `dsh-session-data-persisted`, `profileContext.overlayPaths`, and
  `ctx.tools.getAll()` (replaces `schemas()`).
- DSH 0.2 derives settings from Config and does not call the legacy
  `register` validator. Keep range/name constraints in the schema too, and
  reject invalid HTTP patches before passing them to the settings service.
