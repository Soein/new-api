/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import { QueryClientProvider } from '@tanstack/react-query'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { AxiosError } from 'axios'
import { toast } from 'sonner'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { api } from '@/lib/api'
import { createAppQueryClient } from '@/lib/query-client'

import { LogSettingsSection } from '../log-settings-section'
import { PerformanceSection } from '../performance-section'

const originalAdapter = api.defaults.adapter
const redirect = vi.fn()
let client: ReturnType<typeof createAppQueryClient>

beforeEach(() => {
  client = createAppQueryClient(redirect)
  vi.spyOn(toast, 'error').mockReturnValue('error')
  api.defaults.adapter = async (config) => {
    throw new AxiosError('HTTP 500', 'ERR_BAD_RESPONSE', config, undefined, {
      data: { success: false, message: `Unavailable: ${config.url}` },
      status: 500,
      statusText: 'Internal Server Error',
      headers: {},
      config,
    })
  }
})

afterEach(() => {
  cleanup()
  client.clear()
  api.defaults.adapter = originalAdapter
})

test.each([
  {
    path: '/api/performance/stats',
    label: 'Disk Cache Threshold (MB)',
    section: (
      <PerformanceSection
        defaultValues={{
          'performance_setting.disk_cache_enabled': true,
          'performance_setting.disk_cache_threshold_mb': 4,
          'performance_setting.disk_cache_max_size_mb': 100,
          'performance_setting.disk_cache_path': '',
          'performance_setting.monitor_enabled': false,
          'performance_setting.monitor_cpu_threshold': 80,
          'performance_setting.monitor_memory_threshold': 80,
          'performance_setting.monitor_disk_threshold': 80,
        }}
      />
    ),
  },
  {
    path: '/api/performance/logs',
    label: 'Longest log time range (days)',
    section: (
      <LogSettingsSection
        defaultValues={{
          LogConsumeEnabled: true,
          'log_setting.user_export_enabled': true,
          'log_setting.max_range_days': 30,
          'system_task_setting.retention_days': 30,
        }}
      />
    ),
  },
])(
  'HTTP 500 from $path reports the failure without redirecting away from a draft',
  async ({ path, label, section }) => {
    render(<QueryClientProvider client={client}>{section}</QueryClientProvider>)
    const field = () => screen.getByRole('spinbutton', { name: label })
    fireEvent.change(field(), { target: { value: '45' } })
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(`Unavailable: ${path}`)
    )
    expect(redirect).not.toHaveBeenCalled()
    expect(field()).toHaveValue(45)
  }
)

test('a regular HTTP 500 still redirects when only error notifications are disabled', async () => {
  await expect(
    client.fetchQuery({
      queryKey: ['other-settings'],
      queryFn: () => api.get('/api/option/'),
      meta: { errorToast: false },
      retry: false,
    })
  ).rejects.toThrow('Unavailable: /api/option/')
  expect(redirect).toHaveBeenCalledTimes(1)
  expect(toast.error).not.toHaveBeenCalled()
})
