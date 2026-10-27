// Nút "Đồng ý kết nối" có step-up passkey (ADR-097) — dùng trên trang consent
// /mcp/connect khi user đã có passkey: chạy ceremony WebAuthn rồi POST approve
// kèm assertion. User chưa có passkey thì trang vẫn dùng nút submit form thuần.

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
}

export default function PasskeyApprove({ clientId, redirectUri, codeChallenge, state }: PasskeyApproveProps) {
  const [busy, setBusy] = useState(false);

  async function approve() {
    setBusy(true);
    try {
      const optRes = await fetch('/api/mcp/tokens/passkey-options');
      const options = (await optRes.json()) as { message?: string; error?: string } & Parameters<typeof startAuthentication>[0]['optionsJSON'];
      if (!optRes.ok) {
        throw new Error(options.message ?? options.error ?? 'Không sinh được yêu cầu passkey.');
      }
      const assertion = await startAuthentication({ optionsJSON: options });
      const allowRunMatch = (document.getElementById('allow-run-match') as HTMLInputElement | null)?.checked ?? false;

      const res = await fetch('/api/oauth/authorize', {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          action: 'approve',
          response_type: 'code',
          client_id: clientId,
          redirect_uri: redirectUri,
          code_challenge: codeChallenge,
          code_challenge_method: 'S256',
          state,
          allow_run_match: allowRunMatch ? 'on' : '',
          passkey: assertion,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { redirect?: string; message?: string; error?: string };
      if (res.ok && body.redirect) {
        window.location.assign(body.redirect);
        return; // giữ busy — trang sắp chuyển
      }
      throw new Error(body.message ?? body.error ?? `Lỗi ${res.status}`);
    } catch (err) {
      if (err instanceof Error && err.name === 'NotAllowedError') {
        toast.info('Đã huỷ xác thực passkey.');
      } else {
        toast.error(`Không kết nối được: ${(err as Error).message}`);
      }
      setBusy(false);
    }
  }

  return (
    <Button type="button" onClick={() => void approve()} disabled={busy} className="h-10 w-full gap-2 sm:w-auto sm:flex-1">
      <FingerprintIcon className="size-4" aria-hidden="true" />
      {busy ? 'Đang chờ passkey…' : 'Đồng ý kết nối'}
    </Button>
  );
}
