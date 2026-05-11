# Doiy 项目开发规范

## 技术栈

- **框架**：Electron + electron-vite + React 19 + TypeScript
- **样式**：Tailwind CSS v4（`@tailwindcss/vite` 插件，无需 `tailwind.config.js`）
- **动画**：framer-motion
- **图标**：lucide-react
- **UI 原语**：@radix-ui/*
- **富文本**：ProseMirror（prosemirror-state / prosemirror-view / prosemirror-model / prosemirror-commands / prosemirror-history / prosemirror-schema-basic / prosemirror-schema-list / prosemirror-markdown）
- **状态管理**：zustand
- **包管理器**：pnpm

---

## 状态管理规范（zustand）

### 核心原则

1. **全局/跨组件共享状态 → zustand store**，禁止用 `useState` 管理跨组件状态。
2. **纯局部 UI 状态**（如菜单展开、输入框焦点）可继续使用 `useState`，无需放入 store。
3. **派生状态用 selector**，不在 store 中冗余存储可计算的值。
4. **IPC 调用封装在 store action 内**，组件不直接调用 `window.workbench.*`。

### 目录结构

```
src/renderer/src/store/
  useWindowStore.ts     # 窗口状态（isPinned、isMac、isDark、isElectronEnv）
  useTabStore.ts        # Tab 与侧边栏联动状态
  useNotesStore.ts      # 笔记 CRUD + draft 管理
  useAiEditStore.ts     # AI 编辑状态机（idle→running→reviewing）+ diff + stream 事件消费
  useChatStore.ts       # 聊天会话与消息管理
  index.ts              # 统一 re-export
```

### 命名规范

| 类型 | 规范 | 示例 |
|------|------|------|
| Store hook | `use<Domain>Store` | `useWindowStore`, `useTabStore` |
| Selector 函数 | `select<What>` | `selectActiveTab`, `selectActiveSidebarItem` |
| State 接口 | `<Domain>State` | `WindowState`, `TabState` |
| Action 接口 | `<Domain>Actions` | `WindowActions`, `TabActions` |

### Store 文件结构模板

```ts
// 1. 类型定义（State + Actions 分离）
interface FooState { ... }
interface FooActions { ... }

// 2. Selector（纯函数，可在组件外调用）
export const selectXxx = (s: FooState) => ...

// 3. Store 实例
export const useFooStore = create<FooState & FooActions>((set, get) => ({
  // state
  ...
  // actions
  doSomething: async () => {
    const { someState } = get()
    // IPC 调用、副作用等
    set({ ... })
  },
}))
```

### 组件使用规范

```ts
// ✅ 正确：用 selector 精确订阅，避免无关重渲染
const isPinned = useWindowStore(s => s.isPinned)
const togglePin = useWindowStore(s => s.togglePin)

// ❌ 错误：订阅整个 store 对象
const store = useWindowStore()
```

---

## 目录结构规范

```
src/
  main/
    index.ts                    # Electron 主进程入口
    ipc/
      channels.ts               # IPC 通道常量
      handlers/                 # IPC handler（window.ts, tabs.ts, ...）
    services/
      window/WindowService.ts
      preferences/PreferenceService.ts
      tabs/TabService.ts
      aiEdit/AiEditService.ts
  preload/
    index.ts                    # contextBridge 暴露 window.workbench
  renderer/
    index.html
    src/
      main.tsx
      App.tsx                   # 根布局（仅编排，不含业务逻辑）
      styles.css                # 全局样式（CSS 变量 + .drag/.no-drag + keyframes）
      store/                    # zustand stores
      components/
        home/                   # 首页
        knowledge/              # 知识库
        notes/                  # 笔记域
          editor/               # ProseMirror 编辑器 + AI Edit UI（AiEditBar, AiProgressBar, AiClarifyCard, AiDiffReviewBar）
        ui/                     # 通用 UI 组件（RichInput, ShinyText, ...）
  types/
    electron.d.ts               # window.workbench 类型声明
```

---

## IPC 规范

1. 所有 IPC 通道常量定义在 `src/main/ipc/channels.ts`，不硬编码字符串。
2. 渲染层仅通过 `window.workbench.*` 调用，不直接使用 `ipcRenderer`。
3. 所有 IPC 返回统一结构 `{ ok, data, error }`。
4. **IPC 调用必须封装在 zustand store action 内**，组件通过 action 间接触发。
5. **异步状态同步优先事件回调（IPC push / 订阅）**，避免使用 `setTimeout` 轮询作为主方案。
6. 如确实需要超时机制，只能作为兜底，并在代码注释中说明触发条件、超时时长依据与退出条件，禁止无说明的硬编码延时。

---

## 样式规范

1. **优先使用 Tailwind utility class** 内联在 JSX `className` 中。
2. 以下情况保留在 `styles.css` 或组件 `.css` 文件：
   - CSS 自定义属性（设计 token，如 `--on-surface`）
   - `-webkit-app-region` 拖拽类（`.drag` / `.no-drag`）
   - 相邻兄弟选择器 + 伪元素（如 `.tab + .tab::before`）
   - `@keyframes` 动画帧
3. 知识库等独立页面的 CSS 变量使用页面专属前缀（如 `--kb-*`）避免冲突。
4. 暗色模式通过 `window.matchMedia` 检测，存入 `useWindowStore.isDark`；样式通过 CSS 变量适配，避免 `dark:` 类泛滥。

---

## 组件规范

1. **`App.tsx` 只负责布局编排**，不含业务逻辑，业务逻辑收敛到 store 或子组件。
2. 共享 UI 组件放在 `components/ui/`，业务组件放在对应领域目录。
3. `useCallback` / `useMemo` 仅在有明确性能收益时使用，不过度优化。
4. 组件 Props 接口就近定义在组件文件顶部。

---

## TypeScript 规范

1. 禁止使用 `any`，必须时用 `unknown` + 类型收窄，或在注释说明原因（如规避第三方类型冲突）。
2. Electron 类型冲突可用 `as Plugin` 等方式绕过，需加注释说明。
3. 共享类型：
   - Electron IPC 类型 → `src/types/electron.d.ts`
   - Renderer 领域类型 → 各领域 store 文件中定义并导出

---

## 文档规范

1. 每次开发迭代在 `docs/` 下新建对应记录文档（命名：`<主题>-<YYYY-MM-DD>.md`）。
2. IPC 新增/变更必须同步更新 `docs/references/ipc-contract.md`。
3. 架构调整必须同步更新 `docs/architecture/doiy-target-architecture.md`。

---

## 禁止事项

- ❌ 跨组件共享状态使用 `useState` + prop drilling
- ❌ 组件内直接调用 `window.workbench.*`（必须通过 store action）
- ❌ 在 `styles.css` 中写可用 Tailwind 表达的样式
- ❌ 在渲染层直接使用 `ipcRenderer`
- ❌ 在 `App.tsx` 中堆积业务逻辑
- ❌ 用硬编码 `setTimeout` 代替可用的事件回调/状态订阅机制
- ❌ AI Edit suggestion 生成依赖不可解释的兜底路径（优先使用确定性算法，并用测试覆盖降级场景）
