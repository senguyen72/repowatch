# RepoWatch — Zyrelyx build spec (chuẩn bị ngày 04/12, build từ T7 05/12)

> Mục đích file này: để sáng mai (T7 05/12) bắt tay build ngay, không mất buổi sáng bàn thiết kế.
> Hạn nộp thật: **trưa CN 07/12 lúc 12:00 VN (07/12 05:00 UTC)** — kiểm live Devpost sáng 04/12.
> Giải: **$15.000 tiền mặt, CHỈ 1 người thắng (winner-take-all)** — về nhì cũng $0. 414 người đăng ký (kiểm live 04/12).

## 1. Yêu cầu thể lệ (kiểm live trang Devpost 04/12 ~14:07 VN)

- Build trong cửa sổ sprint **01–07/12/2026** — repo MỚI hoàn toàn, không tái nộp repo Kiroween.
- Phải có: **live deployment chạy được** + **source code sạch, public** + **video walkthrough** cho thấy hệ thống chạy thật + giải thích kiến trúc.
- Rubric: Technical Architecture 35% / Innovation 25% / Real-World Utility 25% / Demo Clarity 15%.
- Chấm 08–12/12, công bố 13/12. Không bắt buộc dùng Kiro (khác Kiroween) — stack tự chọn.
- Không chi tiền ở bước nào: LLM free-tier, Cloudflare free-tier, GitHub API public. Bước nào đòi thẻ thì dừng.

## 2. Sản phẩm (theo kế hoạch đã chốt với anh Se)

Agent giám sát repo GitHub công khai mà người dùng chọn: release mới, security advisory,
thay đổi đáng chú ý → chấm điểm mức độ liên quan → gửi digest + giải thích bằng LLM.

- **Người dùng thật:** dev theo dõi nhiều repo (dependency, tool, lib) và muốn biết cái nào
  đáng cập nhật ngay, cái nào chờ được — thay vì đọc từng release note.
- **Điểm khác biệt so với GitHub Watch mặc định:** chấm điểm + tóm tắt bằng LLM theo ngữ cảnh
  repo của chính người dùng (vd: repo này dùng trong production → security advisory nặng điểm hơn).

## 3. Kiến trúc (tái dùng stack PrizeRadar để làm nhanh)

```
User (web UI) ──> Cloudflare Worker (Hono, TypeScript)
                      ├─ GitHub REST API: /repos/{owner}/{repo}/releases, advisories, commits
                      ├─ Scoring: rule-based (loại thay đổi × mức độ × độ tươi) → 0–100
                      ├─ LLM explain: OpenRouter free-tier (fallback: template heuristic nếu không có key)
                      ├─ KV: watchlist + trạng thái đã xem (etag / last-checked)
                      └─ Cron trigger (Workers Cron): poll mỗi giờ, chỉ gọi API khi có thay đổi
Cloudflare Pages: UI tĩnh — thêm repo, xem digest, lọc theo điểm.
```

- **Polling tiết kiệm quota:** dùng ETag / `If-None-Match` + `since`; cache release đã xử lý trong KV.
  GitHub API không token chỉ 60 req/giờ — bắt buộc dùng token (PAT đã có sẵn, xem mục 5).
- **Scoring (đề xuất, chỉnh khi build):** security advisory +40; major release +25; breaking change
  trong notes +20; minor/patch +10/+5; repo không hoạt động >90 ngày −10; nhân hệ số "repo này
  đang dùng trong production" nếu user đánh dấu.
- **LLM explain:** 1 câu tóm tắt + 1 câu "nên làm gì" cho mỗi item điểm ≥ 60; batch nhiều item
  vào 1 call để tiết kiệm quota free-tier.

## 4. Lịch build (đã chốt với anh Se)

| Ngày | Việc | Xong khi |
|---|---|---|
| **T7 05/12** | Scaffold repo mới (public, MIT) + Worker + Pages; GitHub polling (releases + advisories) với ETag; UI thêm/xóa repo trong watchlist | Poll 3 repo mẫu, thay đổi hiện đúng trong UI |
| **CN 06/12** | Scoring + digest theo ngày/tuần; LLM explain + fallback heuristic; deploy live lên workers.dev; cron giờ | Digest mẫu chạy end-to-end trên live URL |
| **T2 07/12 sáng** | Quay video walkthrough (~2 phút, màn hình thật); README + giải thích kiến trúc; nộp Devpost **trước 12:00 trưa** | Submission Devpost hiện "Submitted" |

- **KHÔNG dùng Kiro cho RepoWatch (05/12, anh Se):** 4.000 credits bonus anh dùng để dev app khác rồi — build RepoWatch bằng tool thường (node/wrangler/OpenRouter free), không gọi kiro-cli. (Không bắt buộc dùng Kiro — stack tự chọn.)

## 5. Checklist nộp bài (Devpost)

- [ ] Repo GitHub public, có LICENSE (MIT) + README (kiến trúc, cách chạy, link live)
- [ ] App URL live chạy được (workers.dev / Pages)
- [ ] Video walkthrough public trên YouTube (tài khoản Google của anh Se), gắn vào submission
- [ ] Submission Devpost: mô tả + tech stack + "built during Dec 1–7 sprint"
- [ ] Repo GitHub public, không chứa tên/thông tin dự án nội bộ khác (luật bí mật 27/11)

## 6. Lưu ý / rủi ro

- **Token GitHub:** dùng PAT đã có sẵn của anh Se; KHÔNG commit token vào repo, chỉ để trong
  secret của Worker (`wrangler secret put`). Nếu PAT hết hạn thì tạo lại, không dùng token không phép.
- **Rate limit OpenRouter free-tier:** nếu hết quota thì fallback heuristic vẫn phải cho digest
  đầy đủ — demo không được phụ thuộc vào 1 call LLM.
- **Winner-take-all:** chỉ 1 giải nên demo rõ ràng + live URL chạy thật là phần quyết định;
  đừng sa đà thêm tính năng sau khi core đã chạy.
- **Sau khi nộp:** nếu còn sức mới tính AI Alignment (07–12/12, pool $2k) — quyết định sau, không làm trước.

---
*Nguồn: `KE-HOACH-HACKATHON-12-2026.md` §4 (ý tưởng + rubric + mốc); trang Devpost Zyrelyx kiểm live
04/12 ~14:07 VN (sprint 01–07/12, rubric 35/25/25/15, $15k 1 giải, chấm 08–12/12, công bố 13/12);
MEMORY.md (Kiro 4.000 credits hết 31/12, đã đổi xong 04/12 ~09:15; Zyrelyx đăng ký solo xong 04/12).*
