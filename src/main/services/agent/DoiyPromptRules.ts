type ArtifactRuleMode = 'generic' | 'chat' | false
type DeliveryVerificationMode = 'full' | 'compact' | false
type SkillRuntimeRuleMode = 'generic' | 'conversion' | 'worker'

export interface DoiyOperationalPromptRuleOptions {
  artifactRule?: ArtifactRuleMode
  deliveryVerification?: DeliveryVerificationMode
  shellTimeout?: boolean
  skillRuntimeRule?: SkillRuntimeRuleMode
  strictSkillChain?: boolean
}

const LONG_DOCUMENT_FILE_RULE = '长文档、PDF、报告、攻略、白皮书、作品集等产物不要把完整大段 HTML/Markdown 一次性塞进 file_write.content；用多次 file_write 且 mode="append" 分块写源文件，或只写真正短小的 payload。skill_action_run 不能承载大文档内容，只能读取已经写好的文件路径。'

function skillChainRule(strict: boolean): string {
  return strict
    ? 'Skill 链路规则：Skill 是本地文件夹。若用户点名或任务明显匹配某个 Skill，必须先调用 skill_use 加载该 Skill；如果当前 prompt 已包含 <doiy_skills> 或 <skill> 块，则说明 Skill 已加载，直接依据其中的 SKILL.md 使用 read/glob/rg、skill_action_run 或 shell 等工具继续。不要只口头提到 Skill，也不要绕过已加载的 Skill 指令直接执行 shell。'
    : 'Skill 链路规则：Skill 是本地文件夹。若用户点名或任务明显匹配某个 Skill，必须先调用 skill_use 加载该 Skill；如果当前 prompt 已包含 <doiy_skills> 或 <skill> 块，则说明 Skill 已加载，直接依据其中的 SKILL.md 使用 read/glob/rg、skill_action_run 或 shell 等工具继续。'
}

function artifactRule(mode: ArtifactRuleMode): string | null {
  if (mode === 'generic') {
    return '生成 PDF、HTML、图片、表格或其他文件产物时，必须在 .doiy/runtime/artifacts/skills 下创建真实文件；不要把最终产物放在工作区根目录，也不要用 note_write 或 knowledge_create 保存中间 HTML、临时文件或最终产物。note_write 只用于用户明确要求创建/更新笔记。'
  }
  if (mode === 'chat') {
    return '生成 HTML、Markdown、JSON、CSV、SVG、脚本或其他文本文件时，优先使用 file_write 写入真实文件；修改已有文件时使用 file_edit 做精确替换。不要用 shell heredoc、python - <<EOF 或 note_write/knowledge_create 保存中间 HTML、临时文件或最终产物。note_write 只用于用户明确要求创建/更新笔记。'
  }
  return null
}

function skillRuntimeRule(mode: SkillRuntimeRuleMode): string {
  const actionSource = mode === 'conversion' ? 'skill_read/skill_use 返回的 ' : ''
  return [
    mode === 'conversion' ? '运行 Skill 脚本或转换命令时，' : '运行 Skill 脚本时，',
    `如果 ${actionSource}runtimeManifest.actions 有合适动作，优先用 skill_action_run，并只传脚本参数 args，不要把 python/node/bash 或 entrypoint 放进 args。`,
    '没有合适 action 时再用 shell；需要隔离执行、安装依赖或使用容器预置能力时，必须设置 envProfile="sandbox"，它会在受控运行容器中执行，不要把依赖安装到宿主系统。',
    '若缺少 Python 包，用 shell envProfile="sandbox" 执行 python -m pip install ... 安装到容器后重试；',
    mode === 'worker' ? null : '若缺少其他语言包，用对应包管理器安装到容器或工作区。',
    '若缺少原生库，更新并重建 sandbox 镜像，不要安装到宿主系统。',
    mode === 'worker' ? null : '命令报错时根据 stderr/stdout 调整路径、参数或依赖安装步骤继续推进。',
  ].filter(Boolean).join('')
}

function deliveryVerificationRule(mode: DeliveryVerificationMode): string | null {
  if (mode === 'full') {
    return '交付文件前必须用 shell/read 验证目标文件真实存在、大小合理，并确认工具返回 artifacts 中包含最终文件；如果 PDF 没生成，不要声称完成 PDF，只能说明已生成的替代产物和失败原因。'
  }
  if (mode === 'compact') {
    return '若 shell 结果 ok=false、failed=true 或 exitCode 非 0，必须把该步骤视为失败。交付文件前必须验证目标文件真实存在、大小合理；如果 PDF 没生成，不要声称完成 PDF。'
  }
  return null
}

export function buildDoiyOperationalPromptRules(options: DoiyOperationalPromptRuleOptions = {}): string[] {
  const artifactMode = options.artifactRule ?? false
  const deliveryMode = options.deliveryVerification ?? false
  const skillMode = options.skillRuntimeRule ?? 'generic'
  return [
    skillChainRule(options.strictSkillChain === true),
    artifactRule(artifactMode),
    LONG_DOCUMENT_FILE_RULE,
    artifactMode === 'chat'
      ? '生成 PDF、图片、表格等需要程序转换的产物时，先用 file_write 写入源文件或 payload；若内容很长必须分块 append。然后用 skill_action_run 或 shell 运行转换命令；最终文件必须在 .doiy/runtime/artifacts/skills 下，不能放在工作区根目录。'
      : null,
    skillRuntimeRule(skillMode),
    options.shellTimeout === true
      ? 'shell 命令可能 30 秒软超时并返回 processId；这表示进程仍在运行。先用 shell action="observe" 查看 stdout/stderr 和完成状态，再决定继续等待、终止或调整命令，避免重复启动同一长任务。若 shell 结果 ok=false、failed=true 或 exitCode 非 0，必须把该步骤视为失败。'
      : null,
    deliveryVerificationRule(deliveryMode),
  ].filter((rule): rule is string => Boolean(rule))
}
