import { useState } from 'react'
import {
  defaultScenario,
  fadeInScenario,
  longScenario,
  StreamDebuggerRuntime,
  type VirtualMode,
} from './chat-stream-runtime'

export default {
  title: 'Chat/StreamingConversation',
}

export const StreamDebugger = () => {
  const [runtimeKey, setRuntimeKey] = useState(0)

  return (
    <StreamDebuggerRuntime
      key={runtimeKey}
      scenario={defaultScenario}
      onResetRuntime={() => setRuntimeKey((value) => value + 1)}
    />
  )
}

export const LongStreamDebugger = () => {
  const [runtimeKey, setRuntimeKey] = useState(0)

  return (
    <StreamDebuggerRuntime
      key={runtimeKey}
      scenario={longScenario}
      onResetRuntime={() => setRuntimeKey((value) => value + 1)}
    />
  )
}

function RuntimePlayground({ scenario = longScenario }: { scenario?: typeof longScenario }) {
  const [runtimeKey, setRuntimeKey] = useState(0)
  const [historyCount, setHistoryCount] = useState(96)
  const [virtualMode, setVirtualMode] = useState<VirtualMode>('auto')

  const restart = () => setRuntimeKey((value) => value + 1)
  const selectHistoryCount = (count: number) => {
    setHistoryCount(count)
    setRuntimeKey((value) => value + 1)
  }
  const selectVirtualMode = (mode: VirtualMode) => {
    setVirtualMode(mode)
    setRuntimeKey((value) => value + 1)
  }

  return (
    <div className="grid w-full max-w-[960px] gap-3">
      <div className="rounded-lg border border-(--kb-border) bg-(--surface-container) p-3">
        <div className="mb-2 text-[12px] font-semibold text-(--on-surface)">LobeHub 借鉴项验证</div>
        <div className="flex flex-wrap items-center gap-2">
          {[0, 48, 96, 180].map((count) => (
            <button
              key={count}
              type="button"
              className={`rounded-md border px-2.5 py-1 text-[12px] transition-colors ${
                historyCount === count
                  ? 'border-(--kb-card-border-hover) bg-(--kb-active) text-(--on-surface)'
                  : 'border-(--kb-border) bg-transparent text-(--on-surface-variant) hover:bg-(--kb-hover)'
              }`}
              onClick={() => selectHistoryCount(count)}
            >
              历史 {count}
            </button>
          ))}
          <span className="mx-1 h-4 w-px bg-(--kb-border)" />
          {(['auto', 'on', 'off'] as VirtualMode[]).map((mode) => (
            <button
              key={mode}
              type="button"
              className={`rounded-md border px-2.5 py-1 text-[12px] transition-colors ${
                virtualMode === mode
                  ? 'border-(--kb-card-border-hover) bg-(--kb-active) text-(--on-surface)'
                  : 'border-(--kb-border) bg-transparent text-(--on-surface-variant) hover:bg-(--kb-hover)'
              }`}
              onClick={() => selectVirtualMode(mode)}
            >
              virtual {mode}
            </button>
          ))}
          <button
            type="button"
            className="ml-auto rounded-md border border-(--kb-border) bg-transparent px-2.5 py-1 text-[12px] text-(--on-surface-variant) transition-colors hover:bg-(--kb-hover)"
            onClick={restart}
          >
            重启运行时
          </button>
        </div>
        <div className="mt-2 text-[12px] leading-5 text-(--outline-variant)">
          `auto` 在消息数超过 80 时启用虚拟列表。开始长流后观察 List mode、Keep mounted、Char fade 和 console 的
          `chat-stream-perf:summary`。
        </div>
      </div>

      <StreamDebuggerRuntime
        key={`${runtimeKey}-${historyCount}-${virtualMode}`}
        scenario={scenario}
        historyCount={historyCount}
        virtualMode={virtualMode}
        onResetRuntime={restart}
      />
    </div>
  )
}

export const StreamOptimizationPlayground = () => <RuntimePlayground />

export const CharacterFadeIn = () => {
  const [runtimeKey, setRuntimeKey] = useState(0)
  const [tickMs, setTickMs] = useState(80)
  const [charDelayMs, setCharDelayMs] = useState(56)
  const [fadeDurationMs, setFadeDurationMs] = useState(420)
  const [fadeEnabled, setFadeEnabled] = useState(true)
  const restart = () => setRuntimeKey((value) => value + 1)

  return (
    <div className="grid w-full max-w-[920px] gap-3">
      <div className="rounded-lg border border-(--kb-border) bg-(--surface-container) p-3">
        <div className="text-[12px] leading-5 text-(--on-surface-variant)">
          这个场景只输出普通段落，用来直接观察 streaming open block 的逐字符 fade-in。点击“开始”后看正文新字符的透明度淡入。
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-[12px] text-(--on-surface)">
            <input
              type="checkbox"
              checked={fadeEnabled}
              onChange={(event) => {
                setFadeEnabled(event.currentTarget.checked)
                restart()
              }}
            />
            Fade-in
          </label>
          <label className="flex min-w-[260px] items-center gap-2 text-[12px] text-(--on-surface)">
            <span className="shrink-0">输出速度</span>
            <input
              className="w-full accent-(--kb-accent)"
              type="range"
              min={20}
              max={220}
              step={10}
              value={tickMs}
              onChange={(event) => setTickMs(Number(event.currentTarget.value))}
              onMouseUp={restart}
              onTouchEnd={restart}
            />
            <span className="w-12 text-right text-(--outline-variant)">{tickMs}ms</span>
          </label>
          <label className="flex min-w-[260px] items-center gap-2 text-[12px] text-(--on-surface)">
            <span className="shrink-0">字符间隔</span>
            <input
              className="w-full accent-(--kb-accent)"
              type="range"
              min={12}
              max={120}
              step={4}
              value={charDelayMs}
              onChange={(event) => setCharDelayMs(Number(event.currentTarget.value))}
            />
            <span className="w-12 text-right text-(--outline-variant)">{charDelayMs}ms</span>
          </label>
          <label className="flex min-w-[240px] items-center gap-2 text-[12px] text-(--on-surface)">
            <span className="shrink-0">淡入时长</span>
            <input
              className="w-full accent-(--kb-accent)"
              type="range"
              min={180}
              max={900}
              step={20}
              value={fadeDurationMs}
              onChange={(event) => setFadeDurationMs(Number(event.currentTarget.value))}
            />
            <span className="w-14 text-right text-(--outline-variant)">{fadeDurationMs}ms</span>
          </label>
          <div className="flex items-center gap-1">
            {[40, 80, 140].map((value) => (
              <button
                key={value}
                type="button"
                className={`rounded-md border px-2 py-1 text-[12px] transition-colors ${
                  tickMs === value
                    ? 'border-(--kb-card-border-hover) bg-(--kb-active) text-(--on-surface)'
                    : 'border-(--kb-border) bg-transparent text-(--on-surface-variant) hover:bg-(--kb-hover)'
                }`}
                onClick={() => {
                  setTickMs(value)
                  restart()
                }}
              >
                {value}ms
              </button>
            ))}
          </div>
        </div>
      </div>
      <StreamDebuggerRuntime
        key={runtimeKey}
        scenario={fadeInScenario}
        characterFadeCharDelayMs={charDelayMs}
        characterFadeDurationMs={fadeDurationMs}
        characterFadeEnabled={fadeEnabled}
        historyCount={0}
        tickMs={tickMs}
        virtualMode="off"
        onResetRuntime={restart}
      />
    </div>
  )
}
