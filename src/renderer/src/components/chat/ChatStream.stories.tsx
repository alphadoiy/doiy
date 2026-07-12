import { useMemo, useState, type ReactNode } from 'react'
import { Code2, FileText, Gauge, ListTree, RotateCcw, Type } from 'lucide-react'
import {
  defaultScenario,
  fadeInScenario,
  finalOnlyScenario,
  inlineCodeScenario,
  longScenario,
  type StreamScenario,
} from './chat-stream-fixtures'
import {
  StreamDebuggerRuntime,
  type VirtualMode,
} from './chat-stream-runtime'

export default {
  title: 'Chat/RenderingIssues',
}

type RenderCaseId = 'stream-order' | 'long-markdown' | 'plain-fade' | 'inline-code' | 'final-only'

type RenderCase = {
  id: RenderCaseId
  title: string
  detail: string
  icon: ReactNode
  scenario: StreamScenario
  historyCount: number
  virtualMode: VirtualMode
  tickMs?: number
}

const renderCases: RenderCase[] = [
  {
    id: 'inline-code',
    title: '行内代码时序',
    detail: '验证 `inline code` 和普通正文是否跟随同一条 stream 链路。',
    icon: <Code2 size={14} strokeWidth={2} />,
    scenario: inlineCodeScenario,
    historyCount: 0,
    virtualMode: 'off',
  },
  {
    id: 'plain-fade',
    title: '纯文本流式',
    detail: '观察普通段落在 buffer 控速下的流式输出。',
    icon: <Type size={14} strokeWidth={2} />,
    scenario: fadeInScenario,
    historyCount: 0,
    virtualMode: 'off',
  },
  {
    id: 'stream-order',
    title: '正文与工具时序',
    detail: '验证文本 delta、工具卡片和 completed 合并后的渲染顺序。',
    icon: <ListTree size={14} strokeWidth={2} />,
    scenario: defaultScenario,
    historyCount: 0,
    virtualMode: 'off',
  },
  {
    id: 'final-only',
    title: '仅终态消息',
    detail: '验证没有 delta 时 completed 携带的最终 parts 可以稳定渲染。',
    icon: <FileText size={14} strokeWidth={2} />,
    scenario: finalOnlyScenario,
    historyCount: 0,
    virtualMode: 'off',
  },
  {
    id: 'long-markdown',
    title: '长 Markdown 压测',
    detail: '验证长内容、历史消息和虚拟列表下的渲染稳定性。',
    icon: <Gauge size={14} strokeWidth={2} />,
    scenario: longScenario,
    historyCount: 96,
    virtualMode: 'auto',
    tickMs: 36,
  },
]

function CaseButton({
  active,
  renderCase,
  onClick,
}: {
  active: boolean
  renderCase: RenderCase
  onClick: () => void
}) {
  return (
    <button
      type="button"
      className={`flex min-h-[72px] min-w-[190px] flex-1 items-start gap-2 rounded-lg border px-3 py-2 text-left transition-colors ${
        active
          ? 'border-(--kb-card-border-hover) bg-(--kb-active) text-(--on-surface)'
          : 'border-(--kb-border) bg-(--kb-card) text-(--on-surface-variant) hover:bg-(--kb-hover)'
      }`}
      onClick={onClick}
    >
      <span className="mt-0.5 shrink-0 text-(--on-surface)">{renderCase.icon}</span>
      <span className="min-w-0">
        <span className="block text-[12px] font-semibold text-(--on-surface)">{renderCase.title}</span>
        <span className="mt-1 block text-[11px] leading-4 text-(--outline-variant)">{renderCase.detail}</span>
      </span>
    </button>
  )
}

export const RenderingPlayground = () => {
  const [selectedCaseId, setSelectedCaseId] = useState<RenderCaseId>('inline-code')
  const [runtimeKey, setRuntimeKey] = useState(0)
  const [tickMs, setTickMs] = useState(72)
  const [historyCount, setHistoryCount] = useState(96)
  const [virtualMode, setVirtualMode] = useState<VirtualMode>('auto')

  const selectedCase = useMemo(
    () => renderCases.find((item) => item.id === selectedCaseId) ?? renderCases[0],
    [selectedCaseId],
  )

  const restart = () => setRuntimeKey((value) => value + 1)
  const selectCase = (caseId: RenderCaseId) => {
    const next = renderCases.find((item) => item.id === caseId) ?? renderCases[0]
    setSelectedCaseId(next.id)
    setTickMs(next.tickMs ?? next.scenario.tickMs)
    setHistoryCount(next.historyCount)
    setVirtualMode(next.virtualMode)
    setRuntimeKey((value) => value + 1)
  }

  const effectiveHistoryCount = selectedCase.id === 'long-markdown' ? historyCount : selectedCase.historyCount
  const effectiveVirtualMode = selectedCase.id === 'long-markdown' ? virtualMode : selectedCase.virtualMode

  return (
    <div className="grid w-full max-w-[980px] gap-3">
      <div className="rounded-lg border border-(--kb-border) bg-(--surface-container) p-3">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-[13px] font-semibold text-(--on-surface)">对话流渲染问题测试台</div>
            <div className="mt-1 text-[12px] leading-5 text-(--outline-variant)">
              使用同一个 stream runtime，通过按钮切换复现用例，避免 Ladle 里散落多个临时页面。
            </div>
          </div>
          <button
            type="button"
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-(--kb-border) bg-(--kb-card) px-3 text-[12px] font-medium text-(--on-surface) transition-colors hover:bg-(--kb-hover)"
            onClick={restart}
          >
            <RotateCcw size={13} strokeWidth={2} />
            重启当前用例
          </button>
        </div>

        <div className="grid grid-cols-[repeat(auto-fit,minmax(190px,1fr))] gap-2">
          {renderCases.map((item) => (
            <CaseButton
              key={item.id}
              active={item.id === selectedCase.id}
              renderCase={item}
              onClick={() => selectCase(item.id)}
            />
          ))}
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-(--kb-border) pt-3">
          <label className="flex min-w-[240px] items-center gap-2 text-[12px] text-(--on-surface)">
            <span className="shrink-0">输出速度</span>
            <input
              className="w-full accent-(--kb-accent)"
              type="range"
              min={20}
              max={220}
              step={4}
              value={tickMs}
              onChange={(event) => setTickMs(Number(event.currentTarget.value))}
              onMouseUp={restart}
              onTouchEnd={restart}
            />
            <span className="w-12 text-right text-(--outline-variant)">{tickMs}ms</span>
          </label>

          {selectedCase.id === 'long-markdown' ? (
            <>
              <span className="mx-1 h-4 w-px bg-(--kb-border)" />
              {[0, 48, 96, 180].map((count) => (
                <button
                  key={count}
                  type="button"
                  className={`rounded-md border px-2.5 py-1 text-[12px] transition-colors ${
                    historyCount === count
                      ? 'border-(--kb-card-border-hover) bg-(--kb-active) text-(--on-surface)'
                      : 'border-(--kb-border) bg-transparent text-(--on-surface-variant) hover:bg-(--kb-hover)'
                  }`}
                  onClick={() => {
                    setHistoryCount(count)
                    restart()
                  }}
                >
                  历史 {count}
                </button>
              ))}
              {(['auto', 'on', 'off'] as VirtualMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  className={`rounded-md border px-2.5 py-1 text-[12px] transition-colors ${
                    virtualMode === mode
                      ? 'border-(--kb-card-border-hover) bg-(--kb-active) text-(--on-surface)'
                      : 'border-(--kb-border) bg-transparent text-(--on-surface-variant) hover:bg-(--kb-hover)'
                  }`}
                  onClick={() => {
                    setVirtualMode(mode)
                    restart()
                  }}
                >
                  virtual {mode}
                </button>
              ))}
            </>
          ) : null}
        </div>

        <div className="mt-2 flex items-center gap-1.5 text-[11px] leading-5 text-(--outline-variant)">
          <FileText size={12} strokeWidth={2} />
          当前用例：{selectedCase.title}
        </div>
      </div>

      <StreamDebuggerRuntime
        key={`${runtimeKey}-${selectedCase.id}-${effectiveHistoryCount}-${effectiveVirtualMode}`}
        scenario={selectedCase.scenario}
        historyCount={effectiveHistoryCount}
        tickMs={tickMs}
        virtualMode={effectiveVirtualMode}
        onResetRuntime={restart}
      />
    </div>
  )
}
