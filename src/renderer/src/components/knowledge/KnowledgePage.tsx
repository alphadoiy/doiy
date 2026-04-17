import "./knowledge-minimal.css";
import KnowledgeGrid from "./KnowledgeGrid";
import KnowledgeQueryPanel from "./KnowledgeQueryPanel";
import KnowledgeToolbar from "./KnowledgeToolbar";
import KnowledgeTree from "./KnowledgeTree";

export default function KnowledgePage() {
  return (
    <div className="flex h-full min-h-0">
      <KnowledgeTree />

      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
        <KnowledgeToolbar />
        <KnowledgeGrid />
        <KnowledgeQueryPanel />
      </div>
    </div>
  );
}
