import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "..");

const envPath = path.join(rootDir, ".env");
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, "utf-8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) continue;
    const k = trimmed.slice(0, eqIdx).trim();
    let v = trimmed.slice(eqIdx + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    if (!process.env[k]) process.env[k] = v;
  }
}

const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY wajib ada di .env");
  process.exit(1);
}

const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

async function uploadDataUrl(dataUrl) {
  const m = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/s.exec(dataUrl);
  if (!m) return null;
  const contentType = m[1];
  const buffer = Buffer.from(m[2], "base64");
  const hash = crypto.createHash("sha256").update(buffer).digest("hex").slice(0, 16);
  const extMap = {
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/jpg": "jpg",
    "image/webp": "webp",
    "image/gif": "gif",
    "image/svg+xml": "svg",
  };
  const ext = extMap[contentType] || "png";
  const fileName = `migrated_${hash}.${ext}`;

  const { error } = await admin.storage.from("exam-images").upload(fileName, buffer, {
    contentType,
    cacheControl: "31536000",
    upsert: true,
  });
  if (error) throw new Error(`Upload ${fileName} gagal: ${error.message}`);

  const {
    data: { publicUrl },
  } = admin.storage.from("exam-images").getPublicUrl(fileName);
  return publicUrl;
}

async function main() {
  const { data: questions, error } = await admin
    .from("questions")
    .select("id, image_url, option_images");
  if (error) throw error;

  let migratedQ = 0;
  let migratedOpt = 0;

  for (const q of questions || []) {
    const patch = {};
    if (typeof q.image_url === "string" && q.image_url.startsWith("data:image/")) {
      const publicUrl = await uploadDataUrl(q.image_url);
      if (publicUrl) {
        patch.image_url = publicUrl;
        migratedQ++;
      }
    }

    if (Array.isArray(q.option_images)) {
      let changed = false;
      const nextOpts = [];
      for (const item of q.option_images) {
        if (typeof item === "string" && item.startsWith("data:image/")) {
          const publicUrl = await uploadDataUrl(item);
          if (publicUrl) {
            nextOpts.push(publicUrl);
            changed = true;
            migratedOpt++;
            continue;
          }
        }
        nextOpts.push(item);
      }
      if (changed) patch.option_images = nextOpts;
    }

    if (Object.keys(patch).length > 0) {
      const { error: updErr } = await admin.from("questions").update(patch).eq("id", q.id);
      if (updErr) throw updErr;
      console.log(`Migrated question ${q.id}:`, patch);
    }
  }

  console.log(`Selesai! Gambar soal dimigrasi: ${migratedQ}, gambar opsi dimigrasi: ${migratedOpt}.`);
}

main().catch((err) => {
  console.error("Gagal migrasi gambar base64:", err);
  process.exit(1);
});

