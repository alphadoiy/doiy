// ── Types ──

export type NodeType = "folder" | "file";
export type FileTag = "网址" | "笔记" | "PDF" | "文档";

export interface KnowledgeNode {
  id: string;
  name: string;
  type: NodeType;
  children?: KnowledgeNode[];
  /** Display tag on the card (e.g. 网址, 笔记, PDF) */
  tag?: FileTag;
  /** Current page / total pages for display, e.g. "3/13" */
  pageInfo?: string;
  /** Short description shown on hover */
  description?: string;
  /** Card thumbnail gradient seed (0-360 hue) */
  hue?: number;
  /** Whether this node shows a "+" create button in the tree */
  canCreate?: boolean;
}

// ── Section types ──

export interface TreeSection {
  id: string;
  label: string;
  children: KnowledgeNode[];
}

// ── Mock data ──

const aiDocuments: KnowledgeNode[] = [
  {
    id: "doc-claude-code",
    name: "你不知道的 Claude Code：架构、治理与工...",
    type: "file",
    tag: "网址",
    pageInfo: "3/13",
    hue: 200,
  },
  {
    id: "doc-uml",
    name: "UML 之父：Dario 大锤特辑，根本不懂软件...",
    type: "file",
    tag: "网址",
    pageInfo: "3/9",
    hue: 220,
  },
  {
    id: "doc-harness",
    name: "Harness engineering: leveraging Codex in ...",
    type: "file",
    tag: "网址",
    pageInfo: "3/6",
    hue: 180,
  },
  {
    id: "doc-humans-agents",
    name: "Humans and Agents in Software Engineerin...",
    type: "file",
    tag: "网址",
    pageInfo: "3/5",
    hue: 160,
  },
  {
    id: "doc-peter",
    name: "Peter Steinberger",
    type: "file",
    tag: "网址",
    pageInfo: "2/23",
    hue: 300,
  },
  {
    id: "doc-chaofa",
    name: "chaofa用代码打点酱油",
    type: "file",
    tag: "网址",
    pageInfo: "2/23",
    hue: 30,
  },
  {
    id: "doc-evals",
    name: "Demystifying evals for AI agents",
    type: "file",
    tag: "网址",
    pageInfo: "1/11",
    hue: 240,
  },
  {
    id: "doc-secret-weapon",
    name: "小白也能解锁 Claude Code 的秘密武器：Skil...",
    type: "file",
    tag: "网址",
    pageInfo: "1/8",
    hue: 270,
  },
  {
    id: "doc-llm-deep",
    name: "拥抱大模型：深入剖析 ReAct 的核心原理，...",
    type: "file",
    tag: "笔记",
    pageInfo: "1/8",
    hue: 140,
  },
  {
    id: "doc-ai-context",
    name: "AI 智能体的上下文工程：构建 Manus 的经验...",
    type: "file",
    tag: "网址",
    pageInfo: "1/5",
    hue: 190,
  },
  {
    id: "doc-second-half",
    name: "The Second Half：一位 OpenAI 科学家的 ...",
    type: "file",
    tag: "网址",
    pageInfo: "1/5",
    hue: 320,
  },
  {
    id: "doc-bitter-lesson",
    name: "bitter_lesson.pdf",
    type: "file",
    tag: "PDF",
    pageInfo: "1/4",
    hue: 0,
  },
  {
    id: "doc-building-agents",
    name: "Building Effective AI Agents",
    type: "file",
    tag: "网址",
    pageInfo: "1/3",
    hue: 210,
  },
  {
    id: "doc-chatgpt-memory",
    name: "浅谈ChatGPT的记忆实现机制 兼论工程踩记...",
    type: "file",
    tag: "网址",
    pageInfo: "1/3",
    hue: 260,
  },
];

const frontendDocuments: KnowledgeNode[] = [
  {
    id: "doc-react-19",
    name: "React 19 新特性全解析",
    type: "file",
    tag: "笔记",
    pageInfo: "2/8",
    hue: 50,
  },
  {
    id: "doc-vite-perf",
    name: "Vite 性能优化最佳实践",
    type: "file",
    tag: "网址",
    pageInfo: "1/5",
    hue: 120,
  },
  {
    id: "doc-css-modern",
    name: "Modern CSS Techniques 2026",
    type: "file",
    tag: "网址",
    pageInfo: "3/12",
    hue: 290,
  },
];

export const knowledgeTree: TreeSection[] = [
  {
    id: "section-personal",
    label: "个人知识库",
    children: [
      {
        id: "folder-ai",
        name: "AI",
        type: "folder",
        children: aiDocuments,
      },
      {
        id: "folder-frontend",
        name: "前端",
        type: "folder",
        children: frontendDocuments,
      },
    ],
  },
  {
    id: "section-shared",
    label: "共享知识库",
    children: [
      {
        id: "folder-created",
        name: "我创建的",
        type: "folder",
        canCreate: true,
        children: [],
      },
      {
        id: "folder-joined",
        name: "我加入的",
        type: "folder",
        children: [
          {
            id: "folder-isscc",
            name: "ISSCC_IC_芯片设计论文与工具集",
            type: "folder",
            children: [
              {
                id: "doc-isscc-1",
                name: "ISSCC 2026 热门论文集",
                type: "file",
                tag: "文档",
                pageInfo: "5/28",
                hue: 45,
              },
            ],
          },
        ],
      },
    ],
  },
];

// ── Utilities ──

/** Flatten all nodes into a lookup map */
export function buildNodeMap(
  sections: TreeSection[],
): Map<string, KnowledgeNode> {
  const map = new Map<string, KnowledgeNode>();

  function walk(node: KnowledgeNode) {
    map.set(node.id, node);
    node.children?.forEach(walk);
  }

  for (const section of sections) {
    section.children.forEach(walk);
  }

  return map;
}

/** Find the path (array of node ids) from root to a target node */
export function findPathToNode(
  sections: TreeSection[],
  targetId: string,
): { sectionLabel: string; path: KnowledgeNode[] } | null {
  for (const section of sections) {
    for (const root of section.children) {
      const result: KnowledgeNode[] = [];
      if (dfs(root, targetId, result)) {
        return { sectionLabel: section.label, path: result };
      }
    }
  }
  return null;
}

function dfs(
  node: KnowledgeNode,
  targetId: string,
  path: KnowledgeNode[],
): boolean {
  path.push(node);
  if (node.id === targetId) return true;
  if (node.children) {
    for (const child of node.children) {
      if (dfs(child, targetId, path)) return true;
    }
  }
  path.pop();
  return false;
}

/** Get the tag color for display */
export function getTagColor(tag: FileTag): { bg: string; text: string } {
  switch (tag) {
    case "网址":
      return { bg: "rgba(59, 130, 246, 0.15)", text: "#60a5fa" };
    case "笔记":
      return { bg: "rgba(168, 85, 247, 0.15)", text: "#c084fc" };
    case "PDF":
      return { bg: "rgba(239, 68, 68, 0.15)", text: "#f87171" };
    case "文档":
      return { bg: "rgba(34, 197, 94, 0.15)", text: "#4ade80" };
    default:
      return { bg: "rgba(255,255,255,0.08)", text: "#a8a29e" };
  }
}

/** Get the tag icon (emoji) */
export function getTagIcon(tag: FileTag): string {
  switch (tag) {
    case "网址":
      return "🌐";
    case "笔记":
      return "📝";
    case "PDF":
      return "📄";
    case "文档":
      return "📋";
    default:
      return "📎";
  }
}
