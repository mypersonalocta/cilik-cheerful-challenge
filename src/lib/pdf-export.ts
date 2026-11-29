import { formatIdDateTime } from "@/lib/date-format";

export interface StudentReviewData {
  session: any;
  questions: any[];
  answers: Record<string, any>;
  essayScores?: Record<string, number | null>;
}

function escapeHtml(str: string | null | undefined): string {
  if (!str) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

export function generateStudentReportHtml(data: StudentReviewData): string {
  const { session, questions, answers, essayScores = {} } = data;
  const student = session.students || {
    name: session.student_name_snapshot || "Siswa Dihapus",
    nis: session.student_nis_snapshot || "-",
  };
  const sched = session.exam_schedules || {};
  const subjectName = sched.subjects?.name || sched.subject_id || session.subject_name_snapshot || session.subject_id || "Ujian";
  const className = student.classes?.name || session.class_name_snapshot || student.class_id || "-";
  const finalScore = session.final_score != null ? session.final_score : "Belum Dinilai";
  const mcCorrect = session.mc_correct ?? 0;
  const mcTotal = session.mc_total ?? 0;
  const finishedAtStr = formatIdDateTime(session.finished_at);

  let totalBenar = 0;
  let totalSalah = 0;
  let totalParsial = 0;
  let totalKosong = 0;

  const questionsHtml = questions
    .map((q, idx) => {
      const studentAns = answers[q.id];
      const isPG = q.kind === "pg";
      const isMC = q.kind === "mc";
      const isKategori = q.kind === "kategori";
      const isEsai = q.kind === "esai";

      let badgeHtml = "";
      let cardBorderColor = "#e2e8f0";
      let cardBg = "#ffffff";

      if (isPG) {
        const isAnswered = studentAns !== undefined && studentAns !== null && studentAns !== "";
        const isCorrect = isAnswered && Number(studentAns) === Number(q.answer);
        if (!isAnswered) {
          totalKosong++;
          badgeHtml = '<span class="badge badge-amber">— Tidak Dijawab</span>';
          cardBorderColor = "#f59e0b";
          cardBg = "#fffbeb";
        } else if (isCorrect) {
          totalBenar++;
          badgeHtml = '<span class="badge badge-green">✓ Benar</span>';
          cardBorderColor = "#10b981";
          cardBg = "#f0fdf4";
        } else {
          totalSalah++;
          badgeHtml = '<span class="badge badge-red">✕ Salah</span>';
          cardBorderColor = "#ef4444";
          cardBg = "#fef2f2";
        }
      } else if (isMC) {
        const isAnswered = Array.isArray(studentAns) && studentAns.length > 0;
        if (!isAnswered) {
          totalKosong++;
          badgeHtml = '<span class="badge badge-amber">— Tidak Dijawab</span>';
          cardBorderColor = "#f59e0b";
          cardBg = "#fffbeb";
        } else if (Array.isArray(q.answers) && q.answers.length > 0) {
          const studentSet = new Set(studentAns.map((n: any) => Number(n)));
          const keySet = new Set(q.answers.map((n: any) => Number(n)));
          let correctPicks = 0;
          let wrongPicks = 0;
          studentSet.forEach((val) => {
            if (keySet.has(val)) correctPicks += 1;
            else wrongPicks += 1;
          });
          const netPicks = Math.max(0, correctPicks - wrongPicks);
          const earned = netPicks / keySet.size;

          if (earned >= 0.999 && studentSet.size === keySet.size) {
            totalBenar++;
            badgeHtml = '<span class="badge badge-green">✓ Benar</span>';
            cardBorderColor = "#10b981";
            cardBg = "#f0fdf4";
          } else if (earned > 0) {
            totalParsial++;
            badgeHtml = `<span class="badge badge-blue">◑ Sebagian Benar (${correctPicks}/${keySet.size})</span>`;
            cardBorderColor = "#3b82f6";
            cardBg = "#eff6ff";
          } else {
            totalSalah++;
            badgeHtml = '<span class="badge badge-red">✕ Salah</span>';
            cardBorderColor = "#ef4444";
            cardBg = "#fef2f2";
          }
        } else {
          totalSalah++;
          badgeHtml = '<span class="badge badge-red">✕ Salah</span>';
          cardBorderColor = "#ef4444";
          cardBg = "#fef2f2";
        }
      } else if (isKategori) {
        const totalKat = Array.isArray(q.options) ? q.options.length : 0;
        const hasAns = Array.isArray(studentAns) && studentAns.some((x: any) => x !== null && x !== -1 && x !== undefined);
        if (!hasAns) {
          totalKosong++;
          badgeHtml = '<span class="badge badge-amber">— Tidak Dijawab</span>';
          cardBorderColor = "#f59e0b";
          cardBg = "#fffbeb";
        } else if (Array.isArray(q.answers) && q.answers.length > 0) {
          let correctCount = 0;
          for (let i = 0; i < q.answers.length; i++) {
            const choice = studentAns[i];
            if (choice !== undefined && choice !== null && Number(choice) === Number(q.answers[i])) {
              correctCount++;
            }
          }
          if (correctCount === totalKat && totalKat > 0) {
            totalBenar++;
            badgeHtml = `<span class="badge badge-green">✓ Benar (${correctCount}/${totalKat})</span>`;
            cardBorderColor = "#10b981";
            cardBg = "#f0fdf4";
          } else if (correctCount > 0) {
            totalParsial++;
            badgeHtml = `<span class="badge badge-blue">◑ Sebagian Benar (${correctCount}/${totalKat})</span>`;
            cardBorderColor = "#3b82f6";
            cardBg = "#eff6ff";
          } else {
            totalSalah++;
            badgeHtml = `<span class="badge badge-red">✕ Salah (${correctCount}/${totalKat})</span>`;
            cardBorderColor = "#ef4444";
            cardBg = "#fef2f2";
          }
        } else {
          totalSalah++;
          badgeHtml = '<span class="badge badge-red">✕ Salah</span>';
          cardBorderColor = "#ef4444";
          cardBg = "#fef2f2";
        }
      } else if (isEsai) {
        const score = essayScores[q.id];
        badgeHtml = `<span class="badge badge-gray">${score != null ? `Nilai: ${score}/100` : "Menunggu Penilaian"}</span>`;
      }

      let optionsHtml = "";
      if ((isPG || isMC) && Array.isArray(q.options)) {
        optionsHtml = `
          <div class="options-list">
            ${q.options
              .map((optText: string, optIdx: number) => {
                const optLetter = String.fromCharCode(65 + optIdx);
                const isSelected = isPG
                  ? studentAns !== undefined && Number(studentAns) === optIdx
                  : Array.isArray(studentAns) && studentAns.map(Number).includes(optIdx);
                const isKey = isPG
                  ? q.answer !== undefined && Number(q.answer) === optIdx
                  : Array.isArray(q.answers) && q.answers.map(Number).includes(optIdx);

                let optClass = "option-item";
                let tag = "";
                if (isKey) {
                  optClass += " option-key";
                  tag = isSelected ? " (Kunci Jawaban &amp; Pilihan Siswa ✓)" : " (Kunci Jawaban Benar)";
                } else if (isSelected) {
                  optClass += " option-wrong-selected";
                  tag = " (Pilihan Siswa yang Salah ✕)";
                }

                return `
                  <div class="${optClass}">
                    <span class="opt-label">${optLetter}.</span>
                    <span class="opt-text">${escapeHtml(optText)}<b>${tag}</b></span>
                  </div>
                `;
              })
              .join("")}
          </div>
        `;
      } else if (isKategori && Array.isArray(q.options)) {
        const cats = q.categories || ["Benar", "Salah"];
        optionsHtml = `
          <div style="margin-top: 8px; overflow-x: auto;">
            <table style="width: 100%; border-collapse: collapse; font-size: 11px; border: 1px solid #cbd5e1;">
              <thead>
                <tr style="background-color: #f1f5f9; border-bottom: 1px solid #cbd5e1; text-align: left;">
                  <th style="padding: 6px; width: 28px; text-align: center;">No</th>
                  <th style="padding: 6px;">Pernyataan</th>
                  <th style="padding: 6px; text-align: center; width: 90px;">Pilihan Siswa</th>
                  <th style="padding: 6px; text-align: center; width: 90px;">Kunci Benar</th>
                  <th style="padding: 6px; text-align: center; width: 60px;">Status</th>
                </tr>
              </thead>
              <tbody>
                ${q.options
                  .map((stmt: string, sIdx: number) => {
                    const studentChoiceIdx = Array.isArray(studentAns) ? studentAns[sIdx] : -1;
                    const keyChoiceIdx = Array.isArray(q.answers) ? q.answers[sIdx] : -1;
                    const studentChoiceText = studentChoiceIdx >= 0 && studentChoiceIdx < cats.length ? cats[studentChoiceIdx] : "—";
                    const keyChoiceText = keyChoiceIdx >= 0 && keyChoiceIdx < cats.length ? cats[keyChoiceIdx] : "—";
                    const isRowCorrect = studentChoiceIdx !== -1 && studentChoiceIdx === keyChoiceIdx;
                    const rowBg = isRowCorrect ? "#f0fdf4" : studentChoiceIdx === -1 ? "#ffffff" : "#fef2f2";
                    const statusText = studentChoiceIdx === -1 ? '<span style="color:#f59e0b;font-weight:bold;">Kosong</span>' : isRowCorrect ? '<span style="color:#10b981;font-weight:bold;">✓ Benar</span>' : '<span style="color:#ef4444;font-weight:bold;">✕ Salah</span>';

                    return `
                      <tr style="background-color: ${rowBg}; border-bottom: 1px solid #e2e8f0;">
                        <td style="padding: 6px; text-align: center; color: #64748b;">${sIdx + 1}</td>
                        <td style="padding: 6px;">${escapeHtml(stmt)}</td>
                        <td style="padding: 6px; text-align: center; font-weight: bold;">${escapeHtml(studentChoiceText)}</td>
                        <td style="padding: 6px; text-align: center; font-weight: bold; color: #166534;">${escapeHtml(keyChoiceText)}</td>
                        <td style="padding: 6px; text-align: center;">${statusText}</td>
                      </tr>
                    `;
                  })
                  .join("")}
              </tbody>
            </table>
          </div>
        `;
      } else if (isEsai) {
        optionsHtml = `
          <div class="essay-box">
            <div class="essay-header">Jawaban Siswa:</div>
            <div class="essay-body">${escapeHtml(studentAns) || "<em>(Siswa tidak menjawab)</em>"}</div>
          </div>
        `;
      }

      const imgHtml = q.image_url
        ? `<div class="question-image"><img src="${escapeHtml(q.image_url)}" alt="Lampiran Soal" /></div>`
        : "";

      return `
        <div class="question-card" style="border-left-color: ${cardBorderColor}; background-color: ${cardBg};">
          <div class="question-header">
            <span class="q-num">Nomor ${idx + 1} (${isPG ? "Pilihan Ganda" : isMC ? "Multiple Choice" : isKategori ? "Kategori" : "Esai"})</span>
            ${badgeHtml}
          </div>
          <div class="question-text">${escapeHtml(q.question)}</div>
          ${imgHtml}
          ${optionsHtml}
        </div>
      `;
    })
    .join("");

  return `
    <div class="student-page">
      <div class="kop-surat">
        <h2 class="title">LEMBAR HASIL PEKERJAAN SISWA</h2>
        <p class="subtitle">Platform Evaluasi &amp; Ujian Siswa Sekolah Dasar</p>
      </div>

      <div class="info-grid">
        <table class="info-table">
          <tr>
            <td class="lbl">Nama Siswa</td>
            <td class="sep">:</td>
            <td class="val"><strong>${escapeHtml(student.name || "-")}</strong></td>
            <td class="lbl">Mata Pelajaran</td>
            <td class="sep">:</td>
            <td class="val"><strong>${escapeHtml(subjectName)}</strong></td>
          </tr>
          <tr>
            <td class="lbl">NIS</td>
            <td class="sep">:</td>
            <td class="val">${escapeHtml(student.nis || "-")}</td>
            <td class="lbl">Kelas</td>
            <td class="sep">:</td>
            <td class="val">Kelas ${escapeHtml(className)}</td>
          </tr>
          <tr>
            <td class="lbl">Waktu Selesai</td>
            <td class="sep">:</td>
            <td class="val">${finishedAtStr}</td>
            <td class="lbl">Nilai Akhir</td>
            <td class="sep">:</td>
            <td class="val"><strong class="score-tag">${finalScore}</strong></td>
          </tr>
        </table>
      </div>

      <div class="summary-chips">
        <div class="chip chip-green">Benar: ${totalBenar}</div>
        ${totalParsial > 0 ? `<div class="chip chip-blue">Parsial: ${totalParsial}</div>` : ""}
        <div class="chip chip-red">Salah: ${totalSalah}</div>
        ${totalKosong > 0 ? `<div class="chip chip-amber">Kosong: ${totalKosong}</div>` : ""}
        <div class="chip chip-gray">Total Soal: ${questions.length}</div>
        ${mcTotal > 0 ? `<div class="chip chip-gray">Skor PG: ${mcCorrect} / ${mcTotal}</div>` : ""}
      </div>

      <div class="questions-container">
        ${questionsHtml}
      </div>
    </div>
  `;
}

/**
 * Mencetak dokumen PDF dengan membuka jendela cetak browser
 */
export function printPdfDocument(title: string, bodyContent: string) {
  const printWindow = window.open("", "_blank");
  if (!printWindow) {
    alert("Popup diblokir oleh browser. Izinkan popup untuk mengunduh/mencetak dokumen PDF.");
    return;
  }

  const html = `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 15mm 15mm 15mm 15mm;
    }
    * {
      box-sizing: border-box;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
    }
    body {
      color: #1e293b;
      background: #ffffff;
      margin: 0;
      padding: 0;
      font-size: 11pt;
      line-height: 1.4;
    }
    .student-page {
      page-break-after: always;
      padding-bottom: 20px;
    }
    .student-page:last-child {
      page-break-after: auto;
    }
    .kop-surat {
      text-align: center;
      border-bottom: 2px solid #0f172a;
      padding-bottom: 8px;
      margin-bottom: 12px;
    }
    .kop-surat .title {
      font-size: 14pt;
      font-weight: 800;
      margin: 0 0 2px 0;
      text-transform: uppercase;
      letter-spacing: 0.5px;
    }
    .kop-surat .subtitle {
      font-size: 9pt;
      color: #64748b;
      margin: 0;
    }
    .info-table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 12px;
      font-size: 10pt;
    }
    .info-table td {
      padding: 3px 2px;
      vertical-align: top;
    }
    .info-table .lbl {
      width: 14%;
      color: #475569;
    }
    .info-table .sep {
      width: 2%;
      text-align: center;
    }
    .info-table .val {
      width: 34%;
    }
    .score-tag {
      font-size: 12pt;
      color: #2563eb;
    }
    .summary-chips {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-bottom: 14px;
      padding: 6px 10px;
      background-color: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 8px;
    }
    .chip {
      font-size: 8.5pt;
      font-weight: 700;
      padding: 2px 8px;
      border-radius: 6px;
    }
    .chip-green { background: #dcfce7; color: #166534; }
    .chip-blue  { background: #e0f2fe; color: #0369a1; }
    .chip-red   { background: #fee2e2; color: #991b1b; }
    .chip-amber { background: #fef3c7; color: #92400e; }
    .chip-gray  { background: #f1f5f9; color: #334155; }

    .questions-container {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .question-card {
      border: 1px solid #cbd5e1;
      border-left-width: 4px;
      border-radius: 8px;
      padding: 8px 12px;
      page-break-inside: avoid;
    }
    .question-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 5px;
      border-bottom: 1px dashed #cbd5e1;
      padding-bottom: 4px;
    }
    .q-num {
      font-weight: 700;
      font-size: 9.5pt;
    }
    .badge {
      font-size: 8pt;
      font-weight: 700;
      padding: 1.5px 6px;
      border-radius: 4px;
    }
    .badge-green { background: #16a34a; color: #ffffff; }
    .badge-blue  { background: #0284c7; color: #ffffff; }
    .badge-red   { background: #dc2626; color: #ffffff; }
    .badge-amber { background: #d97706; color: #ffffff; }
    .badge-gray  { background: #475569; color: #ffffff; }

    .question-text {
      font-size: 10pt;
      margin-bottom: 6px;
      white-space: pre-wrap;
    }
    .question-image {
      text-align: center;
      margin: 6px 0;
    }
    .question-image img {
      max-height: 140px;
      max-width: 100%;
      border-radius: 4px;
      border: 1px solid #e2e8f0;
    }
    .options-list {
      display: flex;
      flex-direction: column;
      gap: 3px;
      margin-top: 4px;
    }
    .option-item {
      display: flex;
      gap: 6px;
      font-size: 9pt;
      padding: 2.5px 6px;
      border-radius: 4px;
      border: 1px solid transparent;
    }
    .option-key {
      background-color: #dcfce7;
      border-color: #86efac;
      color: #14532d;
      font-weight: 600;
    }
    .option-wrong-selected {
      background-color: #fee2e2;
      border-color: #fca5a5;
      color: #7f1d1d;
      text-decoration: line-through;
    }
    .opt-label {
      font-weight: 700;
      min-width: 14px;
    }
    .essay-box {
      margin-top: 6px;
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      background: #f8fafc;
      padding: 6px 8px;
    }
    .essay-header {
      font-size: 8.5pt;
      font-weight: 700;
      color: #64748b;
      margin-bottom: 2px;
    }
    .essay-body {
      font-size: 9.5pt;
      white-space: pre-wrap;
      color: #0f172a;
    }

    @media print {
      body {
        -webkit-print-color-adjust: exact;
        print-color-adjust: exact;
      }
      .no-print {
        display: none !important;
      }
    }
  </style>
</head>
<body>
  <div class="no-print" style="padding: 12px; background: #e0f2fe; text-align: center; border-bottom: 1px solid #bae6fd; font-size: 10pt; font-weight: 600; color: #0369a1;">
    Petunjuk: Pada jendela cetak yang muncul, pilih <strong>"Save as PDF" (Simpan sebagai PDF)</strong> untuk mengunduh berkas.
  </div>
  ${bodyContent}
  <script>
    window.onload = function() {
      setTimeout(function() {
        window.print();
      }, 500);
    };
  </script>
</body>
</html>`;

  printWindow.document.open();
  printWindow.document.write(html);
  printWindow.document.close();
}

