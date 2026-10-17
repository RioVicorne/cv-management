import { useCallback, useRef, useState } from 'react';
import type { CVProfile } from '@/lib/schemas/profile';

type Phase = 'idle' | 'uploading' | 'done' | 'error';
type Mode = 'file' | 'paste';

interface UploadResult {
  id: string;
  profile: CVProfile;
  provider: string;
}

export default function UploadIsland() {
  const [mode, setMode] = useState<Mode>('file');
  const [phase, setPhase] = useState<Phase>('idle');
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<UploadResult | null>(null);
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedNote, setSavedNote] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const submit = useCallback(async () => {
    setError(null);
    setSavedNote(false);
    if (mode === 'file' && (!fileRef.current?.files?.length)) {
      setError('Hãy chọn file CV (PDF, DOCX hoặc TXT)');
      return;
    }
    if (mode === 'paste' && text.trim().length < 50) {
      setError('Nội dung dán vào quá ngắn (tối thiểu ~50 ký tự)');
      return;
    }

    setPhase('uploading');
    try {
      const form = new FormData();
      if (mode === 'file' && fileRef.current?.files?.[0]) {
        form.append('file', fileRef.current.files[0]);
      } else {
        form.append('text', text);
      }
      const res = await fetch('/api/cv', { method: 'POST', body: form });
      const body = (await res.json()) as UploadResult & { error?: string };
      if (!res.ok) throw new Error(body.error ?? `Lỗi ${res.status}`);
      setResult(body);
      setPhase('done');
    } catch (err) {
      setError((err as Error).message);
      setPhase('error');
    }
  }, [mode, text]);

  const editable = result?.profile;
  const [fullName, setFullName] = useState('');
  const [headline, setHeadline] = useState('');
  const [summary, setSummary] = useState('');
  const [skills, setSkills] = useState('');

  const applyEditable = (p: CVProfile) => {
    setFullName(p.fullName);
    setHeadline(p.headline);
    setSummary(p.summary);
    setSkills(p.skills.join(', '));
  };

  const saveEdits = useCallback(async () => {
    if (!result) return;
    setSaving(true);
    setSavedNote(false);
    try {
      const profile: CVProfile = {
        ...result.profile,
        fullName,
        headline,
        summary,
        skills: skills.split(',').map((s) => s.trim()).filter(Boolean),
      };
      const res = await fetch(`/api/cv/${result.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ profile }),
      });
      if (!res.ok) {
        const body = (await res.json()) as { error?: string };
        throw new Error(body.error ?? `Lỗi ${res.status}`);
      }
      setResult({ ...result, profile });
      setSavedNote(true);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }, [result, fullName, headline, summary, skills]);

  return (
    <div className="space-y-6">
      {!result && (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="mb-4 flex gap-2">
            {(['file', 'paste'] as Mode[]).map((m) => (
              <button
                key={m}
                onClick={() => setMode(m)}
                className={`rounded-lg px-4 py-2 text-sm font-medium ${
                  mode === m ? 'bg-indigo-600 text-white' : 'border border-slate-300 hover:bg-slate-100'
                }`}
              >
                {m === 'file' ? 'Tải file lên' : 'Dán văn bản'}
              </button>
            ))}
          </div>

          {mode === 'file' ? (
            <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 px-6 py-12 text-center hover:border-indigo-400 hover:bg-indigo-50/50">
              <span className="text-4xl">📄</span>
              <span className="mt-3 font-medium">Chọn hoặc kéo thả file CV</span>
              <span className="mt-1 text-sm text-slate-500">PDF, DOCX, TXT — tối đa 10MB</span>
              <input ref={fileRef} type="file" accept=".pdf,.docx,.txt,.md" className="mt-4" />
            </label>
          ) : (
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Dán nội dung CV của bạn vào đây..."
              rows={12}
              className="w-full rounded-xl border border-slate-300 p-4 text-sm focus:border-indigo-500 focus:outline-none"
            />
          )}

          {error && (
            <p className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">
              {error}
            </p>
          )}

          <button
            onClick={submit}
            disabled={phase === 'uploading'}
            className="mt-6 w-full rounded-lg bg-indigo-600 px-6 py-3 font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            {phase === 'uploading' ? 'Đang phân tích CV bằng AI...' : 'Phân tích CV'}
          </button>
        </div>
      )}

      {result && editable && (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-lg font-bold">Kết quả trích xuất</h2>
            <span className="rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-600">
              bởi {result.provider}
            </span>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="text-sm">
              <span className="font-medium">Họ tên</span>
              <input value={fullName} onChange={(e) => setFullName(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
            </label>
            <label className="text-sm">
              <span className="font-medium">Headline</span>
              <input value={headline} onChange={(e) => setHeadline(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
            </label>
          </div>

          <label className="mt-4 block text-sm">
            <span className="font-medium">Kỹ năng (phân tách bằng dấu phẩy)</span>
            <textarea value={skills} onChange={(e) => setSkills(e.target.value)} rows={2}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
            <span className="mt-1 block text-xs text-slate-500">{editable.skills.length} kỹ năng được trích xuất</span>
          </label>

          <label className="mt-4 block text-sm">
            <span className="font-medium">Tóm tắt</span>
            <textarea value={summary} onChange={(e) => setSummary(e.target.value)} rows={3}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
          </label>

          <div className="mt-4 rounded-lg bg-slate-50 p-4 text-sm text-slate-600">
            Cũng trích xuất được: <b>{editable.experiences.length}</b> kinh nghiệm ·{' '}
            <b>{editable.education.length}</b> học vấn · <b>{editable.projects.length}</b> dự án ·{' '}
            <b>{editable.certifications.length}</b> chứng chỉ
          </div>

          {error && (
            <p className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">
              {error}
            </p>
          )}
          {savedNote && (
            <p className="mt-4 rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700">
              Đã lưu thay đổi.
            </p>
          )}

          <div className="mt-6 flex gap-3">
            <button
              onClick={saveEdits}
              disabled={saving}
              className="rounded-lg bg-indigo-600 px-5 py-2.5 font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {saving ? 'Đang lưu...' : 'Lưu chỉnh sửa'}
            </button>
            <a href="/dashboard" className="rounded-lg border border-slate-300 px-5 py-2.5 font-semibold hover:bg-slate-100">
              Xong — về dashboard
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
