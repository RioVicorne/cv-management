#!/usr/bin/env bash
# Cổng "không còn dark mode" (ADR-223):
#   bash scripts/check-no-dark.sh             # = all
#   bash scripts/check-no-dark.sh switches    # Phase 1: chỉ công tắc runtime
#   bash scripts/check-no-dark.sh all --dist  # + output build (sau npm run build)
# Exit 0 = PASS. Chạy lại sau mỗi `npx shadcn add` (upstream luôn kèm class dark).
set -uo pipefail
cd "$(git rev-parse --show-toplevel)" || exit 2
MODE=all; DIST=0
for a in "$@"; do case "$a" in
  switches|all) MODE=$a ;; --dist) DIST=1 ;;
  *) echo "tham số lạ: $a" >&2; exit 2 ;; esac; done
FAIL=0
ok()   { printf '  ok    %s\n' "$1"; }
bad()  { printf '  FAIL  %s\n' "$1"; FAIL=1; }
show() { head -40 | sed 's/^/        /'; }
none() { # none <mô tả> <ERE> <path/option...> — PASS khi 0 hit
  local desc=$1 pat=$2; shift 2; local hits
  hits=$(grep -rInE --exclude-dir=node_modules -e "$pat" "$@" 2>/dev/null)
  if [ -z "$hits" ]; then ok "$desc"; else bad "$desc"; printf '%s\n' "$hits" | show; fi; }
CODE=(src workers public)

echo "== 1. Công tắc runtime =="
none "không đọc/ghi localStorage 'theme'"    "localStorage[^;]*['\"]theme['\"]" "${CODE[@]}"
none "không bật/tắt class 'dark' bằng JS"     "classList[^;]*['\"]dark['\"]"     "${CODE[@]}"
none "không còn ThemeToggle"                  "ThemeToggle"                      src
none "không còn chọn chủ đề màu"              "Chủ đề màu|ThemeMode|applyTheme"  src
none "không query prefers-color-scheme"       "prefers-color-scheme"             src workers
none "không dùng next-themes"                 "next-themes|useTheme\("           src workers
none "meta theme-color không tách theo media" "theme-color\"[^>]*media="         src
bg=$(grep -m1 -oE -e '--background: *#[0-9a-fA-F]{3,8}' src/styles/global.css | grep -oE '#[0-9a-fA-F]+')
wrong=$(grep -rnoE '<meta[^>]*name="theme-color"[^>]*>' src/layouts src/pages/admin/login.astro | grep -iv "content=\"$bg\"")
if [ -n "$bg" ] && [ -z "$wrong" ]; then ok "theme-color = --background ($bg)"
else bad "theme-color lệch --background (${bg:-không đọc được})"; printf '%s\n' "$wrong" | show; fi
if grep -qE '^[[:space:]]*color-scheme:[[:space:]]*light;' src/styles/global.css
then ok ":root có color-scheme: light"; else bad "global.css thiếu color-scheme: light"; fi

if [ "$MODE" = all ]; then
  echo "== 2. Class + selector =="
  # bắt cả biến thể xếp chồng (lg:dark:, group-hover:dark:) lẫn arbitrary
  none "không còn class dark:"    "(^|[^A-Za-z0-9_-])dark:[^[:space:]]" "${CODE[@]}"
  none "không còn selector .dark" "\.dark([^A-Za-z0-9_-]|$)"           src
  if grep -qE '^@custom-variant dark \(&:not\(\*\)\);' src/styles/global.css
  then ok "@custom-variant dark ở dạng vô hiệu (&:not(*))"
  else bad "@custom-variant dark phải là (&:not(*)) — xóa trắng thì dark: rơi về media query hệ điều hành"; fi
fi

if [ "$DIST" = 1 ]; then
  echo "== 3. Output build (dist/) =="
  if ! ls dist/_astro/*.css >/dev/null 2>&1; then bad "chưa có dist/_astro/*.css — chạy npm run build"
  else
    none "CSS: 0 prefers-color-scheme" "prefers-color-scheme" dist/_astro '--include=*.css'
    none "CSS: 0 output variant cũ"    ':where\(\.dark'      dist/_astro '--include=*.css'
    leak=$(grep -ohE '[^{}]*dark\\:[^{}]*\{' dist/_astro/*.css | grep -v ':not(\*)')
    if [ -z "$leak" ]; then ok "CSS: mọi selector dark\\: đều never-match"
    else bad "CSS: có selector dark\\: có thể khớp"; printf '%s\n' "$leak" | show; fi
    # JS: chỉ chặn chữ ký code CỦA APP (sonner theme='system' & pdfjs server được phép)
    none "JS: 0 script theme của app" "getItem\(['\"]theme['\"]\)|toggle\(['\"]dark['\"]|theme-color\"[^>]*media=" dist
  fi
fi
echo; if [ "$FAIL" = 0 ]; then echo "PASS — không còn dark mode"; else echo "FAIL — xem các dòng FAIL ở trên"; fi
exit "$FAIL"
