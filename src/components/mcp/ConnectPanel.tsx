// Panel "Kết nối nhanh" trên /mcp — one-click theo mức nền tảng hỗ trợ (ADR-163):
//   • prefill (Claude, Cursor): deep link CHÍNH THỨC của nền tảng chèn sẵn
//     endpoint (Claude install link / Cursor mcp install) — user chỉ xác nhận
//     thêm bên đó rồi hoàn tất OAuth consent Việc Nhanh AI.
//   • paste (ChatGPT): mở chatgpt.com/plugins + copy endpoint — docs OpenAI
//     (11/2026) không có deep link pre-fill, dán tay là bước tối thiểu.
//   • guide (Gemini CLI, Claude Code): terminal/config — mở dialog hướng dẫn.
// Trạng thái "Đã kết nối" CHỈ đến từ server (mcp_tokens via='oauth' còn sống,
// ADR-089). Attempt one-click là state client tạm (localStorage, TTL 15 phút,
// không chứa secret) — poll /api/mcp/tokens để tự nhận diện thành công khi user
// quay lại tab; hết hạn thì báo "chưa thấy kết nối", không bao giờ tự phong.

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { CheckIcon, CircleHelpIcon, CopyIcon, ExternalLinkIcon, TriangleAlertIcon } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { cn } from '@/lib/utils';
import ProviderLogo from '@/components/mcp/ProviderLogo';
import type { McpTokenInfo } from '@/lib/mcp/tokens';
import {
  CHATGPT_PLUGINS_URL,
  claudeInstallUrl,
  cursorInstallUrl,
  cursorMcpJson,
  matchClientId,
} from '@/lib/mcp/connect-links';
import {
  ATTEMPT_STORAGE_KEY,
  ATTEMPT_TTL_MS,
  findNewOAuthToken,
  isMcpTokenAlive,
  loadAttempts,
  type AttemptMap,
} from '@/lib/mcp/connect-attempts';

/** Mức tự động của một nền tảng (ADR-163). */
type ClientKind =
  | 'prefill' // deep link chính thức chèn sẵn cấu hình
  | 'paste' // mở đúng trang + copy endpoint, user dán (nền tảng chưa hỗ trợ pre-fill)
  | 'guide'; // terminal/cấu hình tay — không có gì để tự động mở

interface ClientDef {
  id: string;
  name: string;
  hint: string;
  kind: ClientKind;
  /** URL mở khi bấm Kết nối (prefill/paste). */
  connectUrl: (endpoint: string) => string;
  /** Nội dung copy sẵn khi bấm Kết nối (nếu có). */
  clipboard?: (endpoint: string) => string;
  /** Việc user còn phải làm bên nền tảng — hiện trên thẻ đang chờ + toast. */
  waitHint: string;
}

const CLAUDE_CODE_COMMAND = (endpoint: string) => `claude mcp add viecnhanhai --transport http ${endpoint}`;

const CLIENTS: ClientDef[] = [
  {
    id: 'chatgpt',
    name: 'ChatGPT',
    hint: 'Trợ lý đàm thoại của OpenAI — qua Plugins',
    kind: 'paste',
    connectUrl: () => CHATGPT_PLUGINS_URL,
    clipboard: (endpoint) => endpoint,
    waitHint: 'Trong ChatGPT: bấm + → Add custom MCP server → dán endpoint đã copy → Create, rồi đăng nhập Việc Nhanh AI khi được hỏi.',
  },
  {
    id: 'claude',
    name: 'Claude',
    hint: 'Trợ lý AI của Anthropic — web & app',
    kind: 'prefill',
    connectUrl: claudeInstallUrl,
    waitHint: 'Claude mở sẵn dialog Add custom connector (đã điền Việc Nhanh AI) — bấm Connect, rồi đăng nhập Việc Nhanh AI và Đồng ý.',
  },
  {
    id: 'gemini',
    name: 'Gemini CLI',
    hint: 'Agent của Google chạy trong terminal',
    kind: 'guide',
    connectUrl: () => '',
    waitHint: 'Chạy lệnh gemini rồi gõ /mcp và approve — trình duyệt mở đăng nhập Việc Nhanh AI.',
  },
  {
    id: 'claude-code',
    name: 'Claude Code',
    hint: 'Agent lập trình của Anthropic trong terminal',
    kind: 'guide',
    connectUrl: () => '',
    clipboard: CLAUDE_CODE_COMMAND,
    waitHint: 'Chạy lệnh đã copy trong terminal — lần đầu Claude Code mở trình duyệt đăng nhập Việc Nhanh AI.',
  },
  {
    id: 'cursor',
    name: 'Cursor & khác',
    hint: 'Trình soạn thảo AI — Cline, Windsurf, ZCode…',
    kind: 'prefill',
    connectUrl: cursorInstallUrl,
    clipboard: cursorMcpJson,
    waitHint: 'Cursor hỏi có cài server không — bấm Install, rồi đăng nhập Việc Nhanh AI khi được hỏi.',
  },
];

function CodeBlock({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="relative">
      <pre className="overflow-x-auto rounded-lg bg-muted px-3 py-2.5 pr-11 font-mono text-xs leading-relaxed">
        <code>{code}</code>
      </pre>
      <Button
        variant="ghost"
        size="icon"
        className="absolute right-1.5 top-1.5 size-8"
        aria-label="Copy"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(code);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          } catch {
            toast.error('Không copy được tự động — chọn tay văn bản.');
          }
        }}
      >
        {copied ? <CheckIcon className="size-3.5" /> : <CopyIcon className="size-3.5" />}
      </Button>
    </div>
  );
}

function Steps({ items }: { items: ReactNode[] }) {
  return (
    <ol className="space-y-3">
      {items.map((item, i) => (
        <li key={i} className="flex gap-2.5 text-sm leading-relaxed">
          <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[11px] font-bold text-primary">
            {i + 1}
          </span>
          <div className="min-w-0 flex-1">{item}</div>
        </li>
      ))}
    </ol>
  );
}

function guideFor(id: string, endpoint: string): { title: string; note?: string; steps: ReactNode[] } {
  switch (id) {
    case 'chatgpt':
      return {
        title: 'Kết nối ChatGPT',
        note: 'ChatGPT chưa hỗ trợ điền sẵn URL (giới hạn của OpenAI) — cần dán endpoint một lần. Full MCP cần gói Business/Enterprise/Edu (Pro: chỉ đọc); web, không mobile.',
        steps: [
          <>Endpoint Việc Nhanh AI đã copy sẵn vào clipboard (copy lại bên dưới nếu cần).</>,
          <>
            Mở <b>ChatGPT</b> → <b>Plugins</b> → bấm <b>+</b> → <b>Add custom MCP server</b>.
          </>,
          <>
            Đặt tên, dán endpoint → chọn xác thực <b>OAuth 2.0</b> → xác nhận cảnh báo →{' '}
            <b>Create</b>.
          </>,
          <>
            ChatGPT mở cửa sổ đăng nhập Việc Nhanh AI — đăng nhập rồi bấm <b>Đồng ý kết nối</b>. Sau đó
            vào <b>Personal plugins</b> bật plugin lên và gọi bằng <code className="rounded bg-muted px-1 font-mono text-xs">@</code> trong
            chat.
          </>,
          <CodeBlock code={endpoint} />,
        ],
      };
    case 'claude':
      return {
        title: 'Kết nối Claude',
        note: 'Bấm Kết nối trên thẻ là Claude mở dialog đã điền sẵn — các bước dưới chỉ dùng khi đường tự động bị chặn.',
        steps: [
          <>
            Mở <b>claude.ai</b> → <b>Customize</b> → <b>Connectors</b> → <b>Add custom connector</b>{' '}
            <ExternalLinkIcon className="inline size-3" aria-hidden="true" />.
          </>,
          <>Dán endpoint → <b>Connect</b>.</>,
          <>
            Cửa sổ đăng nhập Việc Nhanh AI bật ra → đăng nhập → <b>Đồng ý kết nối</b>. Gói Free được
            1 custom connector.
          </>,
          <CodeBlock code={endpoint} />,
        ],
      };
    case 'gemini':
      return {
        title: 'Kết nối Gemini CLI',
        note: 'App Gemini (web/mobile) chưa cho thêm MCP server riêng — dùng Gemini CLI trên máy.',
        steps: [
          <>Copy endpoint Việc Nhanh AI bên dưới.</>,
          <>
            Cài Gemini CLI nếu chưa có: <code className="rounded bg-muted px-1 font-mono text-xs">npm i -g @google/gemini-cli</code>.
          </>,
          <>
            Thêm vào <code className="rounded bg-muted px-1 font-mono text-xs">~/.gemini/settings.json</code>:
          </>,
          <CodeBlock code={JSON.stringify({ mcpServers: { viecnhanhai: { httpUrl: endpoint, oauth: { enabled: true } } } }, null, 2)} />,
          <>
            Chạy <code className="rounded bg-muted px-1 font-mono text-xs">gemini</code>, gõ{' '}
            <code className="rounded bg-muted px-1 font-mono text-xs">/mcp</code> rồi approve — trình duyệt mở đăng nhập
            Việc Nhanh AI, bấm <b>Đồng ý kết nối</b>.
          </>,
        ],
      };
    case 'claude-code':
      return {
        title: 'Kết nối Claude Code',
        steps: [
          <>Copy lệnh bên dưới (endpoint đã sẵn trong lệnh).</>,
          <>Chạy trong terminal.</>,
          <>
            Lần đầu dùng, Claude Code mở trình duyệt đăng nhập Việc Nhanh AI — bấm <b>Đồng ý kết nối</b> một lần là nhớ
            luôn. Token tay vẫn dùng được nếu bạn thích kiểu cũ (thêm{' '}
            <code className="rounded bg-muted px-1 font-mono text-xs">--header</code>).
          </>,
          <CodeBlock code={CLAUDE_CODE_COMMAND(endpoint)} />,
        ],
      };
    default:
      return {
        title: 'Kết nối Cursor & client MCP khác',
        note: 'Bấm Kết nối trên thẻ là Cursor tự mở dialog cài (cần Cursor bản mới). Các bước dưới cho đường tay.',
        steps: [
          <>Copy cấu hình bên dưới.</>,
          <>
            Cursor: <b>Settings → MCP → Add server</b>. Client khác (Cline, Windsurf, ZCode…): mở cấu hình MCP của
            ứng dụng.
          </>,
          <>
            Dán cấu hình — khi client gặp 401 sẽ tự mở trình duyệt đăng nhập Việc Nhanh AI, bạn bấm{' '}
            <b>Đồng ý kết nối</b>.
          </>,
          <CodeBlock code={cursorMcpJson(endpoint)} />,
        ],
      };
  }
}

/** Mở URL ngoài: thử tab mới; webview/popup-blocker chặn (window.open trả null)
 *  thì forward thẳng tab hiện tại — back để quay lại /mcp. */
function openExternal(url: string): void {
  const win = window.open(url, '_blank');
  if (win) win.opener = null;
  else window.location.href = url;
}

const POLL_INTERVAL_MS = 5000;

export default function ConnectPanel({
  endpoint,
  oauthClientNames = [],
  userId,
  envNote,
  envNoteUrl,
}: {
  endpoint: string;
  oauthClientNames?: string[];
  userId: string;
  /** SSR: endpoint khác môi trường với trang đang xem (vd. localhost xem endpoint staging). */
  envNote?: string;
  /** Trang /mcp của môi trường endpoint (từ well-known RFC 9728) — có link thì note kèm nút mở. */
  envNoteUrl?: string;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [attempts, setAttempts] = useState<AttemptMap>({});
  const [expiredIds, setExpiredIds] = useState<string[]>([]);
  const [clientNames, setClientNames] = useState<string[]>(oauthClientNames);
  const active = CLIENTS.find((c) => c.id === openId);
  const guide = active ? guideFor(active.id, endpoint) : null;
  const connectedIds = new Set(clientNames.map(matchClientId).filter((id): id is string => id !== null));

  const persistAttempts = useCallback(
    (next: AttemptMap) => {
      setAttempts(next);
      try {
        localStorage.setItem(ATTEMPT_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // private mode — state chỉ còn trong tab này, vẫn hoạt động
      }
    },
    []
  );

  // Đọc attempt còn hạn của user hiện tại (mount — tránh hydration mismatch)
  useEffect(() => {
    try {
      setAttempts(loadAttempts(localStorage.getItem(ATTEMPT_STORAGE_KEY), userId));
    } catch {
      setAttempts({});
    }
  }, [userId]);

  // Đồng bộ attempt giữa các tab đang mở /mcp
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === ATTEMPT_STORAGE_KEY) setAttempts(loadAttempts(e.newValue, userId));
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [userId]);

  /** Đối chiếu server: token OAuth sống nào khớp platform đang chờ → thành công;
   *  quá TTL → báo hết hạn. Chạy khi có attempt pending + tab visible. */
  const checkConnections = useCallback(async () => {
    const pending = Object.entries(attempts);
    if (pending.length === 0) return;
    let tokens: McpTokenInfo[];
    try {
      const res = await fetch('/api/mcp/tokens', { headers: { accept: 'application/json' } });
      if (!res.ok) return;
      tokens = ((await res.json()) as { tokens?: McpTokenInfo[] }).tokens ?? [];
    } catch {
      return; // offline — thử lại ở tick kế
    }
    const now = Date.now();
    setClientNames(
      tokens.filter((t) => t.via === 'oauth' && isMcpTokenAlive(t, now) && t.clientName).map((t) => t.clientName!)
    );
    const next = { ...attempts };
    let changed = false;
    for (const [platformId, attempt] of pending) {
      if (findNewOAuthToken(tokens, platformId, attempt.startedAt, now)) {
        const name = CLIENTS.find((c) => c.id === platformId)?.name ?? platformId;
        toast.success(`${name} đã kết nối với Việc Nhanh AI.`);
        delete next[platformId];
        changed = true;
      } else if (now - attempt.startedAt > ATTEMPT_TTL_MS) {
        delete next[platformId];
        changed = true;
        setExpiredIds((prev) => (prev.includes(platformId) ? prev : [...prev, platformId]));
      }
    }
    if (changed) persistAttempts(next);
  }, [attempts, persistAttempts]);

  useEffect(() => {
    if (Object.keys(attempts).length === 0) return;
    const tick = () => {
      if (document.visibilityState === 'visible') void checkConnections();
    };
    tick();
    const interval = window.setInterval(tick, POLL_INTERVAL_MS);
    const onVisible = () => tick();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [attempts, checkConnections]);

  function startConnect(client: ClientDef) {
    const now = Date.now();
    persistAttempts({ ...attempts, [client.id]: { userId, startedAt: now } });
    setExpiredIds((prev) => prev.filter((id) => id !== client.id));
    // Nền tảng KHÔNG có deep link pre-fill (ChatGPT — docs OpenAI 11/2026,
    // pre-fill chỉ là feature request openai/openai-apps-sdk-examples#223):
    // không chuyển tab ngay — mở dialog hướng dẫn giữ ngữ cảnh, endpoint đã
    // copy sẵn, nút mở trang Plugins là primary action trong dialog.
    if (client.kind === 'paste') {
      setOpenId(client.id);
      void (async () => {
        try {
          await navigator.clipboard.writeText(endpoint);
          toast.info('Đã copy endpoint — bấm "Mở ChatGPT Plugins" trong hộp thoại rồi dán vào "Add custom MCP server".');
        } catch {
          toast.info('ChatGPT chưa hỗ trợ điền sẵn URL — copy endpoint trong hộp thoại vừa mở.');
        }
      })();
      return;
    }
    if (client.kind === 'guide') {
      setOpenId(client.id);
      if (client.clipboard) {
        void (async () => {
          try {
            await navigator.clipboard.writeText(client.clipboard!(endpoint));
            toast.info(`Đã copy lệnh — dán vào terminal và chạy, rồi hoàn tất đăng nhập Việc Nhanh AI.`);
          } catch {
            toast.info('Không copy được tự động — copy tay trong hộp hướng dẫn vừa mở.');
          }
        })();
      }
      return;
    }
    openExternal(client.connectUrl(endpoint));
    void (async () => {
      if (!client.clipboard) {
        toast.info(client.waitHint);
        return;
      }
      try {
        await navigator.clipboard.writeText(client.clipboard(endpoint));
        toast.info(
          client.kind === 'paste'
            ? `Đã copy endpoint — trong ${client.name}: bấm + → Add custom MCP server rồi dán vào.`
            : `Cursor đang mở để cài Việc Nhanh AI — bấm Install khi được hỏi. Đã copy cấu hình tay phòng khi Cursor không tự mở.`
        );
      } catch {
        toast.info('Không copy được tự động — bấm icon ? để copy tay.');
      }
    })();
  }

  return (
    <>
      {/* ADR-164: endpoint khác môi trường trang đang xem — token kết nối ghi
          nhận bên kia, poll bên này vô nghĩa; nói rõ trước khi user bấm. */}
      {envNote && (
        <p className="mt-5 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] leading-4 text-amber-800 dark:border-amber-400/20 dark:bg-amber-400/10 dark:text-amber-300">
          <TriangleAlertIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          <span>
            {envNote}{' '}
            {envNoteUrl && (
              <a href={envNoteUrl} className="font-medium underline underline-offset-2">
                Mở trang Kết nối AI của môi trường đó
              </a>
            )}
          </span>
        </p>
      )}
      {/* ADR-112/113: provider dạng GRID CARD responsive (mockup logo tròn +
          nút pill) — fill chiều rộng khả dụng: 1 cột mobile → 2 sm → 3 xl →
          4 màn rộng; không còn khung hẹp căn giữa. */}
      <div className={cn(envNote ? 'mt-3' : 'mt-5', 'grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4')}>
        {CLIENTS.map((client) => {
          const connected = connectedIds.has(client.id);
          const attempt = attempts[client.id];
          const expired = !connected && !attempt && expiredIds.includes(client.id);
          const circle =
            client.id === 'claude'
              ? 'border-transparent bg-[#D97757] text-white'
              : 'border-border bg-white text-black';
          return (
            <div key={client.id} className="flex flex-col gap-3 rounded-xl border border-border/80 bg-card p-4 transition-colors hover:border-foreground/20">
              {/* Logo trái + tên phải cùng một hàng (owner 07/11 — thay logo trên/tên dưới) */}
              <div className="flex min-w-0 items-center gap-3">
                <span className={cn('grid size-11 shrink-0 place-items-center rounded-full border', circle)}>
                  <ProviderLogo provider={client.id} size={22} />
                </span>
                <span className="flex min-w-0 flex-1 items-center gap-1.5">
                  <span className="truncate text-[15px] font-semibold tracking-[-0.01em]">{client.name}</span>
                  {/* ADR-104: hướng dẫn từng bước — icon ? cạnh tên */}
                  <button
                    type="button"
                    onClick={() => setOpenId(client.id)}
                    aria-label={`Hướng dẫn kết nối ${client.name}`}
                    title={`Hướng dẫn kết nối ${client.name}`}
                    className="shrink-0 cursor-pointer rounded-full text-muted-foreground/60 transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    <CircleHelpIcon className="size-3.5" aria-hidden="true" />
                  </button>
                </span>
                {connected && (
                  <span className="relative ml-auto flex size-2 shrink-0" title="Đã kết nối" aria-label="Đã kết nối">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                    <span className="relative inline-flex size-2 rounded-full bg-emerald-500" />
                  </span>
                )}
              </div>
              <p className="text-[13px] leading-4 text-muted-foreground">{client.hint}</p>
              <div className="mt-auto pt-1">
                {connected ? (
                  <Button variant="outline" size="sm" className="w-full rounded-full" asChild>
                    <a href="/mcp?tab=tokens">Quản lý token</a>
                  </Button>
                ) : attempt ? (
                  /* Đang chờ user hoàn tất bên nền tảng — chặn bấm lặp, hủy được */
                  <div className="flex flex-col gap-1.5">
                    <span className="flex items-center gap-1.5 text-[12px] font-semibold text-foreground">
                      <Spinner className="size-3.5" aria-hidden="true" />
                      Đang chờ kết nối…
                    </span>
                    <p className="min-h-[32px] text-[12px] leading-4 text-muted-foreground">{client.waitHint}</p>
                    {envNote && (
                      <p className="text-[12px] leading-4 text-amber-600 dark:text-amber-400">{envNote}</p>
                    )}
                    <div className="flex items-center gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7 rounded-full px-3 text-[12px]"
                        onClick={() => {
                          const next = { ...attempts };
                          delete next[client.id];
                          persistAttempts(next);
                        }}
                      >
                        Hủy
                      </Button>
                      <button
                        type="button"
                        className="cursor-pointer text-[12px] text-muted-foreground underline decoration-dotted underline-offset-4 transition-colors hover:text-foreground"
                        onClick={() => setOpenId(client.id)}
                      >
                        Hướng dẫn tay
                      </button>
                    </div>
                  </div>
                ) : expired ? (
                  <div className="flex flex-col gap-1.5">
                    <span className="text-[12px] font-semibold text-foreground">Chưa thấy kết nối sau 15 phút</span>
                    <p className="min-h-[32px] text-[12px] leading-4 text-muted-foreground">
                      Kiểm tra lại bên {client.name} — hoặc kết nối tay qua hướng dẫn.
                    </p>
                    <div className="flex items-center gap-2">
                      <Button variant="outline" size="sm" className="h-7 rounded-full px-3 text-[12px]" onClick={() => startConnect(client)}>
                        Thử lại
                      </Button>
                      <button
                        type="button"
                        className="cursor-pointer text-[12px] text-muted-foreground underline decoration-dotted underline-offset-4 transition-colors hover:text-foreground"
                        onClick={() => setExpiredIds((prev) => prev.filter((id) => id !== client.id))}
                      >
                        Đóng
                      </button>
                    </div>
                  </div>
                ) : (
                  <Button variant="outline" size="sm" className="w-full rounded-full" onClick={() => startConnect(client)}>
                    Kết nối
                  </Button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <Dialog open={!!active} onOpenChange={(o) => !o && setOpenId(null)}>
        <DialogContent className="sm:max-w-lg">
          {active && guide && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2.5">
                  <span
                    className={cn(
                      'grid size-8 shrink-0 place-items-center rounded-full border',
                      active.id === 'claude' ? 'border-transparent bg-[#D97757] text-white' : 'border-border bg-white text-black'
                    )}
                  >
                    <ProviderLogo provider={active.id} size={16} />
                  </span>
                  {guide.title}
                </DialogTitle>
                <DialogDescription className="text-left">
                  {guide.note ?? 'Kết nối bằng tài khoản Việc Nhanh AI của bạn — AI chỉ thấy dữ liệu của bạn.'}
                </DialogDescription>
              </DialogHeader>
              <div className="max-h-[60vh] overflow-y-auto px-1">
                {active.kind !== 'guide' && (
                  <Button
                    variant={active.kind === 'paste' ? 'default' : 'outline'}
                    size="sm"
                    className="mb-3 w-fit gap-1.5"
                    onClick={() => {
                      persistAttempts({ ...attempts, [active.id]: { userId, startedAt: Date.now() } });
                      if (active.clipboard) void navigator.clipboard.writeText(active.clipboard(endpoint)).catch(() => {});
                      openExternal(active.connectUrl(endpoint));
                    }}
                  >
                    <ExternalLinkIcon className="size-3.5" aria-hidden="true" />
                    {active.kind === 'paste'
                      ? 'Mở ChatGPT Plugins'
                      : `Mở ${active.id === 'cursor' ? 'Cursor' : active.name} với cấu hình sẵn`}
                  </Button>
                )}
                <Steps items={guide.steps} />
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
