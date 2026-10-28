# Universal Agent Guidelines (Claude, Gemini, Cursor, Copilot, etc.)

## Exclusion Rules & Token Optimization
- **NEVER inspect, list, read, or search directories listed in `.gitignore`**:
  - `node_modules/`
  - `.next/`
  - `build/`, `out/`, `coverage/`
  - `.yarn/`, `.git/`, cache directories
- **Token preservation**: Avoid scanning dependency code or build artifacts. To understand dependencies, only check [package.json](file:///home/diego/Desktop/farmaciaPedidos/package.json). Do not run searches (`grep`, `find`, `fd`) that traverse `node_modules` unless explicitly requested by the user.
- **Focus**: Restrict all codebase exploration, linting, and edits to the application source directories (e.g. `src/`, `sql/`, `etl/`, configs).
