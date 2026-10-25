import { KATANA_BOLT_MARK } from '@/lib/logo';

// React twin of LogoMark.astro (constraint #9: React islands use className).
export function LogoMarkIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 32 32"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: KATANA_BOLT_MARK }}
    />
  );
}
