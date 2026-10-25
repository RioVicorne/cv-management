import { useMemo } from 'react';
import type { TailoredCV } from '@/lib/schemas/tailored';

// Bản CV tailored render dạng trang A4 (US-10/US-11) — bản React dùng trong
// dialog Chi tiết ứng tuyển trên board. Markup + CSS song hành với trang
// /cv/[id].astro (không import lẫn nhau: trang Astro giữ bản in độc lập,
// ADR-072; sửa section CV thì đổi cả hai nơi).
// Style tự chứa + selector scoped dưới .cvd — kể cả khối @media print
// (body.cv-printing): style node chỉ tồn tại khi component mounted nên
// @page A4 không ảnh hưởng lúc dialog đóng.

interface CvDocumentProps {
  cv: TailoredCV;
  className?: string;
}

const CV_DOC_CSS = `
.cvd .cv-page {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  width: 210mm;
  max-width: 100%;
  min-height: 297mm;
  margin: 0 auto;
  padding: 18mm;
  background: #ffffff;
  color: #111111;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial,
    'Noto Sans', 'Noto Sans Vietnamese', sans-serif;
  font-size: 10.5pt;
  line-height: 1.5;
  border: 1px solid rgb(0 0 0 / 0.1);
  box-shadow: 0 12px 32px rgb(0 0 0 / 0.08);
  overflow-wrap: break-word;
}
.cvd .cv-head { text-align: center; padding-bottom: 5mm; border-bottom: 1.2pt solid #111; break-inside: avoid; }
.cvd .cv-name { margin: 0; font-size: 21pt; font-weight: 700; letter-spacing: 0.3px; text-transform: uppercase; color: #111; }
.cvd .cv-headline { margin: 2mm 0 0; font-size: 12pt; color: #222; }
.cvd .cv-contact { margin: 2.5mm 0 0; font-size: 9.5pt; color: #444; }
.cvd .cv-section { margin-top: 6mm; }
.cvd .cv-section-title {
  display: flex; align-items: baseline; justify-content: space-between; gap: 4mm;
  margin: 0 0 2.5mm;
  font-family: 'Space Mono', ui-monospace, monospace;
  font-size: 8.5pt; font-weight: 700; text-transform: uppercase; letter-spacing: 0.12em;
  color: #111; border-bottom: 0.7pt solid #999; padding-bottom: 1.2mm;
  break-after: avoid; page-break-after: avoid;
}
.cvd .cv-section-note { font-weight: 400; text-transform: none; letter-spacing: 0; font-size: 7pt; color: #777; }
.cvd .cv-item { break-inside: avoid; page-break-inside: avoid; margin-bottom: 3.5mm; }
.cvd .cv-item-line { margin: 0; font-size: 10.5pt; }
.cvd .cv-strong { font-weight: 600; }
.cvd .cv-item-sub { color: #444; }
.cvd .cv-bullets { margin: 1.2mm 0 0; padding-left: 5mm; }
.cvd .cv-bullets li { margin-bottom: 0.8mm; }
.cvd .cv-skills { display: flex; flex-wrap: wrap; gap: 1.6mm; }
.cvd .cv-chip {
  display: inline-block; padding: 0.8mm 3mm; border: 0.6pt solid #b9b9b9; border-radius: 1.2mm;
  background: #f2f2f2; color: #111; font-size: 9.5pt;
  -webkit-print-color-adjust: exact; print-color-adjust: exact;
}
.cvd .cv-desc { margin: 0.8mm 0 0; }
.cvd .cv-tech { margin: 0.8mm 0 0; font-size: 9pt; color: #555; }
.cvd .cv-cols { display: grid; grid-template-columns: 1fr; gap: 0 6mm; }
@media (min-width: 640px) { .cvd .cv-cols { grid-template-columns: 1fr 1fr; } }
.cvd .cv-cols-item { min-width: 0; }
.cvd .cv-gapnote {
  margin-top: auto; padding: 3mm 3.5mm; border: 0.7pt solid #d4d4d4; border-radius: 1.5mm;
  background: #fafafa; color: #525252; font-size: 9pt;
  break-inside: avoid; page-break-inside: avoid;
  -webkit-print-color-adjust: exact; print-color-adjust: exact;
}
.cvd .cv-gapnote-title {
  margin: 0 0 1mm; font-family: 'Space Mono', ui-monospace, monospace; font-weight: 700;
  font-size: 7.5pt; text-transform: uppercase; letter-spacing: 0.1em; color: #3f3f46;
}
.cvd .cv-gapnote-foot {
  margin: 1.5mm 0 0; padding-top: 1.5mm; border-top: 0.5pt solid #e4e4e7;
  font-family: 'Space Mono', ui-monospace, monospace; font-size: 6.5pt; letter-spacing: 0.06em; color: #a1a1aa;
  -webkit-print-color-adjust: exact; print-color-adjust: exact;
}

/* ===== In từ dialog Chi tiết ứng tuyển: body.cv-printing được bật bởi
   ApplyBriefDialog (beforeprint/nút In) — chỉ vùng .cv-print-area đi ra giấy.
   Không dùng position:fixed cho vùng in (fixed chỉ in được trang 1) —
   ẩn node ngoài luồng rồi tháo khung dialog, để CV phân trang bình thường. ===== */
@media print {
  @page { size: A4; margin: 0; }
  body.cv-printing { background: #fff !important; }
  body.cv-printing > *:not(:has(.cv-print-area)) { display: none !important; }
  /* Trang full-page (ADR-096): main chứa print-area được giữ — tháo khung
     max-width/padding của main cho CV chiếm trọn khổ A4. */
  body.cv-printing main#main-content {
    max-width: none !important;
    margin: 0 !important;
    padding: 0 !important;
  }
  body.cv-printing [data-slot='dialog-overlay'] { display: none !important; }
  body.cv-printing [data-slot='dialog-content'] {
    position: static !important;
    top: auto !important; left: auto !important;
    transform: none !important;
    width: auto !important; max-width: none !important;
    height: auto !important; max-height: none !important;
    display: block !important;
    gap: 0 !important;
    margin: 0 !important; padding: 0 !important;
    border: 0 !important; border-radius: 0 !important;
    background: none !important; box-shadow: none !important;
    animation: none !important;
    overflow: visible !important;
  }
  body.cv-printing .cv-scroll {
    overflow: visible !important;
    border: 0 !important; background: none !important; padding: 0 !important;
  }
  body.cv-printing .cv-print-area { padding: 0 !important; margin: 0 !important; background: none !important; }
  body.cv-printing .no-print { display: none !important; }
  body.cv-printing .cvd .cv-page {
    width: auto; max-width: none; min-height: auto; margin: 0; border: none; box-shadow: none;
  }
}
`;

export default function CvDocument({ cv, className }: CvDocumentProps) {
  const contactParts = [cv.contact.email, cv.contact.phone, cv.contact.location, cv.contact.website].filter(
    (part): part is string => Boolean(part)
  );

  // Đánh số section theo thứ tự xuất hiện (bỏ section trống) — "01 //" kiểu Stitch
  const sectionOrder = useMemo(
    () =>
      [
        cv.summary && 'summary',
        cv.coreSkills.length > 0 && 'skills',
        cv.experiences.length > 0 && 'exp',
        cv.projects.length > 0 && 'proj',
        (cv.education.length > 0 || cv.certifications.length > 0) && 'edu',
        cv.languages.length > 0 && 'lang',
      ].filter(Boolean) as string[],
    [cv]
  );
  const secNum = (key: string) => String(sectionOrder.indexOf(key) + 1).padStart(2, '0');
  const hasEduCols = cv.education.length > 0 || cv.certifications.length > 0 || cv.languages.length > 0;

  return (
    <div className={className}>
      <style>{CV_DOC_CSS}</style>
      <article className="cvd">
        <div className="cv-page">
          <div className="cv-flow">
            <header className="cv-head">
              <h1 className="cv-name">{cv.contact.fullName}</h1>
              {cv.headline && <p className="cv-headline">{cv.headline}</p>}
              {contactParts.length > 0 && <p className="cv-contact">{contactParts.join(' • ')}</p>}
            </header>

            {cv.summary && (
              <section className="cv-section">
                <h2 className="cv-section-title">
                  <span>{secNum('summary')} // Tóm tắt năng lực cốt lõi</span>
                  <span className="cv-section-note">Tailored theo vị trí ứng tuyển</span>
                </h2>
                <p className="cv-desc">{cv.summary}</p>
              </section>
            )}

            {cv.coreSkills.length > 0 && (
              <section className="cv-section">
                <h2 className="cv-section-title">
                  <span>{secNum('skills')} // Kỹ năng chính</span>
                </h2>
                <div className="cv-skills">
                  {cv.coreSkills.map((skill) => (
                    <span key={skill} className="cv-chip">
                      {skill}
                    </span>
                  ))}
                </div>
              </section>
            )}

            {cv.experiences.length > 0 && (
              <section className="cv-section">
                <h2 className="cv-section-title">
                  <span>{secNum('exp')} // Kinh nghiệm làm việc</span>
                </h2>
                {cv.experiences.map((exp, i) => {
                  const meta = [exp.title, exp.period].filter((p): p is string => Boolean(p)).join(' — ');
                  return (
                    <div key={i} className="cv-item">
                      <p className="cv-item-line">
                        {exp.company && <span className="cv-strong">{exp.company}</span>}
                        {meta && <span className="cv-item-sub">{exp.company ? ` — ${meta}` : meta}</span>}
                      </p>
                      {exp.highlights.length > 0 && (
                        <ul className="cv-bullets">
                          {exp.highlights.map((h, j) => (
                            <li key={j}>{h}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  );
                })}
              </section>
            )}

            {cv.projects.length > 0 && (
              <section className="cv-section">
                <h2 className="cv-section-title">
                  <span>{secNum('proj')} // Dự án tiêu biểu</span>
                </h2>
                {cv.projects.map((proj, i) => (
                  <div key={i} className="cv-item">
                    <p className="cv-item-line">
                      <span className="cv-strong">{proj.name}</span>
                    </p>
                    {proj.description && <p className="cv-desc">{proj.description}</p>}
                    {proj.tech.length > 0 && <p className="cv-tech">Công nghệ: {proj.tech.join(', ')}</p>}
                  </div>
                ))}
              </section>
            )}

            {hasEduCols && (
              <div className="cv-cols">
                {(cv.education.length > 0 || cv.certifications.length > 0) && (
                  <section className="cv-section cv-cols-item">
                    <h2 className="cv-section-title">
                      <span>{secNum('edu')} // Học vấn &amp; Chứng chỉ</span>
                    </h2>
                    {cv.education.map((edu, i) => (
                      <div key={`edu-${i}`} className="cv-item">
                        <p className="cv-item-line">
                          <span className="cv-strong">{edu.school}</span>
                          {edu.degree && <span className="cv-item-sub"> — {edu.degree}</span>}
                          {edu.period && <span className="cv-item-sub"> — {edu.period}</span>}
                        </p>
                      </div>
                    ))}
                    {cv.certifications.map((cert, i) => (
                      <div key={`cert-${i}`} className="cv-item">
                        <p className="cv-item-line">
                          <span className="cv-strong">{cert.name}</span>
                          {cert.issuer && <span className="cv-item-sub"> — {cert.issuer}</span>}
                          {cert.year && <span className="cv-item-sub"> — {cert.year}</span>}
                        </p>
                      </div>
                    ))}
                  </section>
                )}

                {cv.languages.length > 0 && (
                  <section className="cv-section cv-cols-item">
                    <h2 className="cv-section-title">
                      <span>{secNum('lang')} // Ngoại ngữ</span>
                    </h2>
                    {cv.languages.map((l, i) => (
                      <div key={`lang-${i}`} className="cv-item">
                        <p className="cv-item-line">
                          <span className="cv-strong">{l.name}</span>
                          {l.level && <span className="cv-item-sub"> — {l.level}</span>}
                        </p>
                      </div>
                    ))}
                  </section>
                )}
              </div>
            )}
          </div>

          {cv.gapNote && (
            <footer className="cv-gapnote">
              <p className="cv-gapnote-title">Ghi chú phát triển theo vị trí (targeted upskilling plan)</p>
              <p style={{ margin: 0 }}>{cv.gapNote}</p>
              <p className="cv-gapnote-foot">RESUFORGE SYSTEM GENERATED · CHỈ DỰA TRÊN DỮ LIỆU THẬT TRONG VÍ HỒ SƠ</p>
            </footer>
          )}
        </div>
      </article>
    </div>
  );
}
