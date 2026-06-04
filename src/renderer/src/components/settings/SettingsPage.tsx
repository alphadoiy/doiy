import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import {
  Bot,
  Check,
  ChevronDown,
  DatabaseZap,
  Eye,
  EyeOff,
  KeyRound,
  Link2,
  HardDrive,
  Package,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Scale,
  Search,
  Settings2,
  Sparkles,
  Trash2,
} from 'lucide-react'
import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import * as Tabs from '@radix-ui/react-tabs'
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

const LG_QUERY = '(min-width: 1024px)'

function useLgUp(): boolean {
  const [matches, setMatches] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia(LG_QUERY).matches : true,
  )
  useEffect(() => {
    const mq = window.matchMedia(LG_QUERY)
    const onChange = () => setMatches(mq.matches)
    mq.addEventListener('change', onChange)
    setMatches(mq.matches)
    return () => mq.removeEventListener('change', onChange)
  }, [])
  return matches
}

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

const inputClassName =
  'w-full rounded-xl border border-[var(--kb-border)] bg-[var(--surface)]/90 px-4 py-3 text-sm text-[var(--on-surface)] shadow-sm outline-none transition-[border-color,box-shadow,background-color] duration-150 placeholder:text-[var(--on-surface-variant)] focus:border-[var(--kb-accent)] focus:ring-[3px] focus:ring-[color-mix(in_oklch,var(--kb-accent),transparent_82%)] disabled:cursor-not-allowed disabled:opacity-55'

const triggerChevronClass =
  'pointer-events-none absolute top-1/2 right-3.5 -translate-y-1/2 text-[var(--on-surface-variant)] opacity-70'

type FieldProps = {
  id: string
  icon: ReactNode
  label: string
  hint?: string
  children: ReactNode
}

function Field({ id, icon, label, hint, children }: FieldProps) {
  return (
    <div className="space-y-2">
      <label className="flex items-center gap-2 text-[13px] font-medium text-[var(--on-surface)]" htmlFor={id}>
        <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg bg-[var(--kb-card)] text-[var(--on-surface-variant)] ring-1 ring-[var(--kb-card-border)]">
          {icon}
        </span>
        {label}
      </label>
      {children}
      {hint ? <p className="pl-9 text-xs leading-relaxed text-[var(--on-surface-variant)]">{hint}</p> : null}
    </div>
  )
}

type SectionProps = {
  title: string
  description: string
  icon: ReactNode
  children: ReactNode
}

function Section({ title, description, icon, children }: SectionProps) {
  return (
    <section className="rounded-2xl border border-[var(--kb-border)] bg-[color-mix(in_oklch,var(--surface-container),transparent_35%)] p-6 shadow-[0_1px_0_rgba(255,255,255,0.06)_inset,0_12px_40px_-12px_rgba(0,0,0,0.08)] dark:shadow-[0_1px_0_rgba(255,255,255,0.04)_inset,0_12px_40px_-12px_rgba(0,0,0,0.45)]">
      <div className="mb-6 flex gap-3 border-b border-[var(--kb-border)] pb-5">
        <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-[var(--kb-accent)]/12 text-[var(--kb-accent)] ring-1 ring-[var(--kb-accent)]/20">
          {icon}
        </span>
        <div className="min-w-0 space-y-1">
          <h2 className="text-base font-semibold tracking-tight text-[var(--on-surface)]">{title}</h2>
          <p className="text-xs leading-relaxed text-[var(--on-surface-variant)]">{description}</p>
        </div>
      </div>
      <div className="space-y-5">{children}</div>
    </section>
  )
}

type ProviderSelectProps = {
  value: string
  onChange: (value: string) => void
  disabled: boolean
}

function ProviderSelect({ value, onChange, disabled }: ProviderSelectProps) {
  const active = PROVIDERS.find((p) => p.value === value) ?? PROVIDERS[0]
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild disabled={disabled}>
        <button
          type="button"
          id="provider-name"
          className={`${inputClassName} flex w-full cursor-pointer items-center gap-3 pr-10 text-left`}
        >
          <Bot size={16} className="shrink-0 text-[var(--on-surface-variant)]" />
          <span className="min-w-0 flex-1 truncate">{active.label}</span>
          <ChevronDown size={16} className={triggerChevronClass} />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          sideOffset={6}
          align="start"
          className="z-[100] min-w-[var(--radix-dropdown-menu-trigger-width)] max-w-[min(100vw-2rem,22rem)] rounded-xl border border-[var(--kb-menu-border)] bg-[var(--kb-menu-bg)] p-1.5 shadow-[0_12px_40px_-8px_rgba(0,0,0,0.18)] backdrop-blur-xl"
        >
          {PROVIDERS.map((p) => {
            const selected = p.value === value
            return (
              <DropdownMenu.Item
                key={p.value}
                className="flex cursor-pointer gap-3 rounded-lg px-2.5 py-2.5 outline-none transition-colors data-[highlighted]:bg-[var(--kb-hover)]"
                onSelect={() => onChange(p.value)}
              >
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="text-[13px] font-medium text-[var(--on-surface)]">{p.label}</span>
                  <span className="text-[11px] leading-snug text-[var(--on-surface-variant)]">{p.description}</span>
                </div>
                {selected ? <Check size={16} className="mt-0.5 shrink-0 text-[var(--kb-accent)]" strokeWidth={2.5} /> : null}
              </DropdownMenu.Item>
            )
          })}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}

type SecretInputProps = {
  id: string
  value: string
  onChange: (value: string) => void
  placeholder: string
  disabled: boolean
  show: boolean
  onToggleShow: () => void
  toggleLabelShown: string
  toggleLabelHidden: string
}

function SecretInput({
  id,
  value,
  onChange,
  placeholder,
  disabled,
  show,
  onToggleShow,
  toggleLabelShown,
  toggleLabelHidden,
}: SecretInputProps) {
  return (
    <div className="relative">
      <input
        id={id}
        type={show ? 'text' : 'password'}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        disabled={disabled}
        autoComplete="off"
        className={`${inputClassName} pr-12`}
      />
      <Tooltip.Root delayDuration={400}>
        <Tooltip.Trigger asChild>
          <button
            type="button"
            onClick={onToggleShow}
            aria-label={show ? toggleLabelShown : toggleLabelHidden}
            className="absolute top-1/2 right-2.5 inline-flex -translate-y-1/2 cursor-pointer items-center justify-center rounded-lg p-2 text-[var(--on-surface-variant)] transition-[background,color] duration-150 hover:bg-[var(--hover-bg)] hover:text-[var(--on-surface)]"
          >
            {show ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
        </Tooltip.Trigger>
        <Tooltip.Portal>
          <Tooltip.Content
            side="left"
            sideOffset={6}
            className="z-[100] select-none rounded-lg bg-[rgba(30,30,30,0.92)] px-2.5 py-1.5 text-[11px] text-white shadow-lg dark:bg-[rgba(240,240,240,0.95)] dark:text-[#1a1a1a]"
          >
            {show ? '隐藏输入' : '临时显示'}
            <Tooltip.Arrow className="fill-[rgba(30,30,30,0.92)] dark:fill-[rgba(240,240,240,0.95)]" />
          </Tooltip.Content>
        </Tooltip.Portal>
      </Tooltip.Root>
    </div>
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
  const [packageInput, setPackageInput] = useState('')
  const [query, setQuery] = useState('')

  useEffect(() => {
    void load()
    return subscribe()
  }, [load, subscribe])

  const packages = snapshot?.packages.filter((item) => item.name.toLowerCase().includes(query.trim().toLowerCase())) ?? []
  const actionClass = 'inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-[var(--kb-border)] bg-[var(--surface)] px-3 text-xs font-medium text-[var(--on-surface)] transition-colors hover:bg-[var(--kb-hover)] disabled:cursor-not-allowed disabled:opacity-45'
  const operationLabel = snapshot?.operation
    ? `${snapshot.operation.label} · ${formatSavedAt(snapshot.operation.startedAt)}`
    : null

  return (
    <Section title="Python 沙箱" description="Skill 脚本共享一个受控 Python 环境。包变更经过确认，能力包按需安装。" icon={<HardDrive size={20} strokeWidth={1.8} />}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--kb-border)] pb-4">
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
          <div key={item.category} className="flex min-h-16 items-center justify-between gap-2 rounded-lg border border-[var(--kb-border)] bg-[var(--kb-card)] px-3 py-2.5">
            <div className="min-w-0">
              <p className="truncate text-xs text-[var(--on-surface-variant)]">{item.label}</p>
              <p className="mt-1 text-sm font-semibold text-[var(--on-surface)]">{formatBytes(item.bytes)}</p>
            </div>
            {item.clearable ? (
              <button type="button" aria-label={`清理${item.label}`} title={`清理${item.label}`} disabled={busy} className="rounded-md p-1.5 text-[var(--on-surface-variant)] hover:bg-[var(--kb-hover)] hover:text-[var(--on-surface)] disabled:opacity-45" onClick={() => void clear(item.category as 'downloads' | 'pip-cache' | 'temp' | 'skill-artifacts')}>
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
            <div key={pack.id} className="rounded-lg border border-[var(--kb-border)] bg-[var(--kb-card)] p-3">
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
            <Plus size={14} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[var(--on-surface-variant)]" />
            <input value={packageInput} onChange={(event) => setPackageInput(event.target.value)} placeholder="安装包，例如 requests>=2.32" className={`${inputClassName} py-2.5 pl-9`} />
          </div>
          <button type="button" className={actionClass} disabled={busy || !packageInput.trim()} onClick={() => {
            void install([packageInput.trim()]).then((ok) => { if (ok) setPackageInput('') })
          }}>安装包</button>
        </div>
        <div className="relative">
          <Search size={14} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[var(--on-surface-variant)]" />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索已安装包" className={`${inputClassName} py-2.5 pl-9`} />
        </div>
        <div className="max-h-72 overflow-y-auto rounded-lg border border-[var(--kb-border)]">
          {packages.map((item) => (
            <div key={item.name} className="flex items-center justify-between gap-3 border-b border-[var(--kb-border)] px-3 py-2.5 last:border-b-0">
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

export default function SettingsPage() {
  const isLgUp = useLgUp()
  const [mobileTab, setMobileTab] = useState('generation')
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

  const generationBlock = (
    <Section title="生成模型" description="Chat 与 Agent 响应使用的模型与鉴权。" icon={<Sparkles size={20} strokeWidth={1.8} />}>
      <Field
        id="provider-name"
        icon={<Bot size={15} />}
        label="Provider"
        hint="下拉项含简要说明；Anthropic-compatible 适用于兼容 Anthropic Messages API 的端点。"
      >
        <ProviderSelect value={providerName} onChange={setProviderName} disabled={busy} />
      </Field>

      <Field id="provider-base-url" icon={<Link2 size={15} />} label="Base URL">
        <input
          id="provider-base-url"
          type="url"
          value={baseUrl}
          onChange={(event) => setBaseUrl(event.target.value)}
          placeholder="https://api.example.com/v1"
          disabled={busy}
          className={inputClassName}
        />
      </Field>

      <Field id="chat-model" icon={<Bot size={15} />} label="模型">
        <input
          id="chat-model"
          type="text"
          value={model}
          onChange={(event) => setModel(event.target.value)}
          placeholder="例如: gpt-4.1-mini"
          disabled={busy}
          className={inputClassName}
        />
      </Field>

      <Field id="provider-token" icon={<KeyRound size={15} />} label="Token" hint={tokenStatus(tokenInput, hasToken, 'token')}>
        <SecretInput
          id="provider-token"
          value={tokenInput}
          onChange={setTokenInput}
          placeholder={hasToken ? '••••••••••••••••' : '输入新的访问 token'}
          disabled={busy}
          show={showToken}
          onToggleShow={() => setShowToken((v) => !v)}
          toggleLabelShown="隐藏 token"
          toggleLabelHidden="显示 token"
        />
      </Field>
    </Section>
  )

  const embeddingBlock = (
    <Section
      title="Embedding 模型"
      description="知识库入库与向量检索的独立连接配置。"
      icon={<DatabaseZap size={20} strokeWidth={1.8} />}
    >
      <Field id="embedding-base-url" icon={<Link2 size={15} />} label="Base URL">
        <input
          id="embedding-base-url"
          type="url"
          value={embeddingBaseUrl}
          onChange={(event) => setEmbeddingBaseUrl(event.target.value)}
          placeholder="https://api.example.com/v1"
          disabled={busy}
          className={inputClassName}
        />
      </Field>

      <Field id="embedding-model" icon={<DatabaseZap size={15} />} label="Embedding Model">
        <input
          id="embedding-model"
          type="text"
          value={embeddingModel}
          onChange={(event) => setEmbeddingModel(event.target.value)}
          placeholder="text-embedding-3-small"
          disabled={busy}
          className={inputClassName}
        />
      </Field>

      <Field id="embedding-dimensions" icon={<Scale size={15} />} label="维度（可选）">
        <input
          id="embedding-dimensions"
          type="number"
          min={1}
          value={embeddingDimensions}
          onChange={(event) => setEmbeddingDimensions(event.target.value)}
          placeholder="1536"
          disabled={busy}
          className={inputClassName}
        />
      </Field>

      <Field
        id="embedding-token"
        icon={<KeyRound size={15} />}
        label="Embedding API Key"
        hint={tokenStatus(embeddingTokenInput, embeddingHasToken, 'embedding key')}
      >
        <SecretInput
          id="embedding-token"
          value={embeddingTokenInput}
          onChange={setEmbeddingTokenInput}
          placeholder={embeddingHasToken ? '••••••••••••••••' : '输入新的 embedding key'}
          disabled={busy}
          show={showEmbeddingToken}
          onToggleShow={() => setShowEmbeddingToken((v) => !v)}
          toggleLabelShown="隐藏 embedding key"
          toggleLabelHidden="显示 embedding key"
        />
      </Field>
    </Section>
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
    <div className="flex h-full min-h-0 flex-col bg-[var(--surface)]">
      <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col px-5 py-6 sm:px-7 lg:px-8">
        <header className="mb-6 shrink-0 border-b border-[var(--kb-border)] pb-6">
          <div className="flex flex-wrap items-start gap-4">
            <span className="inline-flex size-12 items-center justify-center rounded-2xl bg-[var(--kb-accent)]/14 text-[var(--kb-accent)] ring-1 ring-[var(--kb-accent)]/25">
              <Settings2 size={24} strokeWidth={1.6} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-semibold tracking-tight text-[var(--on-surface)]">设置</h1>
                <span className="rounded-full border border-[var(--kb-border)] bg-[var(--kb-card)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--on-surface-variant)]">
                  本地优先
                </span>
              </div>
              <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[var(--on-surface-variant)]">
                配置生成模型与 Embedding 的地址与凭证。Token 写入系统安全存储，界面不会明文回填已保存的密钥。
              </p>
            </div>
          </div>
        </header>

        <div className="doiy-scrollbar-stable min-h-0 flex-1 overflow-y-auto pb-4">
          {isLgUp ? (
            <div className="grid gap-6 lg:grid-cols-2">
              {generationBlock}
              {embeddingBlock}
              <div className="lg:col-span-2">{pythonSandboxBlock}</div>
            </div>
          ) : (
            <Tabs.Root value={mobileTab} onValueChange={setMobileTab}>
              <Tabs.List
                aria-label="设置分区"
                className="mb-5 flex h-11 w-full shrink-0 rounded-xl border border-[var(--kb-border)] bg-[var(--kb-card)] p-1 ring-1 ring-[var(--kb-card-border)]"
              >
                <Tabs.Trigger
                  value="generation"
                  className="flex flex-1 items-center justify-center gap-2 rounded-lg text-[13px] font-medium text-[var(--on-surface-variant)] transition-all outline-none focus-visible:ring-2 focus-visible:ring-[var(--kb-accent)]/40 data-[state=active]:bg-[var(--surface)] data-[state=active]:text-[var(--on-surface)] data-[state=active]:shadow-sm"
                >
                  <Sparkles size={15} strokeWidth={1.8} />
                  生成模型
                </Tabs.Trigger>
                <Tabs.Trigger
                  value="python-sandbox"
                  className="flex flex-1 items-center justify-center gap-2 rounded-lg text-[13px] font-medium text-[var(--on-surface-variant)] transition-all outline-none focus-visible:ring-2 focus-visible:ring-[var(--kb-accent)]/40 data-[state=active]:bg-[var(--surface)] data-[state=active]:text-[var(--on-surface)] data-[state=active]:shadow-sm"
                >
                  <HardDrive size={15} strokeWidth={1.8} />
                  Python
                </Tabs.Trigger>
                <Tabs.Trigger
                  value="embedding"
                  className="flex flex-1 items-center justify-center gap-2 rounded-lg text-[13px] font-medium text-[var(--on-surface-variant)] transition-all outline-none focus-visible:ring-2 focus-visible:ring-[var(--kb-accent)]/40 data-[state=active]:bg-[var(--surface)] data-[state=active]:text-[var(--on-surface)] data-[state=active]:shadow-sm"
                >
                  <DatabaseZap size={15} strokeWidth={1.8} />
                  Embedding
                </Tabs.Trigger>
              </Tabs.List>
              <Tabs.Content value="generation" className="focus-visible:outline-none">
                {generationBlock}
              </Tabs.Content>
              <Tabs.Content value="embedding" className="focus-visible:outline-none">
                {embeddingBlock}
              </Tabs.Content>
              <Tabs.Content value="python-sandbox" className="focus-visible:outline-none">
                {pythonSandboxBlock}
              </Tabs.Content>
            </Tabs.Root>
          )}
        </div>

        <footer className="sticky bottom-0 z-10 mt-auto shrink-0 border-t border-[var(--kb-border)] bg-[color-mix(in_oklch,var(--surface)_88%,var(--surface-container)_12%)] px-1 py-4 backdrop-blur-md supports-[backdrop-filter]:bg-[color-mix(in_oklch,var(--surface)_72%,var(--surface-container)_28%)]">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
            <p
              className={`min-h-5 text-sm leading-5 ${
                statusMessage.tone === 'error' ? 'text-[var(--kb-danger-fg)]' : 'text-[var(--on-surface-variant)]'
              }`}
            >
              {statusMessage.text}
            </p>
            <div className="w-full sm:w-auto sm:shrink-0">
              {busy ? (
                <Tooltip.Root delayDuration={280}>
                  <Tooltip.Trigger asChild>
                    <span className="block w-full sm:inline-block sm:w-auto">
                      <button
                        type="button"
                        onClick={() => void save()}
                        disabled
                        className="inline-flex w-full min-w-36 items-center justify-center gap-2 rounded-xl bg-[var(--kb-accent)] px-5 py-2.5 text-sm font-medium text-white shadow-md opacity-50 sm:w-auto"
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
                  className="inline-flex w-full min-w-36 items-center justify-center gap-2 rounded-xl bg-[var(--kb-accent)] px-5 py-2.5 text-sm font-medium text-white shadow-md transition-[transform,opacity,box-shadow] duration-150 hover:opacity-90 hover:shadow-lg active:scale-[0.98] sm:w-auto"
                >
                  <Save size={16} />
                  保存设置
                </button>
              )}
            </div>
          </div>
        </footer>
      </div>
    </div>
  )
}
