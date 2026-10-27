// Nút hành động trên trang consent /mcp/connect (ADR-089/097) — TOÀN BỘ đi qua
// fetch JSON, KHÔNG dùng <form> submit: popup connector từng bị một tầng chặn
// form-action ngoài kiểm soát header (console "violates form-action" ngay cả khi
// CSP liệt kê tường minh đích POST) — bỏ form thì không còn gì để chặn.
// User có passkey: Đồng ý chạy ceremony WebAuthn step-up trước (ADR-097).

import { useState } from 'react';
import { toast } from 'sonner';
import { startAuthentication } from '@simplewebauthn/browser';
import { FingerprintIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface PasskeyApproveProps {
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  state: string;
  hasPasskey: boolean;
}

export default function PasskeyApprove({ clientId, redirectUri, codeChallenge, state, hasPasskey }: PasskeyApproveProps) {
  const [busy, setBusy] = useState(false);

  async function postAuthorize(body: Record<string, unknown>): Promise<void> {
    const res = await fetch('/api/oauth/authorize', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(body),
    });
    const json = (await res.json().catch(() => ({}))) as { redirect?: string; message?: string; error?: string };
    if (res.ok && json.redirect) {
      window.location.assign(json.redirect);
      return; // giữ busy — trang sắp chuyển
    }
    throw new Error(json.message ?? json.error ?? `Lỗi ${res.status}`);
  }

  function baseFields() {
    const allowRunMatch = (document.getElementById('allow-run-match') as HTMLInputElement | null)?.checked ?? false;
    const allowWalletWrite = (document.getElementById('allow-wallet-write') as HTMLInputElement | null)?.checked ?? false;
    return {
      response_type: 'code',
      client_id: clientId,
      redirect_uri: redirectUri,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      state,
      allow_run_match: allowRunMatch ? 'on' : '',
      allow_wallet_write: allowWalletWrite ? 'on' : '',
    };
  }

  async function approve() {
    setBusy(true);
    try {
      if (!hasPasskey) {
        await postAuthorize({ action: 'approve', ...baseFields() });
        return;
      }
      const optRes = await fetch('/api/mcp/tokens/passkey-options');
      const options = (await optRes.json()) as { message?: string; error?: string } & Parameters<typeof startAuthentication>[0]['optionsJSON'];
      if (!optRes.ok) {
        throw new Error(options.message ?? options.error ?? 'Không sinh được yêu cầu passkey.');
      }
      const assertion = await startAuthentication({ optionsJSON: options });
      await postAuthorize({ action: 'approve', ...baseFields(), passkey: assertion });
    } catch (err) {
      if (err instanceof Error && err.name === 'NotAllowedError') {
        toast.info('Đã huỷ xác thực passkey.');
      } else {
        toast.error(`Không kết nối được: ${(err as Error).message}`);
      }
      setBusy(false);
    }
  }

  async function deny() {
    setBusy(true);
    try {
      await postAuthorize({ action: 'deny', ...baseFields() });
    } catch (err) {
      toast.error(`Không từ chối được: ${(err as Error).message}`);
      setBusy(false);
    }
  }

  return (
    <>
      <Button type="button" variant="outline" onClick={() => void deny()} disabled={busy} className="h-10 px-4 font-semibold text-muted-foreground hover:bg-muted">
        Từ chối
      </Button>
      <Button type="button" onClick={() => void approve()} disabled={busy} className="h-10 w-full gap-2 sm:w-auto sm:flex-1">
        {hasPasskey ? <FingerprintIcon className="size-4" aria-hidden="true" /> : null}
        {busy ? 'Đang xử lý…' : hasPasskey ? 'Đồng ý kết nối' : 'Đồng ý kết nối'}
      </Button>
    </>
  );
}
