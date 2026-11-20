// Tab "Custom endpoint" trên /mcp (ADR-105 — tách khỏi card Trợ lý AI theo
// yêu cầu chủ project): endpoint + copy + JSON mcpServers cho client cấu hình
// tay, kèm link sang tab Token truy cập.

import { useState } from 'react';
import { toast } from 'sonner';
import { CheckIcon, CopyIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';

function CodeBlock({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="relative">
      <pre className="whitespace-pre-wrap break-all rounded-lg bg-muted px-3 py-2.5 pr-11 font-mono text-xs leading-relaxed">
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

export default function CustomEndpoint({ endpoint }: { endpoint: string }) {
  const [copied, setCopied] = useState(false);

  return (
    <div className="flex flex-col gap-4 py-4">
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="text-[13px] font-medium">Endpoint máy chủ</span>
          <span className="text-[12px] text-muted-foreground">Địa chỉ MCP của Việc Nhanh AI — dán vào chỗ client yêu cầu URL</span>
        </div>
        <div className="flex items-center gap-2">
          <code className="flex h-9 min-w-0 flex-1 items-center overflow-hidden rounded-lg bg-muted px-2.5 font-mono text-xs">
            <span className="truncate">{endpoint}</span>
          </code>
          <Button
            variant="outline"
            className="h-9 shrink-0 gap-1.5 px-3 text-xs"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(endpoint);
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              } catch {
                toast.error('Không copy được tự động — chọn tay văn bản.');
              }
            }}
          >
            {copied ? <CheckIcon className="size-3.5" /> : <CopyIcon className="size-3.5" />}
            {/* Mobile rút còn "Copy" — nhường chỗ cho endpoint đang truncate */}
            <span className="sm:hidden">{copied ? 'Đã copy' : 'Copy'}</span>
            <span className="hidden sm:inline">{copied ? 'Đã copy' : 'Copy endpoint'}</span>
          </Button>
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="text-[13px] font-medium">Cấu hình mẫu (JSON)</span>
          <span className="text-[12px] text-muted-foreground">Cho client nhận cấu hình dạng JSON — Cursor, Cline, Windsurf…</span>
        </div>
        <CodeBlock code={JSON.stringify({ mcpServers: { viecnhanhai: { url: endpoint } } }, null, 2)} />
      </div>

      <p className="text-[12px] text-muted-foreground">
        Client gặp 401 sẽ tự mở cửa sổ đăng nhập Việc Nhanh AI. Cần token dán tay?{' '}
        <a href="/mcp?tab=tokens" className="font-medium text-foreground underline decoration-dotted underline-offset-4">
          Tab Token truy cập
        </a>
      </p>
    </div>
  );
}
