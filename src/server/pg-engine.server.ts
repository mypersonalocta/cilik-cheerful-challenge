import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { getRequest, setResponseHeader } from "@tanstack/react-start/server";
import { getDb } from "@/lib/db.server";

export interface AuthUser {
  id: string;
  email: string;
  user_metadata: Record<string, any>;
  app_metadata?: Record<string, any>;
  aud?: string;
  role?: string;
}

export interface AuthSession {
  access_token: string;
  token_type: "bearer";
  expires_in: number;
  expires_at: number;
  user: AuthUser;
}

export type PgFilter =
  | { op: "eq"; col: string; val: any }
  | { op: "neq"; col: string; val: any }
  | { op: "in"; col: string; val: any[] }
  | { op: "is"; col: string; val: any }
  | { op: "ilike"; col: string; val: string }
  | { op: "gte"; col: string; val: any }
  | { op: "lte"; col: string; val: any }
  | { op: "gt"; col: string; val: any }
  | { op: "lt"; col: string; val: any };

export interface PgQuerySpec {
  table: string;
  action: "select" | "insert" | "update" | "upsert" | "delete";
  select?: string;
  head?: boolean;
  count?: "exact";
  values?: any;
  onConflict?: string;
  filters?: PgFilter[];
  orders?: Array<{ col: string; ascending: boolean }>;
  limit?: number;
  single?: "single" | "maybeSingle";
}

const ALLOWED_TABLES = new Set([
  "questions",
  "archived_questions",
  "profiles",
  "exam_sessions",
  "teacher_assignments",
  "classes",
  "subjects",
  "teacher_classes",
  "teacher_subjects",
  "app_settings",
  "students",
  "exam_schedules",
  "exam_proctors",
  "student_login_attempts",
  "exam_session_secrets",
  "violations",
]);

const DEFAULT_CONFLICT_TARGET: Record<string, string> = {
  app_settings: "key",
  exam_session_secrets: "session_id",
  exam_proctors: "schedule_id, proctor_id",
  teacher_assignments: "teacher_id, class_id, subject_id",
  teacher_classes: "teacher_id, class_id",
  teacher_subjects: "teacher_id, subject_id",
};

const SESSION_COOKIE_NAME = "ujian_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;

const INITIAL_AUTH_USERS_SQL = `
INSERT INTO auth.users (id, email, encrypted_password, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) VALUES
('397332c0-e67e-42a9-8ffa-7bb3614c5b35', 'admin@sekolah.id', '$2a$10$rB/I0iLDLWSAPVe1gRJQj.Cxy.LVK39Vr7L2fxCpkFIofBQ0PCtyW', '{"provider":"email","providers":["email"]}'::jsonb, '{"role":"admin","full_name":"Administrator Utama"}'::jsonb, '2026-11-19T15:54:19.303Z'::timestamptz, '2026-11-29T12:39:36.658Z'::timestamptz),
('b9d72bf6-fa6a-458a-a0f1-739b817e98e2', 'emirahayuningsih51@guru.sd.belajar.id', '$2a$10$MS46YXnwzygVE041uLVvoukKtzX3/789ZX8G8F0ie6DV/efusqRhG', '{"provider":"email","providers":["email"]}'::jsonb, '{"role":"guru","full_name":"EMI RAHAYUNINGSIH"}'::jsonb, '2026-11-19T15:54:27.933Z'::timestamptz, '2026-11-27T00:16:22.349Z'::timestamptz),
('8209daa4-f091-4390-9018-e6650d1fd5d9', 'abdulrahmanspd83@guru.sd.belajar.id', '$2a$06$ed0Lse9FRdxiqYH7xmrs2eYs2Nn.u1uDgXg3assPHOSeG7vgW0U8a', '{"provider":"email","providers":["email"]}'::jsonb, '{"role":"guru","full_name":"ABDUL RAHMAN"}'::jsonb, '2026-11-19T15:54:27.933Z'::timestamptz, '2026-11-19T15:54:27.933Z'::timestamptz),
('15dce46d-7a1b-4c21-b2d6-a24bb751dd96', 'ahmadhuda69@guru.sd.belajar.id', '$2a$10$vQIwzYs..vsIJnXRMluCnef6VnNWJe8fhLB6fciX2Wb9asICOHvA2', '{"provider":"email","providers":["email"]}'::jsonb, '{"role":"guru","full_name":"AHMAD MIFTAHUL HUDA"}'::jsonb, '2026-11-19T15:54:27.933Z'::timestamptz, '2026-11-27T03:39:36.513Z'::timestamptz),
('1fbb777d-e109-4766-b5b7-77daaa3e6c92', 'ainulizza31@admin.sd.belajar.id', '$2a$10$vQKUFjg7uSnhHYAmg/MTuuACxFwdY8rttHPcpcg002SapJbYT2EVC', '{"provider":"email","providers":["email"]}'::jsonb, '{"role":"admin","full_name":"AINUL IZZA"}'::jsonb, '2026-11-19T15:54:27.933Z'::timestamptz, '2026-11-27T03:43:09.106Z'::timestamptz),
('102f3bbe-5256-4ebb-8819-33dbc4263a19', 'ainimustaqfiroh75@guru.sd.belajar.id', '$2a$06$ed0Lse9FRdxiqYH7xmrs2eYs2Nn.u1uDgXg3assPHOSeG7vgW0U8a', '{"provider":"email","providers":["email"]}'::jsonb, '{"role":"guru","full_name":"AINI MUSTAQFIROH"}'::jsonb, '2026-11-19T15:54:27.933Z'::timestamptz, '2026-11-19T15:54:27.933Z'::timestamptz),
('e449afd5-c06e-42ac-844b-2b72aad15dd9', 'djiroso.wulan12@guru.sd.belajar.id', '$2a$10$xJB6D6kC6gmnffxptiwT6uIfuGAIkiiQYKB3rPOmd95RTFhqfr5Qe', '{"provider":"email","providers":["email"]}'::jsonb, '{"role":"guru","full_name":"DJIROSO WULAN"}'::jsonb, '2026-11-19T15:54:27.933Z'::timestamptz, '2026-11-27T18:59:40.856Z'::timestamptz),
('9f1b1a2d-bf31-4a02-926f-84040aa55779', 'desipurwandari81@guru.sd.belajar.id', '$2a$10$fRdFW2E54RLnKjRUss8YOeiXYlLuDMxDeYibuOqJoDyS7FLbGqKRO', '{"provider":"email","providers":["email"]}'::jsonb, '{"role":"guru","full_name":"DESI PURWANDARI"}'::jsonb, '2026-11-19T15:54:27.933Z'::timestamptz, '2026-11-27T20:25:41.575Z'::timestamptz),
('865a1584-1adf-4b56-99bb-12f3c7eeeb8a', 'fatimah1312@guru.sd.belajar.id', '$2a$06$ed0Lse9FRdxiqYH7xmrs2eYs2Nn.u1uDgXg3assPHOSeG7vgW0U8a', '{"provider":"email","providers":["email"]}'::jsonb, '{"role":"guru","full_name":"FATIMAH"}'::jsonb, '2026-11-19T15:54:27.933Z'::timestamptz, '2026-11-19T15:54:27.933Z'::timestamptz),
('6eb93410-74e4-4921-9eb5-e6dd9768790b', 'habibatul811@admin.sd.belajar.id', '$2a$06$ed0Lse9FRdxiqYH7xmrs2eYs2Nn.u1uDgXg3assPHOSeG7vgW0U8a', '{"provider":"email","providers":["email"]}'::jsonb, '{"role":"admin","full_name":"HABIBATUL ULYA"}'::jsonb, '2026-11-19T15:54:27.933Z'::timestamptz, '2026-11-19T15:54:27.933Z'::timestamptz),
('43791c9f-f953-430e-adaf-50e52fed1a35', 'harjendroutomo85@guru.sd.belajar.id', '$2a$06$ed0Lse9FRdxiqYH7xmrs2eYs2Nn.u1uDgXg3assPHOSeG7vgW0U8a', '{"provider":"email","providers":["email"]}'::jsonb, '{"role":"guru","full_name":"HARJENDRO PRAMUTIYAS UTOMO"}'::jsonb, '2026-11-19T15:54:27.933Z'::timestamptz, '2026-11-19T15:54:27.933Z'::timestamptz),
('aeea1a1e-2e02-47d9-bfd4-7739964f4ac9', 'ifaluthfia05@guru.sd.belajar.id', '$2a$06$ed0Lse9FRdxiqYH7xmrs2eYs2Nn.u1uDgXg3assPHOSeG7vgW0U8a', '{"provider":"email","providers":["email"]}'::jsonb, '{"role":"guru","full_name":"IFA LUTHFIA"}'::jsonb, '2026-11-19T15:54:27.933Z'::timestamptz, '2026-11-19T15:54:27.933Z'::timestamptz),
('c6af27aa-4dc5-43c8-ba2e-c9cb045b13d8', 'ahmadadib74@guru.sd.belajar.id', '$2a$10$ZlmGiLE3Km9qU.1n23cOoer52TLEPKcBcp/j5giLxTjUmsnSJHQ5S', '{"provider":"email","providers":["email"]}'::jsonb, '{"role":"guru","full_name":"AHMAD ADIB"}'::jsonb, '2026-11-19T15:54:27.933Z'::timestamptz, '2026-11-27T02:47:37.845Z'::timestamptz),
('2a496081-2cda-4c89-8d9e-fd8d2be2c5d2', 'abdsaifudin23@guru.sd.belajar.id', '$2a$06$ed0Lse9FRdxiqYH7xmrs2eYs2Nn.u1uDgXg3assPHOSeG7vgW0U8a', '{"provider":"email","providers":["email"]}'::jsonb, '{"role":"guru","full_name":"ABD. SAIFUDIN"}'::jsonb, '2026-11-19T15:54:27.933Z'::timestamptz, '2026-11-29T11:46:10.970Z'::timestamptz),
('9add8b5c-d0f4-4ffe-855d-59728904ae7e', 'mustaghfirin51@guru.sd.belajar.id', '$2a$10$ZIMZLePPgnJuctCc3vp0aOyaVQ6NGQVL2Y2rquoiqn8BWiem1L4bu', '{"provider":"email","providers":["email"]}'::jsonb, '{"role":"guru","full_name":"MUSTAGHFIRIN"}'::jsonb, '2026-11-19T15:54:27.933Z'::timestamptz, '2026-11-27T00:50:43.220Z'::timestamptz),
('efe37fbd-c3b7-4116-a74d-aa294cf0fbd4', 'imammutakin14@guru.sd.belajar.id', '$2a$06$ed0Lse9FRdxiqYH7xmrs2eYs2Nn.u1uDgXg3assPHOSeG7vgW0U8a', '{"provider":"email","providers":["email"]}'::jsonb, '{"role":"guru","full_name":"IMAM MUTAKIN"}'::jsonb, '2026-11-19T15:54:27.933Z'::timestamptz, '2026-11-19T15:54:27.933Z'::timestamptz),
('269b8f2f-5e8c-4a88-b61f-e8587a301144', 'ansori84@guru.sd.belajar.id', '$2a$10$JbOHiAWhgpNR0nV/I5M.guc82p0VleU2M9.1RhhzQD/4wHtKDw.Kq', '{"provider":"email","providers":["email"]}'::jsonb, '{"role":"guru","full_name":"ANSORI S.AG"}'::jsonb, '2026-11-19T15:54:27.933Z'::timestamptz, '2026-11-27T03:22:55.133Z'::timestamptz),
('34640b03-35e7-4abe-956d-5b033a80aca4', 'trimurtono59@guru.sd.belajar.id', '$2a$10$HJ1EaiNckzDU0vm8Szk3YOxTPN/lC8qjTnGJz/bZsvAC.yD4AKBdi', '{"provider":"email","providers":["email"]}'::jsonb, '{"role":"guru","full_name":"TRI MURTONO"}'::jsonb, '2026-11-19T15:54:27.933Z'::timestamptz, '2026-11-27T03:30:22.065Z'::timestamptz),
('f487c16f-f62a-44c7-88d7-b92f16480ff7', 'ulfasholihah33@guru.sd.belajar.id', '$2a$06$ed0Lse9FRdxiqYH7xmrs2eYs2Nn.u1uDgXg3assPHOSeG7vgW0U8a', '{"provider":"email","providers":["email"]}'::jsonb, '{"role":"guru","full_name":"ULFA SHOLIHAH"}'::jsonb, '2026-11-19T15:54:27.933Z'::timestamptz, '2026-11-19T15:54:27.933Z'::timestamptz),
('f42be8bb-72de-459f-a3ca-bf8257ef6790', 'toha77@guru.sd.belajar.id', '$2a$10$I0p6mTEB4TNZAfGGKyuiQurBLvd5eq2oj/mNA24bxbrhX3ZWA2emq', '{"provider":"email","providers":["email"]}'::jsonb, '{"role":"guru","full_name":"TOHA"}'::jsonb, '2026-11-19T15:54:27.933Z'::timestamptz, '2026-11-27T01:26:50.457Z'::timestamptz),
('9df02af4-6cfd-4839-84e9-535ed0c6cc4d', 'kodliyaka16@guru.sd.belajar.id', '$2a$10$lEWJsitdS85xS.oTvDqSrOSi6Un9qawyUMcbNAGIGMwkT7ZO93T.W', '{"provider":"email","providers":["email"]}'::jsonb, '{"role":"guru","full_name":"KODLIYAKA"}'::jsonb, '2026-11-19T15:54:27.933Z'::timestamptz, '2026-11-27T01:36:18.651Z'::timestamptz),
('4a83fa93-0faf-456d-8401-adbb9232c90e', 'slametriyadi32@guru.sd.belajar.id', '$2a$10$2hJmt.S4N2wuBPErJ09a2.QK37DJI/S2u0kT2sC.7pWzqjkWBe6tO', '{"provider":"email","providers":["email"]}'::jsonb, '{"role":"guru","full_name":"SLAMET RIYADI"}'::jsonb, '2026-11-19T15:54:27.933Z'::timestamptz, '2026-11-20T08:15:25.002Z'::timestamptz),
('177bd17f-deb7-4a02-9fec-8c39fbe67426', 'sunarto23@guru.sd.belajar.id', '$2a$10$lpBGSHDhcWJMle84vTHz6uM0IalwhNfzn2P23q0fxSRsfYLjkw9Pq', '{"provider":"email","providers":["email"]}'::jsonb, '{"role":"guru","full_name":"SUNARTO"}'::jsonb, '2026-11-19T15:54:27.933Z'::timestamptz, '2026-11-27T02:17:05.351Z'::timestamptz),
('143ba549-a2a8-4bef-ba69-e985464e7229', 'syarifatusnainrabbani50@guru.sd.belajar.id', '$2a$10$G2jHL5nCVEhfkiOkdBQOLe/QeJdWk87WmH4LDbZqWMOkW2nl5MT.C', '{"provider":"email","providers":["email"]}'::jsonb, '{"role":"guru","full_name":"SYARIFATUSNAIN MAULIDA WAHYU RABBANI"}'::jsonb, '2026-11-19T15:54:27.933Z'::timestamptz, '2026-11-26T03:31:30.109Z'::timestamptz),
('ad36460d-5bf3-494b-aa3c-d1d0300430aa', 'sulistiani74@guru.sd.belajar.id', '$2a$10$AF0Xi4WMM9bzZKBG1ns4COYuoH7Kqq88WLBuGJ1mbsac8cFug8Qq6', '{"provider":"email","providers":["email"]}'::jsonb, '{"role":"guru","full_name":"SULISTIANI"}'::jsonb, '2026-11-19T15:54:27.933Z'::timestamptz, '2026-11-27T01:31:35.467Z'::timestamptz),
('c66f57ba-a915-4627-bf1f-a292e38a6277', 'masrifah76@guru.sd.belajar.id', '$2a$06$ed0Lse9FRdxiqYH7xmrs2eYs2Nn.u1uDgXg3assPHOSeG7vgW0U8a', '{"provider":"email","providers":["email"]}'::jsonb, '{"role":"guru","full_name":"MASRIFAH"}'::jsonb, '2026-11-19T15:54:27.933Z'::timestamptz, '2026-11-19T15:54:27.933Z'::timestamptz),
('e4c0c6bb-37c0-4f7e-a01f-783c43c3d934', 'nurulkhasanah62@guru.sd.belajar.id', '$2a$10$zDc6mE1IZVQ/CutXJ3PNxOr91zJNIu531WQ6C6VOpRMZF9VueOM5e', '{"provider":"email","providers":["email"]}'::jsonb, '{"role":"guru","full_name":"NURUL KHASANAH"}'::jsonb, '2026-11-19T15:54:27.933Z'::timestamptz, '2026-11-27T02:57:15.391Z'::timestamptz),
('5937a517-de5f-4a2f-837a-a1d8d44224b6', 'muhammadmahfudz09@guru.sd.belajar.id', '$2a$06$ed0Lse9FRdxiqYH7xmrs2eYs2Nn.u1uDgXg3assPHOSeG7vgW0U8a', '{"provider":"email","providers":["email"]}'::jsonb, '{"role":"guru","full_name":"MUHAMMAD  MAHFUDZ"}'::jsonb, '2026-11-19T15:54:27.933Z'::timestamptz, '2026-11-19T15:54:27.933Z'::timestamptz),
('2c4aba98-1143-4b60-8d53-7ae4713716c5', 'nurhasanah34@guru.sd.belajar.id', '$2a$06$ed0Lse9FRdxiqYH7xmrs2eYs2Nn.u1uDgXg3assPHOSeG7vgW0U8a', '{"provider":"email","providers":["email"]}'::jsonb, '{"role":"guru","full_name":"NUR HASANAH"}'::jsonb, '2026-11-19T15:54:27.933Z'::timestamptz, '2026-11-19T15:54:27.933Z'::timestamptz),
('0e1b39f8-4e82-4272-898a-56a6828a604a', 'nurrokhman88@guru.sd.belajar.id', '$2a$06$ed0Lse9FRdxiqYH7xmrs2eYs2Nn.u1uDgXg3assPHOSeG7vgW0U8a', '{"provider":"email","providers":["email"]}'::jsonb, '{"role":"guru","full_name":"NUR ROKHMAN"}'::jsonb, '2026-11-19T15:54:27.933Z'::timestamptz, '2026-11-19T15:54:27.933Z'::timestamptz),
('bd032bd7-d44b-4fd0-be0f-b46c355869bc', 'prihanto92@guru.sd.belajar.id', '$2a$06$ed0Lse9FRdxiqYH7xmrs2eYs2Nn.u1uDgXg3assPHOSeG7vgW0U8a', '{"provider":"email","providers":["email"]}'::jsonb, '{"role":"guru","full_name":"PRIHANTO"}'::jsonb, '2026-11-19T15:54:27.933Z'::timestamptz, '2026-11-19T15:54:27.933Z'::timestamptz),
('39b4b14d-1883-4865-8d31-10425e93640a', 'retno0215@guru.sd.belajar.id', '$2a$06$ed0Lse9FRdxiqYH7xmrs2eYs2Nn.u1uDgXg3assPHOSeG7vgW0U8a', '{"provider":"email","providers":["email"]}'::jsonb, '{"role":"guru","full_name":"RETNO ARIYANI"}'::jsonb, '2026-11-19T15:54:27.933Z'::timestamptz, '2026-11-19T15:54:27.933Z'::timestamptz),
('e21eb9f1-beb0-4499-9af4-ffaeb56ea562', 'risasofiati41@guru.sd.belajar.id', '$2a$06$ed0Lse9FRdxiqYH7xmrs2eYs2Nn.u1uDgXg3assPHOSeG7vgW0U8a', '{"provider":"email","providers":["email"]}'::jsonb, '{"role":"guru","full_name":"RISA SOFIATI"}'::jsonb, '2026-11-19T15:54:27.933Z'::timestamptz, '2026-11-19T15:54:27.933Z'::timestamptz),
('085ae887-6537-48aa-86d0-7a98e16ed4d1', 'sitimarwati37@guru.sd.belajar.id', '$2a$06$ed0Lse9FRdxiqYH7xmrs2eYs2Nn.u1uDgXg3assPHOSeG7vgW0U8a', '{"provider":"email","providers":["email"]}'::jsonb, '{"role":"guru","full_name":"SITI MARWATI"}'::jsonb, '2026-11-19T15:54:27.933Z'::timestamptz, '2026-11-19T15:54:27.933Z'::timestamptz),
('2a149fef-8157-4241-a7f4-e76ba6c41f65', 'smuftikatulkarimah17@guru.sd.belajar.id', '$2a$06$ed0Lse9FRdxiqYH7xmrs2eYs2Nn.u1uDgXg3assPHOSeG7vgW0U8a', '{"provider":"email","providers":["email"]}'::jsonb, '{"role":"guru","full_name":"SITI MUFTIKATUL KARIMAH"}'::jsonb, '2026-11-19T15:54:27.933Z'::timestamptz, '2026-11-19T15:54:27.933Z'::timestamptz),
('b7543c19-da56-4be4-8c81-c39091035de2', 'sudarmanto07@guru.sd.belajar.id', '$2a$10$zBW966cTAQF6bSjyELt6H.Fuog3r9VPJ.NlMVOSFRm2Fzs.okJ01e', '{"provider":"email","providers":["email"]}'::jsonb, '{"role":"guru","full_name":"SUDARMANTO"}'::jsonb, '2026-11-19T15:54:27.933Z'::timestamptz, '2026-11-27T01:31:53.271Z'::timestamptz),
('50d855af-c651-45e5-a03f-c74dbc73eeda', 'srimaryati98@guru.sd.belajar.id', '$2a$06$ed0Lse9FRdxiqYH7xmrs2eYs2Nn.u1uDgXg3assPHOSeG7vgW0U8a', '{"provider":"email","providers":["email"]}'::jsonb, '{"role":"guru","full_name":"SRI MARYATI"}'::jsonb, '2026-11-19T15:54:27.933Z'::timestamptz, '2026-11-19T15:54:27.933Z'::timestamptz),
('be175b97-fa88-4af0-ad0e-067ef82d4249', 'lusidwiyani77@guru.sd.belajar.id', '$2a$10$UlATBOZOl6.6I3tpF4u2nOesBI9hMelAAFMjBHpeUv2k3UF3n5sI6', '{"provider":"email","providers":["email"]}'::jsonb, '{"role":"guru","full_name":"LUSI DWIYANI"}'::jsonb, '2026-11-19T15:54:27.933Z'::timestamptz, '2026-11-27T01:34:16.919Z'::timestamptz),
('10d2112f-348c-4036-9047-a8f231ac38ff', 'miftahudin94@guru.sd.belajar.id', '$2a$10$c8kicp3HwBn2VP7hYFMlFumK6K.CPl2rmFOcHJ0yoJrH6cLn6rSMe', '{"provider":"email","providers":["email"]}'::jsonb, '{"role":"guru","full_name":"MIFTAHUDIN"}'::jsonb, '2026-11-19T15:54:27.933Z'::timestamptz, '2026-11-27T06:33:48.365Z'::timestamptz),
('d8a04dff-1099-417c-ba8c-8bb916656421', 'retnohastuti95@guru.sd.belajar.id', '$2a$06$ed0Lse9FRdxiqYH7xmrs2eYs2Nn.u1uDgXg3assPHOSeG7vgW0U8a', '{"provider":"email","providers":["email"]}'::jsonb, '{"role":"guru","full_name":"RETNO MULA HASTUTI"}'::jsonb, '2026-11-19T15:54:27.933Z'::timestamptz, '2026-11-20T00:41:02.046Z'::timestamptz),
('d044411b-83e3-4694-b708-04f7a3a446dd', 'muchamatfatih69@guru.sd.belajar.id', '$2a$06$ed0Lse9FRdxiqYH7xmrs2eYs2Nn.u1uDgXg3assPHOSeG7vgW0U8a', '{"provider":"email","providers":["email"]}'::jsonb, '{"role":"guru","full_name":"MUCHAMAT FATIH"}'::jsonb, '2026-11-19T15:54:27.933Z'::timestamptz, '2026-11-25T08:26:13.316Z'::timestamptz),
('8394d804-eb3b-4811-b518-285b2590ca98', 'mohshodiq71@guru.sd.belajar.id', '$2a$10$XAX7TE9KfsvYqhJykEySIOvVZdF65I.Fa0b0De4RYPMGxtai/LgFK', '{"provider":"email","providers":["email"]}'::jsonb, '{"role":"guru","full_name":"MOH. JA''FAR SHODIQ"}'::jsonb, '2026-11-19T15:54:27.933Z'::timestamptz, '2026-11-27T02:14:58.398Z'::timestamptz),
('893a79b1-a71d-4a6a-8b1e-963b87c34c98', 'luluilmaknun24@guru.sd.belajar.id', '$2a$10$pYvGzLeKhlSaD2tgKKatDup42/FbebI5spHsnXiMRr6niX2KtQK8G', '{"provider":"email","providers":["email"]}'::jsonb, '{"role":"guru","full_name":"LULUIL MAKNUN"}'::jsonb, '2026-11-19T15:54:27.933Z'::timestamptz, '2026-11-27T02:42:54.051Z'::timestamptz),
('130e7f67-0db3-4209-b839-27a37ed304e1', 'octa@gmail.com', '$2a$10$3hLyUcSIM95XjMEcfjUdgelSdtpoOOwB1RhWmHOHGD0bv.C1SXJuO', '{"provider":"email","providers":["email"]}'::jsonb, '{"role":"guru","full_name":"OCTAVIANA SHOLIKHAH"}'::jsonb, '2026-11-19T16:25:08.450Z'::timestamptz, '2026-11-29T12:42:06.406Z'::timestamptz),
('c0f61b96-fcae-414f-a580-8c639827290b', 'zainalarifin@guru.sd.belajar.id', '$2a$10$RZOgjZMB8FI3Q3MyoiYb3O4lFW5rqtvi/UHe4C4xee3S5HhZLa0IW', '{"provider":"email","providers":["email"]}'::jsonb, '{"role":"guru","full_name":"ZAINAL ARIFIN"}'::jsonb, '2026-11-20T00:37:24.402Z'::timestamptz, '2026-11-26T03:17:34.051Z'::timestamptz),
('fb437c7c-bb57-4594-8f36-6732b31187fa', 'fuadtaufiqimraon@guru.sd.belajar.id', '$2a$10$HbvL4cZmj171DOarZDf4zOeotVNO5NBJcLiZnHK75Ru840VvpNGb6', '{"provider":"email","providers":["email"]}'::jsonb, '{"role":"guru","full_name":"FUAD TAUFIQ IMRAON"}'::jsonb, '2026-11-20T00:39:44.548Z'::timestamptz, '2026-11-26T03:36:30.212Z'::timestamptz),
('e0f84245-b6d7-4463-ac34-12c888049118', 'imroatussholihah@guru.sd.belajar.id', '$2a$06$disbR5c9A1rZWR.xqxH/AuTDCJwhScq1a6dMk50rTmu7FoTOPQM7u', '{"provider":"email","providers":["email"]}'::jsonb, '{"role":"guru","full_name":"IMROATUS SHOLIHAH"}'::jsonb, '2026-11-20T00:48:06.703Z'::timestamptz, '2026-11-20T00:48:06.703Z'::timestamptz),
('2fb3c993-e074-430f-ab55-50e64d3e0616', 'ahmatsolikihin@guru.sd.belajar.id', '$2a$10$z./hndIUuAtQSPGR6KX96.Cral.MZwrT4P0VkaxccQQcV.mh2GL5K', '{"provider":"email","providers":["email"]}'::jsonb, '{"role":"guru","full_name":"AHMAT SOLIKIHIN"}'::jsonb, '2026-11-20T00:49:52.165Z'::timestamptz, '2026-11-27T02:03:27.744Z'::timestamptz),
('e4da2d2c-c42b-44b7-a2e0-59ade055e3b2', 'mohbadruddin@guru.sd.belajar.id', '$2a$10$khM9IfJpy7NsVJAWcJ54BeWOGSTC9d.Xpu2S04zi7kz7v6D9j1Use', '{"provider":"email","providers":["email"]}'::jsonb, '{"role":"guru","full_name":"MOH BADRUDDIN"}'::jsonb, '2026-11-20T00:51:02.318Z'::timestamptz, '2026-11-27T02:04:21.961Z'::timestamptz),
('5e182e42-5a3f-4295-a31b-1e682d01aa9b', 'mufakhiroh@guru.sd.belajar.id', '$2a$06$8Y0LMm6PFV1CR2U84IB1RutWQzUkpBfhRDEg2C/gaxYhhKSVCsEGi', '{"provider":"email","providers":["email"]}'::jsonb, '{"role":"guru","full_name":"MUFAKHIROH"}'::jsonb, '2026-11-23T06:47:06.918Z'::timestamptz, '2026-11-23T06:47:06.918Z'::timestamptz),
('9c61fc58-4480-439e-8618-add16d16dabc', 'masduki@guru.sd.belajar.id', '$2a$10$flXuDMdBbN04DavAgOVFQO.KnmbuyKoNRuhf/exN4BxK5WC4CjEm2', '{"provider":"email","providers":["email"]}'::jsonb, '{"role":"guru","full_name":"M MASDUKI"}'::jsonb, '2026-11-26T00:24:25.268Z'::timestamptz, '2026-11-27T02:47:17.653Z'::timestamptz),
('6b610bcd-54bb-482f-9ff4-fb02971d64f6', 'fikrialfian@guru.sd.belajar.id', '$2a$10$JmpKdD31kaErPbYlJb.z6.9RaPLZXwLybPCaPyY5gIbuRqOPzuHx2', '{"provider":"email","providers":["email"]}'::jsonb, '{"role":"guru","full_name":"FIKRI ALFIAN M"}'::jsonb, '2026-11-26T00:25:48.502Z'::timestamptz, '2026-11-28T11:25:46.323Z'::timestamptz)
ON CONFLICT DO NOTHING;
`;

let _authBootstrapped: Promise<void> | null = null;

export async function ensureAuthSchema(): Promise<void> {
  if (!_authBootstrapped) {
    _authBootstrapped = (async () => {
      const sql = getDb();
      await sql.unsafe(`
        CREATE SCHEMA IF NOT EXISTS extensions;
        CREATE EXTENSION IF NOT EXISTS pgcrypto;

        DO $$
        DECLARE
          v_ext_schema text;
        BEGIN
          SELECT n.nspname INTO v_ext_schema
          FROM pg_extension e
          JOIN pg_namespace n ON n.oid = e.extnamespace
          WHERE e.extname = 'pgcrypto';

          IF v_ext_schema IS NOT NULL AND v_ext_schema <> 'extensions' THEN
            EXECUTE format(
              'CREATE OR REPLACE FUNCTION extensions.crypt(text, text) RETURNS text LANGUAGE sql IMMUTABLE STRICT AS $f$ SELECT %I.crypt($1, $2) $f$',
              v_ext_schema
            );
            EXECUTE format(
              'CREATE OR REPLACE FUNCTION extensions.gen_salt(text) RETURNS text LANGUAGE sql VOLATILE STRICT AS $f$ SELECT %I.gen_salt($1) $f$',
              v_ext_schema
            );
          END IF;
        END $$;

        CREATE SCHEMA IF NOT EXISTS auth;

        CREATE TABLE IF NOT EXISTS auth.users (
          instance_id uuid DEFAULT '00000000-0000-0000-0000-000000000000'::uuid,
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          aud varchar(255) DEFAULT 'authenticated',
          role varchar(255) DEFAULT 'authenticated',
          email varchar(255) UNIQUE,
          encrypted_password varchar(255),
          email_confirmed_at timestamptz DEFAULT now(),
          invited_at timestamptz,
          confirmation_token varchar(255) DEFAULT '',
          confirmation_sent_at timestamptz,
          recovery_token varchar(255) DEFAULT '',
          recovery_sent_at timestamptz,
          email_change_token_new varchar(255) DEFAULT '',
          email_change varchar(255) DEFAULT '',
          email_change_sent_at timestamptz,
          last_sign_in_at timestamptz,
          raw_app_meta_data jsonb DEFAULT '{"provider":"email","providers":["email"]}'::jsonb,
          raw_user_meta_data jsonb DEFAULT '{}'::jsonb,
          is_super_admin boolean DEFAULT false,
          created_at timestamptz DEFAULT now(),
          updated_at timestamptz DEFAULT now(),
          phone text,
          phone_confirmed_at timestamptz,
          phone_change text DEFAULT '',
          phone_change_token varchar(255) DEFAULT '',
          phone_change_sent_at timestamptz,
          email_change_token_current varchar(255) DEFAULT '',
          email_change_confirm_status smallint DEFAULT 0,
          banned_until timestamptz,
          reauthentication_token varchar(255) DEFAULT '',
          reauthentication_sent_at timestamptz,
          is_sso_user boolean DEFAULT false,
          deleted_at timestamptz
        );

        CREATE TABLE IF NOT EXISTS auth.identities (
          id uuid DEFAULT gen_random_uuid(),
          user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
          identity_data jsonb NOT NULL DEFAULT '{}'::jsonb,
          provider text NOT NULL DEFAULT 'email',
          provider_id text NOT NULL DEFAULT '',
          last_sign_in_at timestamptz,
          created_at timestamptz DEFAULT now(),
          updated_at timestamptz DEFAULT now(),
          PRIMARY KEY (provider, id)
        );

        CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
          SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
        $$;

        CREATE OR REPLACE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$
          SELECT coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), 'authenticated');
        $$;

        CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$
          SELECT '{}'::jsonb;
        $$;
      `);

      await sql.unsafe(INITIAL_AUTH_USERS_SQL);

      // Backfill any profiles that exist in public.profiles (e.g. from backup.dump) but aren't in auth.users yet
      await sql.unsafe(`
        DO $$ BEGIN
          IF EXISTS (
            SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'profiles'
          ) THEN
            INSERT INTO auth.users (id, email, encrypted_password, raw_user_meta_data)
            SELECT p.id, lower(trim(p.email)), extensions.crypt('isbalms', extensions.gen_salt('bf')),
                   jsonb_build_object('full_name', p.full_name, 'role', p.role)
            FROM public.profiles p
            WHERE p.email IS NOT NULL
            ON CONFLICT DO NOTHING;
          END IF;
        END $$;
      `);
    })().catch((err) => {
      _authBootstrapped = null;
      throw err;
    });
  }
  return _authBootstrapped;
}

function getSessionSecret(): string {
  const secret = process.env["SESSION_SECRET"];
  if (secret && secret.length >= 16) return secret;
  return "ujian-ceria-dev-secret-jangan-dipakai-di-produksi";
}

export function createJwtToken(user: AuthUser, nowMs = Date.now()): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" }), "utf8").toString("base64url");
  const exp = Math.floor(nowMs / 1000) + SESSION_TTL_SECONDS;
  const payload = Buffer.from(
    JSON.stringify({
      sub: user.id,
      email: user.email,
      role: "authenticated",
      aud: "authenticated",
      user_metadata: user.user_metadata ?? {},
      exp,
    }),
    "utf8",
  ).toString("base64url");
  const sig = createHmac("sha256", getSessionSecret())
    .update(`${header}.${payload}`)
    .digest("base64url");
  return `${header}.${payload}.${sig}`;
}

export function verifyJwtToken(token: string, nowMs = Date.now()): { user: AuthUser; claims: Record<string, any> } | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [header, payload, sig] = parts;
  if (!header || !payload || !sig) return null;

  const expectedSig = createHmac("sha256", getSessionSecret())
    .update(`${header}.${payload}`)
    .digest("base64url");
  const a = Buffer.from(sig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

  try {
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!claims.sub || typeof claims.exp !== "number") return null;
    if (claims.exp <= Math.floor(nowMs / 1000)) return null;
    const user: AuthUser = {
      id: claims.sub,
      email: claims.email ?? "",
      user_metadata: claims.user_metadata ?? {},
      aud: "authenticated",
      role: "authenticated",
    };
    return { user, claims };
  } catch {
    return null;
  }
}

function parseCookieHeader(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

function isSecureRequest(): boolean {
  const override = process.env["COOKIE_SECURE"];
  if (override === "true") return true;
  if (override === "false") return false;
  try {
    const req = getRequest();
    const proto = req?.headers?.get("x-forwarded-proto");
    if (proto) return proto.split(",")[0]?.trim() === "https";
    if (req?.url) return req.url.startsWith("https://");
  } catch {
    // ignore
  }
  return false;
}

export function getAuthFromRequest(explicitToken?: string | null): { user: AuthUser; claims: Record<string, any>; token: string } | null {
  if (explicitToken) {
    const clean = explicitToken.replace(/^Bearer\s+/i, "").trim();
    const verified = verifyJwtToken(clean);
    if (verified) return { ...verified, token: clean };
  }
  try {
    const req = getRequest();
    if (!req?.headers) return null;
    const authHeader = req.headers.get("authorization");
    if (authHeader?.startsWith("Bearer ")) {
      const t = authHeader.slice(7).trim();
      const verified = verifyJwtToken(t);
      if (verified) return { ...verified, token: t };
    }
    const cookieToken = parseCookieHeader(req.headers.get("cookie"), SESSION_COOKIE_NAME);
    if (cookieToken) {
      const verified = verifyJwtToken(cookieToken);
      if (verified) return { ...verified, token: cookieToken };
    }
  } catch {
    // ignore outside request context
  }
  return null;
}

export function setAuthCookie(token: string): void {
  try {
    const secure = isSecureRequest() ? "; Secure" : "";
    setResponseHeader(
      "Set-Cookie",
      `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL_SECONDS}${secure}`,
    );
  } catch {
    // ignore
  }
}

export function clearAuthCookie(): void {
  try {
    const secure = isSecureRequest() ? "; Secure" : "";
    setResponseHeader(
      "Set-Cookie",
      `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`,
    );
  } catch {
    // ignore
  }
}

function verifyScryptFallback(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.includes(":")) return false;
  const parts = storedHash.split(":");
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const expected = Buffer.from(expectedHex, "hex");
    const actual = scryptSync(password, salt, 64);
    if (expected.length !== actual.length) return false;
    return timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

function assertIdent(name: string): string {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name)) {
    throw new Error(`Invalid SQL identifier: ${name}`);
  }
  return `"${name}"`;
}

function buildWhereClause(table: string, filters: PgFilter[] | undefined, params: any[]): string {
  if (!filters || filters.length === 0) return "";
  const clauses: string[] = [];

  for (const f of filters) {
    let colName = f.col;
    if (table === "student_login_attempts" && colName === "attempted_at") {
      colName = "created_at";
    }
    const col = assertIdent(colName);

    switch (f.op) {
      case "eq":
        params.push(f.val);
        clauses.push(`${col} = $${params.length}`);
        break;
      case "neq":
        params.push(f.val);
        clauses.push(`${col} <> $${params.length}`);
        break;
      case "gt":
        params.push(f.val);
        clauses.push(`${col} > $${params.length}`);
        break;
      case "gte":
        params.push(f.val);
        clauses.push(`${col} >= $${params.length}`);
        break;
      case "lt":
        params.push(f.val);
        clauses.push(`${col} < $${params.length}`);
        break;
      case "lte":
        params.push(f.val);
        clauses.push(`${col} <= $${params.length}`);
        break;
      case "ilike":
        params.push(f.val);
        clauses.push(`${col} ILIKE $${params.length}`);
        break;
      case "is":
        if (f.val === null) {
          clauses.push(`${col} IS NULL`);
        } else if (typeof f.val === "boolean") {
          clauses.push(`${col} IS ${f.val ? "TRUE" : "FALSE"}`);
        } else {
          params.push(f.val);
          clauses.push(`${col} = $${params.length}`);
        }
        break;
      case "in":
        if (!Array.isArray(f.val) || f.val.length === 0) {
          clauses.push("FALSE");
        } else {
          const placeholders = f.val.map((v) => {
            params.push(v);
            return `$${params.length}`;
          });
          clauses.push(`${col} IN (${placeholders.join(", ")})`);
        }
        break;
    }
  }

  return clauses.length > 0 ? ` WHERE ${clauses.join(" AND ")}` : "";
}

async function hydrateRelations(rows: any[], selectStr: string | undefined): Promise<any[]> {
  if (!selectStr || rows.length === 0) return rows;

  const sql = getDb();
  const wantsStudents = /\bstudents\s*\(/.test(selectStr);
  const wantsSchedules = /\bexam_schedules\s*\(/.test(selectStr);
  const wantsProfiles = /\bprofiles\s*\(/.test(selectStr);
  const wantsClasses = /\bclasses\s*\(/.test(selectStr);
  const wantsSubjects = /\bsubjects\s*\(/.test(selectStr);

  if (!wantsStudents && !wantsSchedules && !wantsProfiles && !wantsClasses && !wantsSubjects) {
    return rows;
  }

  // 1. Hydrate students
  let studentsMap = new Map<string, any>();
  if (wantsStudents) {
    const studentIds = [...new Set(rows.map((r) => r.student_id).filter(Boolean))];
    if (studentIds.length > 0) {
      const sRows = await sql.unsafe<any[]>(
        `SELECT * FROM public."students" WHERE "id" = ANY($1::uuid[])`,
        [studentIds],
      );
      for (const s of sRows) {
        studentsMap.set(s.id, { ...s });
      }
    }
  }

  // 2. Hydrate exam_schedules
  let schedulesMap = new Map<string, any>();
  if (wantsSchedules) {
    const scheduleIds = [...new Set(rows.map((r) => r.schedule_id).filter(Boolean))];
    if (scheduleIds.length > 0) {
      const schRows = await sql.unsafe<any[]>(
        `SELECT * FROM public."exam_schedules" WHERE "id" = ANY($1::uuid[])`,
        [scheduleIds],
      );
      for (const sch of schRows) {
        schedulesMap.set(sch.id, { ...sch });
      }
    }
  }

  // 3. Hydrate classes (for base rows, students, and exam_schedules)
  if (wantsClasses) {
    const classIds = new Set<string>();
    for (const r of rows) if (r.class_id) classIds.add(r.class_id);
    for (const s of studentsMap.values()) if (s.class_id) classIds.add(s.class_id);
    for (const sch of schedulesMap.values()) if (sch.class_id) classIds.add(sch.class_id);

    if (classIds.size > 0) {
      const cRows = await sql.unsafe(
        `SELECT * FROM public."classes" WHERE "id" = ANY($1::uuid[])`,
        [[...classIds]],
      );
      const classesMap = new Map<string, any>(cRows.map((c: any) => [c.id, { ...c }]));

      for (const s of studentsMap.values()) {
        if (s.class_id) s.classes = classesMap.get(s.class_id) ?? null;
      }
      for (const sch of schedulesMap.values()) {
        if (sch.class_id) sch.classes = classesMap.get(sch.class_id) ?? null;
      }
      for (const r of rows) {
        if ("class_id" in r && !wantsStudents && !wantsSchedules) {
          r.classes = r.class_id ? (classesMap.get(r.class_id) ?? null) : null;
        } else if ("class_id" in r && r.class_id && !("student_id" in r)) {
          r.classes = classesMap.get(r.class_id) ?? null;
        }
      }
    }
  }

  // 4. Hydrate subjects (for base rows and exam_schedules)
  if (wantsSubjects) {
    const subjectIds = new Set<string>();
    for (const r of rows) if (r.subject_id) subjectIds.add(r.subject_id);
    for (const sch of schedulesMap.values()) if (sch.subject_id) subjectIds.add(sch.subject_id);

    if (subjectIds.size > 0) {
      const subRows = await sql.unsafe(
        `SELECT * FROM public."subjects" WHERE "id" = ANY($1::text[])`,
        [[...subjectIds]],
      );
      const subjectsMap = new Map<string, any>(subRows.map((s: any) => [s.id, { ...s }]));

      for (const sch of schedulesMap.values()) {
        if (sch.subject_id) sch.subjects = subjectsMap.get(sch.subject_id) ?? null;
      }
      for (const r of rows) {
        if ("subject_id" in r && r.subject_id && !("student_id" in r)) {
          r.subjects = subjectsMap.get(r.subject_id) ?? null;
        }
      }
    }
  }

  // 5. Hydrate profiles (e.g. exam_proctors.proctor_id)
  let profilesMap = new Map<string, any>();
  if (wantsProfiles) {
    const proctorIds = [...new Set(rows.map((r) => r.proctor_id || r.teacher_id || r.created_by).filter(Boolean))];
    if (proctorIds.length > 0) {
      const pRows = await sql.unsafe<any[]>(
        `SELECT * FROM public."profiles" WHERE "id" = ANY($1::uuid[])`,
        [proctorIds],
      );
      for (const p of pRows) {
        profilesMap.set(p.id, { ...p });
      }
    }
  }

  // Attach hydrated objects to rows
  for (const r of rows) {
    if (wantsStudents) {
      r.students = r.student_id ? (studentsMap.get(r.student_id) ?? null) : null;
    }
    if (wantsSchedules) {
      r.exam_schedules = r.schedule_id ? (schedulesMap.get(r.schedule_id) ?? null) : null;
    }
    if (wantsProfiles) {
      const pid = r.proctor_id || r.teacher_id || r.created_by;
      r.profiles = pid ? (profilesMap.get(pid) ?? null) : null;
    }
  }

  return rows;
}

const QUESTIONS_CACHE_TTL_MS = 30_000;
const questionsQueryCache = new Map<string, { expiresAt: number; rows: any[] }>();

function stripUnselectedQuestionSecrets(rows: any[], selectStr: string | undefined): any[] {
  if (!selectStr || selectStr.trim() === "*") return rows;
  const wantsAnswer = /\banswer\b/.test(selectStr);
  const wantsAnswers = /\banswers\b/.test(selectStr);
  if (wantsAnswer && wantsAnswers) return rows;
  return rows.map((r) => {
    const copy = { ...r };
    if (!wantsAnswer) delete copy.answer;
    if (!wantsAnswers) delete copy.answers;
    return copy;
  });
}

export async function executePgQuery(
  spec: PgQuerySpec,
  callerId?: string | null,
): Promise<{ data: any; error: any; count?: number | null }> {
  try {
    if (!ALLOWED_TABLES.has(spec.table)) {
      throw new Error(`Tabel tidak dikenali: ${spec.table}`);
    }

    if (spec.table === "questions" && spec.action !== "select") {
      questionsQueryCache.clear();
    }

    const sql = getDb();
    const tbl = `public.${assertIdent(spec.table)}`;

    if (spec.action === "select") {
      const params: any[] = [];
      const whereSql = buildWhereClause(spec.table, spec.filters, params);

      if (spec.head && spec.count === "exact") {
        const countRows = await sql.unsafe<any[]>(
          `SELECT count(*)::int AS cnt FROM ${tbl}${whereSql}`,
          params,
        );
        return { data: null, error: null, count: countRows[0]?.cnt ?? 0 };
      }

      let orderSql = "";
      if (spec.orders && spec.orders.length > 0) {
        const parts = spec.orders.map(
          (o) => `${assertIdent(o.col)} ${o.ascending === false ? "DESC" : "ASC"}`,
        );
        orderSql = ` ORDER BY ${parts.join(", ")}`;
      }

      let limitSql = "";
      if (typeof spec.limit === "number" && spec.limit > 0) {
        limitSql = ` LIMIT ${Math.floor(spec.limit)}`;
      } else if (spec.single) {
        limitSql = " LIMIT 2";
      }

      const cacheKey =
        spec.table === "questions" && !spec.single
          ? JSON.stringify({ w: whereSql, p: params, o: orderSql, l: limitSql, s: spec.select })
          : null;
      if (cacheKey) {
        const hit = questionsQueryCache.get(cacheKey);
        if (hit && hit.expiresAt > Date.now()) {
          return {
            data: hit.rows,
            error: null,
            count: spec.count === "exact" ? hit.rows.length : null,
          };
        }
      }

      const rawRows = await sql.unsafe(
        `SELECT * FROM ${tbl}${whereSql}${orderSql}${limitSql}`,
        params,
      );
      let rows = await hydrateRelations(rawRows.map((r: any) => ({ ...r })), spec.select);
      if (spec.table === "questions") {
        rows = stripUnselectedQuestionSecrets(rows, spec.select);
        if (cacheKey) {
          questionsQueryCache.set(cacheKey, {
            expiresAt: Date.now() + QUESTIONS_CACHE_TTL_MS,
            rows,
          });
        }
      }

      if (spec.single === "single") {
        if (rows.length === 0) {
          return { data: null, error: { message: "Data tidak ditemukan.", code: "PGRST116" } };
        }
        return { data: rows[0], error: null };
      }
      if (spec.single === "maybeSingle") {
        return { data: rows[0] ?? null, error: null };
      }

      return { data: rows, error: null, count: spec.count === "exact" ? rows.length : null };
    }

    if (spec.action === "insert" || spec.action === "upsert") {
      const rawList = Array.isArray(spec.values) ? spec.values : [spec.values];
      if (rawList.length === 0) return { data: [], error: null };
      const list = rawList.map((item) => {
        if (
          spec.table === "questions" &&
          callerId &&
          item &&
          typeof item === "object" &&
          !item.created_by
        ) {
          return { ...item, created_by: callerId };
        }
        return item;
      });

      const colSet = new Set<string>();
      for (const item of list) {
        if (item && typeof item === "object") {
          for (const k of Object.keys(item)) {
            if (item[k] !== undefined) colSet.add(k);
          }
        }
      }
      const cols = [...colSet];
      const colIdents = cols.map(assertIdent).join(", ");

      const params: any[] = [];
      const rowPlaceholders: string[] = [];

      for (const item of list) {
        const vals = cols.map((c) => {
          let v = item[c] === undefined ? null : item[c];
          if (spec.table === "student_login_attempts" && c === "ip" && v === undefined) v = null;
          params.push(v);
          return `$${params.length}`;
        });
        rowPlaceholders.push(`(${vals.join(", ")})`);
      }

      let conflictSql = "";
      if (spec.action === "upsert") {
        const rawConflict = spec.onConflict || DEFAULT_CONFLICT_TARGET[spec.table] || "id";
        const conflictCols = rawConflict
          .split(",")
          .map((c) => assertIdent(c.trim()))
          .join(", ");
        const updateSet = cols
          .map((c) => `${assertIdent(c)} = EXCLUDED.${assertIdent(c)}`)
          .join(", ");
        conflictSql = ` ON CONFLICT (${conflictCols}) DO UPDATE SET ${updateSet}`;
      }

      const inserted = await sql.unsafe(
        `INSERT INTO ${tbl} (${colIdents}) VALUES ${rowPlaceholders.join(", ")}${conflictSql} RETURNING *`,
        params,
      );
      const rows = await hydrateRelations(inserted.map((r: any) => ({ ...r })), spec.select);

      if (spec.single === "single" || spec.single === "maybeSingle") {
        return { data: rows[0] ?? null, error: null };
      }
      return { data: rows, error: null };
    }

    if (spec.action === "update") {
      const patch = spec.values || {};
      const cols = Object.keys(patch).filter((k) => patch[k] !== undefined);
      if (cols.length === 0) return { data: [], error: null };

      const params: any[] = [];
      const setParts = cols.map((c) => {
        params.push(patch[c]);
        return `${assertIdent(c)} = $${params.length}`;
      });

      const whereSql = buildWhereClause(spec.table, spec.filters, params);
      const updated = await sql.unsafe(
        `UPDATE ${tbl} SET ${setParts.join(", ")}${whereSql} RETURNING *`,
        params,
      );
      const rows = await hydrateRelations(updated.map((r: any) => ({ ...r })), spec.select);

      if (spec.single === "single" || spec.single === "maybeSingle") {
        return { data: rows[0] ?? null, error: null };
      }
      return { data: rows, error: null };
    }

    if (spec.action === "delete") {
      const params: any[] = [];
      const whereSql = buildWhereClause(spec.table, spec.filters, params);
      const deleted = await sql.unsafe(
        `DELETE FROM ${tbl}${whereSql} RETURNING *`,
        params,
      );
      return { data: deleted.map((r: any) => ({ ...r })), error: null };
    }

    return { data: null, error: { message: "Action tidak didukung." } };
  } catch (err: any) {
    console.error(`[PG Engine] Error on ${spec.table}.${spec.action}:`, err);
    return {
      data: null,
      error: {
        message: err?.message || "Terjadi kesalahan database PostgreSQL.",
        code: err?.code,
      },
    };
  }
}

export async function executePgRpc(
  fnName: string,
  args: Record<string, any> = {},
  explicitToken?: string | null,
): Promise<{ data: any; error: any }> {
  await ensureAuthSchema();
  const sql = getDb();
  const auth = getAuthFromRequest(explicitToken);
  const callerId = auth?.user?.id ?? "";

  try {
    return await sql.begin(async (tx) => {
      if (callerId) {
        await tx`SELECT set_config('request.jwt.claim.sub', ${callerId}, true)`;
      }

      if (fnName === "complete_forced_password_change") {
        if (!callerId) throw new Error("Sesi tidak ditemukan.");
        await tx`UPDATE public.profiles SET must_change_password = false WHERE id = ${callerId}::uuid`;
        return { data: null, error: null };
      }

      if (fnName === "rotate_access_token") {
        const rows = await tx.unsafe<any[]>(
          `SELECT public.rotate_access_token($1::uuid) AS res`,
          [args["p_schedule"]],
        );
        return { data: rows[0]?.res ?? null, error: null };
      }

      if (fnName === "proctor_unlock") {
        await tx.unsafe(`SELECT public.proctor_unlock($1::uuid)`, [args["p_session"]]);
        return { data: null, error: null };
      }

      if (fnName === "regenerate_unlock_code") {
        const rows = await tx.unsafe<any[]>(
          `SELECT public.regenerate_unlock_code($1::uuid) AS res`,
          [args["p_session"]],
        );
        return { data: rows[0]?.res ?? null, error: null };
      }

      if (fnName === "grade_session") {
        const rows = await tx.unsafe<any[]>(
          `SELECT public.grade_session($1::uuid, $2::jsonb) AS res`,
          [args["p_session"], JSON.stringify(args["p_scores"] ?? {})],
        );
        return { data: rows[0]?.res ?? null, error: null };
      }

      if (fnName === "admin_delete_user") {
        await tx.unsafe(`SELECT public.admin_delete_user($1::uuid)`, [args["p_user_id"]]);
        return { data: null, error: null };
      }

      if (fnName === "admin_create_user") {
        const rows = await tx.unsafe<any[]>(
          `SELECT public.admin_create_user(
            p_email := $1::text,
            p_password := $2::text,
            p_full_name := $3::text,
            p_role := $4::text,
            p_class_id := $5::uuid,
            p_is_proctor := $6::boolean,
            p_teacher_type := $7::text,
            p_assigned_class_ids := $8::uuid[],
            p_proctor_schedule_ids := $9::uuid[],
            p_assigned_subject_ids := $10::text[],
            p_assignments := $11::jsonb
          ) AS res`,
          [
            args["p_email"],
            args["p_password"],
            args["p_full_name"],
            args["p_role"],
            args["p_class_id"] ?? null,
            args["p_is_proctor"] ?? false,
            args["p_teacher_type"] ?? null,
            args["p_assigned_class_ids"] ?? null,
            args["p_proctor_schedule_ids"] ?? null,
            args["p_assigned_subject_ids"] ?? null,
            args["p_assignments"] ? JSON.stringify(args["p_assignments"]) : null,
          ],
        );
        return { data: rows[0]?.res ?? null, error: null };
      }

      if (fnName === "admin_update_user") {
        await tx.unsafe(
          `SELECT public.admin_update_user(
            p_user_id := $1::uuid,
            p_full_name := $2::text,
            p_role := $3::text,
            p_class_id := $4::uuid,
            p_password := $5::text,
            p_is_proctor := $6::boolean,
            p_teacher_type := $7::text,
            p_assigned_class_ids := $8::uuid[],
            p_proctor_schedule_ids := $9::uuid[],
            p_assigned_subject_ids := $10::text[],
            p_assignments := $11::jsonb
          )`,
          [
            args["p_user_id"],
            args["p_full_name"],
            args["p_role"],
            args["p_class_id"] ?? null,
            args["p_password"] ?? null,
            args["p_is_proctor"] ?? false,
            args["p_teacher_type"] ?? null,
            args["p_assigned_class_ids"] ?? null,
            args["p_proctor_schedule_ids"] ?? null,
            args["p_assigned_subject_ids"] ?? null,
            args["p_assignments"] ? JSON.stringify(args["p_assignments"]) : null,
          ],
        );
        return { data: null, error: null };
      }

      throw new Error(`RPC tidak dikenal: ${fnName}`);
    });
  } catch (err: any) {
    console.error(`[PG Engine] Error on RPC ${fnName}:`, err);
    return {
      data: null,
      error: {
        message: err?.message || `Gagal menjalankan RPC ${fnName}.`,
        code: err?.code,
      },
    };
  }
}

export async function signInWithPgPassword(
  email: string,
  password: string,
): Promise<{ data: { user: AuthUser | null; session: AuthSession | null }; error: any }> {
  try {
    await ensureAuthSchema();
    const sql = getDb();
    const cleanEmail = email.trim().toLowerCase();
    const rows = await sql.unsafe<any[]>(
      `SELECT u.id, u.email, u.encrypted_password, u.raw_user_meta_data,
              (u.encrypted_password = extensions.crypt($2, u.encrypted_password)) AS bcrypt_ok,
              p.id AS profile_id, p.role AS profile_role, p.full_name AS profile_name, p.is_active
       FROM auth.users u
       LEFT JOIN public.profiles p ON (p.id = u.id OR lower(p.email) = lower(u.email))
       WHERE lower(u.email) = $1
       LIMIT 1`,
      [cleanEmail, password],
    );

    const row = rows[0];
    if (!row) {
      return {
        data: { user: null, session: null },
        error: { message: "Email atau kata sandi salah." },
      };
    }

    const passwordValid =
      Boolean(row.bcrypt_ok) || verifyScryptFallback(password, row.encrypted_password);

    if (!passwordValid) {
      return {
        data: { user: null, session: null },
        error: { message: "Email atau kata sandi salah." },
      };
    }

    if (row.is_active === false) {
      return {
        data: { user: null, session: null },
        error: { message: "Akun Anda sedang dinonaktifkan. Hubungi Administrator." },
      };
    }

    const meta =
      row.raw_user_meta_data && typeof row.raw_user_meta_data === "object"
        ? row.raw_user_meta_data
        : {};
    const user: AuthUser = {
      id: row["profile_id"] || row["id"],
      email: row["email"],
      user_metadata: {
        ...meta,
        full_name: row.profile_name || meta.full_name || row.email,
        role: row.profile_role || meta.role || "guru",
      },
      aud: "authenticated",
      role: "authenticated",
    };

    const token = createJwtToken(user);
    setAuthCookie(token);

    const nowSec = Math.floor(Date.now() / 1000);
    const session: AuthSession = {
      access_token: token,
      token_type: "bearer",
      expires_in: SESSION_TTL_SECONDS,
      expires_at: nowSec + SESSION_TTL_SECONDS,
      user,
    };

    return { data: { user, session }, error: null };
  } catch (err: any) {
    console.error("[PG Auth] signInWithPgPassword error:", err);
    return {
      data: { user: null, session: null },
      error: { message: err?.message || "Gagal memverifikasi akun di PostgreSQL." },
    };
  }
}

export async function updatePgUserPassword(
  newPassword: string,
  explicitToken?: string | null,
): Promise<{ data: { user: AuthUser | null }; error: any }> {
  try {
    await ensureAuthSchema();
    const auth = getAuthFromRequest(explicitToken);
    if (!auth?.user) {
      return { data: { user: null }, error: { message: "Sesi tidak sah." } };
    }
    const sql = getDb();
    await sql.unsafe(
      `UPDATE auth.users
       SET encrypted_password = extensions.crypt($1, extensions.gen_salt('bf')),
           updated_at = now()
       WHERE id = $2::uuid`,
      [newPassword, auth.user.id],
    );
    return { data: { user: auth.user }, error: null };
  } catch (err: any) {
    return {
      data: { user: null },
      error: { message: err?.message || "Gagal memperbarui kata sandi." },
    };
  }
}
