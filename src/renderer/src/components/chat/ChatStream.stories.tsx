import { useState } from 'react'
import { defaultScenario, longScenario, StreamDebuggerRuntime } from './chat-stream-runtime'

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
