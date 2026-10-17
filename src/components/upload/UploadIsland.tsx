import { useCallback, useEffect, useRef, useState } from 'react';
import {
  FileUpIcon,
  ClipboardPasteIcon,
  SparklesIcon,
  TriangleAlertIcon,
  CircleCheckIcon,
  SaveIcon,
  ArrowRightIcon,
  FileTextIcon,
  XIcon,
  CheckCircle2Icon,
  BriefcaseIcon,
  GraduationCapIcon,
  FolderGit2Icon,
} from 'lucide-react';
import type { CVProfile } from '@/lib/schemas/profile';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Spinner } from '@/components/ui/spinner';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';

type Phase = 'idle' | 'uploading' | 'done' | 'error';
type Mode = 'file' | 'paste';

interface UploadResult {
  id: string;
  profile: CVProfile;
  provider: string;
}

function ErrorAlert({ message }: { message: string }) {
  return (
    <Alert variant="destructive" className="shadow-xs">
      <TriangleAlertIcon className="size-4" />
      <AlertTitle>Đã có lỗi xảy ra</AlertTitle>
      <AlertDescription>{message}</AlertDescription>
    </Alert>
  );
}

export default function UploadIsland() {
  const [mode, setMode] = useState<Mode>('file');
  const [phase, setPhase] = useState<Phase>('idle');
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<UploadResult | null>(null);
  const [text, setText] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [saving, setSaving] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      setSelectedFile(e.target.files[0]);
      setError(null);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      const file = e.dataTransfer.files[0];
      const ext = file.name.split('.').pop()?.toLowerCase();
      if (['pdf', 'docx', 'txt', 'md'].includes(ext ?? '')) {
        setSelectedFile(file);
        setError(null);
      } else {
        setError('Chỉ hỗ trợ file định dạng PDF, DOCX, TXT hoặc MD.');
      }
    }
  };

  const submit = useCallback(async () => {
    setError(null);
    if (mode === 'file' && !selectedFile) {
      setError('Vui lòng chọn hoặc kéo thả file CV (PDF, DOCX hoặc TXT).');
      return;
    }
    if (mode === 'paste' && text.trim().length < 50) {
      setError('Nội dung văn bản dán vào quá ngắn (tối thiểu khoảng 50 ký tự).');
      return;
    }

    setPhase('uploading');
    try {
      const form = new FormData();
      if (mode === 'file' && selectedFile) {
        form.append('file', selectedFile);
      } else {
        form.append('text', text);
      }
      const res = await fetch('/api/cv', { method: 'POST', body: form });
      const body = (await res.json()) as UploadResult & { error?: string };
      if (!res.ok) throw new Error(body.error ?? `Lỗi ${res.status}`);
      setResult(body);
      setPhase('done');
      toast.success('AI đã trích xuất thông tin CV thành công!');
    } catch (err) {
      setError((err as Error).message);
      setPhase('error');
    }
  }, [mode, selectedFile, text]);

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

  const resultId = result?.id;
  useEffect(() => {
    if (result && result.id === resultId) applyEditable(result.profile);
  }, [resultId]);

  const saveEdits = useCallback(async () => {
    if (!result) return;
    setSaving(true);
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
      toast.success('Đã lưu các thông tin chỉnh sửa thành công!');
    } catch (err) {
      toast.error(`Lỗi khi lưu: ${(err as Error).message}`);
    } finally {
      setSaving(false);
    }
  }, [result, fullName, headline, summary, skills]);

  if (!result || !editable) {
    return (
      <Card className="shadow-xs">
        <CardHeader className="pb-4">
          <CardTitle className="text-lg font-bold sm:text-xl">Chọn phương thức nhập CV</CardTitle>
          <CardDescription className="text-xs sm:text-sm">
            AI sẽ tự động đọc, trích xuất cấu trúc kỹ năng, kinh nghiệm và chuẩn hóa hồ sơ để đối chiếu với việc làm freelance.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <Tabs value={mode} onValueChange={(value) => setMode(value as Mode)}>
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="file" className="gap-2">
                <FileUpIcon className="size-4" />
                <span>Tải file lên</span>
              </TabsTrigger>
              <TabsTrigger value="paste" className="gap-2">
                <ClipboardPasteIcon className="size-4" />
                <span>Dán văn bản</span>
              </TabsTrigger>
            </TabsList>
          </Tabs>

          {mode === 'file' ? (
            <div>
              {!selectedFile ? (
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={handleDrop}
                  onClick={() => fileInputRef.current?.click()}
                  className={cn(
                    'flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed p-8 text-center transition-all sm:p-12',
                    isDragging
                      ? 'border-primary bg-primary/10 scale-[0.99]'
                      : 'border-border/80 bg-muted/20 hover:border-primary/50 hover:bg-muted/40'
                  )}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,.docx,.txt,.md"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                  <div className="flex size-14 items-center justify-center rounded-2xl bg-primary/10 text-primary shadow-xs">
                    <FileUpIcon className="size-7" />
                  </div>
                  <h3 className="mt-4 text-base font-semibold text-foreground">
                    Nhấp để chọn hoặc kéo thả file CV vào đây
                  </h3>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Hỗ trợ file PDF, DOCX, TXT hoặc MD (Tối đa 10MB)
                  </p>
                </div>
              ) : (
                <div className="flex items-center justify-between rounded-xl border border-primary/40 bg-primary/5 p-4">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                      <FileTextIcon className="size-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-foreground">
                        {selectedFile.name}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {(selectedFile.size / 1024).toFixed(1)} KB
                      </p>
                    </div>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-8 text-muted-foreground hover:text-destructive"
                    onClick={() => setSelectedFile(null)}
                    title="Bỏ file đã chọn"
                  >
                    <XIcon className="size-4" />
                  </Button>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-1.5">
              <Textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Dán toàn bộ nội dung CV của bạn (tiếng Việt hoặc tiếng Anh) vào đây…"
                rows={10}
                className="font-mono text-xs leading-relaxed"
              />
              <p className="text-right text-[11px] text-muted-foreground">
                {text.length} ký tự (tối thiểu ~50 ký tự)
              </p>
            </div>
          )}

          {error && <ErrorAlert message={error} />}
        </CardContent>
        <CardFooter className="pt-2">
          <Button
            onClick={submit}
            disabled={phase === 'uploading'}
            size="lg"
            className="w-full gap-2 shadow-xs"
          >
            {phase === 'uploading' ? (
              <>
                <Spinner className="size-4" />
                <span>AI đang đọc và phân tích cấu trúc CV…</span>
              </>
            ) : (
              <>
                <SparklesIcon className="size-4" />
                <span>Bắt đầu phân tích CV</span>
              </>
            )}
          </Button>
        </CardFooter>
      </Card>
    );
  }

  // Phase: Review and edit structured result
  return (
    <div className="flex flex-col gap-6">
      <Card className="shadow-xs">
        <CardHeader className="pb-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-lg font-bold text-foreground sm:text-xl">
                Thông tin hồ sơ trích xuất
              </CardTitle>
              <CardDescription className="text-xs">
                Vui lòng kiểm tra lại họ tên, headline và các kỹ năng. Bạn có thể chỉnh sửa trước khi dùng để matching.
              </CardDescription>
            </div>
            <Badge variant="secondary" className="text-xs">
              Mô hình: {result.provider}
            </Badge>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          <FieldGroup>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="cv-fullname">Họ và tên</FieldLabel>
                <Input
                  id="cv-fullname"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Ví dụ: Nguyễn Văn A"
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="cv-headline">Chức danh / Headline</FieldLabel>
                <Input
                  id="cv-headline"
                  value={headline}
                  onChange={(e) => setHeadline(e.target.value)}
                  placeholder="Ví dụ: Senior Frontend Developer"
                />
              </Field>
            </div>

            <Field>
              <FieldLabel htmlFor="cv-skills">
                Kỹ năng trích xuất (cách nhau bởi dấu phẩy)
              </FieldLabel>
              <Textarea
                id="cv-skills"
                value={skills}
                onChange={(e) => setSkills(e.target.value)}
                rows={3}
                placeholder="React, TypeScript, Node.js, SQL..."
              />
              <FieldDescription>
                Hệ thống nhận diện được {editable.skills.length} kỹ năng chính.
              </FieldDescription>
            </Field>

            <Field>
              <FieldLabel htmlFor="cv-summary">Tóm tắt chuyên môn</FieldLabel>
              <Textarea
                id="cv-summary"
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                rows={3}
                placeholder="Tóm tắt quá trình làm việc, định hướng..."
              />
            </Field>

            {/* Summary Chips of Extracted Entities */}
            <div className="grid grid-cols-2 gap-2.5 rounded-xl border border-border/70 bg-muted/30 p-3.5 text-xs sm:grid-cols-4">
              <div className="flex items-center gap-2">
                <BriefcaseIcon className="size-4 text-primary" />
                <span>
                  <strong className="text-foreground">{editable.experiences.length}</strong> kinh nghiệm
                </span>
              </div>
              <div className="flex items-center gap-2">
                <GraduationCapIcon className="size-4 text-indigo-500" />
                <span>
                  <strong className="text-foreground">{editable.education.length}</strong> học vấn
                </span>
              </div>
              <div className="flex items-center gap-2">
                <FolderGit2Icon className="size-4 text-emerald-500" />
                <span>
                  <strong className="text-foreground">{editable.projects.length}</strong> dự án
                </span>
              </div>
              <div className="flex items-center gap-2">
                <CheckCircle2Icon className="size-4 text-amber-500" />
                <span>
                  <strong className="text-foreground">{editable.certifications.length}</strong> chứng chỉ
                </span>
              </div>
            </div>

            {error && <ErrorAlert message={error} />}
          </FieldGroup>
        </CardContent>

        <CardFooter className="flex flex-col gap-3 border-t border-border/60 pt-4 sm:flex-row sm:items-center sm:justify-between">
          <Button onClick={saveEdits} disabled={saving} variant="outline" className="w-full gap-2 sm:w-auto">
            {saving ? (
              <>
                <Spinner className="size-3.5" />
                <span>Đang lưu…</span>
              </>
            ) : (
              <>
                <SaveIcon className="size-3.5" />
                <span>Lưu thông tin chỉnh sửa</span>
              </>
            )}
          </Button>

          <Button asChild size="default" className="w-full gap-2 shadow-xs sm:w-auto">
            <a href="/dashboard">
              <span>Đến Dashboard matching</span>
              <ArrowRightIcon className="size-4" />
            </a>
          </Button>
        </CardFooter>
      </Card>
    </div>
  );
}
