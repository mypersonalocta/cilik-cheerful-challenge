import { useRef, useState, useEffect } from "react";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { extractQuestionsFromWord } from "@/lib/import-soal.functions";
import { htmlToMarkedText, isDraftReady, convertDocxOmmlToText, normalizeExtractedArabicText, MAX_DOC_CHARS, type DraftQuestion, type ImportKind } from "@/lib/import-soal";
import { ImageUploader, processImageFile } from "@/components/ImageUploader";
import { Progress } from "@/components/ui/progress";
import { MathEditable } from "@/components/MathEditable";

const input = "w-full rounded-xl border-2 border-input bg-background px-3 py-2 outline-none focus:border-ring";
const chip = (on: boolean) => `rounded-xl border-2 px-3 py-2 text-sm font-semibold ${on ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card"}`;
const letter = (i: number) => String.fromCharCode(65 + i);

export function WordImport({
  classId,
  className,
  subjectId,
  subjectName,
  availableClasses,
  externalTargetClassIds,
  essayEnabled = true,
  onSaved,
}: {
  classId: string;
  className: string;
  subjectId: string;
  subjectName: string;
  availableClasses?: { id: string; name: string }[];
  externalTargetClassIds?: string[];
  essayEnabled?: boolean;
  onSaved: () => void;
}) {
  const extract = useServerFn(extractQuestionsFromWord);
  const fileRef = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState<ImportKind>("pg");
  const [busy, setBusy] = useState<"read" | "save" | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [fileName, setFileName] = useState("");
  const [drafts, setDrafts] = useState<DraftQuestion[] | null>(null);
  const [draftKind, setDraftKind] = useState<ImportKind>("pg");
  const [progress, setProgress] = useState(0);
  const [progressStage, setProgressStage] = useState("");
  const [targetClassIds, setTargetClassIds] = useState<string[]>([classId]);

  useEffect(() => {
    setTargetClassIds([classId]);
  }, [classId]);

  const toggleTargetClass = (id: string) => {
    setTargetClassIds((prev) => {
      if (prev.includes(id)) {
        if (prev.length <= 1) return prev; // Minimal 1 kelas tetap terpilih
        return prev.filter((c) => c !== id);
      }
      return [...prev, id];
    });
  };

  useEffect(() => {
    let timer: any;
    if (busy === "read") {
      setProgress(15);
      setProgressStage("Membaca dan memproses struktur dokumen...");
      timer = setInterval(() => {
        setProgress((prev) => {
          if (prev < 40) {
            setProgressStage("Mengekstrak teks & lampiran gambar...");
            return prev + 8;
          }
          if (prev < 80) {
            setProgressStage("Menghubungi AI untuk menganalisis dan menstrukturkan butir soal...");
            return prev + 4;
          }
          if (prev < 95) {
            setProgressStage("Menyusun dan memvalidasi kunci jawaban...");
            return prev + 1;
          }
          return prev;
        });
      }, 350);
    } else {
      setProgress(0);
      setProgressStage("");
    }
    return () => clearInterval(timer);
  }, [busy]);

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setErr(null); setMsg(null); setDrafts(null);
    const lower = file.name.toLowerCase();
    const isDocx = lower.endsWith(".docx");
    const isPdf = lower.endsWith(".pdf");
    if (!isDocx && !isPdf) {
      setErr("Hanya file Word (.docx) atau PDF (.pdf) yang dapat diunggah.");
      return;
    }
    setFileName(file.name);
    setBusy("read");
    try {
      let text = "";
      const imageMap: Record<string, string> = {};

      if (isDocx) {
        const mammoth = await import("mammoth");
        const JSZip = (await import("jszip")).default || (await import("jszip"));
        
        let arrayBuffer = await file.arrayBuffer();

        // Pra-proses berkas Word untuk mengekstrak rumus/equation (OMML) seperti perpangkatan, pecahan, akar, dsb.
        try {
          const zip = await JSZip.loadAsync(arrayBuffer);
          const docXmlFile = zip.file("word/document.xml");
          if (docXmlFile) {
            const xmlContent = await docXmlFile.async("string");
            if (xmlContent.includes("<m:oMath")) {
              const transformedXml = convertDocxOmmlToText(xmlContent);
              zip.file("word/document.xml", transformedXml);
              arrayBuffer = await zip.generateAsync({ type: "arraybuffer" });
            }
          }
        } catch (zipErr) {
          console.warn("[WordImport] Gagal pra-proses equation Word, melanjutkan dengan berkas asli:", zipErr);
        }

        let imgCounter = 0;

        // Ekstrak gambar langsung dari berkas zip Word (word/media/*) dan document.xml.rels
        // Ini memastikan 100% gambar diekstrak meskipun mammoth melewatkannya
        try {
          const zip = await JSZip.loadAsync(arrayBuffer);
          const relsFile = zip.file("word/_rels/document.xml.rels");
          const rIdToPath: Record<string, string> = {};
          if (relsFile) {
            const relsXml = await relsFile.async("string");
            const relTagRegex = /<Relationship\b[^>]*>/gi;
            let match: RegExpExecArray | null;
            while ((match = relTagRegex.exec(relsXml))) {
              const tag = match[0];
              const idMatch = tag.match(/\bId="([^"]+)"/i);
              const targetMatch = tag.match(/\bTarget="([^"]+)"/i);
              if (idMatch?.[1] && targetMatch?.[1]) {
                const target = targetMatch[1].replace(/^\/+/, "").replace(/^word\//i, "");
                rIdToPath[idMatch[1]] = "word/" + target;
              }
            }
          }

          let docXml = zip.file("word/document.xml") ? await zip.file("word/document.xml")!.async("string") : "";
          if (docXml) {
            // 1. Deteksi tabel berarsir (shading table) yang sering digunakan guru untuk diagram pecahan kotak-kotak
            const tableShadingRegex = /<w:tbl[\s>][\s\S]*?<\/w:tbl>/gi;
            docXml = docXml.replace(tableShadingRegex, (tblXml) => {
              // Jika tabel memiliki fill arsir warna (bukan teks kosong biasa)
              if (/<w:shd[^>]+w:fill="([A-Fa-f0-9]{6})"/i.test(tblXml)) {
                const trMatches = tblXml.match(/<w:tr[\s>][\s\S]*?<\/w:tr>/gi) || [];
                if (trMatches.length > 0) {
                  const rows: string[][] = [];
                  for (const tr of trMatches) {
                    const tcMatches = tr.match(/<w:tc[\s>][\s\S]*?<\/w:tc>/gi) || [];
                    const row: string[] = [];
                    for (const tc of tcMatches) {
                      const fillMatch = tc.match(/w:fill="([A-Fa-f0-9]{6})"/i);
                      const color = fillMatch && fillMatch[1] && fillMatch[1].toUpperCase() !== "AUTO" && fillMatch[1].toUpperCase() !== "FFFFFF"
                        ? "#" + fillMatch[1]
                        : "#FFFFFF";
                      row.push(color);
                    }
                    if (row.length > 0) rows.push(row);
                  }

                  if (rows.length > 0) {
                    const numRows = rows.length;
                    const numCols = Math.max(...rows.map((r) => r.length));
                    const cellW = 38;
                    const cellH = 28;
                    const svgW = numCols * cellW + 2;
                    const svgH = numRows * cellH + 2;

                    let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${svgW}" height="${svgH}" viewBox="0 0 ${svgW} ${svgH}">`;
                    for (let r = 0; r < numRows; r++) {
                      for (let c = 0; c < numCols; c++) {
                        const fill = rows[r]?.[c] || "#FFFFFF";
                        const x = c * cellW + 1;
                        const y = r * cellH + 1;
                        svg += `<rect x="${x}" y="${y}" width="${cellW}" height="${cellH}" fill="${fill}" stroke="#1E293B" stroke-width="2"/>`;
                      }
                    }
                    svg += `</svg>`;
                    const svgDataUrl = "data:image/svg+xml;utf8," + encodeURIComponent(svg);

                    imgCounter++;
                    const imgId = `img_${imgCounter}`;
                    imageMap[imgId] = svgDataUrl;
                    return `<w:r><w:t xml:space="preserve"> [GAMBAR: ${imgId}] </w:t></w:r>`;
                  }
                }
              }
              return tblXml;
            });

            // 2. Deteksi tag gambar di drawingml (<w:drawing> atau <w:pict>) baik yang punya file media maupun yang berbentuk Shape Vektor
            const drawingRegex = /<(?:w:drawing|w:pict)[\s>][\s\S]*?<\/(?:w:drawing|w:pict)>/gi;
            const drawingPromises: Promise<void>[] = [];
            
            // Catat dan konversi setiap drawing/shape
            const newDocXmlParts: string[] = [];
            let lastIndex = 0;
            let drawMatch: RegExpExecArray | null;

            while ((drawMatch = drawingRegex.exec(docXml)) !== null) {
              const matchedStr = drawMatch[0];
              const matchPos = drawMatch.index;
              newDocXmlParts.push(docXml.substring(lastIndex, matchPos));
              lastIndex = matchPos + matchedStr.length;

              const embedMatch = matchedStr.match(/(?:r:embed|r:id)="([^"]+)"/i);
              if (embedMatch && embedMatch[1]) {
                const rId = embedMatch[1];
                const mediaPath = rIdToPath[rId];
                const mediaZipFile = mediaPath ? zip.file(mediaPath) : null;
                if (mediaZipFile && mediaPath) {
                  imgCounter++;
                  const imgId = `img_${imgCounter}`;
                  newDocXmlParts.push(`<w:r><w:t xml:space="preserve"> [GAMBAR: ${imgId}] </w:t></w:r>`);

                  drawingPromises.push((async () => {
                    try {
                      const mediaBuffer = await mediaZipFile.async("uint8array");
                      const ext = mediaPath.split(".").pop()?.toLowerCase() || "png";
                      const mime = ext === "jpg" || ext === "jpeg" ? "image/jpeg" : ext === "webp" ? "image/webp" : "image/png";
                      
                      // Konversi langsung uint8array ke Base64 Data URL tanpa bergantung storage
                      let binary = "";
                      const len = mediaBuffer.byteLength;
                      for (let b = 0; b < len; b++) {
                        binary += String.fromCharCode(mediaBuffer[b]!);
                      }
                      const base64 = btoa(binary);
                      imageMap[imgId] = `data:${mime};base64,${base64}`;
                    } catch (err) {
                      console.warn(`[WordImport] Gagal membaca gambar ${mediaPath}:`, err);
                    }
                  })());
                  continue;
                }
              }

              // Jika bentuk Shape murni Word (<wps:wsp> atau <v:shape>) tanpa file media
              if (/<wps:wsp[\s>]|<v:shape[\s>]/i.test(matchedStr)) {
                const shapes = matchedStr.match(/<wps:wsp[\s>][\s\S]*?<\/wps:wsp>/gi) || [];
                if (shapes.length > 0) {
                  let elements = "";
                  let maxX = 120;
                  let maxY = 80;
                  const emuPerPx = 9525;

                  for (const sp of shapes) {
                    const fillMatch = sp.match(/<a:srgbClr\s+val="([A-Fa-f0-9]{6})"/i);
                    const color = fillMatch ? "#" + fillMatch[1] : "#00A2E8";
                    const xMatch = sp.match(/x="(\d+)"/);
                    const yMatch = sp.match(/y="(\d+)"/);
                    const cxMatch = sp.match(/cx="(\d+)"/);
                    const cyMatch = sp.match(/cy="(\d+)"/);

                    const x = xMatch && xMatch[1] ? Math.round(parseInt(xMatch[1]) / emuPerPx) : 10;
                    const y = yMatch && yMatch[1] ? Math.round(parseInt(yMatch[1]) / emuPerPx) : 10;
                    const w = cxMatch && cxMatch[1] ? Math.max(20, Math.round(parseInt(cxMatch[1]) / emuPerPx)) : 50;
                    const h = cyMatch && cyMatch[1] ? Math.max(20, Math.round(parseInt(cyMatch[1]) / emuPerPx)) : 35;

                    if (x + w > maxX) maxX = x + w;
                    if (y + h > maxY) maxY = y + h;

                    elements += `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${color}" stroke="#1E293B" stroke-width="2"/>`;
                  }

                  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${maxX + 10}" height="${maxY + 10}" viewBox="0 0 ${maxX + 10} ${maxY + 10}">${elements}</svg>`;
                  const svgDataUrl = "data:image/svg+xml;utf8," + encodeURIComponent(svg);

                  imgCounter++;
                  const imgId = `img_${imgCounter}`;
                  imageMap[imgId] = svgDataUrl;
                  newDocXmlParts.push(`<w:r><w:t xml:space="preserve"> [GAMBAR: ${imgId}] </w:t></w:r>`);
                  continue;
                }
              }

              newDocXmlParts.push(matchedStr);
            }
            newDocXmlParts.push(docXml.substring(lastIndex));
            docXml = newDocXmlParts.join("");

            // Tunggu seluruh konversi gambar Word selesai
            await Promise.all(drawingPromises);

            // Simpan document.xml yang sudah memiliki tag teks [GAMBAR: img_n]
            zip.file("word/document.xml", docXml);
            arrayBuffer = await zip.generateAsync({ type: "arraybuffer" });
          }
        } catch (zipExtractErr) {
          console.warn("[WordImport] Gagal ekstraksi langsung media zip Word:", zipExtractErr);
        }

        const { value: html } = await mammoth.convertToHtml(
          { arrayBuffer } as any,
          {
            convertImage: mammoth.images.imgElement(async (image: any) => {
              imgCounter++;
              const imgId = `img_${imgCounter}`;
              try {
                const buffer = await image.read();
                const contentType = image.contentType || "image/png";
                
                let binary = "";
                const bytes = new Uint8Array(buffer);
                const len = bytes.byteLength;
                for (let b = 0; b < len; b++) {
                  binary += String.fromCharCode(bytes[b]!);
                }
                const base64 = btoa(binary);
                const dataUrl = `data:${contentType};base64,${base64}`;
                if (!imageMap[imgId]) {
                  imageMap[imgId] = dataUrl;
                }
                return {
                  src: imgId,
                  "data-img-id": imgId,
                };
              } catch (imgErr) {
                console.warn(`Gagal memproses gambar ke-${imgCounter} dari Word:`, imgErr);
                return { src: imgId, "data-img-id": imgId };
              }
            }),
          }
        );
        text = htmlToMarkedText(html, true);
      } else if (isPdf) {
        const { getResolvedPDFJS } = await import("unpdf");
        const pdfjs = await getResolvedPDFJS();
        const arrayBuffer = await file.arrayBuffer();
        const uint8Array = new Uint8Array(arrayBuffer);
        const doc = await pdfjs.getDocument({ data: uint8Array }).promise;

        let pdfImgCounter = 0;
        const pageTextParts: string[] = [];

        for (let p = 1; p <= doc.numPages; p++) {
          const page = await doc.getPage(p);
          const viewport = page.getViewport({ scale: 1 });
          const pageH = viewport.viewBox[3] || 842;
          const textContent = await page.getTextContent();
          const opList = await page.getOperatorList();

          type FlowItem =
            | { type: "text"; text: string; x: number; y: number }
            | { type: "image"; imgId: string; x: number; y: number };

          const flowItems: FlowItem[] = [];

          // Kumpulkan teks beserta koordinat (x, y top-down)
          for (const item of textContent.items as any[]) {
            if (item.str && item.str.trim()) {
              const xLeft = item.transform[4] ?? 0;
              const yTop = pageH - item.transform[5];
              flowItems.push({ type: "text", text: item.str, x: xLeft, y: yTop });
            }
          }

          // Kumpulkan gambar dan ekstrak datanya
          // Gunakan perkalian matriks CTM standar PDF agar posisi vertikal (yTop) akurat
          // baik pada PDF dengan sumbu Y terbalik maupun standar (bottom-up).
          const multiplyMatrix = (m1: number[], m2: number[]): number[] => [
            m1[0]! * m2[0]! + m1[2]! * m2[1]!,
            m1[1]! * m2[0]! + m1[3]! * m2[1]!,
            m1[0]! * m2[2]! + m1[2]! * m2[3]!,
            m1[1]! * m2[2]! + m1[3]! * m2[3]!,
            m1[0]! * m2[4]! + m1[2]! * m2[5]! + m1[4]!,
            m1[1]! * m2[4]! + m1[3]! * m2[5]! + m1[5]!,
          ];
          let ctm = [1, 0, 0, 1, 0, 0];
          const stack: number[][] = [];
          for (let j = 0; j < opList.fnArray.length; j++) {
            const fn = opList.fnArray[j];
            const args = opList.argsArray[j];
            if (fn === pdfjs.OPS.save) {
              stack.push([...ctm]);
            } else if (fn === pdfjs.OPS.restore) {
              if (stack.length > 0) ctm = stack.pop()!;
            } else if (fn === pdfjs.OPS.transform) {
              ctm = multiplyMatrix(ctm, args);
            } else if (
              fn === pdfjs.OPS.paintImageXObject ||
              fn === pdfjs.OPS.paintImageXObjectRepeat ||
              fn === pdfjs.OPS.paintInlineImageXObject
            ) {
              // Konversi koordinat Y PDF (dari bawah) ke top-down agar cocok dengan textContent
              const yTop = pageH - (ctm[5] ?? 0);
              try {
                let img: any = null;
                if (fn === pdfjs.OPS.paintInlineImageXObject) {
                  img = args[0];
                } else {
                  const imgName = args[0];
                  const objStore = typeof imgName === "string" && imgName.startsWith("g_") ? page.commonObjs : page.objs;
                  img = await new Promise<any>((resolve) => {
                    let settled = false;
                    objStore.get(imgName, (res: any) => {
                      if (!settled) {
                        settled = true;
                        resolve(res);
                      }
                    });
                    setTimeout(() => {
                      if (!settled) {
                        settled = true;
                        resolve(null);
                      }
                    }, 2500);
                  });
                }

                if (img && img.width && img.height && (img.bitmap || img.data)) {
                  const width = img.width;
                  const height = img.height;

                  // Render ke Canvas browser untuk menghasilkan Data URL PNG langsung
                  const canvas = document.createElement("canvas");
                  canvas.width = width;
                  canvas.height = height;
                  const ctx = canvas.getContext("2d");
                  if (ctx) {
                    if (img.bitmap) {
                      // Di browser modern, pdfjs mengembalikan ImageBitmap (img.bitmap), bukan img.data
                      ctx.drawImage(img.bitmap, 0, 0, width, height);
                    } else if (img.data) {
                      const kind = img.kind;
                      const srcData: Uint8ClampedArray = img.data;
                      const imgData = ctx.createImageData(width, height);
                      if (kind === 1) {
                        // Grayscale (1 byte per piksel)
                        for (let i = 0, j = 0; i < srcData.length; i++, j += 4) {
                          const val = srcData[i] ?? 0;
                          imgData.data[j] = val;
                          imgData.data[j + 1] = val;
                          imgData.data[j + 2] = val;
                          imgData.data[j + 3] = 255;
                        }
                      } else if (kind === 2) {
                        // RGB (3 byte per piksel)
                        for (let i = 0, j = 0; i < srcData.length; i += 3, j += 4) {
                          imgData.data[j] = srcData[i] ?? 0;
                          imgData.data[j + 1] = srcData[i + 1] ?? 0;
                          imgData.data[j + 2] = srcData[i + 2] ?? 0;
                          imgData.data[j + 3] = 255;
                        }
                      } else {
                        // RGBA (4 byte per piksel)
                        imgData.data.set(srcData);
                      }
                      ctx.putImageData(imgData, 0, 0);
                    }

                    // Buat Data URL langsung agar andal 100% dan tidak gagal bila koneksi storage bucket terputus
                    let dataUrl = "";
                    try {
                      dataUrl = canvas.toDataURL("image/png");
                    } catch {
                      dataUrl = canvas.toDataURL("image/jpeg", 0.9);
                    }

                    if (dataUrl) {
                      pdfImgCounter++;
                      const imgId = `img_${pdfImgCounter}`;
                      imageMap[imgId] = dataUrl;
                      flowItems.push({ type: "image", imgId, x: ctm[4] ?? 0, y: yTop });
                    }
                  }
                }
              } catch (e) {
                console.warn("[WordImport] Gagal mengekstrak objek gambar PDF:", args[0], e);
              }
            }
          }

          // Urutkan seluruh elemen halaman dari atas ke bawah
          flowItems.sort((a, b) => a.y - b.y);

          // Kelompokkan per baris vertikal (toleransi 5px)
          const lines: FlowItem[][] = [];
          let currentLine: FlowItem[] = [];
          let lastY = -999;
          for (const item of flowItems) {
            if (Math.abs(item.y - lastY) > 5) {
              if (currentLine.length > 0) lines.push(currentLine);
              currentLine = [item];
              lastY = item.y;
            } else {
              currentLine.push(item);
            }
          }
          if (currentLine.length > 0) lines.push(currentLine);

          // Format teks halaman (urutkan item di tiap baris dari kiri ke kanan berdasarkan x)
          const pageLines = lines.map((line) => {
            const sortedLine = [...line].sort((a, b) => a.x - b.x);
            return sortedLine
              .map((it) => (it.type === "image" ? `\n[GAMBAR: ${it.imgId}]\n` : it.text))
              .join(" ");
          });
          pageTextParts.push(pageLines.join("\n"));
        }

        const rawPdfText = pageTextParts.join("\n\n");
        text = normalizeExtractedArabicText(rawPdfText);
      }
      text = text.trim();
      if (!text) {
        setErr("Dokumen ini kosong atau hanya berisi scan gambar. Pastikan dokumen memiliki teks yang dapat dibaca.");
        return;
      }
      if (text.length > MAX_DOC_CHARS) {
        setErr("Dokumen terlalu panjang. Bagi menjadi beberapa file yang lebih kecil.");
        return;
      }
      // Kirim hanya teks ke server (gambar base64 tidak ikut dikirim agar payload kecil);
      // pemasangan gambar ke soal dilakukan di sisi klien.
      const res = await extract({ data: { text, kind } });
      if (res.error) { setErr(res.error); return; }
      const withImages = attachImagesToDrafts(res.questions, text, imageMap);
      console.info("[WordImport] gambar terdeteksi:", Object.keys(imageMap).length, imageMap);
      setDraftKind(kind);
      setDrafts(withImages);
    } catch (e: any) {
      console.error(e);
      setErr(e?.message || "Gagal membaca dokumen. Pastikan file tidak rusak atau terproteksi password, lalu coba lagi.");
    } finally {
      setBusy(null);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const update = (i: number, patch: Partial<DraftQuestion>) =>
    setDrafts((d) => d && d.map((q, j) => (j === i ? { ...q, ...patch } : q)));

  const ready = drafts?.filter((d) => isDraftReady(d, draftKind)).length ?? 0;
  const missing = (drafts?.length ?? 0) - ready;

  const saveAll = async () => {
    if (!drafts?.length) return;
    if (missing > 0) { setErr(`${missing} soal belum lengkap (kunci jawaban atau pilihan kosong). Lengkapi atau hapus dulu.`); return; }
    setErr(null); setBusy("save");
    const { data: authData } = await supabase.auth.getUser();
    const uploaderId = authData?.user?.id || null;
    const activeTargets = externalTargetClassIds && externalTargetClassIds.length > 0 ? externalTargetClassIds : targetClassIds;
    const classIds = activeTargets.length > 0 ? activeTargets : [classId];
    const rows = classIds.flatMap((cid) =>
      drafts.map((d) => {
        const row: any =
          draftKind === "pg"
            ? {
                class_id: cid,
                subject_id: subjectId,
                kind: "pg" as const,
                question: d.question.trim(),
                options: d.options.map((o) => o.trim()),
                answer: d.answer,
                answers: null,
                created_by: uploaderId,
              }
            : draftKind === "mc"
            ? {
                class_id: cid,
                subject_id: subjectId,
                kind: "mc" as const,
                question: d.question.trim(),
                options: d.options.map((o) => o.trim()),
                categories: null,
                answer: null,
                answers: d.answers || [],
                created_by: uploaderId,
              }
            : draftKind === "kategori"
            ? {
                class_id: cid,
                subject_id: subjectId,
                kind: "kategori" as const,
                question: d.question.trim(),
                options: d.options.map((o) => o.trim()),
                categories: d.categories || ["Benar", "Salah"],
                answers: d.options.map((_, idx) => (Array.isArray(d.answers) ? d.answers[idx] ?? 0 : 0)),
                answer: null,
                created_by: uploaderId,
              }
            : {
                class_id: cid,
                subject_id: subjectId,
                kind: "esai" as const,
                question: d.question.trim(),
                options: null,
                categories: null,
                answer: null,
                answers: null,
                created_by: uploaderId,
              };
        if (d.image_url) row.image_url = d.image_url;
        if ((draftKind === "pg" || draftKind === "mc") && d.option_images?.some(Boolean)) {
          row.option_images = d.option_images;
        }
        return row;
      })
    );
    const { error } = await (supabase.from("questions") as any).insert(rows);
    setBusy(null);
    if (error) {
      console.error(error);
      if (error.message.includes("image_url") || error.message.includes("schema cache")) {
        setErr("Kolom gambar belum ada di database Supabase. Silakan jalankan 'npm run db:migrate' di terminal server.");
      } else {
        setErr("Gagal menyimpan soal. Pastikan akun Anda memiliki izin.");
      }
      return;
    }
    const targetNames = availableClasses
      ? classIds.map((cid) => availableClasses.find((c) => c.id === cid)?.name || cid)
      : [className];
    setMsg(
      classIds.length > 1
        ? `${drafts.length} soal berhasil ditambahkan ke ${classIds.length} kelas (${targetNames.join(", ")}) · ${subjectName}.`
        : `${drafts.length} soal berhasil ditambahkan ke ${className} · ${subjectName}.`
    );
    setDrafts(null);
    onSaved();
  };

  const effectiveTargetIds = externalTargetClassIds && externalTargetClassIds.length > 0 ? externalTargetClassIds : targetClassIds;
  const effectiveTargetLabel =
    effectiveTargetIds.length > 1
      ? availableClasses
        ? effectiveTargetIds.map((cid) => availableClasses.find((c) => c.id === cid)?.name || cid).join(", ")
        : `${effectiveTargetIds.length} kelas terpilih`
      : className;

  return (
    <section className="space-y-4 rounded-3xl border-2 border-border bg-card p-5 shadow-pop">
      <div className="space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xl font-bold">Impor Soal dari Dokumen · {subjectName}</h2>
          <span className="rounded-xl bg-muted px-3 py-1 text-xs font-semibold text-muted-foreground">
            Target: Kelas {effectiveTargetLabel}
          </span>
        </div>
        <p className="text-sm text-muted-foreground">
          Unggah file Word (.docx) atau PDF (.pdf) untuk mengekstrak soal dan kunci jawaban secara otomatis.
        </p>
      </div>

      {!externalTargetClassIds && availableClasses && availableClasses.length > 1 && (
        <div className="space-y-2 rounded-2xl border border-border bg-muted/30 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-foreground">
              Simpan ke Kelas ({targetClassIds.length} dipilih):
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={!!busy}
                onClick={() => setTargetClassIds(availableClasses.map((c) => c.id))}
                className="text-xs font-semibold text-primary hover:underline disabled:opacity-50"
              >
                Pilih Semua
              </button>
              {targetClassIds.length > 1 && (
                <button
                  type="button"
                  disabled={!!busy}
                  onClick={() => setTargetClassIds([classId])}
                  className="text-xs font-semibold text-muted-foreground hover:underline disabled:opacity-50"
                >
                  Hanya {className}
                </button>
              )}
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {availableClasses.map((c) => {
              const selected = targetClassIds.includes(c.id);
              return (
                <button
                  key={c.id}
                  type="button"
                  disabled={!!busy}
                  onClick={() => toggleTargetClass(c.id)}
                  className={`rounded-xl border px-2.5 py-1 text-xs font-semibold transition ${
                    selected
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-card text-foreground hover:bg-muted"
                  }`}
                >
                  {selected ? "✓ " : ""}{c.name}
                </button>
              );
            })}
          </div>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={!!busy} onClick={() => setKind("pg")} className={chip(kind === "pg")}>Pilihan Ganda</button>
        <button type="button" disabled={!!busy} onClick={() => setKind("mc")} className={chip(kind === "mc")}>Pilihan Ganda Kompleks</button>
        <button type="button" disabled={!!busy} onClick={() => setKind("kategori")} className={chip(kind === "kategori")}>Kategori (Benar/Salah)</button>
        {essayEnabled && (
          <button type="button" disabled={!!busy} onClick={() => setKind("esai")} className={chip(kind === "esai")}>Esai</button>
        )}
      </div>
      <input ref={fileRef} type="file" accept=".docx,.pdf,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
      <button type="button" disabled={!!busy} onClick={() => fileRef.current?.click()}
        className="w-full rounded-2xl border-2 border-dashed border-primary bg-secondary px-6 py-5 font-bold text-secondary-foreground disabled:opacity-60 transition hover:bg-secondary/80">
        {busy === "read" ? `Memproses ${fileName}…` : "Pilih File Word (.docx) atau PDF (.pdf)"}
      </button>

      {busy === "read" && (
        <div className="space-y-2 rounded-2xl border border-primary/20 bg-primary/5 p-4 animate-in fade-in duration-300">
          <div className="flex items-center justify-between text-xs font-semibold">
            <span className="flex items-center gap-2 text-primary">
              <span className="h-2 w-2 rounded-full bg-primary animate-pulse" />
              {progressStage || "Mengekstrak soal dengan AI..."}
            </span>
            <span className="font-mono text-muted-foreground">{Math.round(progress)}%</span>
          </div>
          <Progress value={progress} className="h-2.5 rounded-full" />
        </div>
      )}

      {err && <p className="text-sm font-semibold text-destructive">{err}</p>}
      {msg && <p className="rounded-xl bg-secondary p-3 text-sm font-semibold text-secondary-foreground">{msg}</p>}

      {drafts && (
        <div className="space-y-3">
          <div className="rounded-xl bg-muted p-3 text-sm">
            <p className="font-semibold">Ditemukan {drafts.length} soal dari {fileName}.</p>
            <p className="text-muted-foreground">
              Periksa dan perbaiki bila perlu, lalu simpan.
              {missing > 0 && (
                <span className="font-semibold text-destructive">
                  {" "}
                  {missing} soal belum lengkap (kunci jawaban belum dipilih).
                </span>
              )}
            </p>
          </div>
          {drafts.map((d, i) => {
            const ok = isDraftReady(d, draftKind);
            const currentAnswers = d.answers || [];
            return (
              <div key={i} className={`space-y-2 rounded-2xl border-2 p-3 ${ok ? "border-border" : "border-destructive"}`}>
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
                  <p className="font-bold">
                    Soal {i + 1}{" "}
                    <span className="text-xs uppercase text-muted-foreground">
                      ({draftKind === "pg" ? "Pilihan Ganda" : draftKind === "mc" ? "Multiple Choice" : draftKind === "kategori" ? "Kategori (Benar/Salah)" : "Esai"})
                    </span>
                  </p>
                  <button type="button" onClick={() => setDrafts(drafts.filter((_, j) => j !== i))} className="text-sm font-semibold text-destructive">Hapus</button>
                </div>
                <MathEditable multiline rows={2} value={d.question} onChange={(v) => update(i, { question: v })} className={input} ariaLabel={`Pertanyaan soal ${i + 1}`} />
                <ImageUploader
                  value={d.image_url}
                  onChange={(url) => update(i, { image_url: url })}
                  label="Gambar Soal (Opsional)"
                />

                {draftKind === "kategori" && (
                  <div className="space-y-2.5 pt-1 border-t">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-foreground">
                        Pernyataan & Kunci Kategori:
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const nextOpts = [...d.options, ""];
                          const nextAns = [...(d.answers || []), 0];
                          update(i, { options: nextOpts, answers: nextAns });
                        }}
                        className="rounded-lg bg-primary/10 text-primary px-2.5 py-1 text-xs font-bold hover:bg-primary/20 transition"
                      >
                        + Tambah Baris
                      </button>
                    </div>

                    <div className="space-y-2">
                      {d.options.map((stmt, sIdx) => {
                        const cats = d.categories || ["Benar", "Salah"];
                        const curCatAns = Array.isArray(d.answers) ? d.answers[sIdx] ?? 0 : 0;

                        return (
                          <div key={sIdx} className="rounded-xl border border-border p-3 space-y-2 bg-muted/20">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-bold text-xs text-foreground">
                                Pernyataan {sIdx + 1}
                              </span>
                              <div className="flex items-center gap-2">
                                <div className="flex items-center gap-1">
                                  {cats.map((cat, cIdx) => {
                                    const isSelected = curCatAns === cIdx;
                                    const handleSelect = () => {
                                      const next = [...(d.answers || [])];
                                      while (next.length < d.options.length) next.push(0);
                                      next[sIdx] = cIdx;
                                      update(i, { answers: next });
                                    };

                                    return (
                                      <button
                                        key={cIdx}
                                        type="button"
                                        onClick={handleSelect}
                                        className={`rounded-lg px-2.5 py-1 text-xs font-bold border transition ${
                                          isSelected
                                            ? "border-emerald-600 bg-emerald-600 text-white shadow-sm"
                                            : "border-border bg-card text-foreground hover:border-primary/50"
                                        }`}
                                      >
                                        {cat} {isSelected && "✓"}
                                      </button>
                                    );
                                  })}
                                </div>

                                {d.options.length > 2 && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const nextOpts = d.options.filter((_, idx) => idx !== sIdx);
                                      const nextAns = (d.answers || []).filter((_, idx) => idx !== sIdx);
                                      update(i, { options: nextOpts, answers: nextAns });
                                    }}
                                    className="text-destructive hover:bg-destructive/10 rounded-md p-1 text-xs font-bold"
                                    title="Hapus baris pernyataan ini"
                                  >
                                    ✕
                                  </button>
                                )}
                              </div>
                            </div>

                            <MathEditable
                              multiline
                              rows={2}
                              value={stmt}
                              onChange={(v) => {
                                const nextOpts = d.options.map((x, idx) => (idx === sIdx ? v : x));
                                update(i, { options: nextOpts });
                              }}
                              placeholder={`Tuliskan pernyataan ${sIdx + 1}...`}
                              className={input}
                            />
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {(draftKind === "pg" || draftKind === "mc") && (
                  <div className="space-y-2 pt-1 border-t">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-foreground">
                        Pilihan Jawaban {draftKind === "mc" ? "Multiple Choice" : "Pilihan Ganda"}:
                      </span>
                      {draftKind === "mc" && (
                        <button
                          type="button"
                          onClick={() => {
                            const nextOpts = [...d.options, ""];
                            const nextOptImgs = [...(d.option_images || d.options.map(() => null)), null];
                            update(i, { options: nextOpts, option_images: nextOptImgs });
                          }}
                          className="rounded-lg bg-primary/10 text-primary px-2.5 py-1 text-xs font-bold hover:bg-primary/20 transition"
                        >
                          + Tambah Opsi
                        </button>
                      )}
                    </div>

                    {d.options.map((o, k) => {
                      const optImages = d.option_images || [];
                      const isChecked = draftKind === "pg" ? d.answer === k : currentAnswers.includes(k);

                      const toggleAnswer = () => {
                        if (draftKind === "pg") {
                          update(i, { answer: k });
                        } else {
                          const next = currentAnswers.includes(k)
                            ? currentAnswers.filter((idx) => idx !== k)
                            : [...currentAnswers, k].sort((a, b) => a - b);
                          update(i, { answers: next });
                        }
                      };

                      const removeOption = () => {
                        const nextOpts = d.options.filter((_, idx) => idx !== k);
                        const nextOptImgs = (d.option_images || []).filter((_, idx) => idx !== k);
                        const nextAnswers = currentAnswers
                          .filter((idx) => idx !== k)
                          .map((idx) => (idx > k ? idx - 1 : idx));
                        update(i, {
                          options: nextOpts,
                          option_images: nextOptImgs,
                          answers: nextAnswers,
                        });
                      };

                      return (
                        <div key={k} className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={toggleAnswer}
                            aria-label={`Soal ${i + 1}: jawaban benar ${letter(k)}`}
                            className={`h-10 w-10 shrink-0 font-bold transition flex items-center justify-center ${
                              draftKind === "mc" ? "rounded-xl border-2 text-base" : "rounded-full border-2 text-sm"
                            } ${
                              isChecked
                                ? "border-success bg-success text-primary-foreground"
                                : "border-border hover:border-primary"
                            }`}
                          >
                            {draftKind === "mc" ? (isChecked ? "✓" : "") : letter(k)}
                          </button>
                          <MathEditable value={o} onChange={(nv) => update(i, { options: d.options.map((v, j) => (j === k ? nv : v)) })} className={input} ariaLabel={`Soal ${i + 1} pilihan ${letter(k)}`} />
                          <ImageUploader
                            compact
                            value={optImages[k] || null}
                            onChange={(url) => {
                              const newOptImgs = [...(d.option_images || d.options.map(() => null))];
                              newOptImgs[k] = url;
                              update(i, { option_images: newOptImgs });
                            }}
                            label={`Gambar Opsi ${letter(k)}`}
                          />
                          {draftKind === "mc" && d.options.length > 2 && (
                            <button
                              type="button"
                              onClick={removeOption}
                              title={`Hapus opsi ${letter(k)}`}
                              className="text-destructive hover:bg-destructive/10 rounded-lg p-2 text-xs font-bold transition shrink-0"
                            >
                              ✕
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => { setDrafts(null); setErr(null); }} className="rounded-2xl border-2 border-border bg-card px-4 py-3 font-bold">Batal</button>
            <button type="button" disabled={busy === "save" || drafts.length === 0} onClick={saveAll}
              className="rounded-2xl bg-accent px-4 py-3 font-bold text-accent-foreground shadow-pop disabled:opacity-60">
              {busy === "save" ? "Menyimpan…" : `Simpan ${drafts.length} Soal`}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

/**
 * Pasangkan gambar hasil ekstraksi dokumen ke draf soal di sisi klien.
 * 1. Jika AI mengembalikan referensi (mis. "img_1"), ganti dengan data URL dari imageMap.
 * 2. Jika AI tidak menautkan, cari posisi teks soal di dokumen dan ambil penanda
 *    [GAMBAR: id] yang berada di antara soal tersebut dan soal berikutnya.
 */
function attachImagesToDrafts(
  drafts: DraftQuestion[],
  sourceText: string,
  imageMap: Record<string, string>,
): DraftQuestion[] {
  const ids = Object.keys(imageMap);
  if (ids.length === 0) {
    return drafts.map((d) => (d.image_url && /^img_\d+$/.test(d.image_url) ? { ...d, image_url: null } : d));
  }

  const norm = (s: string) => s.toLowerCase().replace(/\$[^$]*\$/g, " ").replace(/[^a-z0-9\u0600-\u06ff]+/g, " ").trim();
  const normSource = norm(sourceText.replace(/\[GAMBAR:\s*([^\]]+)\]/gi, " gambarref$1gambarref "));

  // Posisi setiap soal di teks sumber
  const positions = drafts.map((d) => {
    const words = norm(d.question).split(" ").filter(Boolean);
    for (let len = Math.min(8, words.length); len >= 2; len--) {
      const idx = normSource.indexOf(words.slice(0, len).join(" "));
      if (idx >= 0) return idx;
    }
    return -1;
  });

  const markerRe = /gambarref(img_\d+)gambarref/g;
  const markers: { id: string; pos: number }[] = [];
  let m: RegExpExecArray | null;
  while ((m = markerRe.exec(normSource))) markers.push({ id: m[1]!, pos: m.index });

  const used = new Set<string>();
  const result = drafts.map((d, i) => {
    let url = d.image_url;
    if (url && imageMap[url]) {
      used.add(url);
      return { ...d, image_url: imageMap[url]! };
    }
    if (url && /^img_\d+$/.test(url)) url = null;
    if (url) return d;

    const start = positions[i] ?? -1;
    if (start < 0) return { ...d, image_url: null };
    const nextStarts = positions.filter((p, j) => j !== i && p > start);
    const end = nextStarts.length ? Math.min(...nextStarts) : Infinity;
    const found = markers.find((mk) => mk.pos >= start && mk.pos < end && imageMap[mk.id] && !used.has(mk.id));
    if (found) {
      used.add(found.id);
      return { ...d, image_url: imageMap[found.id]! };
    }
    return { ...d, image_url: null };
  });
  return result;
}
