import { useMutation } from '@tanstack/react-query'
import { Monitor, Moon, Sun } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'

import { Button, Card, Input } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { useTheme, type ThemeMode } from '../context/ThemeContext'
import { useToast } from '../context/ToastContext'
import { ApiError, api } from '../lib/api'
import type { User } from '../types/api'

export function SettingsPage() {
  const { user, refreshUser } = useAuth()
  const { theme, setTheme } = useTheme()
  const { showToast } = useToast()

  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [email, setEmail] = useState('')
  const [jobTitle, setJobTitle] = useState('')

  const [oldPassword, setOldPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')

  useEffect(() => {
    if (!user) return
    setFirstName(user.first_name)
    setLastName(user.last_name)
    setEmail(user.email)
    setJobTitle(user.job_title)
  }, [user])

  const profileMutation = useMutation({
    mutationFn: () =>
      api.patch<User>('/auth/me/', {
        first_name: firstName.trim(),
        last_name: lastName.trim(),
        email: email.trim(),
        job_title: jobTitle.trim(),
      }),
    onSuccess: async () => {
      await refreshUser()
      showToast('Profile updated.', 'success')
    },
    onError: (err) => {
      showToast(
        err instanceof ApiError ? err.message : 'Could not update profile.',
        'error',
      )
    },
  })

  const passwordMutation = useMutation({
    mutationFn: () =>
      api.post('/auth/change-password/', {
        old_password: oldPassword,
        new_password: newPassword,
        confirm_password: confirmPassword,
      }),
    onSuccess: () => {
      setOldPassword('')
      setNewPassword('')
      setConfirmPassword('')
      showToast('Password updated successfully.', 'success')
    },
    onError: (err) => {
      showToast(
        err instanceof ApiError ? err.message : 'Could not change password.',
        'error',
      )
    },
  })

  const handleProfileSubmit = (e: FormEvent) => {
    e.preventDefault()
    profileMutation.mutate()
  }

  const handlePasswordSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (newPassword !== confirmPassword) {
      showToast('New passwords do not match.', 'error')
      return
    }
    passwordMutation.mutate()
  }

  const themeOptions: { value: ThemeMode; label: string; icon: typeof Sun }[] = [
    { value: 'light', label: 'Light', icon: Sun },
    { value: 'dark', label: 'Dark', icon: Moon },
    { value: 'system', label: 'System', icon: Monitor },
  ]

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          Settings &amp; Profile
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Update your profile details, security credentials, and appearance theme.
        </p>
      </div>

      <Card>
        <h2 className="mb-4 text-base font-semibold text-slate-900 dark:text-white">
          Profile Information
        </h2>
        <form onSubmit={handleProfileSubmit} className="space-y-4">
          <Input label="Username" value={user?.username ?? ''} disabled />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="First name"
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
            />
            <Input
              label="Last name"
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="Email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
            <Input
              label="Job title"
              value={jobTitle}
              onChange={(e) => setJobTitle(e.target.value)}
            />
          </div>
          <div className="flex justify-end">
            <Button type="submit" loading={profileMutation.isPending}>
              Save profile
            </Button>
          </div>
        </form>
      </Card>

      <Card>
        <h2 className="mb-4 text-base font-semibold text-slate-900 dark:text-white">
          Change Password
        </h2>
        <form onSubmit={handlePasswordSubmit} className="space-y-4">
          <Input
            label="Current password"
            type="password"
            value={oldPassword}
            onChange={(e) => setOldPassword(e.target.value)}
            required
          />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="New password"
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
            />
            <Input
              label="Confirm new password"
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
            />
          </div>
          <div className="flex justify-end">
            <Button type="submit" loading={passwordMutation.isPending}>
              Update password
            </Button>
          </div>
        </form>
      </Card>

      <Card>
        <h2 className="mb-2 text-base font-semibold text-slate-900 dark:text-white">
          Appearance
        </h2>
        <p className="mb-4 text-xs text-slate-500 dark:text-slate-400">
          Choose how TaskPilot looks on this device.
        </p>
        <div className="grid grid-cols-3 gap-3">
          {themeOptions.map(({ value, label, icon: Icon }) => {
            const active = theme === value
            return (
              <button
                key={value}
                type="button"
                onClick={() => setTheme(value)}
                className={`flex flex-col items-center gap-2 rounded-xl border px-4 py-4 text-sm font-medium transition ${
                  active
                    ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-950/50 dark:text-indigo-300'
                    : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800/50'
                }`}
              >
                <Icon className="h-5 w-5" />
                {label}
              </button>
            )
          })}
        </div>
      </Card>
    </div>
  )
}
