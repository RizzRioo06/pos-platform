# Hosting options for the visitor demo

This research concerns private per-visitor hosting. For the implemented shared protected
hosting trial and the owner's same-VPS proposal, use [HOSTING_READY.md](HOSTING_READY.md).

Reviewed December 13, 2026. No provider is selected and no external resources were created.
These are candidates for a hosted adapter, not deployment instructions for the local allocator.

| Candidate | Verified current limits | Implication for this product |
| --- | --- | --- |
| Render Free | Web services sleep after 15 idle minutes, lose local files on restart/sleep, cannot attach persistent disks; free PostgreSQL is limited to one instance per workspace and expires after 30 days. | Inference: it cannot host our current durable journal/uploads/cleanup model unchanged. Useful for a short preview after moving lifecycle state and uploads elsewhere. [Official free-instance documentation](https://render.com/docs/free). |
| Neon Free | 100 projects, 10 branches/project, 100 CU-hours/project/month, 1 GB PostgreSQL storage/project (20 GB total), 5 GB public transfer/project; mandatory scale-to-zero after five idle minutes. | Inference: a promising database candidate for a small visitor pool, with provisioning quotas and active-connection costs measured first. It still needs app/Socket.IO hosting and upload storage. [Official plans](https://neon.com/docs/introduction/plans). |
| Supabase Free | Two active free projects; 500 MB database/project; free projects may pause after a week of low activity. | Inference: a small fixed workspace pool may fit, but project-per-visitor provisioning is constrained by the free project count. It does not remove the need for app supervision and lifecycle routing. [Official billing limits](https://supabase.com/docs/guides/platform/billing-on-supabase), [pricing](https://supabase.com/pricing), [pausing](https://supabase.com/docs/guides/platform/free-project-pausing). |

Neon's managed role model differs from standalone PostgreSQL: Console/API-created roles receive
administrative membership by default, while SQL-created roles have basic privileges. Hosted
provisioning must explicitly enforce least privilege and test cross-workspace access; do not
copy our local administrative SQL unchanged. [Official role documentation](https://neon.com/docs/manage/roles).

Render exposes a web service through one public HTTP port and requires a public bind; our local
launcher and per-workspace ports need a routing/supervision adapter before that deployment.
[Official web-service requirements](https://render.com/docs/web-services).

My proposed next decision is between a provider-managed database plus a separate persistent
app host, or a new dedicated product server/VM running a bounded visitor pool. Both require
isolated product infrastructure, HTTPS routing, cleanup monitoring and measured resource use.
A free database does not make the whole persistent POS demo free. There is no verified complete
zero-cost hosted stack in this milestone, and no commercial subscription is needed for local use.

Before choosing: agree on region/latency, monthly budget (including whether paid app hosting is
acceptable), expected simultaneous visitors, storage allowance and uptime expectations. Recheck
provider limits when provisioning. Do not reuse the client VPS, domains, services or databases.
