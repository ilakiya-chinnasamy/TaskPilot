import type { ReactNode } from 'react'
import { Card } from './ui'

interface StatCardProps {
  title: string
  value: string | number
  subtitle?: string
  icon?: ReactNode
  accent?: string
}

export function StatCard({
  title,
  value,
  subtitle,
  icon,
  accent = 'text-indigo-600 dark:text-indigo-400',
}: StatCardProps) {
  return (
    <Card className="flex items-start justify-between gap-4">
      <div>
        <p className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
          {title}
        </p>
        <p className="mt-2 text-2xl font-bold text-indigo-700 dark:text-indigo-300">
          {value}
        </p>
        {subtitle && (
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {subtitle}
          </p>
        )}
      </div>
      {icon && (
        <div
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800 ${accent}`}
        >
          {icon}
        </div>
      )}
    </Card>
  )
}
