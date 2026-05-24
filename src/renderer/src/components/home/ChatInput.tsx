import SharedChatInput from "../chat/input/ChatInput";

// ── Component ────────────────────────────────────────────────────────────────

type ChatInputProps = {
  onSubmit?: (text: string) => void;
};

export default function ChatInput({ onSubmit }: ChatInputProps) {
  const handleSubmit = (text: string) => {
    onSubmit?.(text);
  };

  return (
    <SharedChatInput
      variant="home"
      source="home"
      onSubmit={handleSubmit}
    />
  );
}
