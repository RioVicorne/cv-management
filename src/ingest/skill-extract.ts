// Bóc tách kỹ năng từ văn bản JD bằng từ điển cố định (ADR-051).
//
// Nhu cầu: tag gốc của nguồn (RemoteOK trả "exec", "saas", "technical"…) quá
// chung chung để hiển thị và để prefilter đối chiếu. Yêu cầu thật nằm trong
// description. Cách rẻ và deterministic (hard constraint #3 — không đốt LLM
// cho việc enrichment hàng trăm job mỗi lần sync): quét text qua từ điển
// kỹ năng curated, match theo ranh giới từ, gộp vào tag nguồn khi upsert.
//
// Từ điển là dữ liệu chủ đích nghèo (tên chuẩn + alias viết thường). Thêm/bớt
// entry không cần đổi logic.

/** [tên chuẩn hiển thị, alias 1, alias 2, …] — alias gồm cả tên chuẩn. */
const SKILL_ENTRIES: ReadonlyArray<readonly string[]> = [
  // Ngôn ngữ lập trình
  ['JavaScript', 'javascript', 'js', 'es6'],
  ['TypeScript', 'typescript'],
  ['Python', 'python'],
  ['Go', 'golang'],
  ['Rust', 'rust'],
  ['Java', 'java'],
  ['Kotlin', 'kotlin'],
  ['Swift', 'swift'],
  ['PHP', 'php'],
  ['Ruby', 'ruby'],
  ['C++', 'c++'],
  ['C#', 'c#'],
  ['Scala', 'scala'],
  ['Dart', 'dart'],
  ['SQL', 'sql'],
  ['HTML', 'html'],
  ['CSS', 'css'],
  // Frontend
  ['React', 'react', 'react.js', 'reactjs', 'react js'],
  ['Next.js', 'next.js', 'nextjs'],
  ['Vue', 'vue', 'vue.js', 'vuejs'],
  ['Angular', 'angular'],
  ['Svelte', 'svelte'],
  ['Tailwind CSS', 'tailwind', 'tailwindcss'],
  ['Sass/SCSS', 'sass', 'scss'],
  ['Bootstrap', 'bootstrap'],
  ['jQuery', 'jquery'],
  ['Redux', 'redux'],
  ['WordPress', 'wordpress'],
  // Backend / API
  ['Node.js', 'node.js', 'nodejs', 'node'],
  ['Express', 'express'],
  ['NestJS', 'nestjs'],
  ['Django', 'django'],
  ['Flask', 'flask'],
  ['FastAPI', 'fastapi'],
  ['Laravel', 'laravel'],
  ['Ruby on Rails', 'ruby on rails', 'rails', 'ruby/rails', 'ror'],
  ['Spring Boot', 'spring boot', 'spring'],
  ['.NET', '.net', 'dotnet', 'asp.net'],
  ['GraphQL', 'graphql'],
  ['REST API', 'rest api', 'restful api', 'rest apis'],
  ['WebSocket', 'websocket', 'websockets'],
  ['Microservices', 'microservices', 'microservice', 'micro services', 'micro-services'],
  // Mobile
  ['React Native', 'react native'],
  ['Flutter', 'flutter'],
  ['Android', 'android'],
  ['iOS', 'ios'],
  // Database
  ['PostgreSQL', 'postgresql', 'postgres'],
  ['MySQL', 'mysql'],
  ['MongoDB', 'mongodb'],
  ['Redis', 'redis'],
  ['SQLite', 'sqlite'],
  ['Elasticsearch', 'elasticsearch'],
  ['Firebase', 'firebase'],
  ['Supabase', 'supabase'],
  ['DynamoDB', 'dynamodb'],
  // Cloud / DevOps
  ['AWS', 'aws', 'amazon web services'],
  ['GCP', 'gcp', 'google cloud'],
  ['Azure', 'azure'],
  ['Docker', 'docker'],
  ['Kubernetes', 'kubernetes', 'k8s'],
  ['Terraform', 'terraform'],
  ['CI/CD', 'ci/cd', 'cicd'],
  ['Jenkins', 'jenkins'],
  ['GitHub Actions', 'github actions'],
  ['Linux', 'linux', 'linux/unix'],
  ['Bash', 'bash', 'shell scripting'],
  ['Nginx', 'nginx'],
  ['Git', 'git'],
  ['DevOps', 'devops'],
  ['Cybersecurity', 'cybersecurity', 'cyber security', 'information security'],
  ['Penetration Testing', 'penetration testing', 'pentesting'],
  // Data / AI
  ['Machine Learning', 'machine learning', 'ml'],
  ['Deep Learning', 'deep learning'],
  ['NLP', 'nlp', 'natural language processing'],
  ['TensorFlow', 'tensorflow'],
  ['PyTorch', 'pytorch'],
  ['scikit-learn', 'scikit-learn', 'sklearn'],
  ['Pandas', 'pandas'],
  ['NumPy', 'numpy'],
  ['LLM', 'llm', 'large language models', 'generative ai', 'genai'],
  ['Prompt Engineering', 'prompt engineering'],
  ['OpenAI API', 'openai api', 'openai'],
  ['LangChain', 'langchain'],
  ['Data Analysis', 'data analysis', 'data analytics'],
  ['Excel', 'excel'],
  ['Tableau', 'tableau'],
  ['Power BI', 'power bi', 'powerbi'],
  ['Apache Spark', 'apache spark', 'spark'],
  ['Airflow', 'airflow'],
  ['dbt', 'dbt'],
  ['Snowflake', 'snowflake'],
  ['ETL', 'etl'],
  // Thiết kế
  ['Figma', 'figma'],
  ['Sketch', 'sketch'],
  ['Adobe Photoshop', 'photoshop', 'adobe photoshop'],
  ['Adobe Illustrator', 'illustrator', 'adobe illustrator'],
  ['Adobe XD', 'adobe xd'],
  ['Canva', 'canva'],
  ['UI Design', 'ui design', 'ui'],
  ['UX Design', 'ux design', 'ux'],
  ['Design Systems', 'design systems', 'design system'],
  ['Wireframing', 'wireframing', 'wireframe', 'wireframes'],
  ['Prototyping', 'prototyping', 'prototype', 'prototypes'],
  ['User Research', 'user research'],
  ['Video Editing', 'video editing', 'video editor'],
  // Marketing / Sales / Ops
  ['SEO', 'seo'],
  ['SEM', 'sem'],
  ['Content Marketing', 'content marketing'],
  ['Email Marketing', 'email marketing'],
  ['Social Media Marketing', 'social media marketing'],
  ['Copywriting', 'copywriting'],
  ['Google Analytics', 'google analytics', 'ga4'],
  ['Google Ads', 'google ads', 'adwords'],
  ['Meta Ads', 'facebook ads', 'meta ads', 'instagram ads'],
  ['CRM', 'crm'],
  ['HubSpot', 'hubspot'],
  ['Salesforce', 'salesforce'],
  ['Zendesk', 'zendesk'],
  ['SAP', 'sap'],
  ['ERP', 'erp'],
  ['Stripe', 'stripe'],
  ['Shopify', 'shopify'],
  ['WooCommerce', 'woocommerce'],
  ['Webflow', 'webflow'],
  ['Project Management', 'project management', 'quản lý dự án'],
  ['Product Management', 'product management'],
  ['Agile/Scrum', 'agile', 'scrum'],
  ['Kanban', 'kanban'],
  ['Jira', 'jira'],
  ['Customer Support', 'customer support', 'customer service'],
  ['Customer Success', 'customer success'],
  ['Sales', 'sales'],
  ['Business Development', 'business development', 'bizdev'],
  ['Lead Generation', 'lead generation'],
  ['Account Management', 'account management'],
  ['Negotiation', 'negotiation'],
  ['Accounting', 'accounting'],
  ['Financial Analysis', 'financial analysis'],
  ['Budgeting', 'budgeting'],
  ['Invoicing', 'invoicing'],
  ['QuickBooks', 'quickbooks'],
  ['Market Research', 'market research'],
  ['English', 'english', 'tiếng anh'],
  ['Translation', 'translation', 'translating'],
  ['Data Entry', 'data entry'],
  // Kỹ năng mềm
  ['Leadership', 'leadership'],
  ['Communication', 'communication'],
  ['Problem Solving', 'problem solving'],
  ['Time Management', 'time management'],
  ['Teamwork', 'teamwork'],
  ['Research', 'research'],
];

/**
 * Ranh giới "từ" cho kỹ năng: ký tự ngay trước/sau không được là chữ-số hay
 * `+ #` (cần cho c++, c#); riêng phía TRƯỚC còn cấm `.` để không khớp `js`
 * trong `node.js` — nhưng phía SAU phải cho phép `.` vì kỹ năng đứng trước
 * dấu chấm câu ("…with AWS.") là match hợp lệ. Regex thuần `\b` sai với các
 * ký tự này. Lookbehind được V8 (Workers + Node) hỗ trợ.
 */
const BEFORE_CLASS = 'a-z0-9+#.';
const AFTER_CLASS = 'a-z0-9+#';

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

interface CompiledSkill {
  name: string;
  key: string; // lowercase tên chuẩn
  aliasToCanonical: Map<string, string>; // alias (lowercase) → key
  re: RegExp;
}

const COMPILED: CompiledSkill[] = SKILL_ENTRIES.map(([name, ...aliases]) => {
  const key = name.toLowerCase();
  const aliasToCanonical = new Map<string, string>();
  const variants = [key, ...aliases.map((a) => a.trim().toLowerCase()).filter(Boolean)];
  for (const alias of variants) aliasToCanonical.set(alias, key);
  const alternation = variants.map(escapeRegExp).join('|');
  return {
    name,
    key,
    aliasToCanonical,
    re: new RegExp(`(?<![${BEFORE_CLASS}])(?:${alternation})(?![${AFTER_CLASS}])`, 'i'),
  };
});

/** Alias (lowercase) → key tên chuẩn, gộp toàn bộ từ điển — tra 1 lần O(1). */
const ALIAS_INDEX: Map<string, string> = new Map(
  COMPILED.map((skill) => [...skill.aliasToCanonical.entries()]).flat()
);

/** Số kỹ năng tối đa lưu vào skills_json sau khi gộp (chống wall-of-chips). */
export const MAX_JOB_SKILLS = 30;

/** Trả về tên chuẩn các kỹ năng trong từ điển xuất hiện trong text. */
export function extractSkillsFromText(text: string): string[] {
  if (!text) return [];
  const found: string[] = [];
  const seen = new Set<string>();
  for (const skill of COMPILED) {
    if (seen.has(skill.key)) continue;
    if (skill.re.test(text)) {
      seen.add(skill.key);
      found.push(skill.name);
    }
  }
  return found;
}

/**
 * Gộp tag nguồn + kỹ năng bóc từ text (description + title). Tag nguồn giữ
 * nguyên thứ tự/phông gốc; tag trùng alias của kỹ năng trong từ điển (vd
 * "golang" ↔ "Go") được coi trùng để không lặp ý.
 */
export function enrichJobSkills(sourceSkills: ReadonlyArray<string>, text: string): string[] {
  const seen = new Set<string>();
  const merged: string[] = [];
  for (const raw of sourceSkills) {
    if (merged.length >= MAX_JOB_SKILLS) break;
    const tag = String(raw).trim();
    if (!tag) continue;
    const tagKey = tag.toLowerCase();
    if (seen.has(tagKey)) continue;
    seen.add(tagKey);
    // tag nguồn khớp alias nào đó → chặn luôn tên chuẩn tương ứng
    const canonical = ALIAS_INDEX.get(tagKey);
    if (canonical) seen.add(canonical);
    merged.push(tag);
  }
  for (const name of extractSkillsFromText(text)) {
    if (merged.length >= MAX_JOB_SKILLS) break;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(name);
  }
  return merged;
}
