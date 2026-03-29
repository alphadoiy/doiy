# 模块职责边界

版本：v0.1  
更新时间：2026-03-29

## Main（src/main/index.ts 及后续 services）

职责：

1. 窗口与系统行为（创建、置顶、控制）
2. 本地文件读写与偏好持久化
3. IPC handler 注册与业务编排

非职责：

1. UI 渲染与组件状态
2. 视图布局与样式细节

## Preload（src/preload/index.ts）

职责：

1. 通过 contextBridge 暴露白名单 API
2. 屏蔽底层 IPC 细节给渲染层

非职责：

1. 业务决策逻辑
2. 文件系统直接操作

## Renderer（src/*）

职责：

1. UI 与用户交互
2. 状态管理与展示逻辑
3. 调用 preload API 发起系统操作

非职责：

1. 直接访问 Node API
2. 直接持久化关键配置到系统目录
