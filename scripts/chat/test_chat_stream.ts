async function main(): Promise<void> {
  await import('./test_chat_stream_reducer')
  await import('./test_chat_stream_presenter')
  await import('./test_chat_stream_buffer')
  const { runChatStoreStreamEventTests } = await import('./test_chat_store_stream_events')
  await runChatStoreStreamEventTests()

  console.log('chat stream tests passed')
}

void main()
