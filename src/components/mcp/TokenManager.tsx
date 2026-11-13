// Island quản lý token MCP (ADR-064) — tạo (hiển thị raw 1 lần), xem, thu hồi.
// Token raw KHÔNG bao giờ lưu state lâu hơn màn hình xác nhận — đóng là mất.
// ADR-100: body-only trong panel của trang. ADR-106: phong cách developer
// console (3 hàng metadata đồng nhất, scope chip trung tính). ADR-107: tạo
// token chuyển vào MODAL (tên + quyền cơ bản cố định + "Tùy chọn nâng cao"
// thu gọn chứa 2 quyền opt-in), thu hồi qua menu "…" + AlertDialog confirm.

import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { startAuthentication } from '@simplewebauthn/browser';
import {
  BanIcon,
  CheckCircle2Icon,
  CheckIcon,
  ChevronDownIcon,
  ClockIcon,
  CopyIcon,
  EyeIcon,
  LockIcon,
  MoreHorizontalIcon,
  PlusIcon,
  SearchIcon,
  Trash2Icon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { cn } from '@/lib/utils';

interface TokenRow {
  id: string;
  name: string;
  scopes: string[];
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
  /** manual = tạo tay (ADR-064); oauth = kết nối qua đăng nhập (ADR-089). */
  via: 'manual' | 'oauth';
  clientName: string | null;
  expiresAt: string | null;
}

interface CreatedToken {
  token: string;
  name: string;
}

type TokenFilter = 'all' | 'active' | 'expired' | 'revoked';

/** D1 trả "YYYY-MM-DD HH:MM:SS" (UTC, không marker); OAuth lưu sẵn ISO/có Z —
 *  chuẩn hoá cả hai, cẩn thận KHÔNG nối thêm Z khi chuỗi đã có timezone. */
function parseDbTime(value: string): Date {
  if (value.includes(' ')) {
    const iso = value.replace(' ', 'T');
    return new Date(/Z$|[+-]\d{2}:?\d{2}$/.test(iso) ? iso : `${iso}Z`);
  }
  return new Date(value);
}

/** Một định dạng duy nhất cho mọi metadata của mọi token (ADR-106). */
function formatDate(value: string): string {
  const d = parseDbTime(value);
  if (isNaN(d.getTime())) return value;
  return d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function isExpired(t: TokenRow): boolean {
  if (!t.expiresAt) return false;
  const exp = parseDbTime(t.expiresAt);
  return !isNaN(exp.getTime()) && exp <= new Date();
}

/** Trạng thái theo domain model: revoked thắng expired (precedence backend),
 *  còn lại là active — không suy đoán từ tên/ngày tạo (ADR-109). */
function statusOf(t: TokenRow): { label: string; Icon: typeof BanIcon; className: string } {
  if (t.revokedAt) return { label: 'Đã thu hồi', Icon: BanIcon, className: 'text-muted-foreground' };
  if (isExpired(t)) return { label: 'Đã hết hạn', Icon: ClockIcon, className: 'text-amber-600 dark:text-amber-400' };
  return { label: 'Đang hoạt động', Icon: CheckCircle2Icon, className: 'text-emerald-600 dark:text-emerald-400' };
}

/** Quyền cơ bản luôn cấp cho mọi PAT (READ_SCOPES của ADR-064 — backend cố
 *  định, không cho bỏ) — hiển thị trong modal để người dùng thấy baseline. */
const BASE_SCOPES = [
  { scope: 'jobs:read', label: 'Xem việc làm đang mở' },
  { scope: 'matches:read', label: 'Xem kết quả đối chiếu' },
  { scope: 'profile:read', label: 'Xem hồ sơ & ví giấy tờ' },
];

export default function TokenManager() {
  const [tokens, setTokens] = useState<TokenRow[] | null>(null);
  const [passkeyRequired, setPasskeyRequired] = useState(false);
  const [filter, setFilter] = useState<TokenFilter>('all');
  const [query, setQuery] = useState('');

  // Modal tạo token (ADR-107)
  const [createOpen, setCreateOpen] = useState(false);
  // ADR-218: popup Cài đặt (desktop) không có nút "Tạo token" SSR ở header
  // (nút đó chỉ tồn tại trên trang /mcp — mà desktop redirect về popup) →
  // island tự render nút fallback khi không tìm thấy #mcp-create-token.
  const [hasHeaderButton, setHasHeaderButton] = useState(true);
  const [name, setName] = useState('');
  const [allowRunMatch, setAllowRunMatch] = useState(false);
  const [allowWalletWrite, setAllowWalletWrite] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<CreatedToken | null>(null);
  const [copied, setCopied] = useState(false);

  // Thu hồi qua menu "…" + AlertDialog
  const [revokeTarget, setRevokeTarget] = useState<TokenRow | null>(null);
  const [revoking, setRevoking] = useState(false);

  // Xóa hẳn token đã chết (ADR-219): từng hàng qua menu "…" + dọn loạt qua nút toolbar
  const [deleteTarget, setDeleteTarget] = useState<TokenRow | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);

  // Hàng mở rộng xem scope + metadata phụ (ADR-109)
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Nút "Tạo token" nằm ở header panel (SSR) — island gắn listener mở modal.
  // Không tìm thấy (popup Cài đặt ADR-184) → bật nút fallback trong toolbar.
  useEffect(() => {
    const btn = document.getElementById('mcp-create-token');
    if (!btn) {
      setHasHeaderButton(false);
      return;
    }
    const open = () => setCreateOpen(true);
    btn.addEventListener('click', open);
    return () => btn.removeEventListener('click', open);
  }, []);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/mcp/tokens');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = (await res.json()) as { tokens: TokenRow[]; passkeyRequired?: boolean };
      setTokens(body.tokens);
      setPasskeyRequired(body.passkeyRequired === true);
    } catch (err) {
      toast.error(`Không tải được danh sách token: ${(err as Error).message}`);
      setTokens([]);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  /** ADR-097: user có passkey → ceremony WebAuthn trước khi POST tạo token. */
  async function runStepUp(): Promise<unknown | null> {
    try {
      const optRes = await fetch('/api/mcp/tokens/passkey-options');
      const options = (await optRes.json()) as { message?: string; error?: string } & Parameters<typeof startAuthentication>[0]['optionsJSON'];
      if (!optRes.ok) {
        throw new Error(options.message ?? options.error ?? 'Không sinh được yêu cầu passkey.');
      }
      return await startAuthentication({ optionsJSON: options });
    } catch (err) {
      if (err instanceof Error && err.name === 'NotAllowedError') {
        toast.info('Đã huỷ xác thực passkey — token chưa được tạo.');
      } else {
        toast.error(`Xác thực passkey thất bại: ${(err as Error).message}`);
      }
      return null;
    }
  }

  async function create() {
    const trimmed = name.trim();
    if (!trimmed || creating) return;
    setCreating(true);
    try {
      let passkey: unknown = undefined;
      if (passkeyRequired) {
        passkey = await runStepUp();
        if (!passkey) return;
      }
      const res = await fetch('/api/mcp/tokens', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: trimmed, allowRunMatch, allowWalletWrite, passkey }),
      });
      const body = (await res.json()) as { token?: string; message?: string; error?: string };
      if (!res.ok) throw new Error(body.message ?? body.error ?? `HTTP ${res.status}`);
      // Secret chỉ nằm trong state màn hình thành công của modal — không log.
      setCreated({ token: body.token!, name: trimmed });
      setName('');
      setAllowRunMatch(false);
      setAllowWalletWrite(false);
      setAdvancedOpen(false);
      await load();
    } catch (err) {
      // Lỗi: giữ modal mở, chỉ toast (không tắt form đang nhập dở).
      toast.error(`Tạo token thất bại: ${(err as Error).message}`);
    } finally {
      setCreating(false);
    }
  }

  function closeCreate() {
    setCreateOpen(false);
    setCreated(null);
    setName('');
    setAllowRunMatch(false);
    setAllowWalletWrite(false);
    setAdvancedOpen(false);
    setCopied(false);
  }

  async function revoke() {
    if (!revokeTarget || revoking) return;
    setRevoking(true);
    try {
      const res = await fetch(`/api/mcp/tokens/${revokeTarget.id}`, { method: 'DELETE' });
      const body = (await res.json()) as { ok?: boolean; message?: string; error?: string };
      if (!res.ok) throw new Error(body.message ?? body.error ?? `HTTP ${res.status}`);
      toast.success('Đã thu hồi token.');
      setRevokeTarget(null);
      await load();
    } catch (err) {
      toast.error(`Thu hồi thất bại: ${(err as Error).message}`);
    } finally {
      setRevoking(false);
    }
  }

  /** Xóa hẳn MỘT token đã chết — hàng loạt qua bulkCleanup (ADR-219). */
  async function purgeOne() {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/mcp/tokens/${deleteTarget.id}?purge=1`, { method: 'DELETE' });
      const body = (await res.json()) as { ok?: boolean; message?: string; error?: string };
      if (!res.ok) throw new Error(body.message ?? body.error ?? `HTTP ${res.status}`);
      toast.success(`Đã xóa vĩnh viễn token "${deleteTarget.name}".`);
      setDeleteTarget(null);
      await load();
    } catch (err) {
      toast.error(`Xóa token thất bại: ${(err as Error).message}`);
    } finally {
      setDeleting(false);
    }
  }

  /** Dọn một lượt mọi token đã hết hạn (ADR-219). */
  async function bulkCleanup() {
    if (bulkDeleting) return;
    setBulkDeleting(true);
    try {
      const res = await fetch('/api/mcp/tokens/cleanup-expired', { method: 'POST' });
      const body = (await res.json()) as { ok?: boolean; deleted?: number; message?: string; error?: string };
      if (!res.ok) throw new Error(body.message ?? body.error ?? `HTTP ${res.status}`);
      toast.success(body.deleted ? `Đã xóa ${body.deleted} token hết hạn.` : 'Không còn token hết hạn nào.');
      setBulkOpen(false);
      await load();
    } catch (err) {
      toast.error(`Dọn token thất bại: ${(err as Error).message}`);
    } finally {
      setBulkDeleting(false);
    }
  }

  async function copyToken() {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(created.token);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('Không copy được tự động — chọn tay văn bản bên dưới.');
    }
  }

  const counts = useMemo(() => {
    const list = tokens ?? [];
    const revoked = list.filter((t) => !!t.revokedAt).length;
    const expired = list.filter((t) => !t.revokedAt && isExpired(t)).length;
    return { all: list.length, active: list.length - revoked - expired, expired, revoked };
  }, [tokens]);

  const visible = useMemo(() => {
    if (!tokens) return null;
    const q = query.trim().toLowerCase();
    return tokens.filter((t) => {
      if (q && !t.name.toLowerCase().includes(q)) return false;
      if (filter === 'active') return !t.revokedAt && !isExpired(t);
      if (filter === 'expired') return !t.revokedAt && isExpired(t);
      if (filter === 'revoked') return !!t.revokedAt;
      return true;
    });
  }, [tokens, filter, query]);

  const FILTERS: Array<{ id: TokenFilter; label: string; count: number }> = [
    { id: 'all', label: 'Tất cả', count: counts.all },
    { id: 'active', label: 'Đang hoạt động', count: counts.active },
    { id: 'expired', label: 'Đã hết hạn', count: counts.expired },
    { id: 'revoked', label: 'Đã thu hồi', count: counts.revoked },
  ];

  const extraScopeCount = (allowRunMatch ? 1 : 0) + (allowWalletWrite ? 1 : 0);
  const canSubmit = !!name.trim() && !creating;

  return (
    <div className="flex flex-col">
      {/* Toolbar: tabs trạng thái + search + đếm — nút Tạo token nằm ở header
          panel phía trên (ADR-109), không còn form thường trực ở trang; trong
          popup Cài đặt (không có header đó) island tự render nút (ADR-218). */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2.5">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Lọc token theo trạng thái">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              aria-pressed={filter === f.id}
              className={cn(
                'h-8 cursor-pointer rounded-md px-2.5 text-[12px] font-medium transition-colors',
                filter === f.id ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {f.label} <span className="tabular-nums opacity-70">{f.count}</span>
            </button>
          ))}
        </div>
        <div className="flex items-center gap-3">
          {counts.expired > 0 && (
            <Button variant="outline" size="sm" onClick={() => setBulkOpen(true)}>
              <Trash2Icon className="size-3.5" aria-hidden="true" />
              Xóa hết hạn ({counts.expired})
            </Button>
          )}
          {!hasHeaderButton && (
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <PlusIcon className="size-3.5" aria-hidden="true" />
              Tạo token
            </Button>
          )}
          {tokens !== null && (
            <span className="text-[12px] tabular-nums text-muted-foreground">
              {visible?.length ?? 0}/{tokens.length} token
            </span>
          )}
          <div className="relative">
            <SearchIcon className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground/60" aria-hidden="true" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Tìm theo tên…"
              aria-label="Tìm token theo tên"
              className="h-8 w-40 pl-8 text-[13px] sm:w-52"
            />
          </div>
        </div>
      </div>

      {/* Bảng compact (ADR-109): desktop 5 cột thẳng hàng, mobile xếp dọc
          (status + meta nằm dòng phụ dưới tên). */}
      <div
        aria-hidden="true"
        className="grid grid-cols-[minmax(0,1fr)_44px] items-center gap-x-2 border-b border-border/70 py-2.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground md:grid-cols-[minmax(0,2.4fr)_128px_minmax(0,1fr)_minmax(0,1fr)_44px] md:gap-x-4"
      >
        <span>Token</span>
        <span className="hidden md:block">Trạng thái</span>
        <span className="hidden md:block">Sử dụng gần nhất</span>
        <span className="hidden md:block">Hết hạn</span>
        <span />
      </div>

      <ul className="flex flex-col">
        {tokens === null && <li className="py-6 text-[13px] text-muted-foreground">Đang tải…</li>}
        {tokens !== null && tokens.length === 0 && (
          <li className="py-6 text-[13px] text-muted-foreground">Chưa có token nào.</li>
        )}
        {visible?.length === 0 && tokens !== null && tokens.length > 0 && (
          <li className="py-6 text-[13px] text-muted-foreground">Không có token nào khớp.</li>
        )}
        {visible?.map((t) => {
          const revoked = !!t.revokedAt;
          const expired = !revoked && isExpired(t);
          const st = statusOf(t);
          const expanded = expandedId === t.id;
          return (
            <li key={t.id} className={cn('border-b border-border/70 last:border-b-0', (revoked || expired) && 'opacity-70', expanded && 'bg-muted/20')}>
              <div className="grid grid-cols-[minmax(0,1fr)_44px] items-center gap-x-2 py-3 md:grid-cols-[minmax(0,2.4fr)_128px_minmax(0,1fr)_minmax(0,1fr)_44px] md:gap-x-4">
                {/* Token — tên nổi bật + tổng quyền (mở rộng xem chi tiết) */}
                <div className="flex min-w-0 flex-col gap-1">
                  <span className={cn('truncate text-[14px] font-semibold tracking-[-0.01em]', revoked && 'line-through decoration-muted-foreground/50')}>
                    {t.name}
                  </span>
                  {/* Mobile: status + metadata dòng phụ */}
                  <span className="flex flex-wrap items-center gap-x-1.5 text-[12px] md:hidden">
                    <span className={cn('inline-flex shrink-0 items-center gap-1', st.className)}>
                      <st.Icon className="size-3.5" aria-hidden="true" />
                      {st.label}
                    </span>
                    <span className="truncate tabular-nums text-muted-foreground">
                      {t.lastUsedAt ? formatDate(t.lastUsedAt) : 'Chưa sử dụng'} · {t.expiresAt ? formatDate(t.expiresAt) : 'Không hết hạn'}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setExpandedId(expanded ? null : t.id)}
                    aria-expanded={expanded}
                    className="flex w-fit cursor-pointer items-center gap-1 text-[12px] text-muted-foreground transition-colors hover:text-foreground"
                  >
                    {t.scopes.length} quyền
                    <ChevronDownIcon className={cn('size-3 transition-transform', expanded && 'rotate-180')} aria-hidden="true" />
                  </button>
                </div>

                {/* Trạng thái (desktop) */}
                <span className={cn('hidden items-center gap-1.5 text-[12px] md:flex', st.className)}>
                  <st.Icon className="size-3.5 shrink-0" aria-hidden="true" />
                  {st.label}
                </span>

                {/* Sử dụng gần nhất (desktop) */}
                <span className="hidden text-[12px] tabular-nums text-muted-foreground md:block">
                  {t.lastUsedAt ? formatDate(t.lastUsedAt) : 'Chưa sử dụng'}
                </span>

                {/* Hết hạn (desktop) */}
                <span className="hidden text-[12px] tabular-nums text-muted-foreground md:block">
                  {t.expiresAt ? formatDate(t.expiresAt) : 'Không hết hạn'}
                </span>

                {/* Thao tác — ADR-219: hàng đã chết (hết hạn/thu hồi) có "Xóa…" thay vì không menu */}
                <div className="flex justify-end">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" className="size-8" aria-label={`Hành động của token ${t.name}`}>
                        <MoreHorizontalIcon className="size-4" aria-hidden="true" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onSelect={() => setExpandedId(expanded ? null : t.id)}>
                        <EyeIcon aria-hidden="true" />
                        Xem chi tiết
                      </DropdownMenuItem>
                      {!expired && !revoked && (
                        <DropdownMenuItem variant="destructive" onSelect={() => setRevokeTarget(t)}>
                          <Trash2Icon aria-hidden="true" />
                          Thu hồi…
                        </DropdownMenuItem>
                      )}
                      {(expired || revoked) && (
                        <DropdownMenuItem variant="destructive" onSelect={() => setDeleteTarget(t)}>
                          <Trash2Icon aria-hidden="true" />
                          Xóa vĩnh viễn…
                        </DropdownMenuItem>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </div>

              {/* Hàng mở rộng: scope thật + metadata phụ (Tạo, client, gia hạn) */}
              {expanded && (
                <div className="flex flex-col gap-2 px-1 pb-3">
                  <div className="flex flex-wrap gap-1.5">
                    {t.scopes.map((s) => (
                      <code key={s} className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                        {s}
                      </code>
                    ))}
                  </div>
                  <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-[12px] text-muted-foreground">
                    <span>Tạo {formatDate(t.createdAt)}</span>
                    <span>{t.via === 'oauth' ? 'OAuth' : 'Token dán tay (PAT)'}</span>
                    {t.via === 'oauth' && t.clientName && <span>Client {t.clientName}</span>}
                    {t.via === 'oauth' && !revoked && <span>Tự động gia hạn</span>}
                  </p>
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {/* Modal tạo token (ADR-107) — secret chỉ hiển thị trong màn thành công */}
      <Dialog open={createOpen} onOpenChange={(o) => !o && closeCreate()}>
        <DialogContent className="sm:max-w-md">
          {created ? (
            <>
              <DialogHeader>
                <DialogTitle>Token đã tạo</DialogTitle>
                <DialogDescription>
                  Token “{created.name}” chỉ hiển thị đúng lần này — copy và lưu an toàn ngay bây giờ.
                </DialogDescription>
              </DialogHeader>
              <div className="flex items-start gap-2">
                <code className="min-w-0 flex-1 break-all rounded-lg bg-muted px-2.5 py-2 font-mono text-xs">
                  {created.token}
                </code>
                <Button variant="outline" size="icon" className="size-8 shrink-0" onClick={() => void copyToken()} aria-label="Copy token">
                  {copied ? <CheckIcon className="size-3.5" /> : <CopyIcon className="size-3.5" />}
                </Button>
              </div>
              <p className="text-[12px] text-muted-foreground">
                Đóng màn hình này là không xem lại được — mất thì phải thu hồi và tạo mới. Không đưa token vào repo, log hay chat.
              </p>
              <DialogFooter>
                <Button onClick={closeCreate}>Xong</Button>
              </DialogFooter>
            </>
          ) : (
            <>
              <DialogHeader>
                <DialogTitle>Tạo access token</DialogTitle>
                <DialogDescription>Token dán tay cho ứng dụng cần kết nối trực tiếp — mặc định chỉ đọc.</DialogDescription>
              </DialogHeader>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="mcp-token-name" className="text-[13px] font-medium">Tên token</label>
                <Input
                  id="mcp-token-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="VD: MCP server production"
                  maxLength={60}
                  autoComplete="off"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && canSubmit) void create();
                  }}
                />
                <p className="text-[12px] text-muted-foreground">1–60 ký tự, nên đặt theo máy/ứng dụng dùng token.</p>
                {passkeyRequired && (
                  <p className="text-[12px] text-muted-foreground">Tài khoản có passkey — sẽ xác nhận bằng vân tay/khuôn mặt/phím bảo mật khi tạo.</p>
                )}
              </div>

              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-[13px] font-medium">Quyền truy cập</span>
                  <span className="text-[12px] text-muted-foreground">
                    3 quyền cơ bản{extraScopeCount > 0 ? ` + ${extraScopeCount} nâng cao` : ''}
                  </span>
                </div>
                <div className="flex flex-col rounded-lg border border-border">
                  {BASE_SCOPES.map((s) => (
                    <div key={s.scope} className="flex items-center gap-2.5 px-3 py-2 [&:not(:first-child)]:border-t [&:not(:first-child)]:border-border/70">
                      <LockIcon className="size-3.5 shrink-0 text-muted-foreground/60" aria-hidden="true" />
                      <span className="min-w-0 flex-1 truncate text-[13px]">{s.label}</span>
                      <code className="shrink-0 font-mono text-[11px] text-muted-foreground">{s.scope}</code>
                    </div>
                  ))}
                </div>
              </div>

              {/* Tùy chọn nâng cao — thu gọn mặc định (ADR-107) */}
              <div className="flex flex-col rounded-lg border border-border">
                <button
                  type="button"
                  onClick={() => setAdvancedOpen((v) => !v)}
                  aria-expanded={advancedOpen}
                  className="flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-2 text-[13px] font-medium"
                >
                  Tùy chọn nâng cao
                  <span className="flex items-center gap-2">
                    {extraScopeCount > 0 && (
                      <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-muted-foreground">
                        +{extraScopeCount}
                      </span>
                    )}
                    <ChevronDownIcon className={cn('size-4 text-muted-foreground transition-transform', advancedOpen && 'rotate-180')} aria-hidden="true" />
                  </span>
                </button>
                {advancedOpen && (
                  <div className="flex flex-col gap-3 border-t border-border/70 px-3 py-3">
                    <label className="flex cursor-pointer items-start gap-2.5 text-[13px]">
                      <Checkbox
                        checked={allowRunMatch}
                        onCheckedChange={(v) => setAllowRunMatch(v === true)}
                        aria-label="Cho phép chạy đối chiếu mới"
                        className="mt-0.5"
                      />
                      <span className="flex min-w-0 flex-col gap-0.5">
                        <span className="flex flex-wrap items-center gap-1.5 font-medium leading-4">
                          Cho chạy đối chiếu mới
                          <code className="rounded bg-muted px-1 font-mono text-[10px] font-normal text-muted-foreground">match:run</code>
                        </span>
                        <span className="text-[12px] leading-4 text-muted-foreground">Mỗi lần chạy thành công trừ 1 lượt AI tìm việc (20 lượt/tài khoản, lượt đầu miễn phí) — giới hạn 3 lần/15 phút.</span>
                      </span>
                    </label>
                    <label className="flex cursor-pointer items-start gap-2.5 text-[13px]">
                      <Checkbox
                        checked={allowWalletWrite}
                        onCheckedChange={(v) => setAllowWalletWrite(v === true)}
                        aria-label="Cho phép AI thêm thông tin vào ví"
                        className="mt-0.5"
                      />
                      <span className="flex min-w-0 flex-col gap-0.5">
                        <span className="flex flex-wrap items-center gap-1.5 font-medium leading-4">
                          Cho AI thêm thông tin cá nhân vào ví
                          <code className="rounded bg-muted px-1 font-mono text-[10px] font-normal text-muted-foreground">wallet:write</code>
                          <span className="rounded bg-amber-100/70 px-1 py-px text-[10px] font-medium text-amber-800 dark:bg-amber-400/15 dark:text-amber-300">Ghi dữ liệu</span>
                        </span>
                        <span className="text-[12px] leading-4 text-muted-foreground">Quyền ghi — AI chỉ được THÊM mục, không sửa/xóa. Giới hạn 30 lần/15 phút.</span>
                      </span>
                    </label>
                  </div>
                )}
              </div>

              <DialogFooter>
                <Button variant="outline" onClick={closeCreate} disabled={creating}>
                  Hủy
                </Button>
                <Button onClick={() => void create()} disabled={!canSubmit}>
                  {creating ? 'Đang tạo…' : 'Tạo token'}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Xác nhận thu hồi — hành động không thể hoàn tác */}
      <AlertDialog open={!!revokeTarget} onOpenChange={(o) => !o && !revoking && setRevokeTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Thu hồi token này?</AlertDialogTitle>
            <AlertDialogDescription>
              Token “{revokeTarget?.name}” ngừng hoạt động ngay ở request kế tiếp. Hành động không thể hoàn tác.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={revoking}>Để sau</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              disabled={revoking}
              onClick={(e) => {
                e.preventDefault();
                void revoke();
              }}
            >
              {revoking ? 'Đang thu hồi…' : 'Thu hồi'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Xác nhận xóa vĩnh viễn 1 token đã chết (ADR-219) */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => !o && !deleting && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Xóa vĩnh viễn token này?</AlertDialogTitle>
            <AlertDialogDescription>
              Token “{deleteTarget?.name}” đã ngừng hoạt động — xóa hẳn sẽ bỏ row khỏi danh sách, không giữ lại lịch sử.
              Hành động không thể hoàn tác.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Để sau</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              disabled={deleting}
              onClick={(e) => {
                e.preventDefault();
                void purgeOne();
              }}
            >
              {deleting ? 'Đang xóa…' : 'Xóa vĩnh viễn'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Xác nhận dọn loạt token hết hạn (ADR-219) */}
      <AlertDialog open={bulkOpen} onOpenChange={(o) => !o && !bulkDeleting && setBulkOpen(false)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Xóa {counts.expired} token đã hết hạn?</AlertDialogTitle>
            <AlertDialogDescription>
              Toàn bộ token hết hạn ({counts.expired} token, gồm token OAuth 60 phút cũ) sẽ bị xóa vĩnh viễn khỏi danh
              sách. Token đang hoạt động và đã thu hồi không bị ảnh hưởng.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={bulkDeleting}>Để sau</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              disabled={bulkDeleting}
              onClick={(e) => {
                e.preventDefault();
                void bulkCleanup();
              }}
            >
              {bulkDeleting ? 'Đang xóa…' : `Xóa ${counts.expired} token`}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
