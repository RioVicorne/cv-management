// Island quản lý token MCP (ADR-064) — tạo (hiển thị raw 1 lần), xem, thu hồi.
// Token raw KHÔNG bao giờ lưu state lâu hơn màn hình xác nhận — đóng là mất.
// ADR-100: body-only trong panel của trang. ADR-106: restyle theo tinh thần
// GitHub Settings — bỏ badge màu rải rác, metadata 1 định dạng đồng nhất
// (Tạo / Dùng gần nhất / Hết hạn), scope là chip mono trung tính, thêm bộ lọc
// All/Active/Revoked + tìm kiếm theo tên (dữ liệu có sẵn client-side).

import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { startAuthentication } from '@simplewebauthn/browser';
import { CheckIcon, CopyIcon, SearchIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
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

type TokenFilter = 'all' | 'active' | 'revoked';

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

export default function TokenManager() {
  const [tokens, setTokens] = useState<TokenRow[] | null>(null);
  const [passkeyRequired, setPasskeyRequired] = useState(false);
  const [name, setName] = useState('');
  const [allowRunMatch, setAllowRunMatch] = useState(false);
  const [allowWalletWrite, setAllowWalletWrite] = useState(false);
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<CreatedToken | null>(null);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [filter, setFilter] = useState<TokenFilter>('all');
  const [query, setQuery] = useState('');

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
    if (!trimmed) {
      toast.error('Đặt tên cho token (ví dụ: "Claude laptop cá nhân").');
      return;
    }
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
      setCreated({ token: body.token!, name: trimmed });
      setName('');
      toast.success('Đã tạo token — copy ngay, chỉ hiển thị lần này.');
      await load();
    } catch (err) {
      toast.error(`Tạo token thất bại: ${(err as Error).message}`);
    } finally {
      setCreating(false);
    }
  }

  async function revoke(id: string) {
    try {
      const res = await fetch(`/api/mcp/tokens/${id}`, { method: 'DELETE' });
      const body = (await res.json()) as { ok?: boolean; message?: string; error?: string };
      if (!res.ok) throw new Error(body.message ?? body.error ?? `HTTP ${res.status}`);
      toast.success('Đã thu hồi token.');
      setConfirmingId(null);
      await load();
    } catch (err) {
      toast.error(`Thu hồi thất bại: ${(err as Error).message}`);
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
    return { all: list.length, active: list.filter((t) => !t.revokedAt && !isExpired(t)).length, revoked };
  }, [tokens]);

  const visible = useMemo(() => {
    if (!tokens) return null;
    const q = query.trim().toLowerCase();
    return tokens.filter((t) => {
      if (q && !t.name.toLowerCase().includes(q)) return false;
      if (filter === 'active') return !t.revokedAt && !isExpired(t);
      if (filter === 'revoked') return !!t.revokedAt;
      return true;
    });
  }, [tokens, filter, query]);

  const FILTERS: Array<{ id: TokenFilter; label: string; count: number }> = [
    { id: 'all', label: 'Tất cả', count: counts.all },
    { id: 'active', label: 'Hoạt động', count: counts.active },
    { id: 'revoked', label: 'Đã thu hồi', count: counts.revoked },
  ];

  return (
    <div className="flex flex-col">
      <section aria-labelledby="mcp-token-create" className="border-b border-border/70 py-4">
        <h3 id="mcp-token-create" className="text-[13px] font-semibold tracking-[-0.01em]">Tạo token mới</h3>
        <div className="mt-2.5 flex flex-col gap-2 sm:flex-row">
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="VD: MCP server production"
            maxLength={60}
            aria-label="Tên token"
            className="h-9 sm:max-w-md"
            onKeyDown={(e) => {
              if (e.key === 'Enter') void create();
            }}
          />
          <Button onClick={() => void create()} disabled={creating} className="h-9 shrink-0 sm:w-32">
            {creating ? 'Đang tạo…' : 'Tạo token'}
          </Button>
        </div>

        <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
          <label className="flex cursor-pointer items-start gap-2.5 text-[13px]">
            <Checkbox
              checked={allowRunMatch}
              onCheckedChange={(v) => setAllowRunMatch(v === true)}
              aria-label="Cho phép chạy đối chiếu mới"
              className="mt-0.5"
            />
            <span className="flex flex-col gap-0.5">
              <span className="font-medium leading-4">Cho chạy đối chiếu mới</span>
              <span className="text-[12px] leading-4 text-muted-foreground">Tốn quota LLM — giới hạn 5 lần/15 phút</span>
            </span>
          </label>
          <label className="flex cursor-pointer items-start gap-2.5 text-[13px]">
            <Checkbox
              checked={allowWalletWrite}
              onCheckedChange={(v) => setAllowWalletWrite(v === true)}
              aria-label="Cho phép AI thêm thông tin vào ví"
              className="mt-0.5"
            />
            <span className="flex flex-col gap-0.5">
              <span className="font-medium leading-4">Cho AI thêm thông tin vào ví</span>
              <span className="text-[12px] leading-4 text-muted-foreground">Chỉ được THÊM mục — giới hạn 30 lần/15 phút</span>
            </span>
          </label>
        </div>

        {passkeyRequired && (
          <p className="mt-2.5 text-[12px] text-muted-foreground">
            Tài khoản có passkey — mỗi lần tạo token sẽ xác nhận bằng vân tay/khuôn mặt/phím bảo mật.
          </p>
        )}

        {created && (
          <div className="mt-3 rounded-lg border border-border bg-muted/50 p-3.5">
            <p className="text-[12px] font-semibold">Token “{created.name}” — chỉ hiển thị đúng lần này:</p>
            <div className="mt-2 flex items-start gap-2">
              <code className="min-w-0 flex-1 break-all rounded bg-background px-2 py-1.5 font-mono text-xs">
                {created.token}
              </code>
              <Button variant="outline" size="icon" className="size-8 shrink-0" onClick={() => void copyToken()} aria-label="Copy token">
                {copied ? <CheckIcon className="size-3.5" /> : <CopyIcon className="size-3.5" />}
              </Button>
            </div>
            <p className="mt-2 text-[12px] text-muted-foreground">
              Đóng trang hoặc tạo token khác là không xem lại được — mất thì thu hồi và tạo mới.
            </p>
          </div>
        )}
      </section>

      <section aria-labelledby="mcp-token-list">
        <div className="flex flex-wrap items-center justify-between gap-2 py-3">
          <h3 id="mcp-token-list" className="text-[13px] font-semibold tracking-[-0.01em]">Token của bạn</h3>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <SearchIcon className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground/60" aria-hidden="true" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Tìm theo tên…"
                aria-label="Tìm token theo tên"
                className="h-8 w-40 pl-8 text-[13px] sm:w-48"
              />
            </div>
            <div className="flex items-center gap-0.5" role="group" aria-label="Lọc token theo trạng thái">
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
          </div>
        </div>

        <ul className="flex flex-col">
          {tokens === null && <li className="py-5 text-[13px] text-muted-foreground">Đang tải…</li>}
          {tokens !== null && tokens.length === 0 && (
            <li className="py-5 text-[13px] text-muted-foreground">Chưa có token nào.</li>
          )}
          {visible?.length === 0 && tokens !== null && tokens.length > 0 && (
            <li className="py-5 text-[13px] text-muted-foreground">Không có token nào khớp.</li>
          )}
          {visible?.map((t) => {
            const revoked = !!t.revokedAt;
            const expired = !revoked && isExpired(t);
            return (
              <li key={t.id} className={cn('border-t border-border/70 py-3', (revoked || expired) && 'opacity-60')}>
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-baseline gap-2">
                    <span className={cn('truncate text-[14px] font-semibold tracking-[-0.01em]', revoked && 'line-through decoration-muted-foreground/50')}>
                      {t.name}
                    </span>
                    {revoked ? (
                      <span className="shrink-0 text-[12px] text-muted-foreground">Đã thu hồi</span>
                    ) : expired ? (
                      <span className="shrink-0 text-[12px] text-muted-foreground">Đã hết hạn</span>
                    ) : t.via === 'oauth' ? (
                      <span className="shrink-0 text-[12px] text-muted-foreground">OAuth</span>
                    ) : null}
                  </div>
                  {!revoked && (
                    <div className="shrink-0">
                      {confirmingId === t.id ? (
                        <div className="flex gap-2">
                          <Button variant="destructive" size="sm" onClick={() => void revoke(t.id)}>
                            Xác nhận thu hồi
                          </Button>
                          <Button variant="ghost" size="sm" onClick={() => setConfirmingId(null)}>
                            Để sau
                          </Button>
                        </div>
                      ) : (
                        <Button variant="ghost" size="sm" className="text-muted-foreground hover:text-destructive" onClick={() => setConfirmingId(t.id)}>
                          Thu hồi
                        </Button>
                      )}
                    </div>
                  )}
                </div>

                <p className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[12px] tabular-nums text-muted-foreground">
                  <span>Tạo {formatDate(t.createdAt)}</span>
                  <span>Dùng gần nhất {t.lastUsedAt ? formatDate(t.lastUsedAt) : 'chưa dùng'}</span>
                  <span>{t.expiresAt ? `Hết hạn ${formatDate(t.expiresAt)}` : 'Không hết hạn'}</span>
                  {t.via === 'oauth' && t.clientName && <span>Client {t.clientName}</span>}
                  {t.via === 'oauth' && !revoked && <span>Tự động gia hạn</span>}
                </p>

                <p className="mt-1.5 flex flex-wrap gap-1.5">
                  {t.scopes.map((s) => (
                    <code key={s} className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                      {s}
                    </code>
                  ))}
                </p>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
