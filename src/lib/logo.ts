// Inner SVG of the Việc Nhanh AI brand mark "katana bolt" (v6, 2026-10-24):
// a lightning bolt whose two zigzag segments are katana blades (tiny guard
// bars near the elbow) + a 4-point spark at the joint. Blades use
// `currentColor` and the spark uses `var(--primary)` so the mark adapts to
// light/dark surfaces. Shared by LogoMark.astro and LogoMarkIcon.tsx via
// set:html / dangerouslySetInnerHTML.
export const KATANA_BOLT_MARK = `<g transform="rotate(6 16 16)">
  <path fill="currentColor" d="M16.5 2.4 Q17.79 10.61 21.35 15.94 L24.49 13.87 Q21.55 7.71 17.16 3.01 Z"/>
  <path fill="currentColor" d="M22.03 16.58 L24.38 12.86 L25.01 14.03 L23.35 16.65 Z"/>
  <path fill="currentColor" d="M11 27.6 Q18.17 20.76 21.54 13.76 L18.1 12.2 Q13.66 19.2 11.26 26.56 Z"/>
  <path fill="currentColor" d="M20.26 11.36 L16.8 14.09 L16.6 12.79 L19.03 10.87 Z"/>
  <path fill="var(--primary)" d="M21 7.8 Q21.8 9.5 23.5 10.3 Q21.8 11.1 21 12.8 Q20.2 11.1 18.5 10.3 Q20.2 9.5 21 7.8 Z"/>
</g>`;
