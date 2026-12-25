import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { validateDocument } from "../packages/schema/dist/index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const NOITA_GUN_DIR = path.join(
  process.env.USERPROFILE || os.homedir(),
  "AppData",
  "LocalLow",
  "Nolla_Games_Noita",
  "data",
  "scripts",
  "gun"
);

const MAX_EMBED_BYTES = 60 * 1024;

function readLua(filename) {
  const fullPath = path.join(NOITA_GUN_DIR, filename);
  return fs.readFileSync(fullPath, "utf8");
}

function getLines(content) {
  return content.split(/\r\n|\r|\n/);
}

/**
 * Find exact 1-indexed [start, end] line range for a top-level Lua function
 * `function <name>(...) ... end` in gun.lua.
 */
function findFunctionRange(lines, fnName) {
  const startRe = new RegExp(`^function\\s+${fnName}\\s*\\(`);
  let startIdx = -1;
  for (let i = 0; i < lines.length; i += 1) {
    if (startRe.test(lines[i])) {
      startIdx = i;
      break;
    }
  }
  if (startIdx === -1) {
    throw new Error(`Function "${fnName}" not found`);
  }
  // Single-line function definition (e.g., function debug_print_deck() ... end)
  if (/\bend\s*$/.test(lines[startIdx])) {
    return [startIdx + 1, startIdx + 1];
  }
  for (let i = startIdx + 1; i < lines.length; i += 1) {
    if (/^end\b/.test(lines[i])) {
      return [startIdx + 1, i + 1];
    }
  }
  throw new Error(`Closing "end" not found for function "${fnName}"`);
}

function findPatternRange(lines, startPattern, endLineCount) {
  const startIdx = lines.findIndex((l) => l.includes(startPattern));
  if (startIdx === -1) {
    throw new Error(`Pattern "${startPattern}" not found`);
  }
  const endIdx = Math.min(lines.length - 1, startIdx + endLineCount - 1);
  return [startIdx + 1, endIdx + 1];
}

function sliceSnippet(content, startLine, endLine) {
  const lines = getLines(content);
  return lines.slice(startLine - 1, endLine).join("\n");
}

function buildFileEntry(filename, language) {
  const fullPath = path.join(NOITA_GUN_DIR, filename);
  const stat = fs.statSync(fullPath);
  if (stat.size > MAX_EMBED_BYTES) {
    return { language, truncated: true };
  }
  return {
    language,
    content: fs.readFileSync(fullPath, "utf8"),
  };
}

const gunLua = readLua("gun.lua");
const gunLines = getLines(gunLua);
const gunEnumsLua = readLua("gun_enums.lua");
const gunExtraLua = readLua("gun_extra_modifiers.lua");
const gunGeneratedLua = readLua("gun_generated.lua");
const gunShotEffectsLua = readLua("gunshoteffects_generated.lua");
const gunActionsLua = readLua("gun_actions.lua");
const gunActionsLines = getLines(gunActionsLua);

// Extract real LIGHT_BULLET_TRIGGER snippet from the 421KB gun_actions.lua
const triggerActionStart = gunActionsLines.findIndex((l) => l.includes('id          = "LIGHT_BULLET_TRIGGER"'));
if (triggerActionStart === -1) {
  throw new Error("LIGHT_BULLET_TRIGGER not found in gun_actions.lua");
}
const actionBlockStart = Math.max(1, triggerActionStart); // include opening '{' line above
const actionBlockEnd = Math.min(gunActionsLines.length, triggerActionStart + 18);
const triggerActionSnippet = gunActionsLines.slice(actionBlockStart - 1, actionBlockEnd).join("\n");

// Extract range helper
const range = (fn) => findFunctionRange(gunLines, fn);

const doc = {
  schemaVersion: "1.0",
  meta: {
    id: "noita-gun-lua",
    title: "Noita gun.lua 施法引擎",
    subtitle: "真实源码 · 魔杖抽牌 / 回绕 / 触发器嵌套蓝图",
    preset: "lua",
    rootGraphId: "root",
  },
  files: {
    "gun.lua": buildFileEntry("gun.lua", "lua"),
    "gun_enums.lua": buildFileEntry("gun_enums.lua", "lua"),
    "gun_extra_modifiers.lua": buildFileEntry("gun_extra_modifiers.lua", "lua"),
    "gun_generated.lua": buildFileEntry("gun_generated.lua", "lua"),
    "gunshoteffects_generated.lua": buildFileEntry("gunshoteffects_generated.lua", "lua"),
    "gun_actions.lua": buildFileEntry("gun_actions.lua", "lua"),
  },
  graphs: {
    root: {
      id: "root",
      title: "施法系统总览",
      description: "展示 C++ 引擎、gun.lua 主控制器、自动生成绑定与法术/修正表之间的模块依赖。双击 gun.lua 可下钻进入完整函数蓝图。",
      layoutDirection: "LR",
      groups: [
        { id: "host", title: "宿主引擎层", color: "#ff7b00", order: 1 },
        { id: "core", title: "施法控制器", color: "#b9e432", order: 2 },
        { id: "defs", title: "绑定与法术数据", color: "#38bdf8", order: 3 },
      ],
      nodes: [
        {
          id: "cpp_engine",
          name: "Noita C++ Engine",
          kind: "entry",
          groupId: "host",
          short: "驱动每帧射击、法术装填、法力扣减与投射物生成",
          plain: "Noita 引擎在玩家扣动扳机、调整魔杖或法力变化时，直接调用 `gun.lua` 中以 `_` 开头的导出函数（如 `_start_shot`、`_draw_actions_for_shot`、`_add_card_to_deck`）。同时向 Lua 暴露 `BeginProjectile`、`StartReload`、`ConfigGunActionInfo_PassToGame` 等底层反射函数。",
          tip: "所有以下划线开头的函数均为 C++ 与 Lua 之间的约定入口，修改签名会导致引擎回调失效。",
          writes: ["__globaldata", "shot_effects"],
        },
        {
          id: "mod_gun",
          name: "gun.lua",
          kind: "module",
          groupId: "core",
          subgraphId: "gun_core",
          short: "施法引擎核心：维护牌堆三区、抽牌循环与触发器嵌套（双击下钻）",
          plain: "整个魔杖逻辑的中枢文件（共 672 行）。内部维护 `deck`（牌库）、`hand`（本轮手牌）与 `discarded`（弃牌堆）三区状态，以及当前法术状态表 `c`。双击此节点可下钻查看全部核心函数的调用与回绕拓扑。",
          tip: "理解“法术包裹（wrap / 回绕）”只需盯住一个核心：当 `instant_reload_if_empty = true`（如触发器内或修正抽牌）且牌库耗尽时，`draw_action` 会立即洗回弃牌堆并继续抽牌，但排除当前已在 `hand` 中的卡。",
          reads: ["actions", "extra_modifiers", "ACTION_TYPE_*"],
          writes: ["deck", "hand", "discarded", "c", "mana"],
          pins: { inLabel: "C++ 回调", outLabel: "dofile" },
          source: { file: "gun.lua", lineRange: [1, 60] },
        },
        {
          id: "mod_enums",
          name: "gun_enums.lua",
          kind: "data",
          groupId: "defs",
          short: "法术类型常量枚举（ACTION_TYPE_PROJECTILE 等 8 类）",
          plain: "定义了与 C++ `GunActionType` 严格对齐的整数枚举，用于判断法术是否属于投射物、静态投射物、修正、多重施法、材料、其他、实用或被动。",
          source: { file: "gun_enums.lua", lineRange: [1, 9] },
        },
        {
          id: "mod_generated",
          name: "gun_generated.lua",
          kind: "external",
          groupId: "defs",
          short: "由 C++ 反射生成：ConfigGun_Init / ReadToLua / Copy",
          plain: "自动生成的配置同步胶水代码，负责在 C++ 与 Lua 之间初始化和搬运魔杖静态属性（`actions_per_round`、`shuffle_deck_when_empty`、`reload_time`、`deck_capacity`）。",
          source: { file: "gun_generated.lua", lineRange: [1, 28] },
        },
        {
          id: "mod_shoteffects",
          name: "gunshoteffects_generated.lua",
          kind: "external",
          groupId: "defs",
          short: "射击后坐力效果结构初始化与回传 C++",
          plain: "自动生成模块，管理整次射击（shot）共享的效果参数（如 `recoil_knockback`），在 `_draw_actions_for_shot` 结尾统一通过 `register_gunshoteffects` 回传引擎。",
          source: { file: "gunshoteffects_generated.lua", lineRange: [1, 16] },
        },
        {
          id: "mod_actions",
          name: "gun_actions.lua",
          kind: "data",
          groupId: "defs",
          short: "全量法术定义表 actions（421KB 大文件，已启用 snippet 保护）",
          plain: "存放游戏内全部法术卡片的 `id`、`mana`、`type` 以及执行回调 `action()`。因其体积约 421KB（超过 60KB 内嵌阈值），本蓝图对其设置 `truncated: true`，仅展示关键示例法术 `LIGHT_BULLET_TRIGGER` 的真实片段。",
          tip: "法术表里的 `action()` 是闭包函数，会在 `play_action` 时被动态执行，甚至反向再次调用 `draw_actions` 或 `add_projectile_trigger_*`，形成核心的递归/回调闭环。",
          source: {
            file: "gun_actions.lua",
            lineRange: [actionBlockStart, actionBlockEnd],
            snippet: triggerActionSnippet,
          },
        },
        {
          id: "mod_extra_mod",
          name: "gun_extra_modifiers.lua",
          kind: "data",
          groupId: "defs",
          short: "天赋/额外修正回调表 extra_modifiers（如暴击、反弹、轨迹）",
          plain: "存放来自天赋（Perk）等外部来源的额外修正函数表。每次打出投射物型法术时，`play_action` 会遍历 `active_extra_modifiers` 并逐一执行对应回调，直接修改全局状态表 `c` 或 `shot_effects`。",
          source: { file: "gun_extra_modifiers.lua", lineRange: [1, 60] },
        },
      ],
      edges: [
        { from: "cpp_engine", to: "mod_gun", kind: "call", label: "_start_shot / _draw_actions_for_shot" },
        { from: "mod_gun", to: "mod_enums", kind: "data", label: "dofile_once (line 2)" },
        { from: "mod_gun", to: "mod_generated", kind: "data", label: "dofile_once (line 44)" },
        { from: "mod_gun", to: "mod_shoteffects", kind: "data", label: "dofile_once (line 45)" },
        { from: "mod_gun", to: "mod_actions", kind: "data", label: "dofile (line 671)" },
        { from: "mod_gun", to: "mod_extra_mod", kind: "data", label: "dofile (line 672)" },
        { from: "mod_actions", to: "mod_gun", kind: "loop", label: "action() 回调 draw_actions / trigger" },
      ],
      views: [
        { id: "v_deps", name: "模块依赖", edgeKinds: ["call", "data"] },
        { id: "v_callback", name: "回调闭环", edgeKinds: ["call", "loop"] },
      ],
    },

    gun_core: {
      id: "gun_core",
      title: "gun.lua 核心施法循环",
      description: "完整覆盖装填、C++ 入口、射击作用域、抽牌与牌堆回绕、投射物触发器嵌套 5 大阶段。",
      layoutDirection: "LR",
      groups: [
        { id: "setup", title: "装填与初始化", color: "#38bdf8", order: 1 },
        { id: "entry", title: "C++ 施法入口", color: "#ff7b00", order: 2 },
        { id: "draw", title: "射击作用域与抽牌", color: "#b9e432", order: 3 },
        { id: "deck", title: "牌堆调度与回写", color: "#eab308", order: 4 },
        { id: "proj", title: "投射物与触发器", color: "#ff7b00", order: 5 },
      ],
      nodes: [
        {
          id: "clear_deck",
          name: "_clear_deck",
          kind: "entry",
          groupId: "setup",
          short: "清空手牌/弃牌/牌库并重置首次射击标记",
          plain: "每次重新构建魔杖牌组前由 C++ 调用，清空 `hand`、`discarded`、`deck`，把 `first_shot` 设为 `true`，准备下一轮全新装填。",
          writes: ["hand", "discarded", "deck", "first_shot", "reloading"],
          source: { file: "gun.lua", lineRange: range("_clear_deck") },
        },
        {
          id: "add_card",
          name: "_add_card_to_deck",
          kind: "entry",
          groupId: "setup",
          short: "按 action_id 克隆法术卡并塞入 deck",
          plain: "遍历 `actions` 表找到匹配的法术定义，使用 `clone_action` 做浅拷贝，绑定槽位 `deck_index`、剩余次数和鉴定状态后插入 `deck`。",
          reads: ["actions"],
          writes: ["deck"],
          source: { file: "gun.lua", lineRange: range("_add_card_to_deck") },
        },
        {
          id: "clone_action",
          name: "clone_action",
          kind: "function",
          groupId: "setup",
          short: "复制法术模板的运行期必要字段",
          plain: "避免多张相同法术共享同一张 Lua table 导致 `uses_remaining` 或 `deck_index` 互相污染。",
          source: { file: "gun.lua", lineRange: range("clone_action") },
        },
        {
          id: "start_shot",
          name: "_start_shot",
          kind: "entry",
          groupId: "entry",
          short: "初始化本次射击的 root_shot、全局状态 c 与法力",
          plain: "扣动扳机后的第一步：创建顶层 `root_shot` 对象，把 `c` 指向 `root_shot.state`，从 `state_from_game` 复制基础属性，并在 `first_shot` 时排序/洗牌牌堆。",
          reads: ["state_from_game", "gun", "first_shot"],
          writes: ["root_shot", "c", "shot_effects", "mana", "first_shot"],
          source: { file: "gun.lua", lineRange: range("_start_shot") },
        },
        {
          id: "draw_actions_for_shot",
          name: "_draw_actions_for_shot",
          kind: "entry",
          groupId: "entry",
          short: "执行一次完整施法并按需收尾装填",
          plain: "调用 `draw_shot(root_shot, false)` 启动整轮抽牌，随后回传 `shot_effects` 到 C++；若允许回合末装填则调用 `_handle_reload()`，最后清空 `active_extra_modifiers`。",
          reads: ["root_shot", "shot_effects"],
          writes: ["active_extra_modifiers", "reloading"],
          source: { file: "gun.lua", lineRange: range("_draw_actions_for_shot") },
        },
        {
          id: "handle_reload",
          name: "_handle_reload",
          kind: "entry",
          groupId: "entry",
          short: "手牌进弃牌堆，牌库空或触发装填时重置",
          plain: "先把本轮 `hand` 中已使用的卡移入 `discarded`（扣除耐久/鉴定），再检查 `#deck <= 0 or start_reload`：若满足则把弃牌堆移回牌库并重新排序/洗牌，调用引擎 `StartReload`。",
          reads: ["reloading", "deck", "start_reload", "current_reload_time"],
          writes: ["hand", "discarded", "deck", "current_reload_time", "start_reload"],
          source: { file: "gun.lua", lineRange: range("_handle_reload") },
        },
        {
          id: "create_shot",
          name: "create_shot",
          kind: "function",
          groupId: "draw",
          short: "创建隔离的 shot 状态作用域",
          plain: "新建 `{ state = {}, num_of_cards_to_draw }` 并通过 `reset_modifiers` 初始化干净的修饰表。触发器内的法术不会污染外层投射物的属性，正是靠每个 `shot` 独立持有 `state`。",
          source: { file: "gun.lua", lineRange: range("create_shot") },
        },
        {
          id: "draw_shot",
          name: "draw_shot",
          kind: "function",
          groupId: "draw",
          short: "保存旧 c → 切换作用域 → 抽牌 → 提交给引擎",
          plain: "经典栈式作用域切换：`local c_old = c; c = shot.state`，抽完牌后调用 `register_action(shot.state)` 与 `SetProjectileConfigs()`，最后恢复 `c = c_old`。",
          tip: "触发器法术能“把后方修正只绑给载荷而不影响壳弹”的原因，就在于这里的 `c_old` 保存与恢复。",
          reads: ["c"],
          writes: ["c", "shot_structure"],
          source: { file: "gun.lua", lineRange: range("draw_shot") },
        },
        {
          id: "draw_actions",
          name: "draw_actions",
          kind: "function",
          groupId: "draw",
          short: "循环抽 how_many 张牌；法力不足时跳过继续补抽",
          plain: "控制本轮连抽次数。若某张卡因为法力不足或次数耗尽返回 `false`，会进入 `while #deck > 0` 尝试继续往后找可施放的卡。",
          tip: "常驻修正卡在 `playing_permanent_card and how_many == 1` 时会提前 `return`，避免单发魔杖多抽一张牌。",
          reads: ["dont_draw_actions", "playing_permanent_card", "reloading"],
          writes: ["c"],
          source: { file: "gun.lua", lineRange: range("draw_actions") },
        },
        {
          id: "draw_action",
          name: "draw_action",
          kind: "function",
          groupId: "draw",
          short: "核心单抽逻辑：含空牌库回绕（wrap）判定",
          plain: "先自增 `state_cards_drawn`。如果 `#deck <= 0`：当 `instant_reload_if_empty` 为真且未 `force_stop_draws` 时，立刻调用 `move_discarded_to_deck()` + `order_deck()` 并标记 `start_reload = true`（**这就是法术回绕**）；否则置 `reloading = true` 并结束。",
          tip: "理解“电锯回绕”的关键就在 `instant_reload_if_empty`：根射击 `_draw_actions_for_shot` 传 `false`，而多重施法/修正/触发器载荷会传 `true`。",
          reads: ["deck", "mana", "reflecting", "force_stop_draws"],
          writes: ["state_cards_drawn", "deck", "discarded", "mana", "start_reload", "reloading"],
          source: { file: "gun.lua", lineRange: range("draw_action") },
        },
        {
          id: "play_action",
          name: "play_action",
          kind: "function",
          groupId: "draw",
          short: "入 hand、更新当前法术 c 并执行 action() 回调",
          plain: "将卡片压入 `hand`，调用 `set_current_action` 同步元数据后执行 `action.action()`。若属于投射物/静态投射物/材料，还会遍历 `active_extra_modifiers` 应用所有天赋修正。",
          reads: ["active_extra_modifiers", "extra_modifiers"],
          writes: ["hand", "got_projectiles", "current_reload_time"],
          source: { file: "gun.lua", lineRange: range("play_action") },
        },
        {
          id: "set_current_action",
          name: "set_current_action",
          kind: "function",
          groupId: "draw",
          short: "把法术元数据同步写入全局状态表 c",
          plain: "更新 `c.action_id`、`c.action_name`、`c.action_mana_drain` 等字段，若未指定蓝耗则使用默认常量 `ACTION_MANA_DRAIN_DEFAULT`（10）。",
          writes: ["c", "current_action"],
          source: { file: "gun.lua", lineRange: range("set_current_action") },
        },
        {
          id: "order_deck",
          name: "order_deck",
          kind: "function",
          groupId: "deck",
          short: "按洗牌模式随机打乱或按 deck_index 稳定排序",
          plain: "乱序杖使用 `Random` 洗牌并置 `state_shuffled = true`；非乱序杖严格按装入时的 `deck_index` 升序排列。",
          reads: ["gun"],
          writes: ["deck", "state_shuffled"],
          source: { file: "gun.lua", lineRange: range("order_deck") },
        },
        {
          id: "move_discarded_to_deck",
          name: "move_discarded_to_deck",
          kind: "function",
          groupId: "deck",
          short: "把弃牌堆 discarded 全部倒回牌库 deck",
          plain: "不会触碰当前 `hand` 里的卡片，因此回绕时正在施放的法术本身不会被重复抽到——直到本轮结束 `move_hand_to_discarded`。",
          reads: ["discarded"],
          writes: ["deck", "discarded"],
          source: { file: "gun.lua", lineRange: range("move_discarded_to_deck") },
        },
        {
          id: "move_hand_to_discarded",
          name: "move_hand_to_discarded",
          kind: "function",
          groupId: "deck",
          short: "结算使用次数与鉴定状态，把 hand 移入 discarded",
          plain: "遍历 `hand`：若本次发射了投射物或卡片属其他/实用类，则扣减有限次数（受 `ActionUsesRemainingChanged` 保护）并标记已鉴定；最后非永久卡进入 `discarded`。",
          reads: ["hand", "got_projectiles", "use_game_log"],
          writes: ["hand", "discarded"],
          source: { file: "gun.lua", lineRange: range("move_hand_to_discarded") },
        },
        {
          id: "register_action",
          name: "register_action",
          kind: "function",
          groupId: "deck",
          short: "把当前 shot.state 与装填时间提交给 C++",
          plain: "写入 `state.reload_time = current_reload_time` 后调用 `ConfigGunActionInfo_PassToGame(state)`。",
          reads: ["current_reload_time"],
          source: { file: "gun.lua", lineRange: range("register_action") },
        },
        {
          id: "add_projectile",
          name: "add_projectile",
          kind: "external",
          groupId: "proj",
          short: "向 C++ 引擎注册普通投射物实体",
          plain: "非反射模式下调用成对的 `BeginProjectile` / `EndProjectile`；反射预览模式下仅登记图标实体路径。",
          reads: ["reflecting"],
          source: { file: "gun.lua", lineRange: range("add_projectile") },
        },
        {
          id: "add_proj_trigger_hit",
          name: "add_projectile_trigger_hit_world",
          kind: "external",
          groupId: "proj",
          short: "碰撞触发器：内部新建 shot 作用域并递归 draw_shot",
          plain: "在 `BeginTriggerHitWorld()` 与 `EndTrigger()` 之间调用 `draw_shot(create_shot(action_draw_count), true)`，注意第二个参数硬编码为 `true`（允许即时回绕）。",
          tip: "这正是“触发火花弹 + 后面没牌了”时也能强行触发回绕的直接原因。",
          reads: ["reflecting"],
          source: { file: "gun.lua", lineRange: range("add_projectile_trigger_hit_world") },
        },
      ],
      edges: [
        { from: "add_card", to: "clone_action", kind: "call", label: "克隆模板" },
        { from: "add_card", to: "start_shot", kind: "data", label: "deck 就绪" },
        { from: "clear_deck", to: "start_shot", kind: "data", label: "重置状态" },

        { from: "start_shot", to: "create_shot", kind: "call", label: "root_shot" },
        { from: "start_shot", to: "order_deck", kind: "call", label: "first_shot 时" },
        { from: "start_shot", to: "draw_actions_for_shot", kind: "event", label: "引擎继续调用" },

        { from: "draw_actions_for_shot", to: "draw_shot", kind: "call", label: "root_shot, false" },
        { from: "draw_actions_for_shot", to: "handle_reload", kind: "call", label: "can_reload_at_end" },

        { from: "draw_shot", to: "draw_actions", kind: "call", label: "切换 c 后" },
        { from: "draw_shot", to: "register_action", kind: "call", label: "提交状态" },

        { from: "draw_actions", to: "draw_action", kind: "call", label: "for i=1..how_many" },
        { from: "draw_action", to: "move_discarded_to_deck", kind: "loop", label: "空牌库即时回绕" },
        { from: "draw_action", to: "order_deck", kind: "loop", label: "回绕重排" },
        { from: "draw_action", to: "play_action", kind: "call", label: "扣蓝成功" },

        { from: "play_action", to: "set_current_action", kind: "call", label: "同步元数据" },
        { from: "play_action", to: "add_projectile", kind: "call", label: "普通法术回调" },
        { from: "play_action", to: "add_proj_trigger_hit", kind: "call", label: "触发器法术回调" },
        { from: "play_action", to: "draw_actions", kind: "loop", label: "修正/多重再抽牌" },

        { from: "add_proj_trigger_hit", to: "create_shot", kind: "loop", label: "新建载荷作用域" },
        { from: "add_proj_trigger_hit", to: "draw_shot", kind: "loop", label: "嵌套 draw_shot(..., true)" },

        { from: "handle_reload", to: "move_hand_to_discarded", kind: "call", label: "结算 hand" },
        { from: "handle_reload", to: "move_discarded_to_deck", kind: "call", label: "牌库空时装填" },
        { from: "handle_reload", to: "order_deck", kind: "call", label: "重新洗牌/排序" },
      ],
      views: [
        {
          id: "v_main",
          name: "施法主干",
          nodeIds: [
            "start_shot",
            "draw_actions_for_shot",
            "create_shot",
            "draw_shot",
            "draw_actions",
            "draw_action",
            "play_action",
            "register_action",
            "handle_reload",
          ],
        },
        {
          id: "v_wrap",
          name: "回绕关键路径",
          nodeIds: [
            "draw_action",
            "play_action",
            "draw_actions",
            "move_discarded_to_deck",
            "order_deck",
            "move_hand_to_discarded",
            "handle_reload",
          ],
        },
        {
          id: "v_trigger",
          name: "触发器嵌套",
          nodeIds: [
            "draw_shot",
            "draw_actions",
            "draw_action",
            "play_action",
            "add_projectile",
            "add_proj_trigger_hit",
            "create_shot",
          ],
        },
      ],
      walkthroughs: [
        {
          id: "wt_wrap",
          title: "经典回绕演示（电锯 + 火花弹）",
          steps: [
            {
              nodeId: "start_shot",
              text: "C++ 调用 `_start_shot` 初始化 `root_shot` 和初始状态表 `c`，准备发射 1 张牌。",
              state: { deck: "[火花弹, 电锯]", hand: "[]", discarded: "[]" },
            },
            {
              nodeId: "draw_action",
              text: "抽出第 1 张「火花弹」进入 `hand` 并扣减法力。",
              state: { deck: "[电锯]", hand: "[火花弹]", discarded: "[]" },
            },
            {
              nodeId: "play_action",
              text: "执行「电锯」回调：若它在弃牌后触发多重抽牌，此时 `deck` 已空但 `instant_reload_if_empty = true`。",
              state: { deck: "[]", hand: "[电锯]", discarded: "[火花弹]" },
            },
            {
              nodeId: "move_discarded_to_deck",
              edgeId: "draw_action->move_discarded_to_deck#loop#0",
              text: "回绕发生！`discarded` 里的「火花弹」被倒回 `deck` 并重排，当前 `hand` 中的卡不会被重复抽到。",
              state: { deck: "[火花弹]", hand: "[电锯]", discarded: "[]" },
            },
          ],
        },
      ],
    },
  },
};

const result = validateDocument(doc);
if (!result.ok || result.warnings.length > 0) {
  console.error("Validation failed:", JSON.stringify({ errors: result.errors, warnings: result.warnings }, null, 2));
  process.exit(1);
}

const outPath = path.join(__dirname, "noita-gun.blueprint.json");
fs.writeFileSync(outPath, JSON.stringify(result.document, null, 2), "utf8");
console.log(
  `Generated ${outPath} (graphs: ${Object.keys(result.document.graphs).length}, errors: 0, warnings: 0, size: ${(
    fs.statSync(outPath).size / 1024
  ).toFixed(1)} KB)`
);
