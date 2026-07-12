import type { ComponentPropsWithoutRef, ReactNode } from 'react'
import { Check, ChevronDown, ChevronUp, Eye, EyeOff } from 'lucide-react'
import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import * as Tooltip from '@radix-ui/react-tooltip'

const controlClassName =
  'h-[var(--control-height-lg)] w-full rounded-[var(--control-radius-lg)] border border-transparent bg-[color-mix(in_srgb,var(--on-surface)_5%,transparent)] px-[var(--control-px-lg)] text-[length:var(--control-font-size)] font-[var(--control-font-weight)] text-[var(--on-surface)] outline-none transition-[border-color,box-shadow,background-color] duration-150 placeholder:text-[var(--on-surface-variant)] hover:bg-[color-mix(in_srgb,var(--on-surface)_7%,transparent)] focus:border-[color-mix(in_srgb,var(--on-surface)_18%,transparent)] focus:bg-[color-mix(in_srgb,var(--surface)_58%,transparent)] focus:ring-[var(--control-focus-ring)] focus:ring-[color-mix(in_srgb,var(--on-surface)_8%,transparent)] disabled:cursor-not-allowed disabled:opacity-55'

const triggerChevronClass =
  'pointer-events-none absolute top-1/2 right-[var(--control-px-lg)] -translate-y-1/2 text-[var(--on-surface-variant)] opacity-70'

export type FormInputProps = Omit<ComponentPropsWithoutRef<'input'>, 'onChange'> & {
  value: string
  onValueChange: (value: string) => void
  leadingIcon?: ReactNode
  trailingAction?: ReactNode
  inputClassName?: string
}

export function FormInput({
  value,
  onValueChange,
  leadingIcon,
  trailingAction,
  className = '',
  inputClassName = '',
  ...props
}: FormInputProps) {
  return (
    <div className={`relative ${className}`}>
      {leadingIcon ? (
        <span className="pointer-events-none absolute top-1/2 left-[var(--control-px-lg)] inline-flex -translate-y-1/2 text-[var(--on-surface-variant)]">
          {leadingIcon}
        </span>
      ) : null}
      <input
        {...props}
        value={value}
        onChange={(event) => onValueChange(event.target.value)}
        className={`${controlClassName} ${leadingIcon ? 'pl-[calc(var(--control-px-lg)+var(--control-icon-size)+var(--space-2))]' : ''} ${trailingAction ? 'pr-[calc(var(--control-px-lg)+32px+var(--space-2))]' : ''} ${inputClassName}`}
      />
      {trailingAction ? (
        <div className="absolute top-1/2 right-[var(--space-2)] inline-flex -translate-y-1/2 items-center">
          {trailingAction}
        </div>
      ) : null}
    </div>
  )
}

export type SecretInputProps = Omit<FormInputProps, 'type' | 'trailingAction'> & {
  revealed: boolean
  onRevealChange: (revealed: boolean) => void
  revealLabel: string
  concealLabel: string
  savedSecret?: boolean
}

export function SecretInput({
  revealed,
  onRevealChange,
  revealLabel,
  concealLabel,
  savedSecret = false,
  value,
  placeholder,
  disabled,
  ...props
}: SecretInputProps) {
  const canReveal = value.length > 0
  const tooltip = canReveal
    ? revealed
      ? '隐藏当前输入'
      : '显示当前输入'
    : savedSecret
      ? '已保存密钥不会回显；输入新密钥后可查看'
      : '输入密钥后可查看'

  return (
    <FormInput
      {...props}
      value={value}
      type={revealed ? 'text' : 'password'}
      onValueChange={props.onValueChange}
      placeholder={placeholder}
      disabled={disabled}
      autoComplete="off"
      trailingAction={
        <Tooltip.Root delayDuration={400}>
          <Tooltip.Trigger asChild>
            <button
              type="button"
              onClick={() => canReveal && onRevealChange(!revealed)}
              aria-label={revealed ? concealLabel : revealLabel}
              disabled={disabled || !canReveal}
              className="inline-flex size-[var(--control-height-sm)] cursor-pointer items-center justify-center rounded-[var(--control-radius-sm)] text-[var(--on-surface-variant)] transition-[background,color,opacity] duration-150 hover:bg-[var(--hover-bg)] hover:text-[var(--on-surface)] disabled:cursor-not-allowed disabled:opacity-45"
            >
              {revealed ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </Tooltip.Trigger>
          <Tooltip.Portal>
            <Tooltip.Content
              side="left"
              sideOffset={6}
              className="z-[100] select-none rounded-lg bg-[rgba(30,30,30,0.92)] px-2.5 py-1.5 text-[11px] text-white shadow-lg dark:bg-[rgba(240,240,240,0.95)] dark:text-[#1a1a1a]"
            >
              {tooltip}
              <Tooltip.Arrow className="fill-[rgba(30,30,30,0.92)] dark:fill-[rgba(240,240,240,0.95)]" />
            </Tooltip.Content>
          </Tooltip.Portal>
        </Tooltip.Root>
      }
    />
  )
}

export type NumberInputProps = Omit<FormInputProps, 'type' | 'inputMode' | 'pattern' | 'trailingAction'> & {
  min?: number
  max?: number
  step?: number
}

export function NumberInput({
  value,
  onValueChange,
  disabled,
  min = 0,
  max,
  step = 1,
  ...props
}: NumberInputProps) {
  const clamp = (next: number) => Math.min(max ?? next, Math.max(min, next))
  const updateBy = (delta: number) => {
    const parsed = Number.parseInt(value, 10)
    const base = Number.isFinite(parsed) ? parsed : min - delta
    onValueChange(String(clamp(base + delta)))
  }

  return (
    <FormInput
      {...props}
      value={value}
      onValueChange={(next) => {
        const sanitized = next.replace(/[^\d]/g, '')
        if (!sanitized) {
          onValueChange('')
          return
        }
        onValueChange(String(clamp(Number.parseInt(sanitized, 10))))
      }}
      type="text"
      inputMode="numeric"
      pattern="[0-9]*"
      disabled={disabled}
      trailingAction={
        <div className="flex h-[var(--control-height-sm)] w-7 flex-col overflow-hidden rounded-[var(--control-radius-sm)] bg-[color-mix(in_srgb,var(--on-surface)_5%,transparent)]">
          <button
            type="button"
            aria-label="增加数值"
            disabled={disabled || (max != null && Number.parseInt(value || String(min), 10) >= max)}
            onClick={() => updateBy(step)}
            className="flex h-4 items-center justify-center text-[var(--on-surface-variant)] transition-colors hover:bg-[var(--kb-hover)] hover:text-[var(--on-surface)] disabled:cursor-not-allowed disabled:opacity-35"
          >
            <ChevronUp size={13} strokeWidth={2.2} />
          </button>
          <button
            type="button"
            aria-label="减少数值"
            disabled={disabled || Number.parseInt(value || String(min), 10) <= min}
            onClick={() => updateBy(-step)}
            className="flex h-4 items-center justify-center text-[var(--on-surface-variant)] transition-colors hover:bg-[var(--kb-hover)] hover:text-[var(--on-surface)] disabled:cursor-not-allowed disabled:opacity-35"
          >
            <ChevronDown size={13} strokeWidth={2.2} />
          </button>
        </div>
      }
    />
  )
}

export type SelectOption = {
  value: string
  label: string
  description?: string
  icon?: ReactNode
}

export type FormSelectProps = {
  id: string
  value: string
  options: readonly SelectOption[]
  onValueChange: (value: string) => void
  disabled?: boolean
  leadingIcon?: ReactNode
  placeholder?: string
}

export function FormSelect({
  id,
  value,
  options,
  onValueChange,
  disabled = false,
  leadingIcon,
  placeholder = '请选择',
}: FormSelectProps) {
  const active = options.find((option) => option.value === value)
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild disabled={disabled}>
        <button
          type="button"
          id={id}
          aria-labelledby={`${id}-label ${id}`}
          className={`${controlClassName} flex w-full cursor-pointer items-center gap-[var(--space-2)] pr-[calc(var(--control-px-lg)+var(--control-icon-size)+var(--space-2))] text-left`}
        >
          {leadingIcon ? (
            <span className="shrink-0 text-[var(--on-surface-variant)]">{leadingIcon}</span>
          ) : null}
          <span className="min-w-0 flex-1 truncate">{active?.label ?? placeholder}</span>
          <ChevronDown size={16} className={triggerChevronClass} />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          sideOffset={6}
          align="start"
          className="z-[100] min-w-[var(--radix-dropdown-menu-trigger-width)] max-w-[min(100vw-2rem,22rem)] rounded-[var(--radius-xl)] border border-[var(--kb-menu-border)] bg-[var(--kb-menu-bg)] p-[var(--space-1-5)] shadow-[0_12px_40px_-8px_rgba(0,0,0,0.18)] backdrop-blur-xl"
        >
          {options.map((option) => {
            const selected = option.value === value
            return (
              <DropdownMenu.Item
                key={option.value}
                className="flex cursor-pointer gap-[var(--space-2)] rounded-[var(--radius-lg)] px-[var(--space-2-5)] py-[var(--space-2)] outline-none transition-colors data-[highlighted]:bg-[var(--kb-hover)]"
                onSelect={() => onValueChange(option.value)}
              >
                {option.icon ? (
                  <span className="mt-0.5 shrink-0 text-[var(--on-surface-variant)]">{option.icon}</span>
                ) : null}
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="text-[length:var(--font-size-sm)] font-[var(--font-weight-medium)] text-[var(--on-surface)]">{option.label}</span>
                  {option.description ? (
                    <span className="text-[length:var(--font-size-xs)] leading-snug text-[var(--on-surface-variant)]">
                      {option.description}
                    </span>
                  ) : null}
                </div>
                {selected ? (
                  <Check size={16} className="mt-0.5 shrink-0 text-[var(--on-surface)]" strokeWidth={2.5} />
                ) : null}
              </DropdownMenu.Item>
            )
          })}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}
