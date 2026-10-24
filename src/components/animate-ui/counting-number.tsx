// CountingNumber — vendored từ animate-ui (@animate-ui/react v2.2.1,
// primitives/texts/counting-number, https://animate-ui.com — MIT + Commons
// Clause: được phép dùng trong app, không bán/phân phối lại component).
// Lược phần tempo-provider, giữ đúng hành vi cốt lõi: đếm spring khi vào
// viewport, tôn trọng prefers-reduced-motion, và sr-only giữ giá trị cuối.
import { useEffect, useRef, useState } from 'react';
import {
  animate,
  useMotionValue,
  useMotionValueEvent,
  type SpringOptions,
  type Transition,
} from 'motion/react';

const DEFAULT_TRANSITION: SpringOptions = { stiffness: 160, damping: 26, mass: 0.8 };

function resolveTransition(transition: SpringOptions | Transition): Transition {
  if ('type' in transition || 'ease' in transition) return transition as Transition;
  return { type: 'spring', restDelta: 0.001, restSpeed: 0.01, ...transition } as Transition;
}

function formatNumber(value: number, padLength: number): string {
  const rounded = Math.round(value);
  return String(Math.abs(rounded)).padStart(padLength, '0');
}

function useIsInView(ref: React.RefObject<HTMLElement | null>, once = true) {
  const [isInView, setIsInView] = useState(false);
  useEffect(() => {
    const node = ref.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      setIsInView(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setIsInView(true);
            if (once) io.disconnect();
          } else if (!once) {
            setIsInView(false);
          }
        }
      },
      { rootMargin: '0px 0px -10% 0px' }
    );
    io.observe(node);
    return () => io.disconnect();
  }, [ref, once]);
  return isInView;
}

function usePrefersReducedMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    if (typeof matchMedia !== 'function') return;
    const mq = matchMedia('(prefers-reduced-motion: reduce)');
    setReduce(mq.matches);
    const onChange = () => setReduce(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return reduce;
}

type CountingNumberProps = Omit<React.ComponentProps<'span'>, 'children'> & {
  number: number;
  fromNumber?: number;
  padStart?: boolean;
  transition?: SpringOptions | Transition;
  delay?: number;
  /** Đứng yên ở giá trị cuối (không đếm) — dùng cho số trên fold tránh nhấp nháy 0. */
  initiallyStable?: boolean;
  /** Bật khi element đã chắc chắn trong viewport (ví dụ số trên fold). */
  startImmediately?: boolean;
};

export function CountingNumber({
  number,
  fromNumber = 0,
  padStart = false,
  transition,
  delay = 0,
  initiallyStable = false,
  startImmediately = false,
  ...props
}: CountingNumberProps) {
  const wrapperRef = useRef<HTMLSpanElement>(null);
  const visualRef = useRef<HTMLSpanElement>(null);
  const inView = useIsInView(wrapperRef);
  const reduce = usePrefersReducedMotion();
  const padLength = padStart ? String(Math.floor(Math.abs(number))).length : 0;

  const value = useMotionValue(initiallyStable ? number : fromNumber);

  useMotionValueEvent(value, 'change', (latest) => {
    const node = visualRef.current;
    if (!node) return;
    if (node.firstChild instanceof Text) node.firstChild.nodeValue = formatNumber(latest, padLength);
    else node.textContent = formatNumber(latest, padLength);
  });

  const transitionRef = useRef(transition);
  useEffect(() => {
    transitionRef.current = transition;
  });

  useEffect(() => {
    if (!startImmediately && !inView) return;
    if (reduce) {
      value.jump(number);
      return;
    }
    const timeoutId = setTimeout(() => {
      animate(value, number, resolveTransition(transitionRef.current ?? DEFAULT_TRANSITION));
    }, delay);
    return () => clearTimeout(timeoutId);
  }, [startImmediately, inView, number, value, delay, reduce]);

  useEffect(() => () => value.stop(), [value]);

  return (
    <span ref={wrapperRef} data-slot="counting-number" {...props}>
      <span aria-hidden="true" ref={visualRef}>
        {formatNumber(value.get(), padLength)}
      </span>
      <span className="sr-only">{formatNumber(number, padLength)}</span>
    </span>
  );
}
