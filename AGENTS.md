<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Agent Scope & Token Efficiency Rules
- **DO NOT inspect or traverse `.gitignore` directories**: Strictly avoid listing, reading, or searching `node_modules/`, `.next/`, `build/`, `out/`, `coverage/`, or other build/dependency artifacts.
- **Dependency checks**: Inspect [package.json](file:///home/diego/Desktop/farmaciaPedidos/package.json) or package documentation instead of browsing inside `node_modules/`.
- **Targeted exploration**: Limit code analysis and searches to project sources (`src/`, `sql/`, `etl/`, configs).

