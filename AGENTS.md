<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

- Exam questions live in the `questions` table (per grade + room A–D + subject; each room has its own questions); submissions also record the room so results can be filtered; the student page falls back to built-in samples in src/lib/exam.ts when none exist, so the exam always works.
- Teacher access comes from a `teacher` row in `public.user_roles` (checked via `has_role` in RLS), not from merely signing in — open sign-up must not expose results or answer keys; teachers can only edit/delete their own questions.
- Question import (Word .docx or PDF): browser converts .docx to text with mammoth, PDFs go to the AI as a file (their Arabic text layer is often scrambled, so the prompt makes the model read the page visually); a `requireSupabaseAuth` server fn calls Lovable AI for structured extraction, and the teacher reviews drafts before the browser inserts them — keeps the AI key server-side and nothing is saved unreviewed.
- Question kinds are `pg` (one key in `answer`) and `mcma` (keys in `answers`, partial credit via questionPoints); `esai` is retired and excluded from exams but kept in the schema for old data.
- Students never read `questions` directly: public server fns in src/lib/exam.functions.ts send questions without answer keys and score + save the submission server-side, so keys never reach the browser; the essay-grading UI only remains for legacy essay submissions.
- Results Excel export is built in the browser with exceljs (lazy-imported) from all filtered submissions; grouping/sorting lives in src/lib/export-nilai.ts so the sheet-per-class, names A–Z rule stays testable.
- Question pictures live in the private `question-images` bucket (workspace blocks public buckets); `questions.image_url` / `option_images` store storage paths, teachers view them via signed URLs and `loadExam` signs links for students server-side.
- Arabic text is rendered through `RichText` (src/lib/arabic.ts splits Arabic runs) so mixed Indonesian/Arabic lines show RTL in the Arabic font without per-question settings.
- Teacher accounts: sign-up creates a `teacher_requests` row (trigger on auth.users); only admins approve/reject via the `review_teacher_request` security-definer function, which grants/removes the teacher role — keeps role writes out of the browser. `TeacherGate` shows non-teachers their waiting/rejected status.
