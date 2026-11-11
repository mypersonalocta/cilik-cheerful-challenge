export type Subject = "bindo" | "mtk" | "ppkn" | "pai" | "ipas" | "binggris" | "pjok" | "seni" | "bjawa" | "barab";

export const SUBJECTS: { id: Subject; name: string; desc: string }[] = [
  { id: "bindo", name: "Bahasa Indonesia", desc: "Membaca & memahami" },
  { id: "mtk", name: "Matematika", desc: "Berhitung & bernalar" },
  { id: "ppkn", name: "Pendidikan Pancasila", desc: "Nilai & kebangsaan" },
  { id: "pai", name: "Pendidikan Agama Islam", desc: "Akidah, ibadah & akhlak" },
  { id: "ipas", name: "IPAS", desc: "Alam & sosial" },
  { id: "binggris", name: "Bahasa Inggris", desc: "Kosakata & percakapan" },
  { id: "pjok", name: "PJOK", desc: "Olahraga & kesehatan" },
  { id: "seni", name: "Seni Budaya", desc: "Rupa, musik & tari" },
  { id: "bjawa", name: "Bahasa Jawa", desc: "Basa & budaya Jawa" },
  { id: "barab", name: "Bahasa Arab", desc: "Mufradat & percakapan" },
];

export const EXAM_MINUTES = 20;
export const GRADES = [1, 2, 3, 4, 5, 6] as const;
export const ROOMS = ["A", "B", "C", "D"] as const;
export type Room = (typeof ROOMS)[number];

export type QuestionKind = "pg" | "mcma" | "esai";

/** answer = kunci PG biasa; answers = semua kunci untuk PG kompleks (MCMA). */
/** image / optionImages = gambar soal dan gambar tiap pilihan ("" = tanpa gambar). */
export type Question = { id?: string; kind?: QuestionKind; q: string; options: string[]; answer: number; answers?: number[]; image?: string | null; optionImages?: string[] | null };

/** Jawaban murid: PG = satu indeks, MCMA = daftar indeks, null = kosong. */
export type Answer = number | number[] | null;

export const QUESTIONS: Record<Subject, Question[]> = {
  bindo: [
    { q: "Kata yang berarti 'senang' adalah…", options: ["Sedih", "Gembira", "Marah", "Takut"], answer: 1 },
    { q: "Lawan kata 'tinggi' adalah…", options: ["Besar", "Panjang", "Rendah", "Lebar"], answer: 2 },
    { q: "Huruf kapital digunakan di awal…", options: ["Kalimat", "Kata kerja", "Setiap kata", "Akhir kalimat"], answer: 0 },
    { q: "Tanda baca di akhir kalimat tanya adalah…", options: ["Titik", "Koma", "Seru", "Tanda tanya"], answer: 3 },
    { q: "'Ibu memasak di dapur.' Siapa yang memasak?", options: ["Ayah", "Ibu", "Kakak", "Adik"], answer: 1 },
    { kind: "mcma", q: "Manakah yang termasuk kata benda? (pilih semua yang benar)", options: ["Meja", "Berlari", "Buku", "Indah"], answer: -1, answers: [0, 2] },
  ],
  mtk: [
    { q: "8 + 7 = …", options: ["14", "15", "16", "13"], answer: 1 },
    { q: "12 − 5 = …", options: ["7", "6", "8", "5"], answer: 0 },
    { q: "3 × 4 = …", options: ["7", "10", "12", "14"], answer: 2 },
    { q: "20 : 5 = …", options: ["5", "4", "3", "6"], answer: 1 },
    { q: "Bangun yang memiliki 3 sisi adalah…", options: ["Persegi", "Lingkaran", "Segitiga", "Trapesium"], answer: 2 },
    { kind: "mcma", q: "Manakah bilangan genap? (pilih semua yang benar)", options: ["4", "7", "10", "13"], answer: -1, answers: [0, 2] },
  ],
  ppkn: [
    { q: "Lambang negara Indonesia adalah…", options: ["Garuda Pancasila", "Harimau", "Banteng", "Merpati"], answer: 0 },
    { q: "Sila pertama Pancasila berlambang…", options: ["Rantai", "Bintang", "Pohon beringin", "Padi dan kapas"], answer: 1 },
    { q: "Bendera Indonesia berwarna…", options: ["Merah biru", "Putih hijau", "Merah putih", "Kuning merah"], answer: 2 },
    { q: "Sikap saat teman berbeda agama berdoa adalah…", options: ["Mengganggu", "Menghormati", "Menertawakan", "Pergi"], answer: 1 },
    { q: "Hari Kemerdekaan Indonesia diperingati tanggal…", options: ["17 Agustus", "1 Juni", "2 Mei", "10 November"], answer: 0 },
    { kind: "mcma", q: "Contoh sikap menghargai teman adalah… (pilih semua yang benar)", options: ["Mendengarkan teman bicara", "Mengejek teman", "Meminjamkan pensil", "Merusak barang teman"], answer: -1, answers: [0, 2] },
  ],
  pai: [
    { q: "Rukun Islam yang pertama adalah…", options: ["Salat", "Zakat", "Syahadat", "Puasa"], answer: 2 },
    { q: "Salat wajib dalam sehari semalam ada… waktu", options: ["3", "4", "5", "6"], answer: 2 },
    { q: "Kitab suci umat Islam adalah…", options: ["Al-Qur'an", "Injil", "Taurat", "Zabur"], answer: 0 },
    { q: "Sebelum salat kita harus…", options: ["Makan", "Berwudu", "Tidur", "Bermain"], answer: 1 },
    { q: "Nabi terakhir adalah Nabi…", options: ["Musa", "Isa", "Ibrahim", "Muhammad"], answer: 3 },
    { kind: "mcma", q: "Manakah yang termasuk rukun Islam? (pilih semua yang benar)", options: ["Salat", "Zakat", "Berwisata", "Puasa Ramadan"], answer: -1, answers: [0, 1, 3] },
  ],
  ipas: [
    { q: "Tumbuhan membuat makanan dengan bantuan…", options: ["Bulan", "Sinar matahari", "Angin", "Batu"], answer: 1 },
    { q: "Hewan yang berkembang biak dengan bertelur adalah…", options: ["Kucing", "Sapi", "Ayam", "Kambing"], answer: 2 },
    { q: "Alat untuk melihat adalah…", options: ["Mata", "Telinga", "Hidung", "Lidah"], answer: 0 },
    { q: "Air yang dipanaskan akan berubah menjadi…", options: ["Es", "Uap", "Pasir", "Batu"], answer: 1 },
    { q: "Ibu kota Provinsi Jawa Tengah adalah…", options: ["Solo", "Magelang", "Semarang", "Kudus"], answer: 2 },
    { kind: "mcma", q: "Hewan yang hidup di air adalah… (pilih semua yang benar)", options: ["Ikan", "Kambing", "Lumba-lumba", "Ayam"], answer: -1, answers: [0, 2] },
  ],
  binggris: [
    { q: "'Kucing' in English is…", options: ["Dog", "Cat", "Bird", "Fish"], answer: 1 },
    { q: "'Good morning' artinya…", options: ["Selamat malam", "Selamat siang", "Selamat pagi", "Selamat tidur"], answer: 2 },
    { q: "Red, blue, green are…", options: ["Colors", "Animals", "Fruits", "Numbers"], answer: 0 },
    { q: "Angka 7 dalam bahasa Inggris adalah…", options: ["Six", "Eight", "Nine", "Seven"], answer: 3 },
    { q: "'Book' artinya…", options: ["Pensil", "Buku", "Meja", "Tas"], answer: 1 },
    { kind: "mcma", q: "Which ones are fruits? (pilih semua yang benar)", options: ["Apple", "Chair", "Banana", "Pencil"], answer: -1, answers: [0, 2] },
  ],
  pjok: [
    { q: "Sebelum olahraga sebaiknya melakukan…", options: ["Pemanasan", "Tidur", "Makan banyak", "Pendinginan"], answer: 0 },
    { q: "Permainan sepak bola dimainkan dengan…", options: ["Tangan", "Kaki", "Kepala saja", "Raket"], answer: 1 },
    { q: "Agar gigi sehat kita harus…", options: ["Makan permen", "Sikat gigi", "Minum soda", "Tidak mandi"], answer: 1 },
    { q: "Jumlah pemain bola voli satu regu adalah…", options: ["5", "6", "7", "11"], answer: 1 },
    { q: "Makanan bergizi contohnya…", options: ["Sayur dan buah", "Keripik", "Permen", "Minuman bersoda"], answer: 0 },
    { kind: "mcma", q: "Contoh olahraga permainan bola adalah… (pilih semua yang benar)", options: ["Sepak bola", "Renang", "Bola basket", "Lari"], answer: -1, answers: [0, 2] },
  ],
  seni: [
    { q: "Warna primer adalah merah, kuning, dan…", options: ["Hijau", "Biru", "Ungu", "Oranye"], answer: 1 },
    { q: "Campuran merah dan kuning menghasilkan…", options: ["Oranye", "Hijau", "Ungu", "Cokelat"], answer: 0 },
    { q: "Angklung berasal dari daerah…", options: ["Jawa Barat", "Bali", "Papua", "Aceh"], answer: 0 },
    { q: "Lagu 'Gundul-Gundul Pacul' berasal dari…", options: ["Jawa Tengah", "Sumatra", "Maluku", "Kalimantan"], answer: 0 },
    { q: "Alat musik yang dipukul adalah…", options: ["Seruling", "Gitar", "Kendang", "Biola"], answer: 2 },
    { kind: "mcma", q: "Alat musik yang dipetik adalah… (pilih semua yang benar)", options: ["Gitar", "Drum", "Kecapi", "Seruling"], answer: -1, answers: [0, 2] },
  ],
  bjawa: [
    { q: "Bahasa Jawa 'mangan' artinya…", options: ["Minum", "Makan", "Tidur", "Mandi"], answer: 1 },
    { q: "Krama dari 'mangan' adalah…", options: ["Dhahar", "Turu", "Lungguh", "Ngombe"], answer: 0 },
    { q: "'Matur nuwun' artinya…", options: ["Maaf", "Permisi", "Terima kasih", "Selamat"], answer: 2 },
    { q: "Bahasa Jawa 'sikil' artinya…", options: ["Tangan", "Kaki", "Kepala", "Mata"], answer: 1 },
    { q: "Huruf Jawa disebut aksara…", options: ["Latin", "Arab", "Hanacaraka", "Pallawa"], answer: 2 },
    { kind: "mcma", q: "Manakah yang termasuk basa krama? (pilih semua yang benar)", options: ["Dhahar", "Mangan", "Sare", "Turu"], answer: -1, answers: [0, 2] },
  ],
  barab: [
    { q: "Selamat pagi dalam bahasa Arab adalah…", options: ["صَبَاحُ الْخَيْرِ", "مَسَاءُ الْخَيْرِ", "شُكْرًا", "إِلَى اللِّقَاءِ"], answer: 0 },
    { q: "شُكْرًا artinya…", options: ["Sama-sama", "Terima kasih", "Selamat datang", "Sampai jumpa"], answer: 1 },
    { q: "كَيْفَ حَالُكَ artinya…", options: ["Siapa kamu?", "Dari mana kamu?", "Bagaimana kabarmu?", "Mau ke mana kamu?"], answer: 2 },
    { q: "Selamat datang dalam bahasa Arab adalah…", options: ["مَعَ السَّلَامَةِ", "أَهْلًا وَسَهْلًا", "صَبَاحُ النُّوْرِ", "عَفْوًا"], answer: 1 },
    { q: "يَوْمُ الْجُمُعَةِ artinya hari…", options: ["Senin", "Sabtu", "Minggu", "Jumat"], answer: 3 },
    { kind: "mcma", q: "Manakah ucapan salam ketika berpisah? (pilih semua yang benar)", options: ["إِلَى اللِّقَاءِ", "صَبَاحُ الْخَيْرِ", "مَعَ السَّلَامَةِ", "أَهْلًا وَسَهْلًا"], answer: -1, answers: [0, 2] },
  ],
};

/** Poin satu soal (0–1). MCMA dinilai sebagian: (pilihan benar − pilihan salah) / jumlah kunci, minimal 0. */
export function questionPoints(q: Question, a: Answer): number {
  if (q.kind === "mcma") {
    const key = q.answers ?? [];
    if (!key.length || !Array.isArray(a)) return 0;
    const picked = [...new Set(a)];
    const right = picked.filter((i) => key.includes(i)).length;
    return Math.max(0, (right - (picked.length - right)) / key.length);
  }
  return a === q.answer ? 1 : 0;
}

/** Skor 0–100 dari jawaban (null = kosong). correct = soal yang benar penuh. */
export function score(questions: Question[], answers: Answer[]) {
  const graded = questions.map((q, i) => ({ q, a: answers[i] ?? null })).filter((x) => x.q.kind !== "esai");
  const points = graded.map((x) => questionPoints(x.q, x.a));
  const correct = points.filter((p) => p === 1).length;
  const total = graded.length;
  return { correct, total, value: total ? Math.round((points.reduce((s, p) => s + p, 0) / total) * 100) : 0 };
}

/** Nilai akhir: rata-rata semua soal; PG benar = 100, salah = 0, esai = nilai guru (0–100). */
export function finalScore(mcCorrect: number, mcTotal: number, essayScores: number[]) {
  const n = mcTotal + essayScores.length;
  if (!n) return 0;
  return Math.round((mcCorrect * 100 + essayScores.reduce((a, b) => a + b, 0)) / n);
}
