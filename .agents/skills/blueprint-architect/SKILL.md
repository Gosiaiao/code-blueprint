---
name: blueprint-architect
description: >-
  Generate interactive architecture blueprint JSON and standalone offline HTML
  visualizations for Lua or Godot 4 codebases using code-blueprint's static scan
  CLI, semantic Overlay patches, merge validation, and single-file packing.
  Use when the user asks to visualize, map, document, or generate an interactive
  blueprint or architecture diagram for a codebase or script directory.
---

# Blueprint Architect (Antigravity Skill)

Use the three-stage **`scan → overlay → merge → validate → pack`** pipeline to turn a real Lua or Godot 4 codebase into an accurate, interactive `code-blueprint` architecture viewer and standalone offline HTML file.

All commands below use **Windows PowerShell 5.1** syntax (`;`, no `&&`/`||`).

## Prerequisites

Verify the built CLI and single-file offline HTML shell exist before starting:

```powershell
$cli = 'D:\code-blueprint\packages\cli\dist\index.js'
$shell = 'D:\code-blueprint\packages\viewer\dist-singlefile\index.html'
if (-not (Test-Path $cli) -or -not (Test-Path $shell)) {
  Set-Location 'D:\code-blueprint'
  npm run build
}
```

## Stage 1: Static Scan (Exact Skeleton & Line Ranges)

Run `bp-cli scan` against the target directory. It extracts exact file/function/scene/signal structures, line ranges, call edges, and `uid://` references without wasting tokens.

```powershell
node 'D:\code-blueprint\packages\cli\dist\index.js' scan "<targetDir>" --lang auto --max-file-kb 60 -o "<workDir>\skeleton.json"
```

- `--lang`: `auto` (default), `lua` (`luaparse` AST), or `godot` (`project.godot` + `.tscn` + `.gd` + `.uid`).
- Files larger than `--max-file-kb` (default `60`) are marked `truncated: true` with node-level snippets to keep offline HTML lightweight.

## Stage 2: Author Semantic Overlay (`overlay.json`)

**Never rewrite the full skeleton JSON.** Inspect only the skeleton's graph IDs, node IDs, edge IDs, and key source snippets, then write a compact `BlueprintOverlay` JSON patch to `<workDir>\overlay.json`.

See [overlay-schema.md](./references/overlay-schema.md) for the exact TypeScript schema, read-only restrictions, deterministic edge ID format, and minimal example.

Focus enrichment on what adds real reading value:
1. **`meta`**: clear project `title` and concise `subtitle`.
2. **`groups`**: cluster related nodes inside key subgraphs into logical Chinese groups (`order: 1, 2, 3...`).
3. **`nodePatches`**: concise Chinese `short` (1 sentence), `plain` (clear mechanism explanation), `tip` (pitfall or key insight), and `groupId` for important nodes.
4. **`edgePatches`**: readable Chinese `label`s for key cross-module calls, events, or loops.
5. **`views`**: 2–4 practical filter views (e.g., main flow, signal flow, lifecycle entries).
6. **`walkthroughs`**: 1–2 realistic step-by-step execution scenarios referencing **only** real `nodeId`s and `edgeId`s from `skeleton.json`, with compact `state` chips.

## Stage 3: Merge & Validate

Merge the Overlay safely back into the skeleton (read-only protected against modifying `files`, `source`, `subgraphId`, or topology; unknown IDs warn and skip):

```powershell
node 'D:\code-blueprint\packages\cli\dist\index.js' merge "<workDir>\skeleton.json" "<workDir>\overlay.json" -o "<outDir>\<name>.blueprint.json"
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
node 'D:\code-blueprint\packages\cli\dist\index.js' validate "<outDir>\<name>.blueprint.json"
```

Confirm **0 errors** and fix any `[WARN]` caused by mismatched node/edge IDs in `overlay.json`.

## Stage 4: Pack Standalone Offline HTML

Generate a zero-dependency single HTML file safe to open directly via `file://`:

```powershell
node 'D:\code-blueprint\packages\cli\dist\index.js' pack "<outDir>\<name>.blueprint.json" -o "<outDir>\<name>.html"
```

Verify the output `.html` exists and report clickable `file:///` links to both `<name>.blueprint.json` and `<name>.html`. Mention that opening it in the dev viewer (`http://localhost:5173/`) also enables live `EDIT` mode (custom pins, new nodes/edges, and local disk write-back).
