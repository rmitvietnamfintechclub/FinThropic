export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  graphql_public: {
    Tables: {
      [_ in never]: never;
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      graphql: {
        Args: { extensions?: Json; operationName?: string; query?: string; variables?: Json };
        Returns: Json;
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
  public: {
    Tables: {
      answer_telemetry: {
        Row: {
          answer_ms: number | null;
          candidate_chunk_ids: string[];
          candidate_count: number;
          candidate_document_ids: string[];
          candidate_scores: number[];
          citation_count: number;
          created_at: string;
          error_kind: string | null;
          failed_step: string | null;
          id: string;
          outcome: string;
          pipeline_version: string;
          prompt_version: string;
          request_id: string;
          rerank_ms: number | null;
          retrieved_count: number;
          search_ms: number | null;
          top_score: number | null;
          total_ms: number;
          used_chunk_ids: string[];
          used_count: number;
          used_document_ids: string[];
          used_rerank_scores: number[] | null;
          used_scores: number[];
        };
        ComputedFields: never;
        Insert: {
          answer_ms?: number | null;
          candidate_chunk_ids?: string[];
          candidate_count: number;
          candidate_document_ids?: string[];
          candidate_scores?: number[];
          citation_count: number;
          created_at?: string;
          error_kind?: string | null;
          failed_step?: string | null;
          id?: string;
          outcome: string;
          pipeline_version: string;
          prompt_version: string;
          request_id: string;
          rerank_ms?: number | null;
          retrieved_count: number;
          search_ms?: number | null;
          top_score?: number | null;
          total_ms: number;
          used_chunk_ids?: string[];
          used_count: number;
          used_document_ids?: string[];
          used_rerank_scores?: number[] | null;
          used_scores?: number[];
        };
        Update: {
          answer_ms?: number | null;
          candidate_chunk_ids?: string[];
          candidate_count?: number;
          candidate_document_ids?: string[];
          candidate_scores?: number[];
          citation_count?: number;
          created_at?: string;
          error_kind?: string | null;
          failed_step?: string | null;
          id?: string;
          outcome?: string;
          pipeline_version?: string;
          prompt_version?: string;
          request_id?: string;
          rerank_ms?: number | null;
          retrieved_count?: number;
          search_ms?: number | null;
          top_score?: number | null;
          total_ms?: number;
          used_chunk_ids?: string[];
          used_count?: number;
          used_document_ids?: string[];
          used_rerank_scores?: number[] | null;
          used_scores?: number[];
        };
        Relationships: [];
      };
      answer_telemetry_calls: {
        Row: {
          cost_usd: number | null;
          duration_ms: number;
          input_tokens: number | null;
          model: string;
          operation: string;
          output_tokens: number | null;
          position: number;
          status: string;
          telemetry_id: string;
        };
        ComputedFields: never;
        Insert: {
          cost_usd?: number | null;
          duration_ms: number;
          input_tokens?: number | null;
          model: string;
          operation: string;
          output_tokens?: number | null;
          position: number;
          status: string;
          telemetry_id: string;
        };
        Update: {
          cost_usd?: number | null;
          duration_ms?: number;
          input_tokens?: number | null;
          model?: string;
          operation?: string;
          output_tokens?: number | null;
          position?: number;
          status?: string;
          telemetry_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "answer_telemetry_calls_telemetry_id_fkey";
            columns: ["telemetry_id"];
            isOneToOne: false;
            referencedRelation: "answer_telemetry";
            referencedColumns: ["id"];
          },
        ];
      };
      audit_logs: {
        Row: {
          action: string;
          actor: string | null;
          id: string;
          metadata: NonNullable<Json>;
          target: string | null;
          time: string;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          actor?: string | null;
          id?: string;
          metadata?: NonNullable<Json>;
          target?: string | null;
          time?: string;
        };
        Update: {
          action?: string;
          actor?: string | null;
          id?: string;
          metadata?: NonNullable<Json>;
          target?: string | null;
          time?: string;
        };
        Relationships: [];
      };
      chunks: {
        Row: {
          chunk_index: number;
          document_id: string;
          embedding: string;
          embedding_model: string;
          fts: unknown;
          fts_unaccent: unknown;
          id: string;
          page: number | null;
          pipeline_version: string;
          row: number | null;
          section: string | null;
          sheet: string | null;
          text: string;
          text_hash: string | null;
        };
        ComputedFields: never;
        Insert: {
          chunk_index: number;
          document_id: string;
          embedding: string;
          embedding_model: string;
          fts?: never;
          fts_unaccent?: never;
          id?: string;
          page?: number | null;
          pipeline_version: string;
          row?: number | null;
          section?: string | null;
          sheet?: string | null;
          text: string;
          text_hash?: string | null;
        };
        Update: {
          chunk_index?: number;
          document_id?: string;
          embedding?: string;
          embedding_model?: string;
          fts?: never;
          fts_unaccent?: never;
          id?: string;
          page?: number | null;
          pipeline_version?: string;
          row?: number | null;
          section?: string | null;
          sheet?: string | null;
          text?: string;
          text_hash?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "chunks_document_id_fkey";
            columns: ["document_id"];
            isOneToOne: false;
            referencedRelation: "documents";
            referencedColumns: ["id"];
          },
        ];
      };
      conversations: {
        Row: {
          created_at: string;
          id: string;
          title: string | null;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          title?: string | null;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          title?: string | null;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      document_requests: {
        Row: {
          asked_at: string;
          closed_at: string | null;
          created_at: string;
          document_id: string | null;
          handler: string | null;
          id: string;
          message_id: string | null;
          note: string | null;
          question: string;
          reason: string | null;
          requester: string;
          status: string;
          taken_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          asked_at: string;
          closed_at?: string | null;
          created_at?: string;
          document_id?: string | null;
          handler?: string | null;
          id?: string;
          message_id?: string | null;
          note?: string | null;
          question: string;
          reason?: string | null;
          requester: string;
          status?: string;
          taken_at?: string | null;
        };
        Update: {
          asked_at?: string;
          closed_at?: string | null;
          created_at?: string;
          document_id?: string | null;
          handler?: string | null;
          id?: string;
          message_id?: string | null;
          note?: string | null;
          question?: string;
          reason?: string | null;
          requester?: string;
          status?: string;
          taken_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "document_requests_document_id_fkey";
            columns: ["document_id"];
            isOneToOne: false;
            referencedRelation: "documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "document_requests_handler_fkey";
            columns: ["handler"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "document_requests_message_id_fkey";
            columns: ["message_id"];
            isOneToOne: true;
            referencedRelation: "messages";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "document_requests_requester_fkey";
            columns: ["requester"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["user_id"];
          },
        ];
      };
      documents: {
        Row: {
          academic_year: string | null;
          access_level: string;
          batch_id: string | null;
          content_hash: string | null;
          created_at: string;
          effective_date: string | null;
          error: string | null;
          file_type: string;
          id: string;
          is_current: boolean;
          name: string;
          owner: string;
          processing_started_at: string | null;
          status: string;
          storage_path: string;
          supersedes_id: string | null;
          warnings: NonNullable<Json>;
        };
        ComputedFields: never;
        Insert: {
          academic_year?: string | null;
          access_level?: string;
          batch_id?: string | null;
          content_hash?: string | null;
          created_at?: string;
          effective_date?: string | null;
          error?: string | null;
          file_type: string;
          id?: string;
          is_current?: boolean;
          name: string;
          owner: string;
          processing_started_at?: string | null;
          status?: string;
          storage_path: string;
          supersedes_id?: string | null;
          warnings?: NonNullable<Json>;
        };
        Update: {
          academic_year?: string | null;
          access_level?: string;
          batch_id?: string | null;
          content_hash?: string | null;
          created_at?: string;
          effective_date?: string | null;
          error?: string | null;
          file_type?: string;
          id?: string;
          is_current?: boolean;
          name?: string;
          owner?: string;
          processing_started_at?: string | null;
          status?: string;
          storage_path?: string;
          supersedes_id?: string | null;
          warnings?: NonNullable<Json>;
        };
        Relationships: [
          {
            foreignKeyName: "documents_batch_id_fkey";
            columns: ["batch_id"];
            isOneToOne: false;
            referencedRelation: "upload_batches";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "documents_owner_fkey";
            columns: ["owner"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "documents_supersedes_id_fkey";
            columns: ["supersedes_id"];
            isOneToOne: false;
            referencedRelation: "documents";
            referencedColumns: ["id"];
          },
        ];
      };
      messages: {
        Row: {
          citations: NonNullable<Json>;
          content: string;
          conversation_id: string;
          cost_usd: number | null;
          created_at: string;
          duration_ms: number | null;
          id: string;
          outcome: string | null;
          rating: number | null;
          request_id: string | null;
          retrieved_chunk_ids: string[] | null;
          role: string;
          tokens_in: number | null;
          tokens_out: number | null;
          top_score: number | null;
        };
        ComputedFields: never;
        Insert: {
          citations?: NonNullable<Json>;
          content: string;
          conversation_id: string;
          cost_usd?: number | null;
          created_at?: string;
          duration_ms?: number | null;
          id?: string;
          outcome?: string | null;
          rating?: number | null;
          request_id?: string | null;
          retrieved_chunk_ids?: string[] | null;
          role: string;
          tokens_in?: number | null;
          tokens_out?: number | null;
          top_score?: number | null;
        };
        Update: {
          citations?: NonNullable<Json>;
          content?: string;
          conversation_id?: string;
          cost_usd?: number | null;
          created_at?: string;
          duration_ms?: number | null;
          id?: string;
          outcome?: string | null;
          rating?: number | null;
          request_id?: string | null;
          retrieved_chunk_ids?: string[] | null;
          role?: string;
          tokens_in?: number | null;
          tokens_out?: number | null;
          top_score?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "messages_conversation_id_fkey";
            columns: ["conversation_id"];
            isOneToOne: false;
            referencedRelation: "conversations";
            referencedColumns: ["id"];
          },
        ];
      };
      profiles: {
        Row: {
          consent_at: string | null;
          created_at: string;
          email: string;
          name: string;
          role: string;
          semester: string | null;
          status: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          consent_at?: string | null;
          created_at?: string;
          email: string;
          name: string;
          role?: string;
          semester?: string | null;
          status?: string;
          user_id: string;
        };
        Update: {
          consent_at?: string | null;
          created_at?: string;
          email?: string;
          name?: string;
          role?: string;
          semester?: string | null;
          status?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      upload_batches: {
        Row: {
          created_at: string;
          done_count: number;
          failed_count: number;
          id: string;
          uploaded_by: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          done_count?: number;
          failed_count?: number;
          id?: string;
          uploaded_by: string;
        };
        Update: {
          created_at?: string;
          done_count?: number;
          failed_count?: number;
          id?: string;
          uploaded_by?: string;
        };
        Relationships: [
          {
            foreignKeyName: "upload_batches_uploaded_by_fkey";
            columns: ["uploaded_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["user_id"];
          },
        ];
      };
    };
    Views: {
      audit_events: {
        Row: {
          action: string;
          actor: string | null;
          actor_name: string | null;
          actor_role: string | null;
          id: string;
          metadata: NonNullable<Json>;
          target: string | null;
          target_email: string | null;
          time: string;
        };
        ComputedFields: never;
        Relationships: [];
      };
    };
    Functions: {
      acquire_processing_lock: {
        Args: { p_document_id: string; p_stale_after_seconds?: number };
        Returns: {
          acquired: boolean;
          previous_lock_age_seconds: number;
          reclaimed: boolean;
        }[];
      };
      ai_spend: {
        Args: { p_month_start: string };
        Returns: { month_usd: number; total_usd: number }[];
      };
      chunk_text_hash: { Args: { input: string }; Returns: string };
      current_user_level: { Args: Record<PropertyKey, never>; Returns: string };
      change_account_role: {
        Args: { p_actor_id: string; p_role: string; p_user_id: string };
        Returns: string;
      };
      create_document_request: {
        Args: { p_note?: string; p_request_id: string; p_user_id: string };
        Returns: {
          id: string;
          is_new: boolean;
        }[];
      };
      deactivate_account: { Args: { p_actor_id: string; p_user_id: string }; Returns: string };
      immutable_unaccent: { Args: { input: string }; Returns: string };
      keyword_tsquery: { Args: { question: string }; Returns: unknown };
      list_accounts: {
        Args: {
          p_limit?: number;
          p_offset?: number;
          p_role?: string;
          p_search?: string;
          p_status?: string;
        };
        Returns: {
          created_at: string;
          email: string;
          last_sign_in_at: string | null;
          name: string;
          role: string;
          semester: string | null;
          status: string;
          total: number;
          user_id: string;
        }[];
      };
      rate_answer: {
        Args: { p_rating: number; p_request_id: string; p_user_id: string };
        Returns: boolean;
      };
      record_consent: {
        Args: { p_at: string; p_user_id: string };
        Returns: string;
      };
      rename_own_profile: {
        Args: { p_name: string; p_user_id: string };
        Returns: string;
      };
      replace_document_chunks: {
        Args: {
          p_chunks: Json;
          p_content_hash?: string;
          p_document_id: string;
          p_error: string;
          p_status: string;
          p_warnings: Json;
        };
        Returns: undefined;
      };
      save_answer_telemetry: { Args: { p_calls: Json; p_row: Json }; Returns: undefined };
      save_chat_turn: {
        Args: {
          p_answer: string;
          p_citations: Json;
          p_conversation_id?: string;
          p_outcome: string;
          p_question: string;
          p_request_id: string;
          p_title?: string;
          p_user_id: string;
        };
        Returns: string;
      };
      search_chunks_bm25: {
        Args: {
          english_query: string;
          include_old?: boolean;
          match_count?: number;
          original_query?: string;
        };
        Returns: {
          arm: string;
          chunk_id: string;
          chunk_text: string;
          document_id: string;
          document_name: string;
          keyword_rank: number;
          page: number;
          row: number;
          section: string;
          sheet: string;
          version: string;
        }[];
      };
      search_chunks_keyword: {
        Args: { include_old?: boolean; match_count?: number; query: string };
        Returns: {
          chunk_id: string;
          chunk_text: string;
          document_id: string;
          document_name: string;
          keyword_rank: number;
          page: number;
          row: number;
          section: string;
          sheet: string;
          version: string;
        }[];
      };
      search_chunks_vector: {
        Args: { include_old?: boolean; match_count?: number; query_embedding: string };
        Returns: {
          chunk_id: string;
          chunk_text: string;
          document_id: string;
          document_name: string;
          page: number;
          row: number;
          section: string;
          sheet: string;
          similarity: number;
          version: string;
        }[];
      };
      search_stop_words: { Args: Record<PropertyKey, never>; Returns: string[] };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema["CompositeTypes"] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {},
  },
} as const;
