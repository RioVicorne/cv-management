# Plan — Tính năng "Thông tin cá nhân" (`/profile`): xem + sửa hồ sơ onboarding

> Trạng thái: approved (2026-10-17). ADR tham chiếu: **ADR-029** (ADR-028 đã bị commit
> `41a53a2` dùng cho "bỏ trang upload"). Feature này không đảo chiều ADR-028 — áp dụng
> đúng hướng "form onboarding là lối tạo hồ sơ duy nhất".

## Mục tiêu

Thêm mục **"Thông tin cá nhân"** vào menu tài khoản, trỏ tới trang `/profile` mới:
- **Xem:** toàn bộ thông tin user đã điền lúc onboarding (ADR-015), read-only, chia 4 section.
- **Sửa:** bấm "Chỉnh sửa" → mở lại chính `OnboardingWizard` ở `mode="edit"` (điền sẵn),
  lưu qua `PATCH /api/cv/[id]`.
- **Chưa có hồ sơ** (user từng bấm "Bỏ qua"): nút **"Nhập thông tin thủ công"** mở wizard
  create mode ngay tại trang → `POST /api/onboarding` → redirect lại `/profile`.
  (Link cũ sang `/upload` đã mất theo ADR-028 — không dùng nữa.)

## Thay đổi code

1. **Module pure `src/lib/profile-draft.ts` + `src/lib/profile-draft.test.ts`**
   - Tách từ `OnboardingWizard.tsx`: `ProfileDraft` + các type `Draft*`, factory `empty*`,
     `buildProfile(draft)` (thuần, nhận draft object), `profileToDraft(profile)`
     (map ngược: join mảng bằng `", "`, highlights bằng `"\n"`, `undefined → ''`).
   - Test: round-trip `buildProfile(profileToDraft(p)) === p` (profile đã normalize),
     join/split đúng, filter mục rỗng.

2. **`src/components/onboarding/OnboardingWizard.tsx` — thêm `mode="edit"`**
   - Props mới: `mode?: 'create' | 'edit'`, `initialProfile?: CVProfile`, `profileId?: string`.
     Mặc định `create` → `/onboarding` và mọi nơi gọi cũ không đổi hành vi.
   - **Tinh chỉnh UX #1 (edit mode):** nút **"Lưu thay đổi"** + **"Huỷ"** hiển thị ở
     **mọi bước** (footer: `Huỷ | Quay lại · Tiếp tục · Lưu thay đổi`); thanh chỉ báo 4 bước
     thành **button, click nhảy thẳng tới bước cần sửa**. Lưu từ bước nào cũng validate
     họ tên (rỗng → setStep(0) + stepError). Create mode giữ nguyên luồng từng bước.
   - Edit mode: ẩn nút "Bỏ qua"; submit `PATCH /api/cv/${profileId}` body `{ profile }`;
     thành công → toast "Đã lưu thay đổi hồ sơ." → `window.location.reload()` (về view).
     "Huỷ" → reload (không lưu gì, trở lại view read-only).

3. **`src/pages/api/cv/[id].ts` — PATCH bổ sung**
   - Sinh lại `raw_text = profileToText(parsed.data)` khi update (trước đây chỉ cập nhật
     `structured_json` → raw_text bị lệch).
   - **Tinh chỉnh UX #3:** chỉ đổi `file_name` theo điều kiện `file_key IS NULL AND
     (file_name IS NULL OR file_name LIKE 'Hồ sơ cá nhân%')` — profile paste-text (cũng
     `file_key` NULL) hoặc profile từ LLM không bị rename oan; giá trị mới giữ format
     `"Hồ sơ cá nhân — <fullName || user.name || user.email>"`.

4. **Trang mới `src/pages/profile/index.astro`** (`/profile`, protected qua middleware)
   - Query active profile: `JOIN users u ON u.active_profile_id = p.id WHERE u.id = ?`,
     parse `parseCVProfile()`.
   - **Có hồ sơ:** view read-only 4 Card — Cá nhân (họ tên, ngày sinh, địa chỉ, SĐT, email
     liên hệ, GitHub, website + ghi chú email đăng nhập Google), Nghề nghiệp (headline,
     giới thiệu, skills dạng Badge), Kinh nghiệm & Học vấn, Dự án · Chứng chỉ · Ngoại ngữ.
     Giá trị trống hiển thị "—"; header có nhãn "Cập nhật: <updated_at>". Nút **"Chỉnh sửa"**
     (inline `<script>` theo pattern `profiles/index.astro`): ẩn view, hiện wizard
     (`<OnboardingWizard client:load mode="edit" initialProfile={...} profileId={...} />`).
   - **Chưa có hồ sơ:** Empty state + nút **"Nhập thông tin thủ công"** → hiện wizard create
     mode với `next="/profile"` (POST xong wizard tự redirect về `/profile`, khi đó
     `COALESCE(active_profile_id, ?)` sẽ trỏ hồ sơ mới). **Tinh chỉnh UX #2.**
   - Layout `<Base title="Thông tin cá nhân — VIECNHANHAI">`, `Astro.locals.user!` +
     `getEnv(Astro.locals)` theo pattern `dashboard/index.astro`.

5. **Menu**
   - `UserNav.tsx`: thêm item "Thông tin cá nhân" (icon `UserRoundIcon`, href `/profile`)
     vào đầu `DropdownMenuGroup` (trước "CV của tôi").
   - `MobileNav.tsx`: section "Thao tác" đã bị xóa theo ADR-028 → thêm row
     `<SheetClose asChild><a href="/profile">` "Thông tin cá nhân" trong footer, ngay dưới
     card tài khoản (chỉ khi `user` tồn tại).

6. **`src/middleware.ts`**: thêm `'/profile'` vào `PRIVATE_PREFIXES` +
   `FORCE_ONBOARDING_PREFIXES` (prefix `/profile` cũng khớp sẵn `/profiles` — vô hại).

## Docs (cùng commit với code, theo self-evolve protocol)

- `docs/decisions.md`: **ADR-029** — trang Thông tin cá nhân `/profile` (xem read-only +
  sửa qua wizard edit mode; PATCH sinh lại raw_text + guard rename file_name; empty state
  tạo bù hồ sơ ngay tại trang; middleware prefix).
- `docs/user-stories.md`: **US-16** với AC đầy đủ.
- `docs/fdd.md`: leaf **1.6 Thông tin cá nhân** (mermaid + text tree + bảng mapping → US-16).

## Verify

- `npx vitest run` (test mới `profile-draft.test.ts` + toàn bộ suite cũ) và
  `npm run build` phải pass.
- Không tự commit code khi chưa xác nhận; working tree còn WIP riêng
  (`src/pages/dashboard/index.astro`) phải tránh đụng tới.
