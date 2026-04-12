import { useEffect, useState } from 'react'
import { Bot, Eye, EyeOff, KeyRound, Link2, Save } from 'lucide-react'
import {
  selectSettingsBaseUrl,
  selectSettingsError,
  selectSettingsHasToken,
  selectSettingsIsLoading,
  selectSettingsIsSaving,
  selectSettingsModel,
  selectSettingsSavedAt,
  selectSettingsTokenInput,
  useSettingsStore,
} from '../../store/useSettingsStore'

function formatSavedAt(timestamp: number | null): string {
  if (!timestamp) return ''
  return new Intl.DateTimeFormat('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(timestamp)
}

export default function SettingsPage() {
  const [showToken, setShowToken] = useState(false)

  const baseUrl = useSettingsStore(selectSettingsBaseUrl)
  const model = useSettingsStore(selectSettingsModel)
  const tokenInput = useSettingsStore(selectSettingsTokenInput)
  const hasToken = useSettingsStore(selectSettingsHasToken)
  const isLoading = useSettingsStore(selectSettingsIsLoading)
  const isSaving = useSettingsStore(selectSettingsIsSaving)
  const error = useSettingsStore(selectSettingsError)
  const savedAt = useSettingsStore(selectSettingsSavedAt)
  const load = useSettingsStore((s) => s.load)
  const setBaseUrl = useSettingsStore((s) => s.setBaseUrl)
  const setModel = useSettingsStore((s) => s.setModel)
  const setTokenInput = useSettingsStore((s) => s.setTokenInput)
  const save = useSettingsStore((s) => s.save)

  useEffect(() => {
    void load()
  }, [load])

  const tokenStatus = tokenInput.trim()
    ? '将使用新 token 覆盖当前凭证'
    : hasToken
      ? '已保存 token，留空则保持不变'
      : '尚未保存 token'

  return (
    <div className="flex h-full min-h-0 bg-[var(--surface)]">
      <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-8 py-8">
        <div className="mb-8">
          <div className="text-[24px] font-semibold text-[var(--on-surface)]">设置</div>
          <p className="mt-2 text-sm text-[var(--on-surface-variant)]">
            配置 Provider 连接地址与访问凭证。token 使用系统安全存储，不会明文回填。
          </p>
        </div>

        <div className="rounded-2xl border border-[var(--outline-variant)] bg-[var(--surface-container)] p-6 shadow-[0_10px_30px_rgba(0,0,0,0.04)]">
          <div className="space-y-6">
            <div>
              <label className="mb-2 flex items-center gap-2 text-sm font-medium text-[var(--on-surface)]" htmlFor="provider-base-url">
                <Link2 size={16} />
                Base URL
              </label>
              <input
                id="provider-base-url"
                type="url"
                value={baseUrl}
                onChange={(event) => setBaseUrl(event.target.value)}
                placeholder="https://api.example.com/v1"
                disabled={isLoading || isSaving}
                className="w-full rounded-xl border border-[var(--outline-variant)] bg-[var(--surface)] px-4 py-3 text-sm text-[var(--on-surface)] outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-[var(--on-surface-variant)] focus:border-[var(--kb-accent)] focus:shadow-[0_0_0_3px_rgba(59,130,246,0.12)] disabled:cursor-not-allowed disabled:opacity-60"
              />
              <p className="mt-2 text-xs text-[var(--on-surface-variant)]">
                仅接受 http/https，保存时会自动去掉末尾斜杠。
              </p>
            </div>

            <div>
              <label className="mb-2 flex items-center gap-2 text-sm font-medium text-[var(--on-surface)]" htmlFor="chat-model">
                <Bot size={16} />
                模型
              </label>
              <input
                id="chat-model"
                type="text"
                value={model}
                onChange={(event) => setModel(event.target.value)}
                placeholder="gpt-4o-mini"
                disabled={isLoading || isSaving}
                className="w-full rounded-xl border border-[var(--outline-variant)] bg-[var(--surface)] px-4 py-3 text-sm text-[var(--on-surface)] outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-[var(--on-surface-variant)] focus:border-[var(--kb-accent)] focus:shadow-[0_0_0_3px_rgba(59,130,246,0.12)] disabled:cursor-not-allowed disabled:opacity-60"
              />
              <p className="mt-2 text-xs text-[var(--on-surface-variant)]">
                指定 Chat 使用的模型 ID，保存后对新会话生效。
              </p>
            </div>

            <div>
              <label className="mb-2 flex items-center gap-2 text-sm font-medium text-[var(--on-surface)]" htmlFor="provider-token">
                <KeyRound size={16} />
                Token
              </label>
              <div className="relative">
                <input
                  id="provider-token"
                  type={showToken ? 'text' : 'password'}
                  value={tokenInput}
                  onChange={(event) => setTokenInput(event.target.value)}
                  placeholder={hasToken ? '••••••••••••••••' : '输入新的访问 token'}
                  disabled={isLoading || isSaving}
                  className="w-full rounded-xl border border-[var(--outline-variant)] bg-[var(--surface)] px-4 py-3 pr-12 text-sm text-[var(--on-surface)] outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-[var(--on-surface-variant)] focus:border-[var(--kb-accent)] focus:shadow-[0_0_0_3px_rgba(59,130,246,0.12)] disabled:cursor-not-allowed disabled:opacity-60"
                />
                <button
                  type="button"
                  onClick={() => setShowToken((value) => !value)}
                  aria-label={showToken ? '隐藏 token' : '显示 token'}
                  className="absolute top-1/2 right-3 inline-flex -translate-y-1/2 cursor-pointer items-center justify-center rounded-md p-1.5 text-[var(--on-surface-variant)] transition-[background,color] duration-150 hover:bg-[var(--hover-bg)] hover:text-[var(--on-surface)]"
                >
                  {showToken ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
              <p className="mt-2 text-xs text-[var(--on-surface-variant)]">{tokenStatus}</p>
            </div>
          </div>

          <div className="mt-6 flex items-center justify-between gap-4 border-t border-[var(--outline-variant)] pt-5">
            <div className="min-h-5 text-sm">
              {error ? (
                <span className="text-[var(--error)]">{error}</span>
              ) : savedAt ? (
                <span className="text-[var(--on-surface-variant)]">已保存 · {formatSavedAt(savedAt)}</span>
              ) : hasToken ? (
                <span className="text-[var(--on-surface-variant)]">已检测到安全存储中的 token</span>
              ) : (
                <span className="text-[var(--on-surface-variant)]">保存后立即生效</span>
              )}
            </div>

            <button
              type="button"
              onClick={() => void save()}
              disabled={isLoading || isSaving}
              className="inline-flex min-w-28 items-center justify-center gap-2 rounded-xl bg-[var(--kb-accent)] px-4 py-2.5 text-sm font-medium text-white transition-[transform,opacity] duration-150 hover:opacity-90 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Save size={16} />
              {isSaving ? '保存中...' : '保存设置'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
