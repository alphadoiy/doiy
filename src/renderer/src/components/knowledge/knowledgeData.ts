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

// ── Initial data (empty by default) ──

export const knowledgeTree: TreeSection[] = [
  {
    id: "section-personal",
    label: "个人知识库",
    children: [],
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
        children: [],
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
