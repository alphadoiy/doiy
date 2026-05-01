# Anthropic-compatible 设置接入（2026-05-01）

## 背景

在不改动 `pi-ai` 依赖的前提下，先新增 Anthropic-compatible 的配置与模型解析能力，用于兼容 Anthropic Messages API 的第三方端点。

## 变更点

1. 设置页新增 provider 选择项：
   - `OpenAI`
   - `Anthropic-compatible`
2. 设置 store 持久化并保存 `providerName`，随 `settings:changed` 同步到 UI。
3. `resolveModelFromSettings` 新增 `anthropic-compatible` 分支：
   - 生成 `Model<'anthropic-messages'>`
   - 保留自定义 `baseUrl`
4. IPC 契约文档补充 `ProviderSettings.providerName` 与保存请求中的 `providerName` 字段。

## 结果

当 provider 选择为 `anthropic-compatible` 时，聊天与 Wiki 链路会使用 Anthropic Messages API 协议进行请求，不再走 OpenAI-compatible fallback。
