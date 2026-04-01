# Zustand 全局状态管理引入记录（2026-04-01）

## 1. 本轮做了什么

1. 安装 `zustand` 依赖（v5.0.12）
2. 新建 `CLAUDE.md` 项目规范文件（项目根目录），将状态管理规范、目录结构、IPC 规范、样式规范、禁止事项写入 Claude 规则，后续所有代码生成均遵循该规范
3. 新建 `src/renderer/src/store/` 目录，按领域拆分两个 store：
   - `useWindowStore.ts`：窗口状态 + IPC actions
   - `useTabStore.ts`：Tab 管理与侧边栏联动 + IPC actions
   - `index.ts`：统一 re-export
4. 重构 `App.tsx`：移除所有跨组件 `useState` 和内联 IPC 调用，改为通过 store selector 精确订阅状态、通过 store action 触发副作用

---

## 2. 新增文件

```
CLAUDE.md                                  # 项目开发规范（Claude rules）
src/renderer/src/store/
  useWindowStore.ts                        # 窗口领域 store
  useTabStore.ts                           # Tab 领域 store
  index.ts                                 # 统一 re-export
```

---

## 3. 修改文件

- `package.json` / `pnpm-lock.yaml`：新增 `zustand ^5.0.12` dependency
- `src/renderer/src/App.tsx`：
  - 删除 `useState`（isPinned / isMac / tabs / isElectronEnv / isDark）
  - 删除内联 `activateTab` / `addTab` / `closeTab` / `togglePin` / `controlWindow` / `handleTabContextMenu` / `handleSidebarClick` 函数
  - 改为通过 selector 精确订阅 store 状态，通过 store action 触发 IPC

---

## 4. Store 设计

### 4.1 useWindowStore

| 状态字段 | 类型 | 说明 |
|----------|------|------|
| `isPinned` | `boolean` | 窗口是否置顶 |
| `isMac` | `boolean` | 是否 macOS |
| `isElectronEnv` | `boolean` | 是否在 Electron 环境内运行 |
| `isDark` | `boolean` | 系统暗色模式，由 `matchMedia` 初始化 |

| Action | 说明 |
|--------|------|
| `init()` | 启动时从主进程拉取 `isPinned` / `isMac`；若 `window.workbench` 不存在则标记非 Electron 环境 |
| `togglePin()` | 调用 `window:pin-toggle` IPC，写回 `isPinned` |
| `controlWindow(action)` | 调用 `window:control` IPC |
| `setIsDark(val)` | 由 App 层 `matchMedia` 监听器调用，同步暗色模式 |

Selector 列表：`selectIsPinned` / `selectIsMac` / `selectIsElectronEnv` / `selectIsDark`

### 4.2 useTabStore

| 状态字段 | 类型 | 说明 |
|----------|------|------|
| `tabs` | `Tab[]` | 所有打开的标签页 |

派生状态（selector，不存入 store）：

| Selector | 说明 |
|----------|------|
| `selectActiveTab` | `tabs.find(t => t.active) ?? tabs[0]` |
| `selectActiveTabId` | `selectActiveTab(s)?.id` |
| `selectActiveSidebarItem` | `selectActiveTab(s)?.sidebarId ?? null` |
| `selectTabs` | `s.tabs`（引用稳定） |

| Action | 说明 |
|--------|------|
| `activateTab(id)` | 已激活则短路；调用 `tabs:activate` IPC，更新 `tabs` |
| `addTab()` | 调用 `tabs:new` IPC，追加新 Tab 并激活 |
| `closeTab(id)` | 调用 `tabs:close` IPC，移除 Tab；若关闭的是活跃 Tab 则激活最后一个 |
| `handleSidebarClick(sidebarId)` | 纯前端逻辑：复用或新建对应 sidebarId 的 Tab |
| `handleTabContextMenu(tabId)` | 调用 `showTabContextMenu` IPC，根据返回 action 执行关闭/重载等操作 |

---

## 5. App.tsx 职责变化

重构前 `App.tsx` 承担：状态管理 + IPC 调用 + 业务逻辑 + 布局渲染（约 310 行）。

重构后 `App.tsx` 只负责：
- 从 store 订阅状态（selector 精确订阅）
- 系统 `matchMedia` 变化同步到 store（`setIsDark`）
- `sidebarColors` useMemo（纯 UI 派生值，不适合放 store）
- `renderSidebarItem` useCallback（纯渲染辅助函数）
- JSX 布局编排

---

## 6. 关键技术决策

1. **`sidebarColors` 保留在 App.tsx 而非放入 store**：
   - 该值是纯 UI 颜色映射，仅在渲染层使用，且被 framer-motion `animate` 属性直接消费。
   - 放入 store 会让业务 store 感知 UI 细节，违反职责分离原则。

2. **派生状态用 selector 而非 store 字段**：
   - `activeSidebarItem` 完全由 `tabs` 推导，存入 store 会造成冗余并引入同步风险。
   - selector 是纯函数，可在组件外调用，也可在 action 内通过 `get()` 使用。

3. **zustand v5 API**：
   - 无需 `immer` 中间件，当前 state 结构扁平，直接 `set({ ... })` 即可。
   - 未使用 `devtools` 中间件，后续可按需加入。

4. **`handleSidebarClick` 为同步 action**：
   - 该操作是纯前端 Tab 状态管理，不涉及 IPC，保持同步以减少不必要的 async 开销。

---

## 7. 组件使用规范（已写入 CLAUDE.md）

```ts
// ✅ 正确：用 selector 精确订阅
const isPinned = useWindowStore(selectIsPinned)
const togglePin = useWindowStore(s => s.togglePin)

// ❌ 错误：订阅整个 store 对象（每次任意字段变化都会触发重渲染）
const store = useWindowStore()
```

---

## 8. 下一步建议

1. **Engine Manager**：新增 `useModelStore.ts` 管理 Provider 配置、连通性测试、模型路由策略
2. **对话消息流**：新增 `useChatStore.ts` 管理会话列表、消息流、流式输出状态
3. **知识库状态**：新增 `useKnowledgeStore.ts` 管理当前路径、选中节点、视图模式
4. **`better-sqlite3` 集成**：会话与知识库数据持久化，IPC 封装在对应 store action 内
5. **zustand devtools**：开发环境加入 `devtools` 中间件，方便调试 store 状态变化