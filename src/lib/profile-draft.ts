import type { CVProfile } from '@/lib/schemas/profile';

// Draft = trạng thái form của OnboardingWizard: mọi trường đều string để bind thẳng
// vào Input/Textarea. buildProfile() map draft → CVProfile (schema), profileToDraft()
// map ngược lại — dùng khi sửa hồ sơ đã có (US-16 / ADR-029). Module pure, không React.

export interface DraftExperience {
  company: string;
  title: string;
  start: string;
  end: string;
  current: boolean;
  description: string;
  highlights: string; // mỗi dòng một thành tích
}
export interface DraftEducation {
  school: string;
  degree: string;
  field: string;
  start: string;
  end: string;
}
export interface DraftProject {
  name: string;
  description: string;
  url: string;
  tech: string; // phân tách bởi dấu phẩy
}
export interface DraftCertification {
  name: string;
  issuer: string;
  year: string;
}
export interface DraftLanguage {
  name: string;
  level: string;
}

export interface ProfileDraft {
  // Bước 1 — Cá nhân
  fullName: string;
  dateOfBirth: string;
  location: string;
  phone: string;
  email: string;
  githubUrl: string;
  website: string;
  // Bước 2 — Nghề nghiệp
  headline: string;
  summary: string;
  skills: string; // phân tách bởi dấu phẩy
  // Bước 3 — Kinh nghiệm & Học vấn
  experiences: DraftExperience[];
  education: DraftEducation[];
  // Bước 4 — Dự án, Chứng chỉ, Ngoại ngữ
  projects: DraftProject[];
  certifications: DraftCertification[];
  languages: DraftLanguage[];
}

export const emptyExperience = (): DraftExperience => ({
  company: '',
  title: '',
  start: '',
  end: '',
  current: false,
  description: '',
  highlights: '',
});
export const emptyEducation = (): DraftEducation => ({ school: '', degree: '', field: '', start: '', end: '' });
export const emptyProject = (): DraftProject => ({ name: '', description: '', url: '', tech: '' });
export const emptyCertification = (): DraftCertification => ({ name: '', issuer: '', year: '' });
export const emptyLanguage = (): DraftLanguage => ({ name: '', level: '' });

function splitList(value: string): string[] {
  return value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function splitLines(value: string): string[] {
  return value
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Draft → CVProfile: trim, chuỗi rỗng → undefined, lọc bỏ mục trống hoàn toàn. */
export function buildProfile(draft: ProfileDraft): CVProfile {
  return {
    fullName: draft.fullName.trim(),
    headline: draft.headline.trim(),
    email: draft.email.trim() || undefined,
    phone: draft.phone.trim() || undefined,
    dateOfBirth: draft.dateOfBirth.trim() || undefined,
    location: draft.location.trim() || undefined,
    githubUrl: draft.githubUrl.trim() || undefined,
    website: draft.website.trim() || undefined,
    summary: draft.summary.trim(),
    skills: splitList(draft.skills),
    experiences: draft.experiences
      .filter((e) => e.company.trim() || e.title.trim() || e.description.trim())
      .map((e) => ({
        company: e.company.trim(),
        title: e.title.trim(),
        start: e.start.trim() || undefined,
        end: e.current ? undefined : e.end.trim() || undefined,
        current: e.current,
        description: e.description.trim(),
        highlights: splitLines(e.highlights),
      })),
    education: draft.education
      .filter((e) => e.school.trim() || e.degree.trim())
      .map((e) => ({
        school: e.school.trim(),
        degree: e.degree.trim(),
        field: e.field.trim() || undefined,
        start: e.start.trim() || undefined,
        end: e.end.trim() || undefined,
      })),
    projects: draft.projects
      .filter((p) => p.name.trim())
      .map((p) => ({
        name: p.name.trim(),
        description: p.description.trim(),
        url: p.url.trim() || undefined,
        tech: splitList(p.tech),
      })),
    certifications: draft.certifications
      .filter((c) => c.name.trim())
      .map((c) => ({
        name: c.name.trim(),
        issuer: c.issuer.trim() || undefined,
        year: c.year.trim() || undefined,
      })),
    languages: draft.languages
      .filter((l) => l.name.trim())
      .map((l) => ({ name: l.name.trim(), level: l.level.trim() || undefined })),
  };
}

/** CVProfile → draft để wizard điền sẵn khi sửa (US-16): mảng ghép lại thành chuỗi form. */
export function profileToDraft(profile: CVProfile): ProfileDraft {
  return {
    fullName: profile.fullName ?? '',
    dateOfBirth: profile.dateOfBirth ?? '',
    location: profile.location ?? '',
    phone: profile.phone ?? '',
    email: profile.email ?? '',
    githubUrl: profile.githubUrl ?? '',
    website: profile.website ?? '',
    headline: profile.headline ?? '',
    summary: profile.summary ?? '',
    skills: (profile.skills ?? []).join(', '),
    experiences: (profile.experiences ?? []).map((e) => ({
      company: e.company ?? '',
      title: e.title ?? '',
      start: e.start ?? '',
      end: e.end ?? '',
      current: e.current ?? false,
      description: e.description ?? '',
      highlights: (e.highlights ?? []).join('\n'),
    })),
    education: (profile.education ?? []).map((e) => ({
      school: e.school ?? '',
      degree: e.degree ?? '',
      field: e.field ?? '',
      start: e.start ?? '',
      end: e.end ?? '',
    })),
    projects: (profile.projects ?? []).map((p) => ({
      name: p.name ?? '',
      description: p.description ?? '',
      url: p.url ?? '',
      tech: (p.tech ?? []).join(', '),
    })),
    certifications: (profile.certifications ?? []).map((c) => ({
      name: c.name ?? '',
      issuer: c.issuer ?? '',
      year: c.year ?? '',
    })),
    languages: (profile.languages ?? []).map((l) => ({
      name: l.name ?? '',
      level: l.level ?? '',
    })),
  };
}
