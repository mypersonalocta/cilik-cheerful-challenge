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
- Any signed-in account is treated as a teacher; teachers can only edit/delete their own questions (RLS).
- Word (.docx) question import: browser converts the file with mammoth, a `requireSupabaseAuth` server fn sends the text to Lovable AI for structured extraction, and the teacher reviews drafts before the browser inserts them — keeps the AI key server-side and nothing is saved unreviewed.
- Question kinds are `pg` (one key in `answer`) and `mcma` (keys in `answers`, partial credit via questionPoints); `esai` is retired and excluded from exams but kept in the schema for old data.
- Student exam results are saved to `submissions` with the final score computed in the browser; the essay-grading UI only remains for legacy essay submissions.
- Results Excel export is built in the browser with exceljs (lazy-imported) from all filtered submissions; grouping/sorting lives in src/lib/export-nilai.ts so the sheet-per-class, names A–Z rule stays testable.
