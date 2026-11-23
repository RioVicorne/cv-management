// Skeleton kit (ADR-345 — shell-first lazy data) dựng trên primitive ADR-334
// (src/components/ui/skeleton.tsx, port motion.dev).
//
// NGUYÊN TẮC "EXACT MATCH LAYOUT" cho data CHƯA có lúc SSR: skeleton KHÔNG phải
// bản hand-craft song song view — nó là CHÍNH view thật render với dữ liệu
// placeholder (LazyData truyền `placeholder` khi chưa có data). Mỗi khối phụ
// thuộc data bọc <Bone>: lúc loading children render TÀNG HÌNH (định khung
// layout đúng hình học thật) + bone phủ lên; khi data về children đổi sang data
// thật, bone crossfade/wipe ra — cùng một đường code layout ở cả hai trạng
// thái nên bone không bao giờ lệch khung, và layout đổi thì skeleton đổi theo.
//
//   <LazyData endpoint="/api/x" placeholder={X_PLACEHOLDER}>
//     {(x) => (
//       <BoneList>                                  // hay đặt BoneList trong LazyData rồi
//         <div className="grid gap-4 md:grid-cols-3">
//           {x.stats.map((s, i) => (
//             <Bone key={i} index={i} className="rounded-xl"><StatCard stat={s} /></Bone>
//           ))}
//         </div>
//       </BoneList>
//     )}
//   </LazyData>
//
// QUY TẮC DÙNG <Bone>:
// - Bone là HỘP NGOÀI CÙNG của khối (thay thế vị trí layout của phần tử gốc):
//   mọi class ĐỊNH VỊ khối trong cha (col-span-*, self-*, flex-*/shrink, order-*,
//   mt-*/mx-auto/max-w-*, w-fit cho bone ôm sát nội dung, rounded-*) đưa vào
//   `className` của Bone. Phần tử gốc giữ class trình bày + layout bên trong.
//   Lớp content bên trong tự giãn theo Bone (stretch) nên card `h-full` /
//   hàng grid cao bằng nhau vẫn đúng.
// - Chỉ bọc phần PHỤ THUỘC data. Tiêu đề/chú thích tĩnh của card để nguyên —
//   chúng hiện ngay từ shell, chỉ vùng chưa có data là bone.
// - `as="li"` khi cha là ul/ol (giữ semantic); bảng `<table>` không bọc từng
//   <tr> được → bọc cả thân bảng hoặc dữ liệu bảng bằng div grid.
// - `index` = thứ tự stagger trong danh sách (mặc định 0, trần 8 bước).
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { motion, useReducedMotion } from 'motion/react'
import { Skeleton, useSkeletonResolve } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

export type BoneVariant = 'fade' | 'wipe'

const MAX_STAGGER_INDEX = 8
const WIPE_DURATION_S = 0.5
const WIPE_EASE: [number, number, number, number] = [0.32, 0.72, 0, 1]

interface BoneContextValue {
  loading: boolean
  stagger: number
  variant: BoneVariant
}

const BoneContext = createContext<BoneContextValue>({ loading: false, stagger: 0.06, variant: 'fade' })

export interface BoneListProps {
  /** true = data chưa về → mọi <Bone> bên trong hiện bone. */
  loading: boolean
  /** Độ trễ giữa 2 Bone liên tiếp (giây). */
  stagger?: number
  /** 'fade' — crossfade + nhích 4px theo stagger; 'wipe' — bone quét trái→phải (motion.dev SkeletonReveal). */
  variant?: BoneVariant
  children: ReactNode
}

/** Chia sẻ cờ loading (+ stagger, variant) cho mọi <Bone> bên trong — không render DOM. */
export function BoneList({ loading, stagger = 0.06, variant = 'fade', children }: BoneListProps) {
  return <BoneContext.Provider value={{ loading, stagger, variant }}>{children}</BoneContext.Provider>
}

/** Component con có side-effect lúc mount (fetch, đo kích thước) dùng hook này để BỎ QUA khi đang render placeholder. */
export function useIsBoneLoading(): boolean {
  return useContext(BoneContext).loading
}

export interface BoneProps {
  /** Thứ tự stagger trong danh sách. */
  index?: number
  /** Ghi đè cờ loading của BoneList. */
  loading?: boolean
  /** Ghi đè variant của BoneList. */
  variant?: BoneVariant
  /** Class layout ngoài (xem quy tắc đầu file). */
  className?: string
  /** Tên bone — chỉ để đo/kiểm tra geometry (data-bone-id). */
  id?: string
  as?: 'div' | 'li' | 'section' | 'article' | 'span' | 'td' | 'tr'
  children: ReactNode
}

/**
 * Một khối "content + bone overlay". Lúc loading: content (placeholder) tàng
 * hình chiếm đúng layout, bone phủ kín hộp; hết loading: content thật hiện,
 * bone fade/wipe ra rồi tháo. Zero CLS tại chỗ handoff.
 */
export function Bone({ index = 0, loading: loadingProp, variant: variantProp, className, id, as = 'div', children }: BoneProps) {
  const list = useContext(BoneContext)
  const loading = loadingProp ?? list.loading
  const variant = variantProp ?? list.variant
  const reducedMotion = useReducedMotion() ?? false
  const { transition, content: contentMotion, skeleton: skeletonMotion } = useSkeletonResolve({
    index: Math.min(index, MAX_STAGGER_INDEX),
    loading,
    stagger: list.stagger,
  })
  // Wipe giữ content hiển thị ngay (bone quét dần lộ content), fade thì content mới hiện khi hết loading.
  const contentHidden = loading && variant === 'fade'
  const [overlayGone, setOverlayGone] = useState(!loading)
  useEffect(() => {
    if (loading) setOverlayGone(false)
  }, [loading])
  const Tag = as as 'div'

  return (
    <Tag
      className={cn('relative rounded-md', className)}
      data-bone={id ?? ''}
      data-bone-id={id || undefined}
      aria-busy={loading || undefined}
    >
      <motion.div
        initial={false}
        className={cn('grid min-h-full', contentHidden && 'invisible')}
        animate={{ opacity: contentHidden ? 0 : 1, y: variant === 'fade' ? contentMotion.y : 0 }}
        transition={transition}
        style={{ pointerEvents: loading ? 'none' : undefined }}
      >
        {children}
      </motion.div>
      {!overlayGone && (
        <motion.div
          initial={false}
          animate={
            variant === 'wipe'
              ? { clipPath: loading ? 'inset(0% 0% 0% 0%)' : 'inset(0% 0% 0% 100%)' }
              : { opacity: skeletonMotion.opacity }
          }
          transition={
            variant === 'wipe'
              ? reducedMotion
                ? { duration: 0 }
                : { duration: WIPE_DURATION_S, ease: WIPE_EASE }
              : transition
          }
          onAnimationComplete={() => {
            if (!loading) setOverlayGone(true)
          }}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-10"
        >
          <Skeleton className="h-full w-full rounded-[inherit]" />
        </motion.div>
      )}
    </Tag>
  )
}
