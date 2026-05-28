import AgentInputComposer from "../ui/AgentInputComposer";
import type { RichInputSubmitPayload } from "@/shared/ipc";

// ── Component ────────────────────────────────────────────────────────────────

type ChatInputProps = {
  onSubmit?: (payload: RichInputSubmitPayload) => void;
};

export default function ChatInput({ onSubmit }: ChatInputProps) {
  const handleSubmit = (payload: RichInputSubmitPayload) => {
    onSubmit?.(payload);
  };

  return (
    <AgentInputComposer
      variant="home"
      placeholder="有问题尽管问 DOIY"
      autoFocus
      onSubmit={handleSubmit}
    />
  );
}
