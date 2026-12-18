# Working on Selfnote

## Development workflow (required for every feature or bugfix)

1. Analyze the problem first.
2. Check GitHub for an existing issue; if there is none, open one.
3. Write a short design/architecture for the change and post it as a comment on the issue.
4. Do the work on a branch. The PR description must reference the issue with "Closes #N"
   so the issue closes automatically on merge.
5. Before merging, launch an agent to review the changes (the code-review skill) and
   address its findings.
6. Merge the PR (merge commit, matching repo history). The issue closes with it.

## Style rules

- Never add "Co-Authored-By: Claude" trailers to commits.
- Never add "Generated with Claude Code" footers or session links to PR descriptions.
- No em dashes anywhere: user-facing copy, commits, PRs, issues, code comments.

## Repo facts

- Monorepo: pnpm + Turborepo (TS: apps/web, apps/mobile, apps/desktop, apps/website,
  packages/*, tools/mcp-server) and a Cargo workspace (server/api, server/sync, operator).
- Deploys go to the homelab k3s cluster (namespace selfnote) as linux/amd64 images in
  registry.fulvio.dev/selfnote/*. A merge to main builds the images it changed inside the
  cluster and pushes them as sha-<short> and latest (.github/workflows/release-images.yml,
  deploy/ci/README.md). The website rolls itself from that run; api, sync and web are
  rolled by hand with kubectl set image to the sha tag. The cluster is the source of
  truth for image tags (deploy/homelab/*.yaml are scrubbed examples).
- Do not roll selfnote-api while an AI bulk-label job is running (the job is in-memory);
  check for a claude process in the api pod first.
- The API runs sqlx migrations from server/migrations on boot.
- Typechecks: `pnpm typecheck` in apps/web and packages/editor, `npx tsc --noEmit` in
  apps/mobile and tools/mcp-server, `cargo build -p selfnote-api` for the server.
- tools/kobo-selfnote is a Go module of its own (Kobo highlights to the ingest endpoint),
  in neither workspace and in no image. `make test` there; no CI job runs it. Its user
  guide is apps/website/docs/kobo.html, so change both together.
- apps/mobile/src/editor/editorHtml.ts is one big template literal holding a whole JS
  program, so tsc cannot see a syntax error inside it, and an unescaped backtick in a
  comment truncates the document silently. After touching it, run
  `node scripts/check-editor-html.mjs` in apps/mobile.
- Design tokens live in packages/core/tokens.json. Web styles.css, the website site.css,
  mobile theme.ts, the WebView editor (editorHtml.ts), the e-reader theme.ts and
  packages/reader/build.mjs each keep a copy; change tokens.json first and run
  `node scripts/check-tokens.mjs` from the repo root. Components are shown at
  apps/web/showcase.html and on mobile under Settings > Component showcase; add new
  primitives there too.
