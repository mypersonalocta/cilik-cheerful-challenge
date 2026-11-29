export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export interface Database {
  public: {
    Tables: {
      app_settings: {
        Row: {
          key: string
          value: any
          updated_at: string
        }
        Insert: {
          key: string
          value: any
          updated_at?: string
        }
        Update: {
          key?: string
          value?: any
          updated_at?: string
        }
      }
      profiles: {
        Row: {
          id: string
          email: string
          full_name: string
          role: "admin" | "guru" | "pegawai"
          is_active: boolean
          created_at: string
        }
        Insert: {
          id: string
          email: string
          full_name: string
          role?: "admin" | "guru" | "pegawai"
          is_active?: boolean
          created_at?: string
        }
        Update: {
          id?: string
          email?: string
          full_name?: string
          role?: "admin" | "guru" | "pegawai"
          is_active?: boolean
          created_at?: string
        }
      }
      classes: {
        Row: {
          id: string
          grade: number
          section: string
          name: string
          homeroom_name: string | null
          homeroom_teacher_id: string | null
          created_at: string
        }
        Insert: {
          id?: string
          grade: number
          section: string
          name: string
          homeroom_name?: string | null
          homeroom_teacher_id?: string | null
          created_at?: string
        }
        Update: {
          id?: string
          grade?: number
          section?: string
          name?: string
          homeroom_name?: string | null
          homeroom_teacher_id?: string | null
          created_at?: string
        }
      }
      subjects: {
        Row: {
          id: string
          name: string
          sort_order: number
        }
        Insert: {
          id: string
          name: string
          sort_order?: number
        }
        Update: {
          id?: string
          name?: string
          sort_order?: number
        }
      }
      students: {
        Row: {
          id: string
          nis: string
          name: string
          class_id: string
          is_active: boolean
          created_at: string
        }
        Insert: {
          id?: string
          nis: string
          name: string
          class_id: string
          is_active?: boolean
          created_at?: string
        }
        Update: {
          id?: string
          nis?: string
          name?: string
          class_id?: string
          is_active?: boolean
          created_at?: string
        }
      }
      questions: {
        Row: {
          id: string
          class_id: string
          subject_id: string
          kind: "pg" | "esai" | "mc" | "kategori"
          question: string
          options: string[] | null
          answer: number | null
          answers: number[] | null
          categories: string[] | null
          image_url: string | null
          option_images: (string | null)[] | null
          created_by: string | null
          created_at: string
        }
        Insert: {
          id?: string
          class_id: string
          subject_id: string
          kind?: "pg" | "esai" | "mc" | "kategori"
          question: string
          options?: string[] | null
          answer?: number | null
          answers?: number[] | null
          categories?: string[] | null
          image_url?: string | null
          option_images?: (string | null)[] | null
          created_by?: string | null
          created_at?: string
        }
        Update: {
          id?: string
          class_id?: string
          subject_id?: string
          kind?: "pg" | "esai" | "mc" | "kategori"
          question?: string
          options?: string[] | null
          answer?: number | null
          answers?: number[] | null
          categories?: string[] | null
          image_url?: string | null
          option_images?: (string | null)[] | null
          created_by?: string | null
          created_at?: string
        }
      }
      exam_schedules: {
        Row: {
          id: string
          class_id: string
          subject_id: string
          starts_at: string
          ends_at: string
          duration_minutes: number
          room: string | null
          access_token: string
          token_rotated_at: string
          created_at: string
        }
        Insert: {
          id?: string
          class_id: string
          subject_id: string
          starts_at: string
          ends_at: string
          duration_minutes: number
          room?: string | null
          access_token?: string
          token_rotated_at?: string
          created_at?: string
        }
        Update: {
          id?: string
          class_id?: string
          subject_id?: string
          starts_at?: string
          ends_at?: string
          duration_minutes?: number
          room?: string | null
          access_token?: string
          token_rotated_at?: string
          created_at?: string
        }
      }
      exam_proctors: {
        Row: {
          schedule_id: string
          proctor_id: string
        }
        Insert: {
          schedule_id: string
          proctor_id: string
        }
        Update: {
          schedule_id?: string
          proctor_id?: string
        }
      }
      exam_sessions: {
        Row: {
          id: string
          schedule_id: string
          student_id: string
          status: "active" | "locked" | "finished"
          question_ids: string[]
          answers: Record<string, number | string>
          unlock_code: string | null
          violation_count: number
          started_at: string
          deadline_at: string
          last_seen_at: string
          finished_at: string | null
          mc_correct: number | null
          mc_total: number | null
          essay_scores: Record<string, number>
          final_score: number | null
          graded_at: string | null
        }
        Insert: {
          id?: string
          schedule_id: string
          student_id: string
          status?: "active" | "locked" | "finished"
          question_ids?: string[]
          answers?: Record<string, number | string>
          unlock_code?: string | null
          violation_count?: number
          started_at?: string
          deadline_at: string
          last_seen_at?: string
          finished_at?: string | null
          mc_correct?: number | null
          mc_total?: number | null
          essay_scores?: Record<string, number>
          final_score?: number | null
          graded_at?: string | null
        }
        Update: {
          id?: string
          schedule_id?: string
          student_id?: string
          status?: "active" | "locked" | "finished"
          question_ids?: string[]
          answers?: Record<string, number | string>
          unlock_code?: string | null
          violation_count?: number
          started_at?: string
          deadline_at?: string
          last_seen_at?: string
          finished_at?: string | null
          mc_correct?: number | null
          mc_total?: number | null
          essay_scores?: Record<string, number>
          final_score?: number | null
          graded_at?: string | null
        }
      }
      violations: {
        Row: {
          id: number
          session_id: string
          kind: string
          created_at: string
        }
        Insert: {
          id?: number
          session_id: string
          kind: string
          created_at?: string
        }
        Update: {
          id?: number
          session_id?: string
          kind?: string
          created_at?: string
        }
      }
    }
    Functions: {
      rotate_access_token: {
        Args: { p_schedule: string }
        Returns: string
      }
      proctor_unlock: {
        Args: { p_session: string }
        Returns: void
      }
      regenerate_unlock_code: {
        Args: { p_session: string }
        Returns: string
      }
      grade_session: {
        Args: { p_session: string; p_scores: Json }
        Returns: number
      }
    }
  }
}
