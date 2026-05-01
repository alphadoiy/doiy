# 设置页 UI 优化（2026-05-01）

## 目标

优化设置页的信息层级与交互一致性，在不改动业务逻辑的前提下提升可读性与操作效率。

## 变更

1. 重构 `SettingsPage` 结构，抽出复用块：
   - `Section`：统一配置区块容器
   - `Field`：统一 label/icon/hint 的字段结构
2. 统一输入控件视觉规范：
   - 焦点态、禁用态、边框与阴影保持一致
   - Provider 下拉改为自定义箭头样式，视觉与输入框一致
3. 保存区优化：
   - 底部改为 `sticky` 操作条，滚动时仍可直接保存
   - 状态提示（错误/已保存/默认说明）层级更清晰
4. 保持原有行为：
   - store 读写逻辑不变
   - token 显隐与保存流程不变

## 影响范围

- `src/renderer/src/components/settings/SettingsPage.tsx`
