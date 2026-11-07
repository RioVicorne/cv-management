# VIECNHANHAI — Career Folio UI/UX

> Bản thiết kế mới toàn hệ thống, thay cho bố cục monochrome và thanh điều hướng ngang trước đây. Cập nhật lần cuối: 18/10/2026.

## 1. Hướng thiết kế

**Career Folio** biến VIECNHANHAI thành một không gian làm việc nghề nghiệp có cảm giác như cuốn folio cá nhân: rõ ràng, lưu trữ tốt, thân thiện và tập trung vào bằng chứng năng lực. Đây là hệ thống quản lý hồ sơ nghề nghiệp, không phải trang marketing AI.

- **Hình ảnh chủ đạo:** bìa hồ sơ xanh rừng, nền giấy ngà, các tờ mục lục trắng, nhãn đánh dấu màu xanh chanh; màu gạch dùng cho thiếu/cảnh báo.
- **Tính cách:** chỉn chu, có chất liệu, chủ động và gần gũi; các nhãn mono chỉ dùng cho số thứ tự, ngày, mã nguồn và dữ liệu ngắn.
- **Mật độ:** không gian thoáng ở màn mở đầu; tăng mật độ có chủ đích trong danh sách việc và dữ liệu hồ sơ.
- **Không dùng:** hero chữ căn giữa, thanh điều hướng ngang làm khung chính, nền trắng xám lạnh, các hàng hairline đơn điệu, gradient trang trí, hiệu ứng phát sáng hoặc chuyển động lặp.

## 2. Hệ thống giao diện

### Màu sắc

| Vai trò | Light | Dark | Dùng cho |
|---|---|---|---|
| Nền giấy | `#F3F1E9` | `#141B17` | Canvas toàn trang |
| Bề mặt giấy | `#FFFEFA` | `#202A24` | Tờ hồ sơ, biểu mẫu, danh sách |
| Xanh rừng | `#1C4439` | `#D6ED9B` | CTA, trạng thái đang chọn, điểm phù hợp cao |
| Xanh rừng sâu | `#17382F` | `#101713` | Rail điều hướng, hero, khu vực nổi bật |
| Xanh chanh | `#D6ED9B` | `#D6ED9B` | Chỉ dấu hoàn thiện, nhấn tương tác |
| Gạch đất | `#B95239` | `#FF9B79` | Lỗi, cảnh báo, kỹ năng cần bổ sung |
| Mực phụ | `#69756D` | `#A7B1A7` | Mô tả và metadata |
| Viền | `#DEDCCF` | `#354239` | Phân lớp nhẹ, không tạo bảng kẻ dày |

Màu trạng thái luôn đi cùng nhãn hoặc biểu tượng; không dùng màu làm tín hiệu duy nhất. Nền tối giữ cùng ngôn ngữ xanh rừng và giấy, không đảo ngược sang palette đơn sắc.

### Chữ, khoảng cách và bề mặt

- **Display / UI:** Geist Sans có sẵn trong dự án; heading lớn dùng nét chắc, tracking vừa phải, không ép chữ thành slogan kỹ thuật.
- **Metadata:** Geist Mono cho điểm fit, ngày tháng, số thứ tự và nhãn trạng thái.
- **Thang chữ:** 12 / 14 / 16 / 20 / 28 / 40 / 56 px; trang chủ tối đa 64 px desktop và 42 px mobile.
- **Khoảng cách:** bội số 4 px; vùng làm việc dùng padding 24–40 px, khoảng cách section 32–56 px.
- **Bo góc:** 10 px cho điều khiển, 16 px cho tờ hồ sơ, 24 px cho panel lớn; pill chỉ dành cho chip/trạng thái.
- **Độ sâu:** viền 1 px cộng bóng ngắn, dịu cho bề mặt cần tách lớp; sidebar và hero dùng mảng màu phẳng.
- **Icon:** Lucide, kích thước 16/18/20 px; luôn đi cùng chữ ở điều hướng và hành động quan trọng.

### Khung ứng dụng

- **Desktop ≥ 1024 px:** rail trái cố định rộng 248 px; logo và tên sản phẩm ở đầu; nhóm điều hướng “Không gian của tôi” gồm Ví hồ sơ, Đối chiếu, CV đã lưu; nhóm “Khám phá” gồm Việc làm. Khu cuối rail dành cho riêng tư và trạng thái tài khoản.
- **Tablet/mobile < 1024 px:** header gọn có brand và menu tài khoản; thanh điều hướng 4 mục cố định dưới màn hình, có safe area; trang tự chừa khoảng trống cho thanh này.
- **Top bar desktop:** nhãn không gian làm việc ở trái; đổi giao diện và tài khoản ở phải. Không đặt điều hướng chính giữa header.
- **Nội dung:** vùng đọc rộng tối đa 1440 px, ưu tiên lưới 12 cột; lề co theo viewport.
- **Tài liệu CV:** trang A4 trắng khi xem/in; ẩn rail, top bar, footer và điều hướng khi in.

## 3. Kiến trúc màn hình

### Trang chủ `/`

- Hero chia hai phần: bên trái là lời hứa “Mọi thành tích, đúng cơ hội”; bên phải là minh họa folio gồm hồ sơ nền, nhãn kỹ năng và một cơ hội đang được đối chiếu.
- CTA chính mở Ví hồ sơ hoặc đăng nhập; CTA phụ mở Việc làm.
- Dải nguồn dữ liệu và ba bước sử dụng nằm dưới hero, không làm thành lưới tính năng marketing lặp lại.
- Đăng nhập lỗi hiện thành thông báo gần đầu nội dung.

### Ví hồ sơ `/wallet`

- Header “Hồ sơ nghề nghiệp” có tên người dùng, mức hoàn thiện và hành động mở kết quả đối chiếu.
- Bảy loại thông tin hiển thị thành các ô hồ sơ trong lưới có chủ đích; mỗi ô cho thấy số mục, một đến hai dòng xem trước, và trạng thái “Đã có”/“Cần thêm”.
- “Hồ sơ cơ bản” được mở trực tiếp cho người mới; form onboarding giữ nguyên prefill và lưu API hiện có.
- Khu “Tài liệu” gom CV tối ưu và CV gốc; “Bảo mật” đặt cuối trang, không trộn vào lưới giấy tờ.

### Chi tiết mục ví `/wallet/[slug]`

- Breadcrumb trở về Ví hồ sơ; tiêu đề loại giấy tờ đi cùng số mục và nút thêm.
- Mỗi mục là một tờ nội dung riêng, có chỉnh sửa tại chỗ, hủy/lưu rõ ràng; xóa luôn có xác nhận.
- Form dùng bề mặt giấy trắng, label dễ quét, trạng thái lỗi đặt ngay dưới trường; kỹ năng giữ dạng chip có thể thao tác.

### Việc làm `/jobs` và chi tiết `/jobs/[id]`

- Trang danh sách mở bằng tiêu đề “Việc đang mở” và tổng số tin; tìm kiếm và bộ lọc được đặt trong một khay giấy.
- Mỗi việc là một dossier có nguồn, vị trí, ngân sách, kỹ năng và hành động xem chi tiết; thông tin đọc theo thứ tự ổn định trên mobile.
- Chi tiết việc dùng cột mô tả rộng và cột phải ghim điểm phù hợp, kỹ năng khớp/thiếu, tạo CV và lộ trình học.
- Empty state nêu nguyên nhân và đường hành động tiếp theo; nút làm mới vẫn chỉ tải lại dữ liệu đã đồng bộ.

### Đối chiếu `/dashboard`

- Khối đầu là bản tóm tắt từ Ví hồ sơ hiện hành cùng nút “Chạy đối chiếu”.
- KPI nằm trên một dải thống kê gọn; kết quả thành danh sách dossier, mỗi dòng nhấn mạnh điểm, tên việc, nguồn và phần kỹ năng.
- Bộ lọc nguồn và ngưỡng điểm nằm cùng khu vực danh sách; không có dữ liệu thì dẫn sang Ví hoặc gỡ lọc.

### Hồ sơ đã lưu `/profiles`, xác thực và CV

- `/profiles` là thư viện tài liệu: trạng thái hồ sơ đang dùng nổi bật, các bản khác có ngày tạo và hành động hiện có.
- Login giữ nguyên luồng xác thực, nhưng chuyển từ card đồng nhất sang panel chia đôi: lời dẫn thương hiệu và biểu mẫu tập trung; mobile chỉ giữ biểu mẫu.
- `/cv/[id]` có toolbar trên canvas giấy, nhưng CV in giữ nguyên kích thước và CSS A4 hiện tại.

## 4. Thành phần và trạng thái

- **Primary button:** nền xanh rừng, chữ giấy; trạng thái hover tăng độ tương phản, focus ring rõ.
- **Accent button / selected nav:** xanh chanh trên xanh rừng; dành cho hành động chính nổi bật hoặc mục đang chọn.
- **Paper panel:** nền bề mặt, viền ấm, bo góc 16 px; dùng thống nhất cho form, dossier và vùng nội dung cần nhóm.
- **Status chip:** “Đã có” dùng xanh; “Thiếu” dùng gạch đất; luôn có chữ/icon.
- **Score marker:** số lớn 0–100 trên nền xanh rừng hoặc xanh chanh theo mức; kèm nhãn bằng chữ.
- **Inputs:** nền trắng/ngà sáng hơn canvas, label phía trên, placeholder phụ; lỗi cụ thể hiện cạnh trường.
- **Feedback:** skeleton chỉ dùng khi chờ thực; toast cho kết quả thao tác; empty/error có hướng xử lý.
- **Focus, keyboard, contrast:** mọi điều khiển dùng được bằng bàn phím, focus không bị che; cỡ chữ mô tả tối thiểu 14 px trong nội dung chính; giảm/chặn motion theo `prefers-reduced-motion`.

## 5. Quy tắc responsive

- Chuyển rail sang header + bottom nav dưới 1024 px; dưới 640 px mọi lưới giấy tờ và KPI thành một cột hoặc hai cột chỉ khi nội dung vẫn đọc được.
- Dossier việc làm xếp metadata thành hai hàng; điểm đối chiếu giữ gần tên việc.
- Sidebar sticky của chi tiết việc chuyển lên trước mô tả trên mobile để CTA không bị thất lạc.
- Form onboarding và edit không đổi thứ tự trường; nút lưu luôn nằm trong tầm với khi hoàn tất.
- `env(safe-area-inset-bottom)` được cộng vào khoảng trống cuối trang.

## 6. Bất biến chức năng

Thiết kế không thay API, schema ví, luồng xác thực, quyền riêng tư, logic matching, dữ liệu job, lưu roadmap, generation CV hoặc xuất PDF. `wallet_items` tiếp tục là nguồn dữ liệu thật theo ADR-041; bản thiết kế này chỉ thay cách điều hướng, bố cục và trình bày.

## 7. Tiêu chí nghiệm thu

- Mọi route dùng cùng palette Career Folio, rail desktop và bottom navigation mobile/tablet.
- Trang chủ, Ví hồ sơ và danh sách việc làm có cấu trúc mới; không còn hero căn giữa và các hàng ví hairline làm bố cục chính.
- Dashboard, trang chi tiết, thư viện CV, đăng nhập và trang xem CV tuân theo cùng token và hierarchy.
- Các thao tác CRUD, lọc, đối chiếu, tạo CV, xác thực và in không đổi hợp đồng.
- `git diff --check` sạch; build được kiểm tra sau khi cập nhật giao diện.
