import { useState, useEffect } from "react";
import ShinyText from "../ui/ShinyText/ShinyText";
import ChatInput from "./ChatInput";
import { useChatStore } from "../../store/useChatStore";
import type { RichInputSubmitPayload } from "@/shared/ipc";

export default function HomePage() {
  const [isDark, setIsDark] = useState(
    () => window.matchMedia("(prefers-color-scheme: dark)").matches,
  );

  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const handler = (e: MediaQueryListEvent) => setIsDark(e.matches);
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, []);

  const sendMessage = useChatStore((s) => s.sendMessage);

  const handleSubmit = (payload: RichInputSubmitPayload) => {
    void sendMessage(payload, { source: "home" });
  };

  return (
    <div className="doiy-scrollbar-stable flex h-full w-full items-center justify-center overflow-y-auto px-8 py-10">
      <div className="flex flex-col items-center gap-12 w-full max-w-[780px] -mt-10">
        <div className="flex flex-col items-center gap-[10px]">
          <ShinyText
            text="DOIY"
            className="text-[72px] font-normal tracking-[6px] leading-[1.05] font-[Caveat_Brush,cursive]"
            color={isDark ? "#78716c" : "#a0aab2"}
            shineColor={isDark ? "#f5f5f4" : "#29343a"}
            speed={3}
            spread={130}
            yoyo={true}
            delay={0.6}
          />
          <span className="text-[13px] tracking-[4px] text-[var(--outline-variant)] uppercase font-normal font-[Caveat_Brush,cursive]">
            your personal AI workbench
          </span>
        </div>

        <ChatInput onSubmit={handleSubmit} />
      </div>
    </div>
  );
}
