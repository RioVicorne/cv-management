// TTL dữ liệu do LLM sinh ra (AGENTS.md hard constraint #3: cache/reuse khi profile & job
// không đổi). Match và roadmap độc lập về bảng nhưng cùng chính sách 7 ngày — trước đây
// hằng này bị khai báo rời rạc trong từng route.
export const MATCH_TTL_DAYS = 7;
export const ROADMAP_TTL_DAYS = 7;
