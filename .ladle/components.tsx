import type { GlobalProvider } from "@ladle/react";
import "../src/renderer/src/styles.css";

export const Provider: GlobalProvider = ({ children }) => (
  <div className="min-h-screen bg-[var(--surface)] p-8 text-[var(--on-surface)]">
    {children}
  </div>
);
