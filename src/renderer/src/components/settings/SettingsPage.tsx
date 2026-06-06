import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import {
  Bot,
  DatabaseZap,
  HardDrive,
  Package,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react'
import * as Tooltip from '@radix-ui/react-tooltip'
import {
  selectSettingsBaseUrl,
  selectSettingsEmbeddingBaseUrl,
  selectSettingsEmbeddingDimensions,
  selectSettingsEmbeddingHasToken,
  selectSettingsEmbeddingModel,
  selectSettingsEmbeddingTokenInput,
  selectSettingsError,
  selectSettingsHasToken,
  selectSettingsIsLoading,
  selectSettingsIsSaving,
  selectSettingsModel,
  selectSettingsProviderName,
  selectSettingsSavedAt,
  selectSettingsTokenInput,
  useSettingsStore,
} from '../../store/useSettingsStore'
import { usePythonSandboxStore } from '../../store/usePythonSandboxStore'
import { useRuntimeProvisionStore } from '../../store/useRuntimeProvisionStore'
import { Skeleton } from '../ui'
import { FormInput, FormSelect, NumberInput, SecretInput } from './SettingsFormControls'

function formatSavedAt(timestamp: number | null): string {
  if (!timestamp) return ''
  return new Intl.DateTimeFormat('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(timestamp)
}

function tokenStatus(tokenInput: string, hasToken: boolean, label: string): string {
  return tokenInput.trim()
    ? `将使用新 ${label} 覆盖当前凭证`
    : hasToken
      ? `已保存 ${label}，留空则保持不变`
      : `尚未保存 ${label}`
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`
}

const PROVIDERS = [
  {
    value: 'openai',
    label: 'OpenAI',
    description: '官方 OpenAI API 或兼容 OpenAI 格式的网关。',
  },
  {
    value: 'anthropic-compatible',
    label: 'Anthropic-compatible',
    description: '兼容 Anthropic Messages API 的代理或自建服务。',
  },
] as const

const CLEARABLE_STORAGE_CATEGORIES = new Set(['downloads', 'pip-cache', 'temp'])

function isClearableStorageCategory(category: string): category is 'downloads' | 'pip-cache' | 'temp' {
  return CLEARABLE_STORAGE_CATEGORIES.has(category)
}

type SectionProps = {
  id?: string
  title: string
  description: string
  icon: ReactNode
  children: ReactNode
}

function Section({ id, title, description, icon, children }: SectionProps) {
  return (
    <section id={id} className="scroll-mt-5">
      <div className="mb-6 flex gap-3">
        <span className="mt-0.5 inline-flex size-7 shrink-0 items-center justify-center rounded-lg text-[var(--on-surface)]">
          {icon}
        </span>
        <div className="min-w-0 space-y-1">
          <h2 className="text-lg font-semibold tracking-tight text-[var(--on-surface)]">{title}</h2>
          <p className="max-w-xl text-xs leading-relaxed text-[var(--on-surface-variant)]">{description}</p>
        </div>
      </div>
      <div className="space-y-5">{children}</div>
    </section>
  )
}

type ConfigRowProps = {
  id: string
  label: string
  hint?: string
  children: ReactNode
}

function ConfigRow({ id, label, hint, children }: ConfigRowProps) {
  return (
    <div className="grid gap-2 py-2 lg:grid-cols-[11rem_minmax(0,1fr)] lg:items-start">
      <label id={`${id}-label`} className="pt-3 text-sm font-medium text-[var(--on-surface)]" htmlFor={id}>
        {label}
      </label>
      <div className="min-w-0 space-y-1.5">
        {children}
        {hint ? <p className="text-xs leading-relaxed text-[var(--on-surface-variant)]">{hint}</p> : null}
      </div>
    </div>
  )
}

type ByokPanelProps = {
  id: string
  icon: ReactNode
  title: string
  description: string
  children: ReactNode
}

function ByokPanel({ id, icon, title, description, children }: ByokPanelProps) {
  return (
    <section id={id} className="scroll-mt-5 rounded-2xl bg-[color-mix(in_srgb,var(--on-surface)_3.5%,transparent)] px-5 py-5 sm:px-6">
      <div className="grid gap-5 xl:grid-cols-[15rem_minmax(0,1fr)]">
        <div className="min-w-0">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 inline-flex size-8 shrink-0 items-center justify-center rounded-xl bg-[color-mix(in_srgb,var(--on-surface)_6%,transparent)] text-[var(--on-surface)]">
              {icon}
            </span>
            <div className="min-w-0">
              <h2 className="text-lg font-semibold tracking-tight text-[var(--on-surface)]">{title}</h2>
              <p className="mt-1 text-xs leading-relaxed text-[var(--on-surface-variant)]">{description}</p>
            </div>
          </div>
        </div>
        <div className="min-w-0 space-y-2">{children}</div>
      </div>
    </section>
  )
}

function PythonSandboxSkeleton() {
  return (
    <Section
      title="Python 沙箱"
      description="Skill 脚本共享一个受控 Python 环境。包变更经过确认，能力包按需安装。"
      icon={<HardDrive size={20} strokeWidth={1.8} />}
    >
      <div className="space-y-5" aria-label="正在加载 Python 环境">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[color-mix(in_srgb,var(--on-surface)_4%,transparent)] px-4 py-3">
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className="h-4 w-28" />
            <Skeleton className="h-3 w-56 max-w-full" />
          </div>
          <Skeleton className="h-[var(--control-height-md)] w-20 rounded-[var(--control-radius-md)]" />
        </div>

        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="min-h-16 rounded-xl bg-[color-mix(in_srgb,var(--on-surface)_4%,transparent)] px-3 py-2.5">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="mt-2 h-4 w-14" />
            </div>
          ))}
        </div>

        <div className="space-y-2">
          <Skeleton className="h-4 w-16" />
          <div className="grid gap-2 lg:grid-cols-3">
            {Array.from({ length: 3 }).map((_, index) => (
              <div key={index} className="rounded-xl bg-[color-mix(in_srgb,var(--on-surface)_4%,transparent)] p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1 space-y-2">
                    <Skeleton className="h-4 w-24" />
                    <Skeleton className="h-3 w-full" />
                    <Skeleton className="h-3 w-4/5" />
                  </div>
                  <Skeleton className="size-4 rounded-[var(--radius-sm)]" />
                </div>
                <div className="mt-3 flex items-center justify-between gap-2">
                  <Skeleton className="h-3 w-20" />
                  <Skeleton className="h-[var(--control-height-sm)] w-14 rounded-[var(--control-radius-sm)]" />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-3">
          <div className="flex flex-col gap-2 sm:flex-row">
            <Skeleton className="h-[var(--control-height-lg)] flex-1 rounded-[var(--control-radius-lg)]" />
            <Skeleton className="h-[var(--control-height-md)] w-20 rounded-[var(--control-radius-md)]" />
          </div>
          <Skeleton className="h-[var(--control-height-lg)] rounded-[var(--control-radius-lg)]" />
          <div className="rounded-xl bg-[color-mix(in_srgb,var(--on-surface)_4%,transparent)] px-3 py-2.5">
            {Array.from({ length: 5 }).map((_, index) => (
              <div key={index} className="flex items-center justify-between gap-3 py-2">
                <div className="min-w-0 flex-1 space-y-1.5">
                  <Skeleton className="h-4 w-32" />
                  <Skeleton className="h-3 w-56 max-w-full" />
                </div>
                <Skeleton className="h-[var(--control-height-sm)] w-14 rounded-[var(--control-radius-sm)]" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </Section>
  )
}

function PythonSandboxPanel() {
  const snapshot = usePythonSandboxStore((state) => state.snapshot)
  const loading = usePythonSandboxStore((state) => state.loading)
  const busy = usePythonSandboxStore((state) => state.busy)
  const error = usePythonSandboxStore((state) => state.error)
  const load = usePythonSandboxStore((state) => state.load)
  const subscribe = usePythonSandboxStore((state) => state.subscribe)
  const install = usePythonSandboxStore((state) => state.install)
  const uninstall = usePythonSandboxStore((state) => state.uninstall)
  const installPack = usePythonSandboxStore((state) => state.installPack)
  const uninstallPack = usePythonSandboxStore((state) => state.uninstallPack)
  const clear = usePythonSandboxStore((state) => state.clear)
  const reset = usePythonSandboxStore((state) => state.reset)
  const provisionPhase = useRuntimeProvisionStore((state) => state.progress?.phase)
  const [packageInput, setPackageInput] = useState('')
  const [query, setQuery] = useState('')

  useEffect(() => {
    void load()
    return subscribe()
  }, [load, subscribe])

  useEffect(() => {
    if (provisionPhase === 'complete' || provisionPhase === 'failed') {
      void load()
    }
  }, [load, provisionPhase])

  const packages = snapshot?.packages.filter((item) => item.name.toLowerCase().includes(query.trim().toLowerCase())) ?? []
  const actionClass = 'inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-transparent bg-[color-mix(in_srgb,var(--on-surface)_7%,transparent)] px-3 text-xs font-medium text-[var(--on-surface)] transition-colors hover:bg-[var(--kb-hover)] disabled:cursor-not-allowed disabled:opacity-45'
  const operationLabel = snapshot?.operation
    ? `${snapshot.operation.label} · ${formatSavedAt(snapshot.operation.startedAt)}`
    : null

  if (loading && !snapshot) {
    return <PythonSandboxSkeleton />
  }

  return (
    <Section title="Python 沙箱" description="Skill 脚本共享一个受控 Python 环境。包变更经过确认，能力包按需安装。" icon={<HardDrive size={20} strokeWidth={1.8} />}>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[color-mix(in_srgb,var(--on-surface)_4%,transparent)] px-4 py-3">
        <div>
          <p className="text-sm font-semibold text-[var(--on-surface)]">
            {operationLabel ? '正在处理' : snapshot?.healthy ? '运行正常' : loading ? '正在读取' : '需要检查'}
          </p>
          <p className="mt-1 text-xs text-[var(--on-surface-variant)]">{snapshot?.pythonVersion ?? '尚未检测到 Python venv'} · {formatBytes(snapshot?.totalBytes ?? 0)}</p>
          {operationLabel ? (
            <p className="mt-1 inline-flex items-center gap-1 text-xs text-[var(--on-surface-variant)]">
              <RefreshCw size={12} className="animate-spin" />
              {operationLabel}
            </p>
          ) : null}
        </div>
        <button type="button" className={actionClass} disabled={busy} onClick={() => {
          if (window.confirm('重建 Python 沙箱？用户安装包和能力包会被移除。')) void reset()
        }}>
          <RotateCcw size={14} />重建
        </button>
      </div>

      {error ? <p className="text-xs text-[var(--kb-danger-fg)]">{error}</p> : null}

      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {snapshot?.storage.map((item) => (
          <div key={item.category} className="flex min-h-16 items-center justify-between gap-2 rounded-xl bg-[color-mix(in_srgb,var(--on-surface)_4%,transparent)] px-3 py-2.5">
            <div className="min-w-0">
              <p className="truncate text-xs text-[var(--on-surface-variant)]">{item.label}</p>
              <p className="mt-1 text-sm font-semibold text-[var(--on-surface)]">{formatBytes(item.bytes)}</p>
            </div>
            {item.clearable ? (
              <button type="button" aria-label={`清理${item.label}`} title={`清理${item.label}`} disabled={busy} className="rounded-md p-1.5 text-[var(--on-surface-variant)] hover:bg-[var(--kb-hover)] hover:text-[var(--on-surface)] disabled:opacity-45" onClick={() => {
                if (isClearableStorageCategory(item.category)) void clear(item.category)
              }}>
                <Trash2 size={14} />
              </button>
            ) : null}
          </div>
        ))}
      </div>

      <div className="space-y-2">
        <h3 className="text-sm font-semibold text-[var(--on-surface)]">能力包</h3>
        <div className="grid gap-2 lg:grid-cols-3">
          {snapshot?.capabilityPacks.map((pack) => (
            <div key={pack.id} className="rounded-xl bg-[color-mix(in_srgb,var(--on-surface)_4%,transparent)] p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[var(--on-surface)]">{pack.label}</p>
                  <p className="mt-1 text-xs leading-relaxed text-[var(--on-surface-variant)]">{pack.description}</p>
                </div>
                <Package size={15} className="shrink-0 text-[var(--on-surface-variant)]" />
              </div>
              <div className="mt-3 flex items-center justify-between gap-2">
                <span className="text-[11px] text-[var(--on-surface-variant)]">{pack.installed ? `${formatBytes(pack.diskBytes)} · ${pack.signatureStatus}` : '未安装'}</span>
                <button type="button" className={actionClass} disabled={busy} onClick={() => void (pack.installed ? uninstallPack(pack.id) : installPack(pack.id))}>
                  {pack.installed ? '卸载' : '安装'}
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <FormInput
              value={packageInput}
              onValueChange={setPackageInput}
              placeholder="安装包，例如 requests>=2.32"
              leadingIcon={<Plus size={14} />}
            />
          </div>
          <button type="button" className={actionClass} disabled={busy || !packageInput.trim()} onClick={() => {
            void install([packageInput.trim()]).then((ok) => { if (ok) setPackageInput('') })
          }}>安装包</button>
        </div>
        <div className="relative">
          <FormInput
            value={query}
            onValueChange={setQuery}
            placeholder="搜索已安装包"
            leadingIcon={<Search size={14} />}
          />
        </div>
        <div className="max-h-72 overflow-y-auto rounded-xl bg-[color-mix(in_srgb,var(--on-surface)_4%,transparent)]">
          {packages.map((item) => (
            <div key={item.name} className="flex items-center justify-between gap-3 px-3 py-2.5">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-[var(--on-surface)]">{item.name} <span className="text-xs font-normal text-[var(--on-surface-variant)]">{item.version}</span></p>
                <p className="mt-0.5 truncate text-[11px] text-[var(--on-surface-variant)]">{item.source} · {formatBytes(item.bytes)}{item.reverseDependencies.length ? ` · 被 ${item.reverseDependencies.join(', ')} 使用` : ''}</p>
              </div>
              {!item.protected ? <button type="button" className={actionClass} disabled={busy} onClick={() => {
                if (window.confirm(`卸载 ${item.name}？`)) void uninstall([item.name])
              }}>卸载</button> : null}
            </div>
          ))}
        </div>
      </div>
    </Section>
  )
}

type SettingsPageProps = {
  section?: 'byok' | 'python'
}

export default function SettingsPage({ section = 'byok' }: SettingsPageProps) {
  const [showToken, setShowToken] = useState(false)
  const [showEmbeddingToken, setShowEmbeddingToken] = useState(false)

  const baseUrl = useSettingsStore(selectSettingsBaseUrl)
  const providerName = useSettingsStore(selectSettingsProviderName)
  const model = useSettingsStore(selectSettingsModel)
  const tokenInput = useSettingsStore(selectSettingsTokenInput)
  const hasToken = useSettingsStore(selectSettingsHasToken)
  const embeddingBaseUrl = useSettingsStore(selectSettingsEmbeddingBaseUrl)
  const embeddingModel = useSettingsStore(selectSettingsEmbeddingModel)
  const embeddingTokenInput = useSettingsStore(selectSettingsEmbeddingTokenInput)
  const embeddingHasToken = useSettingsStore(selectSettingsEmbeddingHasToken)
  const embeddingDimensions = useSettingsStore(selectSettingsEmbeddingDimensions)
  const isLoading = useSettingsStore(selectSettingsIsLoading)
  const isSaving = useSettingsStore(selectSettingsIsSaving)
  const error = useSettingsStore(selectSettingsError)
  const savedAt = useSettingsStore(selectSettingsSavedAt)
  const load = useSettingsStore((s) => s.load)
  const setProviderName = useSettingsStore((s) => s.setProviderName)
  const setBaseUrl = useSettingsStore((s) => s.setBaseUrl)
  const setModel = useSettingsStore((s) => s.setModel)
  const setTokenInput = useSettingsStore((s) => s.setTokenInput)
  const setEmbeddingBaseUrl = useSettingsStore((s) => s.setEmbeddingBaseUrl)
  const setEmbeddingModel = useSettingsStore((s) => s.setEmbeddingModel)
  const setEmbeddingTokenInput = useSettingsStore((s) => s.setEmbeddingTokenInput)
  const setEmbeddingDimensions = useSettingsStore((s) => s.setEmbeddingDimensions)
  const save = useSettingsStore((s) => s.save)

  useEffect(() => {
    void load()
  }, [load])

  const busy = isLoading || isSaving
  const isByokSection = section === 'byok'
  const generationConfigured = Boolean(providerName.trim() && baseUrl.trim() && model.trim())
  const embeddingConfigured = Boolean(embeddingBaseUrl.trim() && embeddingModel.trim())

  const generationBlock = (
    <ByokPanel
      id="model-settings"
      title="生成模型"
      description="用于 Chat、Agent、工具调用等文本生成任务。"
      icon={<Sparkles size={18} strokeWidth={1.8} />}
    >
      <ConfigRow
        id="provider-name"
        label="接口兼容类型"
        hint="下拉项含简要说明；Anthropic-compatible 适用于兼容 Anthropic Messages API 的端点。"
      >
        <FormSelect
          id="provider-name"
          value={providerName}
          options={PROVIDERS}
          onValueChange={setProviderName}
          disabled={busy}
          leadingIcon={<Bot size={16} />}
        />
      </ConfigRow>

      <ConfigRow id="provider-base-url" label="API Base URL" hint="例如：https://api.openai.com/v1">
        <FormInput
          id="provider-base-url"
          type="url"
          value={baseUrl}
          onValueChange={setBaseUrl}
          placeholder="https://api.example.com/v1"
          disabled={busy}
        />
      </ConfigRow>

      <ConfigRow id="chat-model" label="生成模型 ID">
        <FormInput
          id="chat-model"
          type="text"
          value={model}
          onValueChange={setModel}
          placeholder="例如: gpt-4.1-mini"
          disabled={busy}
        />
      </ConfigRow>

      <ConfigRow id="provider-token" label="API Key" hint={tokenStatus(tokenInput, hasToken, 'token')}>
        <SecretInput
          id="provider-token"
          value={tokenInput}
          onValueChange={setTokenInput}
          placeholder={hasToken ? '已保存密钥，输入新 token 后可查看' : '输入新的访问 token'}
          disabled={busy}
          revealed={showToken}
          onRevealChange={setShowToken}
          concealLabel="隐藏 token"
          revealLabel="显示 token"
          savedSecret={hasToken}
        />
      </ConfigRow>
    </ByokPanel>
  )

  const embeddingBlock = (
    <ByokPanel
      id="embedding-settings"
      title="Embedding 模型"
      description="用于知识库入库、向量检索和相似度搜索。未使用知识库时可以不配置。"
      icon={<DatabaseZap size={18} strokeWidth={1.8} />}
    >
      <ConfigRow id="embedding-base-url" label="API Base URL" hint="例如：https://router.example.com/v1">
        <FormInput
          id="embedding-base-url"
          type="url"
          value={embeddingBaseUrl}
          onValueChange={setEmbeddingBaseUrl}
          placeholder="https://api.example.com/v1"
          disabled={busy}
        />
      </ConfigRow>

      <ConfigRow id="embedding-model" label="Embedding 模型 ID">
        <FormInput
          id="embedding-model"
          type="text"
          value={embeddingModel}
          onValueChange={setEmbeddingModel}
          placeholder="text-embedding-3-small"
          disabled={busy}
        />
      </ConfigRow>

      <ConfigRow id="embedding-dimensions" label="向量维度" hint="可自动检测输出维度；需要固定维度时再填写。">
        <NumberInput
          id="embedding-dimensions"
          min={1}
          value={embeddingDimensions}
          onValueChange={setEmbeddingDimensions}
          placeholder="1536"
          disabled={busy}
        />
      </ConfigRow>

      <ConfigRow
        id="embedding-token"
        label="Embedding API Key"
        hint={tokenStatus(embeddingTokenInput, embeddingHasToken, 'embedding key')}
      >
        <SecretInput
          id="embedding-token"
          value={embeddingTokenInput}
          onValueChange={setEmbeddingTokenInput}
          placeholder={embeddingHasToken ? '已保存密钥，输入新 embedding key 后可查看' : '输入新的 embedding key'}
          disabled={busy}
          revealed={showEmbeddingToken}
          onRevealChange={setShowEmbeddingToken}
          concealLabel="隐藏 embedding key"
          revealLabel="显示 embedding key"
          savedSecret={embeddingHasToken}
        />
      </ConfigRow>
    </ByokPanel>
  )
  const pythonSandboxBlock = <PythonSandboxPanel />

  const statusMessage = error
    ? { tone: 'error' as const, text: error }
    : isLoading
      ? { tone: 'muted' as const, text: '正在读取本地配置…' }
      : savedAt
        ? { tone: 'muted' as const, text: `已保存 · ${formatSavedAt(savedAt)}` }
        : { tone: 'muted' as const, text: '保存后对新的 query 和 ingest 生效' }

  return (
    <div className="flex min-h-full flex-col">
      <div className="mx-auto flex w-full max-w-6xl flex-col px-4 py-4 sm:px-6 sm:py-6 lg:px-8">
        <main className="flex min-h-0 flex-col bg-transparent">
          <div className="doiy-scrollbar-stable px-1 py-2 sm:px-2 sm:py-4 lg:px-4">
            <nav className="mb-4 flex rounded-xl bg-[color-mix(in_srgb,var(--on-surface)_4%,transparent)] p-1 min-[900px]:hidden" aria-label="设置分区">
              <a
                href="#model-settings"
                className={`flex h-9 flex-1 items-center justify-center rounded-lg text-sm font-medium transition-colors ${
                  isByokSection
                    ? 'bg-[var(--surface)] text-[var(--on-surface)] shadow-sm'
                    : 'text-[var(--on-surface-variant)] hover:bg-[var(--kb-hover)] hover:text-[var(--on-surface)]'
                }`}
              >
                BYOK
              </a>
              <a
                href="#python-sandbox-settings"
                className={`flex h-9 flex-1 items-center justify-center rounded-lg text-sm font-medium transition-colors ${
                  !isByokSection
                    ? 'bg-[var(--surface)] text-[var(--on-surface)] shadow-sm'
                    : 'text-[var(--on-surface-variant)] hover:bg-[var(--kb-hover)] hover:text-[var(--on-surface)]'
                }`}
              >
                Python 环境
              </a>
            </nav>
            {isByokSection ? (
              <>
                <div className="mb-6 flex flex-col gap-4">
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
                    <div className="min-w-0">
                      <h1 className="text-2xl font-semibold tracking-tight text-[var(--on-surface)]">
                        模型与检索配置
                      </h1>
                      <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[var(--on-surface-variant)]">
                        配置 Chat / Agent 使用的生成模型，以及知识库检索使用的 Embedding 模型。
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2 text-xs font-medium">
                      <span className="rounded-full bg-[color-mix(in_srgb,var(--on-surface)_7%,transparent)] px-3 py-1 text-[var(--on-surface)]">
                        生成模型：{generationConfigured ? '已配置' : '待配置'}
                      </span>
                      <span className="rounded-full bg-[color-mix(in_srgb,var(--on-surface)_7%,transparent)] px-3 py-1 text-[var(--on-surface)]">
                        Embedding：{embeddingConfigured ? '已配置' : '待配置'}
                      </span>
                    </div>
                  </div>

                  <div className="grid gap-3 rounded-2xl bg-[color-mix(in_srgb,var(--on-surface)_3.5%,transparent)] px-5 py-4 lg:grid-cols-2">
                    <div className="flex min-w-0 items-start gap-3">
                      <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-[color-mix(in_srgb,var(--on-surface)_6%,transparent)] text-[var(--on-surface)]">
                        <Sparkles size={18} strokeWidth={1.8} />
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[var(--on-surface)]">
                          生成模型：{generationConfigured ? '已配置' : '待配置'}
                        </p>
                        <p className="mt-1 truncate text-xs text-[var(--on-surface-variant)]">
                          接口：{providerName || '未选择'} · 模型：{model || '未填写'}
                        </p>
                      </div>
                    </div>
                    <div className="flex min-w-0 items-start gap-3">
                      <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-[color-mix(in_srgb,var(--on-surface)_6%,transparent)] text-[var(--on-surface)]">
                        <DatabaseZap size={18} strokeWidth={1.8} />
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[var(--on-surface)]">
                          Embedding：{embeddingConfigured ? '已配置' : '待配置'}
                        </p>
                        <p className="mt-1 truncate text-xs text-[var(--on-surface-variant)]">
                          模型：{embeddingModel || '未填写'} · 维度：{embeddingDimensions || '自动'}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="space-y-4">
                  {generationBlock}
                  {embeddingBlock}
                </div>
              </>
            ) : (
              <div id="python-sandbox-settings" className="scroll-mt-5">
                {pythonSandboxBlock}
              </div>
            )}
          </div>

          {isByokSection ? (
            <footer className="shrink-0 px-1 pb-4 pt-1 sm:px-2 lg:px-4">
              <div className="flex flex-col gap-3 rounded-2xl bg-[color-mix(in_srgb,var(--on-surface)_4%,transparent)] px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                <p
                  className={`min-h-5 text-sm leading-5 lg:hidden ${
                    statusMessage.tone === 'error' ? 'text-[var(--kb-danger-fg)]' : 'text-[var(--on-surface-variant)]'
                  }`}
                >
                  {statusMessage.text}
                </p>
                <span
                  className={`hidden text-sm lg:inline ${
                    statusMessage.tone === 'error' ? 'text-[var(--kb-danger-fg)]' : 'text-[var(--on-surface-variant)]'
                  }`}
                >
                  {statusMessage.text}
                </span>
                <div className="w-full sm:w-auto sm:shrink-0">
                  {busy ? (
                    <Tooltip.Root delayDuration={280}>
                      <Tooltip.Trigger asChild>
                        <span className="block w-full sm:inline-block sm:w-auto">
                          <button
                            type="button"
                            onClick={() => void save()}
                            disabled
                            className="inline-flex w-full min-w-36 items-center justify-center gap-2 rounded-xl bg-[color-mix(in_srgb,var(--on-surface)_8%,transparent)] px-5 py-2.5 text-sm font-medium text-[var(--on-surface-variant)] opacity-70 sm:w-auto"
                          >
                            <Save size={16} />
                            {isSaving ? '保存中…' : '保存设置'}
                          </button>
                        </span>
                      </Tooltip.Trigger>
                      <Tooltip.Portal>
                        <Tooltip.Content
                          side="top"
                          sideOffset={8}
                          className="z-[100] max-w-xs rounded-lg bg-[rgba(30,30,30,0.92)] px-2.5 py-1.5 text-[11px] text-white shadow-lg dark:bg-[rgba(240,240,240,0.95)] dark:text-[#1a1a1a]"
                        >
                          {isLoading ? '配置加载完成后再保存。' : '正在保存到本地…'}
                          <Tooltip.Arrow className="fill-[rgba(30,30,30,0.92)] dark:fill-[rgba(240,240,240,0.95)]" />
                        </Tooltip.Content>
                      </Tooltip.Portal>
                    </Tooltip.Root>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void save()}
                      className="inline-flex w-full min-w-36 items-center justify-center gap-2 rounded-xl bg-[var(--on-surface)] px-5 py-2.5 text-sm font-medium text-[var(--surface)] shadow-[0_12px_30px_-18px_rgba(0,0,0,0.7)] transition-[transform,opacity,box-shadow] duration-150 hover:opacity-90 active:scale-[0.98] sm:w-auto"
                    >
                      <Save size={16} />
                      保存设置
                    </button>
                  )}
                </div>
              </div>
            </footer>
          ) : null}
        </main>
      </div>
    </div>
  )
}
