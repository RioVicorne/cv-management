// ADR-333 — Skeleton primitive port từ motion.dev/ui/components/skeleton.
// Nguyên tắc "exact match layout": children được render TÀNG HÌNH bên trong
// bone để bone khớp chính xác hình học content thật (zero layout shift khi
// handoff). Shimmer sweep là CSS thuần compositor-only, chỉ chạy khi bone
// trong viewport, đang active và user không bật reduced-motion. Dùng được
// trong island React lẫn .astro (SSR tĩnh: sweep vẫn chạy vì là CSS; gating
// viewport chỉ có tác dụng sau khi hydrate).
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from 'react'
import { motion, useReducedMotion } from 'motion/react'
import { cn } from '@/lib/utils'

// Token timing — motion.dev lấy từ theme; ở đây là hằng số, duration sweep
// phải đồng bộ với class Tailwind `motion-safe:animate-[skeleton-sweep_1.5s_linear_infinite]`.
const SWEEP_DURATION_S = 1.5
const RESOLVE_DURATION_S = 0.3
const WIPE_DURATION_S = 0.5
const DEFAULT_STAGGER_S = 0.06

type CubicBezier = [number, number, number, number]
const RESOLVE_EASE: CubicBezier = [0.22, 1, 0.36, 1]
const WIPE_EASE: CubicBezier = [0.32, 0.72, 0, 1]

export interface UseSkeletonSweepOptions<T extends HTMLElement = HTMLElement> {
  ref: RefObject<T | null>
  /** `false` → bone tĩnh, không sweep (map từ prop `animate` của `<Skeleton>`). */
  active?: boolean
}

export interface SkeletonSweep {
  /** `true` → chạy sweep (đang active + trong viewport + không reduced-motion). */
  shimmering: boolean
  sweepTransition: { duration: number; ease: 'linear' }
}

/**
 * Gate shimmer (motion.dev `useSkeletonSweep`): sweep chỉ chạy khi bone nằm
 * trong viewport (IntersectionObserver rootMargin 72px) VÀ `active` — ngoài
 * màn hình thì pause, không tốn compositor/paint; reduced-motion do lớp
 * `motion-safe:` của Tailwind loại bỏ ở tầng CSS.
 */
export function useSkeletonSweep<T extends HTMLElement = HTMLElement>({
  ref,
  active = true,
}: UseSkeletonSweepOptions<T>): SkeletonSweep {
  const reducedMotion = useReducedMotion() ?? false
  const [inView, setInView] = useState(true)
  useEffect(() => {
    if (!active) return
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver((entries) => setInView(entries[0]?.isIntersecting ?? true), {
      rootMargin: '72px',
    })
    io.observe(el)
    return () => io.disconnect()
  }, [ref, active])
  return {
    shimmering: active && inView && !reducedMotion,
    sweepTransition: { duration: SWEEP_DURATION_S, ease: 'linear' },
  }
}

export interface SkeletonProps {
  /** `true` (mặc định) — sweep lặp vô hạn; `false` — bone giữ nguyên trạng thái. */
  animate?: boolean
  className?: string
  style?: CSSProperties
  /** Render TÀNG HÌNH (visibility:hidden) — chỉ để bone đo kích thước theo content thật. */
  children?: ReactNode
}

/**
 * Bone cơ bản (motion.dev `<Skeleton>`). Không children → set kích thước qua
 * className như shadcn (`<Skeleton className="h-4 w-2/3" />`); có children →
 * bone ôm đúng khối content sẽ thay thế nó, bao trùm cả bo góc/spacing bên trong.
 */
export function Skeleton({ animate = true, className, style, children }: SkeletonProps) {
  const ref = useRef<HTMLDivElement>(null)
  const { shimmering } = useSkeletonSweep({ ref, active: animate })
  return (
    <div ref={ref} data-slot="skeleton" style={style} className={cn('relative overflow-hidden rounded-md bg-muted', className)}>
      {children != null && (
        <div aria-hidden="true" className="invisible">
          {children}
        </div>
      )}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        <div
          className="absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-background/70 to-transparent motion-safe:animate-[skeleton-sweep_1.5s_linear_infinite]"
          style={{ animationPlayState: shimmering ? 'running' : 'paused' }}
        />
      </div>
    </div>
  )
}

export interface UseSkeletonResolveOptions {
  index: number
  loading: boolean
  stagger?: number
}

export interface SkeletonResolve {
  loaded: boolean
  motionAllowed: boolean
  transition: { duration: number; delay: number; ease: CubicBezier }
  content: { opacity: number; y: number }
  skeleton: { opacity: number }
}

/**
 * Trạng thái handoff 1 row (motion.dev `useSkeletonResolve`): crossfade
 * content ↔ skeleton với delay = index × stagger; reduced-motion → đổi tức
 * thì (duration 0, không dịch chuyển).
 */
export function useSkeletonResolve({ index, loading, stagger = DEFAULT_STAGGER_S }: UseSkeletonResolveOptions): SkeletonResolve {
  const reducedMotion = useReducedMotion() ?? false
  const loaded = !loading
  const motionAllowed = !reducedMotion
  return {
    loaded,
    motionAllowed,
    transition: {
      duration: motionAllowed ? RESOLVE_DURATION_S : 0,
      delay: motionAllowed ? index * stagger : 0,
      ease: RESOLVE_EASE,
    },
    content: { opacity: loaded ? 1 : 0, y: motionAllowed && !loaded ? 4 : 0 },
    skeleton: { opacity: loaded ? 0 : 1 },
  }
}

const SkeletonResolveContext = createContext<{ loading: boolean; stagger: number } | null>(null)

export interface SkeletonResolveListProps {
  loading: boolean
  children: ReactNode
  /** Độ trễ giữa 2 row liên tiếp (giây) — mặc định 60ms. */
  stagger?: number
}

/** Chia sẻ MỘT cờ `loading` + `stagger` cho mọi row bên trong — không render DOM. */
export function SkeletonResolveList({ loading, stagger = DEFAULT_STAGGER_S, children }: SkeletonResolveListProps) {
  return <SkeletonResolveContext.Provider value={{ loading, stagger }}>{children}</SkeletonResolveContext.Provider>
}

export interface SkeletonResolveRowProps {
  /** Vị trí trong danh sách — quyết định delay stagger. */
  index: number
  /** Nội dung thật — nằm trong flow, chiếm layout ngay từ đầu (zero CLS). */
  content: ReactNode
  /** Bone phủ lên content — nên khớp hình học content, cách chắc nhất `<Skeleton>{content}</Skeleton>`. */
  skeleton: ReactNode
  /** Ghi đè cờ loading của list. */
  loading?: boolean
  stagger?: number
  className?: string
}

/** Một row "skeleton overlay + content layer" (motion.dev) — resolve theo stagger, không dịch khung. */
export function SkeletonResolveRow({ index, content, skeleton, loading, stagger, className }: SkeletonResolveRowProps) {
  const list = useContext(SkeletonResolveContext)
  const isLoading = loading ?? list?.loading ?? false
  const { loaded, motionAllowed, transition, content: contentMotion, skeleton: skeletonMotion } = useSkeletonResolve({
    index,
    loading: isLoading,
    stagger: stagger ?? list?.stagger ?? DEFAULT_STAGGER_S,
  })
  return (
    <div className={cn('relative', className)} aria-busy={isLoading || undefined}>
      <motion.div
        initial={false}
        animate={{ opacity: contentMotion.opacity, y: motionAllowed ? contentMotion.y : 0 }}
        transition={transition}
        style={{ pointerEvents: isLoading ? 'none' : undefined }}
      >
        {content}
      </motion.div>
      <motion.div
        initial={false}
        animate={{ opacity: skeletonMotion.opacity }}
        transition={transition}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
      >
        {skeleton}
      </motion.div>
    </div>
  )
}

export interface SkeletonRevealProps {
  loading: boolean
  /** Bone phủ kín khối — nên là `<Skeleton>{children}</Skeleton>` để khớp hình học. */
  skeleton: ReactNode
  children: ReactNode
  /** viewTransitionName (parity motion.dev) — truyền tên riêng nếu 2 reveal cùng trang. */
  name?: string
  className?: string
}

/**
 * Handoff 1 khối (motion.dev `<SkeletonReveal>`): khi `loading` tắt, skeleton
 * overlay bị wipe trái→phải (clip-path) lộ content bên dưới — overlay unmount
 * sau khi wipe xong, remount ngay nếu `loading` quay lại true. Reduced-motion
 * → đổi tức thì.
 */
export function SkeletonReveal({ loading, skeleton, children, name = 'velocity-skeleton-card', className }: SkeletonRevealProps) {
  const reducedMotion = useReducedMotion() ?? false
  const [overlayGone, setOverlayGone] = useState(!loading)
  useEffect(() => {
    if (loading) setOverlayGone(false)
  }, [loading])
  return (
    <div
      className={cn('relative', className)}
      style={{ viewTransitionName: name } as CSSProperties}
      aria-busy={loading || undefined}
    >
      {children}
      {!overlayGone && (
        <motion.div
          initial={false}
          animate={{ clipPath: loading ? 'inset(0% 0% 0% 0%)' : 'inset(0% 0% 0% 100%)' }}
          transition={reducedMotion ? { duration: 0 } : { duration: WIPE_DURATION_S, ease: WIPE_EASE }}
          onAnimationComplete={() => {
            if (!loading) setOverlayGone(true)
          }}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-10 overflow-hidden rounded-[inherit]"
        >
          {skeleton}
        </motion.div>
      )}
    </div>
  )
}
