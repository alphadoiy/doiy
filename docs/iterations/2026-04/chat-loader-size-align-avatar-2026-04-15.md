# Chat 首包 Loader 尺寸对齐头像（2026-04-15）

## 变更

- 将首包 loading 的 `HypotrochoidLoader` 尺寸从 `24` 提升到 `30`，确保视觉高度与 AI 头像（28px）至少一致，并略高一点以增强可见性。

## 影响文件

- `src/renderer/src/components/chat/MessageBubble.tsx`
