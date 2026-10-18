// Ghép CVProfile (structured_json) thành văn bản thô để lưu cột profiles.raw_text.
// Profile tạo từ form onboarding (ADR-015) không có file/văn bản gốc, nên raw_text
// được sinh từ dữ liệu có cấu trúc — giữ đúng ngữ nghĩa "raw_text = văn bản CV" và
// phục vụ tính năng xem so sánh raw text (US-02) sau này.

import type { CVProfile } from '@/lib/schemas/profile';

// Quy ước tên file của hồ sơ tạo từ form onboarding (ADR-015) — dùng chung lúc tạo
// (onboarding.ts) lẫn lúc tự đổi tên khi sửa hồ sơ (cv/[id].ts, guard LIKE cùng prefix).
export const PERSONAL_FILE_NAME_PREFIX = 'Hồ sơ cá nhân — ';

export function personalFileName(fullName: string, fallback: string): string {
  return `${PERSONAL_FILE_NAME_PREFIX}${fullName || fallback}`;
}

export function profileToText(profile: CVProfile): string {
  const sections: string[] = [];

  sections.push(profile.fullName || '(Chưa có tên)');
  if (profile.headline) sections.push(profile.headline);

  const contact = [profile.email, profile.phone, profile.dateOfBirth, profile.location, profile.githubUrl, profile.website]
    .filter(Boolean)
    .join(' | ');
  if (contact) sections.push(contact);

  if (profile.summary) sections.push(`\nTÓM TẮT\n${profile.summary}`);

  if (profile.skills.length > 0) {
    sections.push(`\nKỸ NĂNG\n- ${profile.skills.join('\n- ')}`);
  }

  if (profile.experiences.length > 0) {
    const lines = profile.experiences.map((e) => {
      const period = [e.start, e.current ? 'nay' : e.end].filter(Boolean).join(' – ');
      const header = [`- ${[e.title, e.company].filter(Boolean).join(' @ ')}`, period ? `(${period})` : '']
        .filter(Boolean)
        .join(' ');
      return [header, e.description, ...e.highlights.map((h) => `  • ${h}`)]
        .filter((l) => l.trim().length > 0)
        .join('\n');
    });
    sections.push(`\nKINH NGHIỆM LÀM VIỆC\n${lines.join('\n')}`);
  }

  if (profile.education.length > 0) {
    const lines = profile.education.map((e) => {
      const period = [e.start, e.end].filter(Boolean).join(' – ');
      const header = `- ${[e.degree, e.field].filter(Boolean).join(', ')} — ${e.school}`;
      return period ? `${header} (${period})` : header;
    });
    sections.push(`\nHỌC VẤN\n${lines.join('\n')}`);
  }

  if (profile.projects.length > 0) {
    const lines = profile.projects.map((p) => {
      const parts = [`- ${p.name}${p.url ? ` (${p.url})` : ''}`, p.description];
      if (p.tech.length > 0) parts.push(`  Công nghệ: ${p.tech.join(', ')}`);
      return parts.filter((l) => l.trim().length > 0).join('\n');
    });
    sections.push(`\nDỰ ÁN\n${lines.join('\n')}`);
  }

  if (profile.certifications.length > 0) {
    const lines = profile.certifications.map((c) => {
      const meta = [c.issuer, c.year].filter(Boolean).join(', ');
      return `- ${c.name}${meta ? ` — ${meta}` : ''}`;
    });
    sections.push(`\nCHỨNG CHỈ\n${lines.join('\n')}`);
  }

  if (profile.languages.length > 0) {
    const lines = profile.languages.map((l) => `- ${l.name}${l.level ? ` (${l.level})` : ''}`);
    sections.push(`\nNGOẠI NGỮ\n${lines.join('\n')}`);
  }

  return sections.join('\n');
}
