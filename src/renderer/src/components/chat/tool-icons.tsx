import type { CSSProperties } from 'react'
import { Wrench } from 'lucide-react'

import clarifyIcon from '../../assets/tool-icons/clarify.svg'
import docAppendIcon from '../../assets/tool-icons/doc_append.svg'
import docDiffIcon from '../../assets/tool-icons/doc_diff.svg'
import docEditIcon from '../../assets/tool-icons/doc_edit.svg'
import docInspectIcon from '../../assets/tool-icons/doc_enkit.svg'
import docInsertIcon from '../../assets/tool-icons/doc_insert.svg'
import docLocateIcon from '../../assets/tool-icons/doc_locate_1.svg'
import docOutlineIcon from '../../assets/tool-icons/doc_outline.svg'
import docPatchIcon from '../../assets/tool-icons/doc_patch_1.svg'
import docPlanIcon from '../../assets/tool-icons/doc_plan.svg'
import docPlanUpdateIcon from '../../assets/tool-icons/doc_plan_update.svg'
import docReadIcon from '../../assets/tool-icons/doc_read.svg'
import docRewriteIcon from '../../assets/tool-icons/doc_rewrite.svg'
import docVerifyIcon from '../../assets/tool-icons/doc_verify.svg'
import globIcon from '../../assets/tool-icons/glob.svg'
import knowledgeCreateIcon from '../../assets/tool-icons/knowledge_create.svg'
import knowledgeSearchIcon from '../../assets/tool-icons/knowledge_search.svg'
import noteReadIcon from '../../assets/tool-icons/note_read_1.svg'
import noteWriteIcon from '../../assets/tool-icons/note_write.svg'
import readIcon from '../../assets/tool-icons/read.svg'
import rgIcon from '../../assets/tool-icons/rg_1.svg'
import shellIcon from '../../assets/tool-icons/shell_1.svg'
import webFetchIcon from '../../assets/tool-icons/web_fetch.svg'
import wikiDeleteIcon from '../../assets/tool-icons/wiki_delete.svg'
import wikiListIcon from '../../assets/tool-icons/wiki_list.svg'
import wikiReadIcon from '../../assets/tool-icons/wiki_read.svg'
import wikiWriteIcon from '../../assets/tool-icons/wiki_write.svg'

type ToolStatus = 'running' | 'done' | 'error'

type ToolIconProps = {
  toolName: string
  status?: ToolStatus
  size?: number
  className?: string
  shiny?: boolean
}

const TOOL_ICON_BY_NAME: Record<string, string> = {
  clarify: clarifyIcon,
  doc_append: docAppendIcon,
  doc_diff: docDiffIcon,
  doc_edit: docEditIcon,
  doc_inspect: docInspectIcon,
  doc_insert: docInsertIcon,
  doc_locate: docLocateIcon,
  doc_outline: docOutlineIcon,
  doc_patch: docPatchIcon,
  doc_plan: docPlanIcon,
  doc_plan_update: docPlanUpdateIcon,
  doiy_plan: docPlanIcon,
  doiy_plan_update: docPlanUpdateIcon,
  doc_read: docReadIcon,
  doc_rewrite: docRewriteIcon,
  doc_verify: docVerifyIcon,
  glob: globIcon,
  knowledge_create: knowledgeCreateIcon,
  knowledge_search: knowledgeSearchIcon,
  note_read: noteReadIcon,
  note_write: noteWriteIcon,
  read: readIcon,
  rg: rgIcon,
  shell: shellIcon,
  web_fetch: webFetchIcon,
  wiki_delete: wikiDeleteIcon,
  wiki_list: wikiListIcon,
  wiki_read: wikiReadIcon,
  wiki_write: wikiWriteIcon,
  approval_required: shellIcon,
}

function normalizeToolName(toolName: string) {
  return toolName.trim().toLowerCase().replace(/-/g, '_')
}

export function getToolIconSrc(toolName: string): string | null {
  const normalized = normalizeToolName(toolName)
  if (TOOL_ICON_BY_NAME[normalized]) return TOOL_ICON_BY_NAME[normalized]

  if (normalized.includes('calendar')) return docPlanIcon
  if (normalized.includes('bash') || normalized.includes('command') || normalized.includes('terminal')) return shellIcon
  if (normalized.includes('search')) return normalized.includes('knowledge') ? knowledgeSearchIcon : rgIcon
  if (normalized.includes('fetch') || normalized.includes('web')) return webFetchIcon
  if (normalized.includes('glob')) return globIcon
  if (normalized.includes('read')) return normalized.includes('note') ? noteReadIcon : readIcon
  if (normalized.includes('write')) return normalized.includes('wiki') ? wikiWriteIcon : noteWriteIcon
  if (normalized.includes('edit') || normalized.includes('patch')) return docEditIcon

  return null
}

export function ToolIcon({ toolName, status, size = 16, className, shiny = false }: ToolIconProps) {
  const iconSrc = getToolIconSrc(toolName)
  const shouldShine = shiny && status !== 'done' && status !== 'error'
  const iconColor = status === 'error'
    ? 'var(--kb-danger-fg)'
    : status === 'running'
      ? 'var(--on-surface)'
      : 'var(--on-surface-variant)'
  const statusClass =
    status === 'error'
      ? 'border-(--chat-error-border) bg-(--chat-error-bg)'
      : status === 'running'
        ? 'border-(--on-surface-variant) bg-(--kb-hover)'
        : 'border-(--kb-border) bg-(--kb-card)'

  if (!iconSrc) {
    return (
      <span
        className={`inline-flex shrink-0 items-center justify-center rounded-md border text-[var(--tool-icon-color)] ${statusClass} ${className ?? ''}`}
        style={{ '--tool-icon-color': iconColor, width: size + 8, height: size + 8 } as CSSProperties}
        aria-hidden="true"
      >
        <Wrench size={Math.max(12, size - 2)} strokeWidth={2} />
      </span>
    )
  }

  if (shouldShine) {
    const shinyStyle = {
      '--tool-icon-mask': `url(${iconSrc})`,
      '--tool-icon-base': iconColor,
      '--tool-icon-shine': 'var(--on-surface)',
      '--tool-icon-speed': '1.35s',
    } as CSSProperties

    return (
      <span
        className={`relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-md border ${statusClass} ${className ?? ''}`}
        style={{ width: size + 8, height: size + 8 }}
        aria-hidden="true"
      >
        <span className="absolute opacity-25 tool-icon-mask" style={{ '--tool-icon-mask': `url(${iconSrc})`, '--tool-icon-color': iconColor, width: size, height: size } as CSSProperties} />
        <span className="tool-icon-shiny-mask absolute" style={{ ...shinyStyle, width: size, height: size }} />
      </span>
    )
  }

  const iconStyle = {
    '--tool-icon-mask': `url(${iconSrc})`,
    '--tool-icon-color': iconColor,
    width: size,
    height: size,
  } as CSSProperties

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-md border ${statusClass} ${className ?? ''}`}
      style={{ width: size + 8, height: size + 8 }}
      aria-hidden="true"
    >
      <span className="tool-icon-mask block" style={iconStyle} />
    </span>
  )
}
