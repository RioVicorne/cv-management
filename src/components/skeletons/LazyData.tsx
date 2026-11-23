// LazyData (ADR-345 — shell-first lazy data): vùng dữ liệu của trang tự fetch
// GET JSON sau khi hydrate. Pattern chuẩn cho trang shell-first: .astro chỉ còn
// auth + chrome (TTFB = auth check), island SSR-render skeleton ngay trong shell
// (chưa cần JS), hydration xong mới fetch.
//
//   <PreloadData endpoint="/api/x" />                    // .astro — fetch NGAY lúc parse
//   <XxxData client:load />                              // island
//
//   <LazyData<X>>                                        // trong island
//     endpoint="/api/x" placeholder={X_PLACEHOLDER}
//     {(x, { reload }) => <XxxView x={x} reload={reload} />}
//   </LazyData>
//
// children được gọi với data thật, hoặc với `placeholder` khi data chưa về —
// view là MỘT đường code cho cả hai trạng thái, các <Bone> trong view quyết
// vùng nào là bone (xem Bone.tsx). LazyData KHÔNG render wrapper DOM (chỉ trả
// fragment) để phần tử gốc của view vẫn là con trực tiếp của layout trang.
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { BoneList, type BoneVariant } from '@/components/skeletons/Bone'

// ---- Lớp fetch + dedupe ----
// Cùng endpoint dùng chung 1 promise trong vòng đời trang (nhiều vùng cùng
// data không fetch đôi). Promise lỗi bị loại khỏi map để lần thử sau fetch lại.
const inflight = new Map<string, Promise<unknown>>()

declare global {
  interface Window {
    /** Promise JSON đã bắt đầu bởi <PreloadData /> (fetch ngay lúc parse, trước khi hydrate). */
    __cvmPreload?: Record<string, Promise<unknown>>
  }
}

async function fetchJson<T>(endpoint: string): Promise<T> {
  const res = await fetch(endpoint, {
    headers: { accept: 'application/json' },
    credentials: 'same-origin',
  })
  if (res.status === 401) {
    // Phiên hết hạn sau khi trang tải: về đăng nhập giữ đường dẫn hiện tại.
    const next = window.location.pathname + window.location.search
    window.location.assign(`/login?redirect=${encodeURIComponent(next)}`)
    throw new Error('unauthorized')
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return (await res.json()) as T
}

function loadJson<T>(endpoint: string): Promise<T> {
  const cached = inflight.get(endpoint)
  if (cached) return cached as Promise<T>
  const preloaded = typeof window === 'undefined' ? undefined : window.__cvmPreload?.[endpoint]
  const promise = (preloaded ?? fetchJson<T>(endpoint)).catch((error: unknown) => {
    inflight.delete(endpoint)
    throw error
  })
  inflight.set(endpoint, promise)
  return promise as Promise<T>
}

export interface LazyJson<T> {
  data: T | null
  /** Lỗi và CHƯA có data để hiển thị. */
  error: boolean
  /** true khi chưa có data (lần đầu, hoặc thử lại sau lỗi) — vùng dữ liệu đang hiện skeleton. */
  loading: boolean
  /** true đang fetch lại sau reload() mà vẫn còn data cũ để hiển thị. */
  refreshing: boolean
  /** Fetch lại. Đang có data → giữ data cũ tới khi có bản mới (không nháy skeleton). */
  reload: () => void
}

/** Hook nền của LazyData — dùng trực tiếp khi island tự quản UI nhiều endpoint / nhiều vùng. */
interface LazyState<T> {
  data: T | null
  error: boolean
  pending: boolean
}

export function useLazyJson<T>(endpoint: string): LazyJson<T> {
  const [state, setState] = useState<LazyState<T>>({ data: null, error: false, pending: true })
  const [tick, setTick] = useState(0)

  useEffect(() => {
    let cancelled = false
    // Mỗi lần (thử lại) đều xóa cờ lỗi → vùng dữ liệu quay lại skeleton, không kẹt panel lỗi.
    setState((s) => (s.error || !s.pending ? { ...s, error: false, pending: true } : s))
    if (tick > 0) inflight.delete(endpoint)
    loadJson<T>(endpoint).then(
      (value) => {
        if (cancelled) return
        setState({ data: value, error: false, pending: false })
      },
      () => {
        if (cancelled) return
        // Fetch lại thất bại mà vẫn còn data cũ → giữ data cũ; chỉ báo lỗi khi không có gì để hiển thị.
        setState((s) => ({ ...s, error: s.data === null, pending: false }))
      },
    )
    return () => {
      cancelled = true
    }
  }, [endpoint, tick])

  const reload = useCallback(() => setTick((n) => n + 1), [])
  const { data, error, pending } = state
  return { data, error, loading: pending && data === null, refreshing: pending && data !== null, reload }
}

// ---- Error panel (thay thế vùng dữ liệu khi lỗi và chưa có gì để hiển thị) ----
export interface DataErrorProps {
  message?: string
  onRetry: () => void
  className?: string
}

export function DataError({ message, onRetry, className }: DataErrorProps) {
  return (
    <div
      role="alert"
      className={`flex flex-col items-start gap-3 rounded-xl border border-border/80 bg-card p-5 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between ${className ?? ''}`}
    >
      <p>{message ?? 'Không tải được dữ liệu. Kiểm tra kết nối rồi thử lại.'}</p>
      <Button variant="outline" size="sm" onClick={onRetry}>
        Thử lại
      </Button>
    </div>
  )
}

export interface LazyDataProps<T> {
  endpoint: string
  /** Dữ liệu mẫu dựng skeleton — cùng type với response; chọn số lượng/độ dài ĐẠI DIỆN của dữ liệu thật. */
  placeholder: T
  /** Render view. Nhận data thật khi đã về, `placeholder` khi chưa — các <Bone> tự xử lý hai trạng thái. */
  children: (data: T, ctx: { reload: () => void }) => ReactNode
  variant?: BoneVariant
  /** Câu lỗi hiển thị thay cho câu mặc định. */
  errorMessage?: string
  /** UI lỗi tùy chỉnh của trang (nhận hàm thử lại). */
  renderError?: (retry: () => void) => ReactNode
}

export function LazyData<T>({ endpoint, placeholder, children, variant = 'fade', errorMessage, renderError }: LazyDataProps<T>) {
  const { data, error, loading, reload } = useLazyJson<T>(endpoint)

  if (error && data === null) {
    return (
      <>
        {renderError ? renderError(reload) : <DataError message={errorMessage} onRetry={reload} />}
        <span className="sr-only" role="status">
          Tải dữ liệu thất bại
        </span>
      </>
    )
  }

  return (
    <>
      <BoneList loading={loading} variant={variant}>{children(data ?? placeholder, { reload })}</BoneList>
      <span className="sr-only" role="status">
        {loading ? 'Đang tải dữ liệu' : ''}
      </span>
    </>
  )
}
