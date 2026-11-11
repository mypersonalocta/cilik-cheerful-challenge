CREATE POLICY "Guru melihat gambar soal" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'question-images' AND public.has_role(auth.uid(), 'teacher'));
CREATE POLICY "Guru mengunggah gambar soal" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'question-images' AND public.has_role(auth.uid(), 'teacher') AND (storage.foldername(name))[1] = auth.uid()::text);
CREATE POLICY "Guru menghapus gambar soalnya" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'question-images' AND public.has_role(auth.uid(), 'teacher') AND (storage.foldername(name))[1] = auth.uid()::text);
COMMENT ON COLUMN public.questions.image_url IS 'Storage path in the private question-images bucket (not a URL)';
COMMENT ON COLUMN public.questions.option_images IS 'Storage paths per option in question-images; empty string = no picture';