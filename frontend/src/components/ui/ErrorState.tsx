import { AlertTriangle, RefreshCw } from 'lucide-react'
import { Button } from './Button'

export function ErrorState({
  title = 'Unable to load data',
  message,
  onRetry,
}: {
  title?: string
  message: string
  onRetry?: () => void
}) {
  return (
    <div
      role="alert"
      className="flex flex-col items-center justify-center rounded-2xl border border-rose-200 bg-rose-50/70 px-6 py-10 text-center dark:border-rose-900/60 dark:bg-rose-950/30"
    >
      <AlertTriangle className="mb-3 h-10 w-10 text-rose-600 dark:text-rose-400" />
      <h3 className="text-base font-semibold text-rose-900 dark:text-rose-100">
        {title}
      </h3>
      <p className="mt-1 max-w-md text-sm text-rose-700 dark:text-rose-300">
        {message}
      </p>
      {onRetry && (
        <Button variant="secondary" size="sm" className="mt-4" onClick={onRetry}>
          <RefreshCw className="h-3.5 w-3.5" />
          Retry
        </Button>
      )}
    </div>
  )
}
