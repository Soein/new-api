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
import i18next from 'i18next'
import {
  useState,
  useEffect,
  useLayoutEffect,
  useCallback,
  useMemo,
  useRef,
} from 'react'
import { toast } from 'sonner'

import { useIsAdmin } from '@/hooks/use-admin'
import { useDebounce } from '@/hooks/use-debounce'
import { handleServerError } from '@/lib/handle-server-error'

import {
  getUserBillingHistory,
  getAllBillingHistory,
  completeOrder,
  isApiSuccess,
  type BillingHistoryRequestOptions,
} from '../api'
import type { TopupRecord } from '../types'

// ============================================================================
// Billing History Hook
// ============================================================================

interface UseBillingHistoryOptions {
  /** Initial page number */
  initialPage?: number
  /** Initial page size */
  initialPageSize?: number
}

export function useBillingHistory(options: UseBillingHistoryOptions = {}) {
  const { initialPage = 1, initialPageSize = 10 } = options
  const isAdmin = useIsAdmin()

  const [records, setRecords] = useState<TopupRecord[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(initialPage)
  const [pageSize, setPageSize] = useState(initialPageSize)
  const [keyword, setKeyword] = useState('')
  const debouncedKeyword = useDebounce(keyword)
  const query = useMemo(
    () => ({ isAdmin, page, pageSize, keyword }),
    [isAdmin, page, pageSize, keyword]
  )
  const currentQuery = useRef<typeof query | null>(query)
  const latestRequest = useRef<{ query: typeof query } | null>(null)
  const [loadedQuery, setLoadedQuery] = useState<typeof query>()
  const showingPreviousSearch =
    keyword !== debouncedKeyword &&
    loadedQuery?.keyword === debouncedKeyword &&
    loadedQuery.isAdmin === isAdmin &&
    loadedQuery.page === page &&
    loadedQuery.pageSize === pageSize
  const loading = loadedQuery !== query && !showingPreviousSearch
  const [completing, setCompleting] = useState(false)

  // A completion can outlive its page, search term, or administrator scope.
  useLayoutEffect(() => {
    currentQuery.current = query
    return () => {
      currentQuery.current = null
      latestRequest.current = null
    }
  }, [query])

  const fetchBillingHistory = useCallback(
    (params: typeof query, options?: BillingHistoryRequestOptions) => {
      const request = { query: params }
      latestRequest.current = request
      const fetchPage = params.isAdmin
        ? getAllBillingHistory
        : getUserBillingHistory
      return fetchPage(params.page, params.pageSize, params.keyword, options)
        .then((response) => {
          if (latestRequest.current !== request) return

          if (isApiSuccess(response) && response.data) {
            setRecords(response.data.items || [])
            setTotal(response.data.total || 0)
          } else {
            handleServerError(
              response,
              i18next.t('Failed to load billing history')
            )
            setRecords([])
            setTotal(0)
          }
        })
        .catch((error: unknown) => {
          if (latestRequest.current !== request) return
          handleServerError(error, i18next.t('Failed to load billing history'))
          setRecords([])
          setTotal(0)
        })
        .finally(() => {
          if (latestRequest.current === request) {
            setLoadedQuery(params)
          }
        })
    },
    []
  )

  const refresh = useCallback(async () => {
    const params = currentQuery.current
    if (!params) return
    setLoadedQuery(undefined)
    // An in-flight GET may have read the order before completion.
    await fetchBillingHistory(params, { disableDuplicate: true })
  }, [fetchBillingHistory])

  /**
   * Complete a pending order (admin only)
   */
  const handleCompleteOrder = useCallback(
    async (tradeNo: string) => {
      if (!isAdmin) {
        toast.error(i18next.t('Admin access required'))
        return false
      }

      setCompleting(true)
      try {
        const response = await completeOrder({ trade_no: tradeNo })
        if (isApiSuccess(response)) {
          toast.success(i18next.t('Order completed successfully'))
          // Refresh the list
          await refresh()
          return true
        } else {
          handleServerError(response, i18next.t('Failed to complete order'))
          return false
        }
      } catch (error) {
        handleServerError(error, i18next.t('Failed to complete order'))
        return false
      } finally {
        setCompleting(false)
      }
    },
    [isAdmin, refresh]
  )

  /**
   * Change page
   */
  const handlePageChange = useCallback((newPage: number) => {
    setPage(newPage)
  }, [])

  /**
   * Change page size
   */
  const handlePageSizeChange = useCallback((newPageSize: number) => {
    setPageSize(newPageSize)
    setPage(1) // Reset to first page when changing page size
  }, [])

  /**
   * Search by keyword
   */
  const handleSearch = useCallback((newKeyword: string) => {
    setKeyword(newKeyword)
    setPage(1) // Reset to first page when searching
  }, [])

  // An explicit refresh may already have fetched this search during debounce.
  useEffect(() => {
    if (query.keyword !== debouncedKeyword) return
    if (latestRequest.current?.query === query) return
    void fetchBillingHistory(query)
  }, [debouncedKeyword, fetchBillingHistory, query])

  return {
    records,
    total,
    page,
    pageSize,
    keyword,
    loading,
    completing,
    isAdmin,
    handlePageChange,
    handlePageSizeChange,
    handleSearch,
    handleCompleteOrder,
    refresh,
  }
}
