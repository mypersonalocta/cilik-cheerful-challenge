import { useState, useMemo } from "react";

export interface TeacherAssignmentItem {
  class_id: string;
  subject_id: string;
}

export function TeacherAssignmentPicker({
  classes,
  subjects,
  value,
  onChange,
}: {
  classes: { id: string; name: string }[];
  subjects: { id: string; name: string }[];
  value: TeacherAssignmentItem[];
  onChange: (next: TeacherAssignmentItem[]) => void;
}) {
  const [draftSubjectId, setDraftSubjectId] = useState<string>("");
  const [draftClassIds, setDraftClassIds] = useState<string[]>([]);

  // Kelompokkan penugasan berdasarkan mata pelajaran agar ringkas dan mudah dibaca
  const grouped = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const item of value) {
      const list = map.get(item.subject_id) || [];
      if (!list.includes(item.class_id)) list.push(item.class_id);
      map.set(item.subject_id, list);
    }
    return Array.from(map.entries()).map(([subjectId, classIds]) => ({
      subjectId,
      subjectName: subjects.find((s) => s.id === subjectId)?.name || subjectId,
      classes: classIds
        .map((cid) => classes.find((c) => c.id === cid))
        .filter(Boolean) as { id: string; name: string }[],
    }));
  }, [value, classes, subjects]);

  const handleAddAssignment = () => {
    const sid = draftSubjectId || subjects[0]?.id;
    if (!sid || draftClassIds.length === 0) return;

    const existing = new Set(value.map((v) => `${v.class_id}::${v.subject_id}`));
    const next = [...value];
    for (const cid of draftClassIds) {
      const key = `${cid}::${sid}`;
      if (!existing.has(key)) {
        next.push({ class_id: cid, subject_id: sid });
        existing.add(key);
      }
    }
    onChange(next);
    setDraftClassIds([]);
  };

  const handleRemovePair = (classId: string, subjectId: string) => {
    onChange(value.filter((v) => !(v.class_id === classId && v.subject_id === subjectId)));
  };

  const handleRemoveSubjectGroup = (subjectId: string) => {
    onChange(value.filter((v) => v.subject_id !== subjectId));
  };

  const activeDraftSubjectId = draftSubjectId || subjects[0]?.id || "";

  return (
    <div className="space-y-3 rounded-xl border border-border bg-background p-3">
      <div>
        <span className="text-xs font-bold text-foreground block">
          Penugasan Mapel & Kelas ({value.length} pasangan)
        </span>
        <p className="text-[11px] text-muted-foreground">
          Petakan secara ketat: pilih <b>Mapel</b> lalu centang <b>Kelas</b> yang diampu untuk mapel tersebut, kemudian klik <b>+ Tambah</b>.
        </p>
      </div>

      {/* Pemilih Mapel + Kelas */}
      <div className="space-y-2 rounded-xl border border-border/80 bg-muted/20 p-2.5">
        <label className="block text-[11px] font-semibold">
          Pilih Mata Pelajaran
          <select
            value={activeDraftSubjectId}
            onChange={(e) => setDraftSubjectId(e.target.value)}
            className="mt-1 w-full rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs font-semibold outline-none focus:border-ring"
          >
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>

        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-muted-foreground">
              Pilih Kelas untuk mapel ini:
            </span>
            <button
              type="button"
              onClick={() =>
                setDraftClassIds(
                  draftClassIds.length === classes.length ? [] : classes.map((c) => c.id)
                )
              }
              className="text-[11px] font-bold text-primary hover:underline"
            >
              {draftClassIds.length === classes.length ? "Batal Semua" : "Pilih Semua"}
            </button>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {classes.map((c) => {
              const checked = draftClassIds.includes(c.id);
              return (
                <label
                  key={c.id}
                  className={`flex items-center gap-1.5 rounded-lg border px-2 py-1 text-xs font-semibold cursor-pointer transition ${
                    checked
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border bg-card hover:bg-muted"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) =>
                      setDraftClassIds((prev) =>
                        e.target.checked ? [...prev, c.id] : prev.filter((id) => id !== c.id)
                      )
                    }
                    className="h-3.5 w-3.5 rounded accent-primary"
                  />
                  <span>{c.name}</span>
                </label>
              );
            })}
          </div>
        </div>

        <button
          type="button"
          disabled={!activeDraftSubjectId || draftClassIds.length === 0}
          onClick={handleAddAssignment}
          className="w-full rounded-xl bg-primary/15 border border-primary/40 py-1.5 text-xs font-bold text-primary hover:bg-primary/25 transition disabled:opacity-40"
        >
          + Tambah Penugasan ({draftClassIds.length} kelas)
        </button>
      </div>

      {/* Daftar Penugasan yang Sudah Dipetakan */}
      {grouped.length === 0 ? (
        <p className="text-[11px] text-muted-foreground italic text-center py-1">
          Belum ada penugasan. Guru tidak memiliki akses kelas/mapel sampai ditambahkan di atas.
        </p>
      ) : (
        <div className="space-y-1.5">
          {grouped.map((g) => (
            <div
              key={g.subjectId}
              className="rounded-xl border border-primary/25 bg-primary/5 px-2.5 py-2 space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-primary">{g.subjectName}</span>
                <button
                  type="button"
                  onClick={() => handleRemoveSubjectGroup(g.subjectId)}
                  className="text-[11px] font-semibold text-destructive hover:underline"
                >
                  Hapus Mapel
                </button>
              </div>
              <div className="flex flex-wrap gap-1">
                {g.classes.map((c) => (
                  <span
                    key={c.id}
                    className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2 py-0.5 text-[11px] font-semibold"
                  >
                    <span>Kelas {c.name}</span>
                    <button
                      type="button"
                      onClick={() => handleRemovePair(c.id, g.subjectId)}
                      className="text-destructive hover:font-black ml-0.5"
                      title={`Hapus Kelas ${c.name} dari ${g.subjectName}`}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

