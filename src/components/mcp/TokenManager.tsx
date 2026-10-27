// Island quản lý token MCP (ADR-064) — tạo (hiển thị raw 1 lần), xem, thu hồi.
// Token raw KHÔNG bao giờ lưu state lâu hơn màn hình xác nhận — đóng là mất.

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { startAuthentication } from '@simplewebauthn/browser';
import { FingerprintIcon, KeyRoundIcon, CopyIcon, CheckIcon, PenLineIcon, PlayIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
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

function formatDate(value: string | null): string {
  if (!value) return '—';
  const d = new Date(value.includes('T') ? value : value.replace(' ', 'T') + 'Z');
  return isNaN(d.getTime()) ? value : d.toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' });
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

  return (
    <section aria-labelledby="mcp-tokens" className="border-t border-b md:rounded-xl md:border">
      <div className="px-4 py-4 sm:px-5">
        <h2 id="mcp-tokens" className="flex items-center gap-2 text-sm font-semibold">
          <KeyRoundIcon className="size-4 text-muted-foreground" aria-hidden="true" />
          Token truy cập
        </h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Dùng khi app cần token dán tay — mỗi máy một token, mặc định chỉ đọc. Kết nối OAuth hiện ở đây kèm badge Kết nối AI.
        </p>

        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Tên máy/agent (ví dụ: Claude ở laptop)"
            maxLength={60}
            className="h-9"
            onKeyDown={(e) => {
              if (e.key === 'Enter') void create();
            }}
          />
          <Button onClick={() => void create()} disabled={creating} className="h-9 gap-1.5 sm:w-32 shrink-0">
            {passkeyRequired && <FingerprintIcon className="size-3.5" aria-hidden="true" />}
            {creating ? 'Đang tạo…' : 'Tạo token'}
          </Button>
        </div>

        {passkeyRequired && (
          <p className="mt-2 text-xs text-muted-foreground">
            <FingerprintIcon className="mr-1 inline size-3" aria-hidden="true" />
            Tài khoản có passkey — mỗi lần tạo token sẽ xác nhận bằng vân tay/khuôn mặt/phím bảo mật.
          </p>
        )}

        <label className="mt-2.5 flex cursor-pointer items-center gap-2.5 text-xs">
          <Checkbox
            checked={allowRunMatch}
            onCheckedChange={(v) => setAllowRunMatch(v === true)}
            aria-label="Cho phép chạy đối chiếu mới"
          />
          <span className="text-muted-foreground">
            <span className="inline-flex items-center gap-1 font-medium text-foreground">
              <PlayIcon className="size-3" aria-hidden="true" />
              Cho chạy đối chiếu mới
            </span>
            <span className="ml-1.5">tốn quota LLM, giới hạn 5 lần/15 phút</span>
          </span>
        </label>

        <label className="mt-1.5 flex cursor-pointer items-center gap-2.5 text-xs">
          <Checkbox
            checked={allowWalletWrite}
            onCheckedChange={(v) => setAllowWalletWrite(v === true)}
            aria-label="Cho phép AI thêm thông tin vào ví"
          />
          <span className="text-muted-foreground">
            <span className="inline-flex items-center gap-1 font-medium text-foreground">
              <PenLineIcon className="size-3" aria-hidden="true" />
              Cho AI thêm thông tin cá nhân vào ví
            </span>
            <span className="ml-1.5">chỉ được THÊM mục (ADR-099), giới hạn 30 lần/15 phút</span>
          </span>
        </label>

        {created && (
          <div className="mt-4 rounded-lg border border-primary/30 bg-primary/5 p-4">
            <p className="text-xs font-semibold text-primary">
              Token "{created.name}" — chỉ hiển thị ĐÚNG lần này:
            </p>
            <div className="mt-2 flex items-start gap-2">
              <code className="min-w-0 flex-1 break-all rounded bg-background px-2 py-1.5 font-mono text-xs">
                {created.token}
              </code>
              <Button variant="outline" size="icon" className="size-8 shrink-0" onClick={() => void copyToken()} aria-label="Copy token">
                {copied ? <CheckIcon className="size-3.5" /> : <CopyIcon className="size-3.5" />}
              </Button>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              Đóng trang hoặc tạo token khác là không xem lại được — mất thì thu hồi và tạo mới.
            </p>
          </div>
        )}
      </div>

      <ul className="divide-y divide-border/60">
        {tokens === null && <li className="px-4 py-6 text-sm text-muted-foreground sm:px-6">Đang tải…</li>}
        {tokens !== null && tokens.length === 0 && (
          <li className="px-4 py-6 text-sm text-muted-foreground sm:px-6">Chưa có token nào.</li>
        )}
        {tokens?.map((t) => {
          const revoked = !!t.revokedAt;
          return (
            <li key={t.id} className={cn('flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5', revoked && 'opacity-55')}>
              <div className="min-w-0">
                <p className="flex items-center gap-2 text-sm font-medium">
                  {t.name}
                  {t.via === 'oauth' && !revoked && <Badge variant="secondary" className="text-[10px]">Kết nối AI</Badge>}
                  {revoked && <Badge variant="outline" className="text-[10px]">Đã thu hồi</Badge>}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Tạo {formatDate(t.createdAt)} · Dùng gần nhất {formatDate(t.lastUsedAt)}
                  {t.via === 'oauth' && !revoked && ' · Tự động gia hạn'}
                </p>
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {t.scopes.map((s) => (
                    <Badge key={s} variant="secondary" className="text-[11px]">
                      {s}
                    </Badge>
                  ))}
                </div>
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
                    <Button variant="outline" size="sm" onClick={() => setConfirmingId(t.id)}>
                      Thu hồi
                    </Button>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
