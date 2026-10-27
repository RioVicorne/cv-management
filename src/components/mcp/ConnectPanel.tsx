// Panel "Kết nối nhanh" trên /mcp (ADR-089) — mỗi client MCP một ô bấm, mở
// dialog hướng dẫn từng bước RIÊNG cho client đó (kèm nút copy endpoint/lệnh).
// Không tạo token tay: mọi client đi qua OAuth đăng nhập RESUFORGE.
// ADR-100: chỉ còn phần thân — header panel + shell card do trang render.

import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { CheckIcon, CircleHelpIcon, CopyIcon, ExternalLinkIcon } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import ProviderLogo from '@/components/mcp/ProviderLogo';

interface ClientDef {
  id: string;
  name: string;
  hint: string;
  /** Nhóm hiển thị: web app hay công cụ lập trình (ADR-110). */
  group: 'web' | 'dev';
  /** ADR-103: trang thêm connector của client (best-effort, UI bên họ có thể
   *  đổi) — có url thì nút Kết nối nhảy thẳng đó, không có thì mở dialog. */
  connectUrl?: string;
}

const CLIENTS: ClientDef[] = [
  { id: 'chatgpt', name: 'ChatGPT', hint: 'Qua Connectors — cần gói Plus trở lên', group: 'web', connectUrl: 'https://chatgpt.com/#settings/Connectors' },
  { id: 'claude', name: 'Claude', hint: 'Web & desktop app — cần gói Pro/Max', group: 'web', connectUrl: 'https://claude.ai/settings/connectors' },
  { id: 'gemini', name: 'Gemini CLI', hint: 'Agent của Google chạy trong terminal', group: 'dev' },
  { id: 'claude-code', name: 'Claude Code', hint: 'Agent của Anthropic chạy trong terminal', group: 'dev' },
  { id: 'cursor', name: 'Cursor & khác', hint: 'Cline, Windsurf, ZCode…', group: 'dev' },
];

const CLIENT_GROUPS: Array<{ id: ClientDef['group']; label: string }> = [
  { id: 'web', label: 'Ứng dụng web' },
  { id: 'dev', label: 'Công cụ lập trình' },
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
        note: 'Cần gói Plus/Pro/Team (custom connector không mở cho gói Free).',
        steps: [
          <>Copy endpoint RESUFORGE bên dưới.</>,
          <>
            Mở <b>ChatGPT</b> → <b>Settings</b> → <b>Apps &amp; Connectors</b> → mục <b>Advanced</b> → bật <b>Developer
            mode</b> nếu chưa thấy.
          </>,
          <>
            Chọn <b>Create</b> / thêm <b>custom MCP server</b>, dán endpoint rồi lưu.
          </>,
          <>
            ChatGPT mở cửa sổ đăng nhập RESUFORGE — đăng nhập rồi bấm <b>Đồng ý kết nối</b>. Xong, hỏi ChatGPT về việc
            làm của bạn như bình thường.
          </>,
          <CodeBlock code={endpoint} />,
        ],
      };
    case 'claude':
      return {
        title: 'Kết nối Claude',
        note: 'Cần gói Pro/Max trên claude.ai (hoặc Claude Desktop bản mới).',
        steps: [
          <>Copy endpoint RESUFORGE bên dưới.</>,
          <>
            Mở <b>claude.ai</b> → <b>Settings</b> → <b>Connectors</b> → <b>Add custom connector</b>{' '}
            <ExternalLinkIcon className="inline size-3" aria-hidden="true" />.
          </>,
          <>Dán endpoint → <b>Connect</b>.</>,
          <>
            Cửa sổ đăng nhập RESUFORGE bật ra → đăng nhập → <b>Đồng ý kết nối</b>.
          </>,
          <CodeBlock code={endpoint} />,
        ],
      };
    case 'gemini':
      return {
        title: 'Kết nối Gemini CLI',
        note: 'App Gemini (web/mobile) chưa cho thêm MCP server riêng — dùng Gemini CLI trên máy.',
        steps: [
          <>Copy endpoint RESUFORGE bên dưới.</>,
          <>
            Cài Gemini CLI nếu chưa có: <code className="rounded bg-muted px-1 font-mono text-xs">npm i -g @google/gemini-cli</code>.
          </>,
          <>
            Thêm vào <code className="rounded bg-muted px-1 font-mono text-xs">~/.gemini/settings.json</code>:
          </>,
          <CodeBlock code={JSON.stringify({ mcpServers: { resuforge: { httpUrl: endpoint, oauth: { enabled: true } } } }, null, 2)} />,
          <>
            Chạy <code className="rounded bg-muted px-1 font-mono text-xs">gemini</code>, gõ{' '}
            <code className="rounded bg-muted px-1 font-mono text-xs">/mcp</code> rồi approve — trình duyệt mở đăng nhập
            RESUFORGE, bấm <b>Đồng ý kết nối</b>.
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
            Lần đầu dùng, Claude Code mở trình duyệt đăng nhập RESUFORGE — bấm <b>Đồng ý kết nối</b> một lần là nhớ
            luôn. Token tay vẫn dùng được nếu bạn thích kiểu cũ (thêm{' '}
            <code className="rounded bg-muted px-1 font-mono text-xs">--header</code>).
          </>,
          <CodeBlock code={`claude mcp add resuforge --transport http ${endpoint}`} />,
        ],
      };
    default:
      return {
        title: 'Kết nối Cursor & client MCP khác',
        steps: [
          <>Copy endpoint RESUFORGE bên dưới.</>,
          <>
            Cursor: <b>Settings → MCP → Add server</b>. Client khác (Cline, Windsurf, ZCode…): mở cấu hình MCP của
            ứng dụng.
          </>,
          <>
            Dán đoạn cấu hình — khi client gặp 401 sẽ tự mở trình duyệt đăng nhập RESUFORGE, bạn bấm{' '}
            <b>Đồng ý kết nối</b>.
          </>,
          <CodeBlock code={JSON.stringify({ mcpServers: { resuforge: { url: endpoint } } }, null, 2)} />,
        ],
      };
  }
}

/** Khớp client_name (đăng ký qua OAuth DCR) với tile AI — Claude Code phải
 *  check trước "claude" kẻo bị nuốt vào tile Claude. */
export function matchClientId(clientName: string): string | null {
  const n = clientName.toLowerCase();
  if (n.includes('chatgpt') || n.includes('openai')) return 'chatgpt';
  if (n.includes('claude code') || n.includes('claude-code')) return 'claude-code';
  if (n.includes('claude')) return 'claude';
  if (n.includes('gemini')) return 'gemini';
  if (['cursor', 'cline', 'windsurf', 'zcode', 'vscode'].some((k) => n.includes(k))) return 'cursor';
  return null;
}

/** Mở URL ngoài: thử tab mới; webview/popup-blocker chặn (window.open trả null)
 *  thì forward thẳng tab hiện tại — back để quay lại /mcp. */
function openExternal(url: string): void {
  const win = window.open(url, '_blank');
  if (win) win.opener = null;
  else window.location.href = url;
}

export default function ConnectPanel({ endpoint, oauthClientNames = [] }: { endpoint: string; oauthClientNames?: string[] }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const active = CLIENTS.find((c) => c.id === openId);
  const guide = active ? guideFor(active.id, endpoint) : null;
  const connectedIds = new Set(oauthClientNames.map(matchClientId).filter((id): id is string => id !== null));

  /** ADR-103/104: "kiểu proxy" — nút Kết nối CHỈ trỏ sang trang thêm connector
   *  của client (tab mới, chặn thì forward tab hiện tại) + copy endpoint sẵn;
   *  hướng dẫn nằm ở icon ? cạnh tên AI. Client không có connectUrl (CLI/editor)
   *  thì nút mở dialog hướng dẫn — đó là flow connect của chúng. */
  function startConnect(client: ClientDef) {
    if (!client.connectUrl) {
      setOpenId(client.id);
      return;
    }
    openExternal(client.connectUrl);
    void (async () => {
      try {
        await navigator.clipboard.writeText(endpoint);
        toast.success('Đã copy endpoint — dán vào trang vừa mở, rồi đăng nhập RESUFORGE khi được hỏi.');
      } catch {
        toast.info('Không copy được tự động — bấm icon ? để copy tay.');
      }
    })();
  }

  return (
    <>
      {/* ADR-102/105/110: card Trợ lý AI — provider chia 2 nhóm (web/dev),
          logo THẬT qua ProviderLogo (Simple Icons; ChatGPT monogram trung
          tính), chấm xanh khi đã kết nối qua OAuth. */}
      <section aria-labelledby="mcp-ai-clients" className="flex flex-col gap-4 rounded-none border-0 p-0 md:rounded-xl md:border md:border-border md:bg-card md:p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 flex-col">
              <h2 id="mcp-ai-clients" className="text-[14px] font-semibold leading-5 tracking-[-0.01em]">Trợ lý AI</h2>
              <span className="truncate text-[12px] text-muted-foreground">Kết nối bằng tài khoản RESUFORGE — không cần token tay</span>
            </div>
            <span className="folio-stamp stamp-neutral shrink-0">{connectedIds.size}/{CLIENTS.length} đã kết nối</span>
          </div>

          {CLIENT_GROUPS.map((group) => (
            <div key={group.id} className="flex flex-col gap-2.5">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{group.label}</p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {CLIENTS.filter((client) => client.group === group.id).map((client) => {
                  const connected = connectedIds.has(client.id);
                  return (
                    <div
                      key={client.id}
                      className="flex flex-col gap-3 rounded-lg border border-border/80 bg-card p-4 transition-colors hover:border-foreground/20"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-muted/60 text-foreground">
                          <ProviderLogo provider={client.id} size={22} />
                        </span>
                        {connected && (
                          <span className="folio-stamp stamp-success shrink-0 gap-1.5 px-2 py-1" title="Kết nối OAuth đang hoạt động">
                            <span className="relative flex size-1.5" aria-hidden="true">
                              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-500 opacity-75" />
                              <span className="relative inline-flex size-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400" />
                            </span>
                            Đã kết nối
                          </span>
                        )}
                      </div>
                      <div className="flex min-w-0 flex-col gap-0.5">
                        <span className="flex items-center gap-1.5">
                          <span className="truncate text-[14px] font-semibold leading-tight tracking-[-0.01em]">{client.name}</span>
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
                        <span className="text-[12px] leading-4 text-muted-foreground">{client.hint}</span>
                      </div>
                      <div className="mt-auto pt-1">
                        {connected ? (
                          <Button variant="outline" size="sm" className="w-full" asChild>
                            <a href="/mcp?tab=tokens">Quản lý token</a>
                          </Button>
                        ) : (
                          <Button variant="secondary" size="sm" className="w-full" onClick={() => startConnect(client)}>
                            Kết nối
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </section>

      <Dialog open={!!active} onOpenChange={(o) => !o && setOpenId(null)}>
        <DialogContent className="sm:max-w-lg">
          {active && guide && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2.5">
                  <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted/60 text-foreground">
                    <ProviderLogo provider={active.id} size={18} />
                  </span>
                  {guide.title}
                </DialogTitle>
                <DialogDescription className="text-left">
                  {guide.note ?? 'Kết nối bằng tài khoản RESUFORGE của bạn — AI chỉ thấy dữ liệu của bạn.'}
                </DialogDescription>
              </DialogHeader>
              <div className="max-h-[60vh] overflow-y-auto px-1">
                {active.connectUrl && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="mb-3 w-fit gap-1.5"
                    onClick={() => openExternal(active.connectUrl!)}
                  >
                    <ExternalLinkIcon className="size-3.5" aria-hidden="true" />
                    Mở trang kết nối {active.name}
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
