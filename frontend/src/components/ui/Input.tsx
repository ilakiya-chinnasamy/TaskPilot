import { forwardRef, useId, type InputHTMLAttributes } from 'react'

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string
  error?: string
  hint?: string
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { label, error, hint, id, className = '', ...rest },
  ref,
) {
  const autoId = useId()
  const inputId = id ?? autoId
  const hintId = `${inputId}-hint`

  return (
    <div className="flex flex-col gap-1.5">
      {label && (
        <label
          htmlFor={inputId}
          className="text-xs font-medium text-[#222222]"
        >
          {label}
        </label>
      )}
      <input
        ref={ref}
        id={inputId}
        aria-invalid={Boolean(error)}
        aria-describedby={error || hint ? hintId : undefined}
        className={`h-10 w-full rounded-lg border border-[#E5E7E5] bg-white px-3 text-sm text-[#222222] placeholder:text-[#8A918C] focus:outline-none focus:ring-2 ${
          error
            ? 'border-[#B42318] focus:border-[#B42318] focus:ring-[#B42318]/15'
            : 'focus:border-[#087A38] focus:ring-[#087A38]/15'
        } ${className}`}
        {...rest}
      />
      {(error || hint) && (
        <p
          id={hintId}
          className={`text-xs ${
            error ? 'text-rose-600 dark:text-rose-400' : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          {error || hint}
        </p>
      )}
    </div>
  )
})
