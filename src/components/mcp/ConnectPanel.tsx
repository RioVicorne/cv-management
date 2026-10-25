// Panel "Kết nối nhanh" trên /mcp (ADR-089) — mỗi client MCP một ô bấm, mở
// dialog hướng dẫn từng bước RIÊNG cho client đó (kèm nút copy endpoint/lệnh).
// Không tạo token tay: mọi client đi qua OAuth đăng nhập RESUFORGE.

import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { SiClaude, SiCursor, SiGooglegemini } from 'react-icons/si';
import { BotIcon, CheckIcon, CopyIcon, ExternalLinkIcon, TerminalIcon } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface ClientDef {
  id: string;
  name: string;
  hint: string;
  icon: ReactNode;
  color: string;
}

const CLIENTS: ClientDef[] = [
  { id: 'chatgpt', name: 'ChatGPT', hint: 'Qua Connectors', icon: <BotIcon className="size-5" aria-hidden="true" />, color: '#10a37f' },
  { id: 'claude', name: 'Claude', hint: 'Web & app', icon: <SiClaude className="size-5" aria-hidden="true" />, color: '#d97757' },
  { id: 'gemini', name: 'Gemini CLI', hint: 'Terminal của Google', icon: <SiGooglegemini className="size-5" aria-hidden="true" />, color: '#7c6cf0' },
  { id: 'claude-code', name: 'Claude Code', hint: 'Terminal', icon: <TerminalIcon className="size-5" aria-hidden="true" />, color: '#d97757' },
  { id: 'cursor', name: 'Cursor & khác', hint: 'Cline, Windsurf, ZCode…', icon: <SiCursor className="size-5" aria-hidden="true" />, color: '#64748b' },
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

export default function ConnectPanel({ endpoint }: { endpoint: string }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const active = CLIENTS.find((c) => c.id === openId);
  const guide = active ? guideFor(active.id, endpoint) : null;

  return (
    <section aria-labelledby="mcp-connect" className="border-t border-b md:rounded-xl md:border">
      <div className="px-4 py-5 sm:px-6">
        <h2 id="mcp-connect" className="flex items-center gap-2 text-sm font-semibold">
          <ExternalLinkIcon className="size-4 text-muted-foreground" aria-hidden="true" />
          Kết nối nhanh
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Chọn trợ lý AI của bạn — đăng nhập RESUFORGE khi được hỏi, không cần tạo token tay.
        </p>

        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {CLIENTS.map((client) => (
            <button
              key={client.id}
              type="button"
              onClick={() => setOpenId(client.id)}
              className={cn(
                'flex items-center gap-3 rounded-lg border border-border bg-card px-3 py-3 text-left transition-colors',
                'hover:border-primary/40 hover:bg-primary/5'
              )}
            >
              <span
                className="flex size-9 shrink-0 items-center justify-center rounded-lg"
                style={{ backgroundColor: `${client.color}1a`, color: client.color }}
                aria-hidden="true"
              >
                {client.icon}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold">{client.name}</span>
                <span className="block truncate text-xs text-muted-foreground">{client.hint}</span>
              </span>
            </button>
          ))}
        </div>
      </div>

      <Dialog open={!!active} onOpenChange={(o) => !o && setOpenId(null)}>
        <DialogContent className="sm:max-w-lg">
          {active && guide && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2.5">
                  <span
                    className="flex size-8 items-center justify-center rounded-lg"
                    style={{ backgroundColor: `${active.color}1a`, color: active.color }}
                    aria-hidden="true"
                  >
                    {active.icon}
                  </span>
                  {guide.title}
                </DialogTitle>
                <DialogDescription className="text-left">
                  {guide.note ?? 'Kết nối bằng tài khoản RESUFORGE của bạn — AI chỉ thấy dữ liệu của bạn.'}
                </DialogDescription>
              </DialogHeader>
              <div className="max-h-[60vh] overflow-y-auto px-1">
                <Steps items={guide.steps} />
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
