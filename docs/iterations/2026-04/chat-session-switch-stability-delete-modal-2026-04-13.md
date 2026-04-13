# Chat 会话切换稳定性与删除交互优化（2026-04-13）

## 背景

Chat 页存在两个体验问题：

1. 会话列表切换时，右侧对话区会出现滚动/布局抖动。
2. 对话删除采用行内二次点击确认，不符合预期交互（希望点击一次后弹窗确认）。

## 目标

- 降低会话切换时的视觉抖动，保持布局稳定。
- 删除交互改为单击触发确认弹窗，再由弹窗执行删除。

## 变更文件

1. `src/renderer/src/components/chat/ChatSidebar.tsx`
   - 移除 `SessionItem` 内部二次点击删除确认逻辑（`confirmDelete`）。
   - 新增 `onRequestDelete(session)` 回调，由 sidebar 层统一处理删除意图。
   - 复用 `KnowledgeModal` 实现删除确认弹窗：
     - 点击垃圾桶即弹窗
     - 弹窗确认后调用 `useChatStore.deleteSession(sessionId)`
     - `confirmVariant="danger"`，支持处理中状态

2. `src/renderer/src/components/chat/ChatConversation.tsx`
   - 增加会话切换检测（`prevSessionIdRef` / `isSwitchingSessionRef`）。
   - 会话切换时重置滚动状态，并在加载结束后使用 `scrollIntoView({ behavior: 'auto' })` 定位到底部，避免平滑滚动带来的跳动。
   - 自动滚动策略改为统一 `auto`（用户手动“回到底部”仍保留 `smooth`）。
   - 消息区容器结构稳定化（同一主容器内切换 loading/empty/messages）。
   - 滚动容器添加 `scrollbarGutter: 'stable'`，减少有无滚动条导致的横向抖动。

3. `src/renderer/src/components/chat/MessageList.tsx`
   - 新增 `disableMountAnimation?: boolean` 参数。
   - 向 `MessageBubble` 透传 `shouldAnimateMount`，切换会话时可关闭历史消息批量入场动画。

4. `src/renderer/src/components/chat/MessageBubble.tsx`
   - 新增 `shouldAnimateMount?: boolean` 参数。
   - `motion.div` 的 `initial` 改为可控：`shouldAnimateMount ? { opacity: 0, y: 8 } : false`。

## 影响范围

- 仅涉及 Renderer Chat 相关组件；IPC contract 无变化。
- 删除逻辑仍复用原有 store action / IPC handler。

## 验证建议

1. 会话切换
   - 在长对话/短对话/空对话之间快速切换，观察内容区是否仍有明显抖动。
   - 切换后自动定位与滚动条表现是否稳定。

2. 删除流程
   - 点击垃圾桶后应立即弹窗。
   - 点取消不删除；点确认删除成功后会话移除。
   - 删除当前会话与最后一个会话时状态正确。

3. 工程校验
   - `pnpm typecheck`
   - `pnpm build`
