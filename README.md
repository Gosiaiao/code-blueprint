# code-blueprint

蓝图风格的代码与架构可视化编辑器：纯 2D 顶视平面 + 三级高架直角走线、双主题（`LOCKDOWN` 暗色 / `DAY` 亮色）、VS Code Dark+ / Light+ 语法高亮、可视化节点/引脚/连线编辑、本地源码安全写回与单文件离线 HTML 导出。

## 核心特性

- **三级高架直角走线（2D 纯平面）**：`Z1 (-6px) / Z2 (-15px) / Z3 (-24px)` 语义分层、车道分离、跨卡自动虚化、交叉断口、标签防遮挡与 `X-RAY` 透视模式。
- **双主题与 VS Code 同款代码配色**：默认 `LOCKDOWN` 暗色，支持一键切换 `DAY` 亮色；阅读态（Shiki）与编辑态（CodeMirror 6）均使用 VS Code Dark+ / Light+ 语法色。
- **可视化编辑模式（`VIEW / EDIT`）**：
  - 新建/编辑/删除函数节点与可调整大小的分组框（Comment Box），支持框选批量操作与 `Ctrl+C/V` / `Ctrl+Z/Y`。
  - 统一 `PinManager` 引脚槽位管理（`24px` 等距顺序排布）、边缘跟随 `+` 引脚、无背景向外弹出类型菜单、右键删引脚。
  - **自定义类型管理弹窗**：支持新建/编辑/覆写连线与引脚类型（`customEdgeKinds`）和节点类型（`customNodeKinds`），多环零重叠同步弹出菜单、检查器、过滤栏与视角配置，暗→亮配色自动联动暗化。
  - **CodeMirror 6 源码编辑与本地安全同步**：真实起始行号偏移、`Ctrl+F` 搜索、`Ctrl+S` 保存、红绿逐行 **LCS Diff 预览**、外部改动冲突警示、「从磁盘拉取」以及单文件重扫同步调用边（`/api/fs/rescan-file`）。
- **语义可交互 `<RichText />`**：节点解读与单步演示里的 `` `符号` `` 自动识别为可点击跳转胶囊、读/写状态语义色标与文件芯片。
- **多语言静态扫描与离线分发**：`bp-cli` 支持 Lua（`luaparse` AST）与 Godot 4（含 `uid://` 解析）静态扫描、安全 `Overlay` 合并、Schema 校验与零外链单文件 HTML 打包。

## Monorepo 结构

- `packages/schema` (`@code-blueprint/schema`)：共享 TypeScript 契约、预设（`generic` / `lua` / `godot` / `web`）、确定性边 ID 规范化与校验器。
- `packages/viewer` (`@code-blueprint/viewer`)：React 19 + Vite 6 + React Flow + ELKjs + Shiki + CodeMirror 6 + Zustand 前端。
- `packages/cli` (`@code-blueprint/cli`, `bp-cli`)：`scan` / `merge` / `validate` / `pack` 命令行工具。
- `.agents/skills/blueprint-architect`：用于驱动「静态扫描 → 语义增强 Overlay → 校验 → 打包」闭环的 Antigravity Skill。

## 快速开始

```bash
npm install

# 启动本地开发服务（含 /api/fs 本地源码读写与重扫桥接）
npm run dev

# 类型检查与单元测试
npm run typecheck
npm run test

# 构建全部包（含 dist-singlefile 离线单文件）
npm run build

# 将内置 Noita gun.lua 样例打包为离线 HTML
npm run pack:noita
```

### CLI 用法

```bash
# 1. 静态扫描生成骨架 JSON
node packages/cli/dist/index.js scan <targetDir> --lang auto|lua|godot -o arch.skeleton.json

# 2. 安全合并语义补丁 Overlay（只读保护源码、行号与既有拓扑）
node packages/cli/dist/index.js merge arch.skeleton.json arch.overlay.json -o arch.json

# 3. 校验 Schema
node packages/cli/dist/index.js validate arch.json

# 4. 打包为零外链离线单文件 HTML
node packages/cli/dist/index.js pack arch.json -o arch.html
```
