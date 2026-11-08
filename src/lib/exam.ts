export type Subject = "bindo" | "mtk" | "ppkn";

export const SUBJECTS: { id: Subject; name: string; desc: string }[] = [
  { id: "bindo", name: "Bahasa Indonesia", desc: "Membaca & memahami" },
  { id: "mtk", name: "Matematika", desc: "Berhitung & bernalar" },
  { id: "ppkn", name: "Pendidikan Pancasila", desc: "Nilai & kebangsaan" },
];

export const EXAM_MINUTES = 20;

export type Question = { q: string; options: string[]; answer: number };

export const QUESTIONS: Record<Subject, Question[]> = {
  bindo: [
    { q: "Kata yang berarti 'senang' adalah…", options: ["Sedih", "Gembira", "Marah", "Takut"], answer: 1 },
    { q: "Lawan kata 'tinggi' adalah…", options: ["Besar", "Panjang", "Rendah", "Lebar"], answer: 2 },
    { q: "Huruf kapital digunakan di awal…", options: ["Kalimat", "Kata kerja", "Setiap kata", "Akhir kalimat"], answer: 0 },
    { q: "Tanda baca di akhir kalimat tanya adalah…", options: ["Titik", "Koma", "Seru", "Tanda tanya"], answer: 3 },
    { q: "'Ibu memasak di dapur.' Siapa yang memasak?", options: ["Ayah", "Ibu", "Kakak", "Adik"], answer: 1 },
  ],
  mtk: [
    { q: "8 + 7 = …", options: ["14", "15", "16", "13"], answer: 1 },
    { q: "12 − 5 = …", options: ["7", "6", "8", "5"], answer: 0 },
    { q: "3 × 4 = …", options: ["7", "10", "12", "14"], answer: 2 },
    { q: "20 : 5 = …", options: ["5", "4", "3", "6"], answer: 1 },
    { q: "Bangun yang memiliki 3 sisi adalah…", options: ["Persegi", "Lingkaran", "Segitiga", "Trapesium"], answer: 2 },
  ],
  ppkn: [
    { q: "Lambang negara Indonesia adalah…", options: ["Garuda Pancasila", "Harimau", "Banteng", "Merpati"], answer: 0 },
    { q: "Sila pertama Pancasila berlambang…", options: ["Rantai", "Bintang", "Pohon beringin", "Padi dan kapas"], answer: 1 },
    { q: "Bendera Indonesia berwarna…", options: ["Merah biru", "Putih hijau", "Merah putih", "Kuning merah"], answer: 2 },
    { q: "Sikap saat teman berbeda agama berdoa adalah…", options: ["Mengganggu", "Menghormati", "Menertawakan", "Pergi"], answer: 1 },
    { q: "Hari Kemerdekaan Indonesia diperingati tanggal…", options: ["17 Agustus", "1 Juni", "2 Mei", "10 November"], answer: 0 },
  ],
};

/** Skor 0–100 dari jawaban (null = kosong). */
export function score(questions: Question[], answers: (number | null)[]) {
  const correct = questions.filter((q, i) => answers[i] === q.answer).length;
  return { correct, total: questions.length, value: Math.round((correct / questions.length) * 100) };
}
