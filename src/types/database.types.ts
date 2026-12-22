export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  public: {
    Tables: {
      agent_conversations: {
        Row: {
          created_at: string;
          id: string;
          is_simulated: boolean;
          title: string;
          updated_at: string;
          user_id: string;
          workspace_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          is_simulated?: boolean;
          title: string;
          updated_at?: string;
          user_id: string;
          workspace_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          is_simulated?: boolean;
          title?: string;
          updated_at?: string;
          user_id?: string;
          workspace_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "agent_conversations_workspace_id_fkey";
            columns: ["workspace_id"];
            isOneToOne: false;
            referencedRelation: "workspaces";
            referencedColumns: ["id"];
          },
        ];
      };
      agent_messages: {
        Row: {
          content: NonNullable<Json>;
          conversation_id: string;
          created_at: string;
          id: string;
          is_simulated: boolean;
          model: string | null;
          prompt_version: string | null;
          role: string;
          sequence: number;
          workspace_id: string;
        };
        ComputedFields: never;
        Insert: {
          content: NonNullable<Json>;
          conversation_id: string;
          created_at?: string;
          id?: string;
          is_simulated?: boolean;
          model?: string | null;
          prompt_version?: string | null;
          role: string;
          sequence: number;
          workspace_id: string;
        };
        Update: {
          content?: NonNullable<Json>;
          conversation_id?: string;
          created_at?: string;
          id?: string;
          is_simulated?: boolean;
          model?: string | null;
          prompt_version?: string | null;
          role?: string;
          sequence?: number;
          workspace_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "agent_messages_workspace_id_conversation_id_fkey";
            columns: ["workspace_id", "conversation_id"];
            isOneToOne: false;
            referencedRelation: "agent_conversations";
            referencedColumns: ["workspace_id", "id"];
          },
          {
            foreignKeyName: "agent_messages_workspace_id_fkey";
            columns: ["workspace_id"];
            isOneToOne: false;
            referencedRelation: "workspaces";
            referencedColumns: ["id"];
          },
        ];
      };
      agent_tool_calls: {
        Row: {
          conversation_id: string | null;
          created_at: string;
          duration_ms: number | null;
          id: string;
          input: NonNullable<Json>;
          is_simulated: boolean;
          status: string;
          summary: string | null;
          tool_name: string;
          tool_use_id: string;
          user_id: string;
          workspace_id: string;
        };
        ComputedFields: never;
        Insert: {
          conversation_id?: string | null;
          created_at?: string;
          duration_ms?: number | null;
          id?: string;
          input?: NonNullable<Json>;
          is_simulated?: boolean;
          status: string;
          summary?: string | null;
          tool_name: string;
          tool_use_id: string;
          user_id: string;
          workspace_id: string;
        };
        Update: {
          conversation_id?: string | null;
          created_at?: string;
          duration_ms?: number | null;
          id?: string;
          input?: NonNullable<Json>;
          is_simulated?: boolean;
          status?: string;
          summary?: string | null;
          tool_name?: string;
          tool_use_id?: string;
          user_id?: string;
          workspace_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "agent_tool_calls_workspace_id_conversation_id_fkey";
            columns: ["workspace_id", "conversation_id"];
            isOneToOne: false;
            referencedRelation: "agent_conversations";
            referencedColumns: ["workspace_id", "id"];
          },
          {
            foreignKeyName: "agent_tool_calls_workspace_id_fkey";
            columns: ["workspace_id"];
            isOneToOne: false;
            referencedRelation: "workspaces";
            referencedColumns: ["id"];
          },
        ];
      };
      ai_usage_events: {
        Row: {
          cache_read_tokens: number;
          cache_write_tokens: number;
          correlation_id: string | null;
          created_at: string;
          created_by: string | null;
          error_code: string | null;
          estimated_cost_usd: number;
          id: string;
          input_tokens: number;
          is_simulated: boolean;
          latency_ms: number | null;
          lead_id: string | null;
          model: string;
          output_tokens: number;
          pricing_version: string | null;
          provider: string;
          request_type: string;
          success: boolean;
          workspace_id: string;
        };
        ComputedFields: never;
        Insert: {
          cache_read_tokens?: number;
          cache_write_tokens?: number;
          correlation_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          error_code?: string | null;
          estimated_cost_usd?: number;
          id?: string;
          input_tokens?: number;
          is_simulated?: boolean;
          latency_ms?: number | null;
          lead_id?: string | null;
          model: string;
          output_tokens?: number;
          pricing_version?: string | null;
          provider: string;
          request_type: string;
          success: boolean;
          workspace_id: string;
        };
        Update: {
          cache_read_tokens?: number;
          cache_write_tokens?: number;
          correlation_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          error_code?: string | null;
          estimated_cost_usd?: number;
          id?: string;
          input_tokens?: number;
          is_simulated?: boolean;
          latency_ms?: number | null;
          lead_id?: string | null;
          model?: string;
          output_tokens?: number;
          pricing_version?: string | null;
          provider?: string;
          request_type?: string;
          success?: boolean;
          workspace_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ai_usage_events_workspace_id_fkey";
            columns: ["workspace_id"];
            isOneToOne: false;
            referencedRelation: "workspaces";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ai_usage_events_workspace_id_lead_id_fkey";
            columns: ["workspace_id", "lead_id"];
            isOneToOne: false;
            referencedRelation: "leads";
            referencedColumns: ["workspace_id", "id"];
          },
        ];
      };
      appointments: {
        Row: {
          cancel_reason: string | null;
          cancelled_at: string | null;
          created_at: string;
          created_by: string | null;
          ends_at: string;
          id: string;
          idempotency_key: string;
          last_error: string | null;
          lead_id: string;
          meeting_url: string | null;
          notes: string | null;
          provider: string;
          provider_event_id: string | null;
          starts_at: string;
          status: string;
          timezone: string;
          title: string;
          updated_at: string;
          workspace_id: string;
          move_lead_to_meeting: undefined | null;
        };
        ComputedFields: "move_lead_to_meeting";
        Insert: {
          cancel_reason?: string | null;
          cancelled_at?: string | null;
          created_at?: string;
          created_by?: string | null;
          ends_at: string;
          id?: string;
          idempotency_key: string;
          last_error?: string | null;
          lead_id: string;
          meeting_url?: string | null;
          notes?: string | null;
          provider?: string;
          provider_event_id?: string | null;
          starts_at: string;
          status?: string;
          timezone?: string;
          title: string;
          updated_at?: string;
          workspace_id: string;
        };
        Update: {
          cancel_reason?: string | null;
          cancelled_at?: string | null;
          created_at?: string;
          created_by?: string | null;
          ends_at?: string;
          id?: string;
          idempotency_key?: string;
          last_error?: string | null;
          lead_id?: string;
          meeting_url?: string | null;
          notes?: string | null;
          provider?: string;
          provider_event_id?: string | null;
          starts_at?: string;
          status?: string;
          timezone?: string;
          title?: string;
          updated_at?: string;
          workspace_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "appointments_workspace_id_fkey";
            columns: ["workspace_id"];
            isOneToOne: false;
            referencedRelation: "workspaces";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "appointments_workspace_id_lead_id_fkey";
            columns: ["workspace_id", "lead_id"];
            isOneToOne: false;
            referencedRelation: "leads";
            referencedColumns: ["workspace_id", "id"];
          },
        ];
      };
      audit_logs: {
        Row: {
          action: string;
          actor_id: string | null;
          actor_type: string;
          after: Json | null;
          before: Json | null;
          correlation_id: string | null;
          created_at: string;
          entity_id: string | null;
          entity_type: string | null;
          id: string;
          ip_hash: string | null;
          workspace_id: string;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          actor_id?: string | null;
          actor_type?: string;
          after?: Json | null;
          before?: Json | null;
          correlation_id?: string | null;
          created_at?: string;
          entity_id?: string | null;
          entity_type?: string | null;
          id?: string;
          ip_hash?: string | null;
          workspace_id: string;
        };
        Update: {
          action?: string;
          actor_id?: string | null;
          actor_type?: string;
          after?: Json | null;
          before?: Json | null;
          correlation_id?: string | null;
          created_at?: string;
          entity_id?: string | null;
          entity_type?: string | null;
          id?: string;
          ip_hash?: string | null;
          workspace_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "audit_logs_workspace_id_fkey";
            columns: ["workspace_id"];
            isOneToOne: false;
            referencedRelation: "workspaces";
            referencedColumns: ["id"];
          },
        ];
      };
      automation_jobs: {
        Row: {
          attempts: number;
          auto_retries: number;
          correlation_id: string;
          created_at: string;
          created_by: string | null;
          finished_at: string | null;
          id: string;
          idempotency_key: string;
          last_error: string | null;
          lead_id: string | null;
          locked_at: string | null;
          locked_by: string | null;
          manual_retries: number;
          max_attempts: number;
          next_run_at: string;
          payload: NonNullable<Json>;
          recovery_checked_at: string | null;
          reviewed_at: string | null;
          reviewed_by: string | null;
          status: string;
          type: string;
          updated_at: string;
          workspace_id: string;
        };
        ComputedFields: never;
        Insert: {
          attempts?: number;
          auto_retries?: number;
          correlation_id?: string;
          created_at?: string;
          created_by?: string | null;
          finished_at?: string | null;
          id?: string;
          idempotency_key: string;
          last_error?: string | null;
          lead_id?: string | null;
          locked_at?: string | null;
          locked_by?: string | null;
          manual_retries?: number;
          max_attempts?: number;
          next_run_at?: string;
          payload?: NonNullable<Json>;
          recovery_checked_at?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          status?: string;
          type: string;
          updated_at?: string;
          workspace_id: string;
        };
        Update: {
          attempts?: number;
          auto_retries?: number;
          correlation_id?: string;
          created_at?: string;
          created_by?: string | null;
          finished_at?: string | null;
          id?: string;
          idempotency_key?: string;
          last_error?: string | null;
          lead_id?: string | null;
          locked_at?: string | null;
          locked_by?: string | null;
          manual_retries?: number;
          max_attempts?: number;
          next_run_at?: string;
          payload?: NonNullable<Json>;
          recovery_checked_at?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          status?: string;
          type?: string;
          updated_at?: string;
          workspace_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "automation_jobs_workspace_id_fkey";
            columns: ["workspace_id"];
            isOneToOne: false;
            referencedRelation: "workspaces";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "automation_jobs_workspace_id_lead_id_fkey";
            columns: ["workspace_id", "lead_id"];
            isOneToOne: false;
            referencedRelation: "leads";
            referencedColumns: ["workspace_id", "id"];
          },
        ];
      };
      companies: {
        Row: {
          archived_at: string | null;
          created_at: string;
          description: string | null;
          domain: string | null;
          enriched_at: string | null;
          hubspot_company_id: string | null;
          id: string;
          industry: string | null;
          location: string | null;
          name: string;
          size_band: string | null;
          updated_at: string;
          website_url: string | null;
          workspace_id: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          created_at?: string;
          description?: string | null;
          domain?: string | null;
          enriched_at?: string | null;
          hubspot_company_id?: string | null;
          id?: string;
          industry?: string | null;
          location?: string | null;
          name: string;
          size_band?: string | null;
          updated_at?: string;
          website_url?: string | null;
          workspace_id: string;
        };
        Update: {
          archived_at?: string | null;
          created_at?: string;
          description?: string | null;
          domain?: string | null;
          enriched_at?: string | null;
          hubspot_company_id?: string | null;
          id?: string;
          industry?: string | null;
          location?: string | null;
          name?: string;
          size_band?: string | null;
          updated_at?: string;
          website_url?: string | null;
          workspace_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "companies_workspace_id_fkey";
            columns: ["workspace_id"];
            isOneToOne: false;
            referencedRelation: "workspaces";
            referencedColumns: ["id"];
          },
        ];
      };
      company_research: {
        Row: {
          company_id: string;
          created_at: string;
          created_by: string | null;
          error: string | null;
          findings: Json | null;
          id: string;
          is_simulated: boolean;
          model: string | null;
          pages_used: number;
          prompt_version: string | null;
          provider: string | null;
          skipped: NonNullable<Json>;
          status: string;
          workspace_id: string;
        };
        ComputedFields: never;
        Insert: {
          company_id: string;
          created_at?: string;
          created_by?: string | null;
          error?: string | null;
          findings?: Json | null;
          id?: string;
          is_simulated?: boolean;
          model?: string | null;
          pages_used?: number;
          prompt_version?: string | null;
          provider?: string | null;
          skipped?: NonNullable<Json>;
          status: string;
          workspace_id: string;
        };
        Update: {
          company_id?: string;
          created_at?: string;
          created_by?: string | null;
          error?: string | null;
          findings?: Json | null;
          id?: string;
          is_simulated?: boolean;
          model?: string | null;
          pages_used?: number;
          prompt_version?: string | null;
          provider?: string | null;
          skipped?: NonNullable<Json>;
          status?: string;
          workspace_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "company_research_workspace_id_company_id_fkey";
            columns: ["workspace_id", "company_id"];
            isOneToOne: false;
            referencedRelation: "companies";
            referencedColumns: ["workspace_id", "id"];
          },
          {
            foreignKeyName: "company_research_workspace_id_fkey";
            columns: ["workspace_id"];
            isOneToOne: false;
            referencedRelation: "workspaces";
            referencedColumns: ["id"];
          },
        ];
      };
      email_approvals: {
        Row: {
          actor_id: string | null;
          content_hash: string;
          created_at: string;
          decision: string;
          draft_id: string;
          draft_version: number;
          id: string;
          reason: string | null;
          recipient: string;
          workspace_id: string;
        };
        ComputedFields: never;
        Insert: {
          actor_id?: string | null;
          content_hash: string;
          created_at?: string;
          decision: string;
          draft_id: string;
          draft_version: number;
          id?: string;
          reason?: string | null;
          recipient: string;
          workspace_id: string;
        };
        Update: {
          actor_id?: string | null;
          content_hash?: string;
          created_at?: string;
          decision?: string;
          draft_id?: string;
          draft_version?: number;
          id?: string;
          reason?: string | null;
          recipient?: string;
          workspace_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "email_approvals_workspace_id_draft_id_fkey";
            columns: ["workspace_id", "draft_id"];
            isOneToOne: false;
            referencedRelation: "email_drafts";
            referencedColumns: ["workspace_id", "id"];
          },
          {
            foreignKeyName: "email_approvals_workspace_id_fkey";
            columns: ["workspace_id"];
            isOneToOne: false;
            referencedRelation: "workspaces";
            referencedColumns: ["id"];
          },
        ];
      };
      email_drafts: {
        Row: {
          body: string;
          content_hash: string;
          created_at: string;
          created_by: string | null;
          delivery_provider: string | null;
          generation_assessment_id: string | null;
          id: string;
          is_simulated: boolean;
          last_error: string | null;
          lead_id: string;
          model: string | null;
          prompt_version: string | null;
          provider_message_id: string | null;
          sent_at: string | null;
          status: string;
          subject: string;
          tone: string;
          updated_at: string;
          validation_flags: NonNullable<Json>;
          version: number;
          workspace_id: string;
        };
        ComputedFields: never;
        Insert: {
          body: string;
          content_hash?: string;
          created_at?: string;
          created_by?: string | null;
          delivery_provider?: string | null;
          generation_assessment_id?: string | null;
          id?: string;
          is_simulated?: boolean;
          last_error?: string | null;
          lead_id: string;
          model?: string | null;
          prompt_version?: string | null;
          provider_message_id?: string | null;
          sent_at?: string | null;
          status?: string;
          subject: string;
          tone?: string;
          updated_at?: string;
          validation_flags?: NonNullable<Json>;
          version?: number;
          workspace_id: string;
        };
        Update: {
          body?: string;
          content_hash?: string;
          created_at?: string;
          created_by?: string | null;
          delivery_provider?: string | null;
          generation_assessment_id?: string | null;
          id?: string;
          is_simulated?: boolean;
          last_error?: string | null;
          lead_id?: string;
          model?: string | null;
          prompt_version?: string | null;
          provider_message_id?: string | null;
          sent_at?: string | null;
          status?: string;
          subject?: string;
          tone?: string;
          updated_at?: string;
          validation_flags?: NonNullable<Json>;
          version?: number;
          workspace_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "email_drafts_workspace_id_fkey";
            columns: ["workspace_id"];
            isOneToOne: false;
            referencedRelation: "workspaces";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "email_drafts_workspace_id_generation_assessment_id_fkey";
            columns: ["workspace_id", "generation_assessment_id"];
            isOneToOne: false;
            referencedRelation: "lead_assessments";
            referencedColumns: ["workspace_id", "id"];
          },
          {
            foreignKeyName: "email_drafts_workspace_id_lead_id_fkey";
            columns: ["workspace_id", "lead_id"];
            isOneToOne: false;
            referencedRelation: "leads";
            referencedColumns: ["workspace_id", "id"];
          },
        ];
      };
      execution_events: {
        Row: {
          created_at: string;
          detail: NonNullable<Json>;
          duration_ms: number | null;
          execution_id: string;
          id: string;
          sequence: number;
          started_at: string;
          status: string;
          step_key: string;
          step_type: string;
          workspace_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          detail?: NonNullable<Json>;
          duration_ms?: number | null;
          execution_id: string;
          id?: string;
          sequence: number;
          started_at?: string;
          status: string;
          step_key: string;
          step_type: string;
          workspace_id: string;
        };
        Update: {
          created_at?: string;
          detail?: NonNullable<Json>;
          duration_ms?: number | null;
          execution_id?: string;
          id?: string;
          sequence?: number;
          started_at?: string;
          status?: string;
          step_key?: string;
          step_type?: string;
          workspace_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "execution_events_workspace_id_execution_id_fkey";
            columns: ["workspace_id", "execution_id"];
            isOneToOne: false;
            referencedRelation: "workflow_executions";
            referencedColumns: ["workspace_id", "id"];
          },
          {
            foreignKeyName: "execution_events_workspace_id_fkey";
            columns: ["workspace_id"];
            isOneToOne: false;
            referencedRelation: "workspaces";
            referencedColumns: ["id"];
          },
        ];
      };
      inbound_messages: {
        Row: {
          correlation_id: string | null;
          created_at: string;
          from_email: string | null;
          from_name: string | null;
          id: string;
          lead_id: string | null;
          message_id: string;
          provider: string;
          reason: string | null;
          received_at: string | null;
          status: string;
          subject: string | null;
          thread_id: string | null;
          workspace_id: string;
        };
        ComputedFields: never;
        Insert: {
          correlation_id?: string | null;
          created_at?: string;
          from_email?: string | null;
          from_name?: string | null;
          id?: string;
          lead_id?: string | null;
          message_id: string;
          provider: string;
          reason?: string | null;
          received_at?: string | null;
          status: string;
          subject?: string | null;
          thread_id?: string | null;
          workspace_id: string;
        };
        Update: {
          correlation_id?: string | null;
          created_at?: string;
          from_email?: string | null;
          from_name?: string | null;
          id?: string;
          lead_id?: string | null;
          message_id?: string;
          provider?: string;
          reason?: string | null;
          received_at?: string | null;
          status?: string;
          subject?: string | null;
          thread_id?: string | null;
          workspace_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "inbound_messages_workspace_id_fkey";
            columns: ["workspace_id"];
            isOneToOne: false;
            referencedRelation: "workspaces";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inbound_messages_workspace_id_lead_id_fkey";
            columns: ["workspace_id", "lead_id"];
            isOneToOne: false;
            referencedRelation: "leads";
            referencedColumns: ["workspace_id", "id"];
          },
        ];
      };
      integrations: {
        Row: {
          account_label: string | null;
          created_at: string;
          id: string;
          last_error: string | null;
          last_sync_at: string | null;
          last_test_at: string | null;
          mode: string;
          provider: string;
          status: string;
          updated_at: string;
          workspace_id: string;
        };
        ComputedFields: never;
        Insert: {
          account_label?: string | null;
          created_at?: string;
          id?: string;
          last_error?: string | null;
          last_sync_at?: string | null;
          last_test_at?: string | null;
          mode?: string;
          provider: string;
          status?: string;
          updated_at?: string;
          workspace_id: string;
        };
        Update: {
          account_label?: string | null;
          created_at?: string;
          id?: string;
          last_error?: string | null;
          last_sync_at?: string | null;
          last_test_at?: string | null;
          mode?: string;
          provider?: string;
          status?: string;
          updated_at?: string;
          workspace_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "integrations_workspace_id_fkey";
            columns: ["workspace_id"];
            isOneToOne: false;
            referencedRelation: "workspaces";
            referencedColumns: ["id"];
          },
        ];
      };
      lead_assessments: {
        Row: {
          category_scores: Json | null;
          confidence: string | null;
          created_at: string;
          created_by: string | null;
          id: string;
          is_simulated: boolean;
          kind: string;
          label: string;
          lead_id: string;
          missing_info: NonNullable<Json>;
          model: string | null;
          needs_review: boolean;
          next_action: string | null;
          override_reason: string | null;
          prompt_version: string | null;
          provider: string | null;
          risks: NonNullable<Json>;
          strengths: NonNullable<Json>;
          summary: string | null;
          supersedes_id: string | null;
          total_score: number;
          workspace_id: string;
        };
        ComputedFields: never;
        Insert: {
          category_scores?: Json | null;
          confidence?: string | null;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          is_simulated?: boolean;
          kind?: string;
          label: string;
          lead_id: string;
          missing_info?: NonNullable<Json>;
          model?: string | null;
          needs_review?: boolean;
          next_action?: string | null;
          override_reason?: string | null;
          prompt_version?: string | null;
          provider?: string | null;
          risks?: NonNullable<Json>;
          strengths?: NonNullable<Json>;
          summary?: string | null;
          supersedes_id?: string | null;
          total_score: number;
          workspace_id: string;
        };
        Update: {
          category_scores?: Json | null;
          confidence?: string | null;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          is_simulated?: boolean;
          kind?: string;
          label?: string;
          lead_id?: string;
          missing_info?: NonNullable<Json>;
          model?: string | null;
          needs_review?: boolean;
          next_action?: string | null;
          override_reason?: string | null;
          prompt_version?: string | null;
          provider?: string | null;
          risks?: NonNullable<Json>;
          strengths?: NonNullable<Json>;
          summary?: string | null;
          supersedes_id?: string | null;
          total_score?: number;
          workspace_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "lead_assessments_workspace_id_fkey";
            columns: ["workspace_id"];
            isOneToOne: false;
            referencedRelation: "workspaces";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "lead_assessments_workspace_id_lead_id_fkey";
            columns: ["workspace_id", "lead_id"];
            isOneToOne: false;
            referencedRelation: "leads";
            referencedColumns: ["workspace_id", "id"];
          },
          {
            foreignKeyName: "lead_assessments_workspace_id_supersedes_id_fkey";
            columns: ["workspace_id", "supersedes_id"];
            isOneToOne: false;
            referencedRelation: "lead_assessments";
            referencedColumns: ["workspace_id", "id"];
          },
        ];
      };
      lead_forms: {
        Row: {
          button_label: string;
          created_at: string;
          enabled: boolean;
          fields: string[];
          id: string;
          intro: string;
          public_key: string;
          success_message: string;
          theme: string;
          title: string;
          updated_at: string;
          workspace_id: string;
        };
        ComputedFields: never;
        Insert: {
          button_label?: string;
          created_at?: string;
          enabled?: boolean;
          fields?: string[];
          id?: string;
          intro?: string;
          public_key?: string;
          success_message?: string;
          theme?: string;
          title?: string;
          updated_at?: string;
          workspace_id: string;
        };
        Update: {
          button_label?: string;
          created_at?: string;
          enabled?: boolean;
          fields?: string[];
          id?: string;
          intro?: string;
          public_key?: string;
          success_message?: string;
          theme?: string;
          title?: string;
          updated_at?: string;
          workspace_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "lead_forms_workspace_id_fkey";
            columns: ["workspace_id"];
            isOneToOne: true;
            referencedRelation: "workspaces";
            referencedColumns: ["id"];
          },
        ];
      };
      lead_notes: {
        Row: {
          archived_at: string | null;
          author_id: string | null;
          body: string;
          created_at: string;
          id: string;
          lead_id: string;
          updated_at: string;
          workspace_id: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          author_id?: string | null;
          body: string;
          created_at?: string;
          id?: string;
          lead_id: string;
          updated_at?: string;
          workspace_id: string;
        };
        Update: {
          archived_at?: string | null;
          author_id?: string | null;
          body?: string;
          created_at?: string;
          id?: string;
          lead_id?: string;
          updated_at?: string;
          workspace_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "lead_notes_workspace_id_fkey";
            columns: ["workspace_id"];
            isOneToOne: false;
            referencedRelation: "workspaces";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "lead_notes_workspace_id_lead_id_fkey";
            columns: ["workspace_id", "lead_id"];
            isOneToOne: false;
            referencedRelation: "leads";
            referencedColumns: ["workspace_id", "id"];
          },
        ];
      };
      leads: {
        Row: {
          ai_score: number | null;
          archived_at: string | null;
          budget_text: string | null;
          company_id: string | null;
          company_name: string | null;
          created_at: string;
          created_by: string | null;
          crm_sync_status: string;
          crm_synced_at: string | null;
          email: string;
          email_normalized: string | null;
          external_source_id: string | null;
          full_name: string;
          hubspot_contact_id: string | null;
          id: string;
          job_title: string | null;
          last_activity_at: string;
          last_assessed_at: string | null;
          message: string | null;
          owner_id: string | null;
          phone: string | null;
          pipeline_stage: string;
          qualification: string;
          received_at: string;
          score_overridden: boolean;
          source: string;
          updated_at: string;
          urgency: string;
          workspace_id: string;
        };
        ComputedFields: never;
        Insert: {
          ai_score?: number | null;
          archived_at?: string | null;
          budget_text?: string | null;
          company_id?: string | null;
          company_name?: string | null;
          created_at?: string;
          created_by?: string | null;
          crm_sync_status?: string;
          crm_synced_at?: string | null;
          email: string;
          email_normalized?: never;
          external_source_id?: string | null;
          full_name: string;
          hubspot_contact_id?: string | null;
          id?: string;
          job_title?: string | null;
          last_activity_at?: string;
          last_assessed_at?: string | null;
          message?: string | null;
          owner_id?: string | null;
          phone?: string | null;
          pipeline_stage?: string;
          qualification?: string;
          received_at?: string;
          score_overridden?: boolean;
          source: string;
          updated_at?: string;
          urgency?: string;
          workspace_id: string;
        };
        Update: {
          ai_score?: number | null;
          archived_at?: string | null;
          budget_text?: string | null;
          company_id?: string | null;
          company_name?: string | null;
          created_at?: string;
          created_by?: string | null;
          crm_sync_status?: string;
          crm_synced_at?: string | null;
          email?: string;
          email_normalized?: never;
          external_source_id?: string | null;
          full_name?: string;
          hubspot_contact_id?: string | null;
          id?: string;
          job_title?: string | null;
          last_activity_at?: string;
          last_assessed_at?: string | null;
          message?: string | null;
          owner_id?: string | null;
          phone?: string | null;
          pipeline_stage?: string;
          qualification?: string;
          received_at?: string;
          score_overridden?: boolean;
          source?: string;
          updated_at?: string;
          urgency?: string;
          workspace_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "leads_workspace_id_company_id_fkey";
            columns: ["workspace_id", "company_id"];
            isOneToOne: false;
            referencedRelation: "companies";
            referencedColumns: ["workspace_id", "id"];
          },
          {
            foreignKeyName: "leads_workspace_id_fkey";
            columns: ["workspace_id"];
            isOneToOne: false;
            referencedRelation: "workspaces";
            referencedColumns: ["id"];
          },
        ];
      };
      n8n_step_runs: {
        Row: {
          busy_step: string | null;
          created_at: string;
          execution_id: string;
          job_id: string;
          n8n_execution_id: string;
          results: NonNullable<Json>;
          state: NonNullable<Json>;
          token_hash: string;
          updated_at: string;
          workspace_id: string;
        };
        ComputedFields: never;
        Insert: {
          busy_step?: string | null;
          created_at?: string;
          execution_id: string;
          job_id: string;
          n8n_execution_id: string;
          results?: NonNullable<Json>;
          state?: NonNullable<Json>;
          token_hash: string;
          updated_at?: string;
          workspace_id: string;
        };
        Update: {
          busy_step?: string | null;
          created_at?: string;
          execution_id?: string;
          job_id?: string;
          n8n_execution_id?: string;
          results?: NonNullable<Json>;
          state?: NonNullable<Json>;
          token_hash?: string;
          updated_at?: string;
          workspace_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "n8n_step_runs_workspace_id_execution_id_fkey";
            columns: ["workspace_id", "execution_id"];
            isOneToOne: false;
            referencedRelation: "workflow_executions";
            referencedColumns: ["workspace_id", "id"];
          },
          {
            foreignKeyName: "n8n_step_runs_workspace_id_fkey";
            columns: ["workspace_id"];
            isOneToOne: false;
            referencedRelation: "workspaces";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "n8n_step_runs_workspace_id_job_id_fkey";
            columns: ["workspace_id", "job_id"];
            isOneToOne: false;
            referencedRelation: "automation_jobs";
            referencedColumns: ["workspace_id", "id"];
          },
        ];
      };
      notifications: {
        Row: {
          body: string | null;
          created_at: string;
          id: string;
          link: string | null;
          read_at: string | null;
          title: string;
          type: string;
          user_id: string;
          workspace_id: string;
        };
        ComputedFields: never;
        Insert: {
          body?: string | null;
          created_at?: string;
          id?: string;
          link?: string | null;
          read_at?: string | null;
          title: string;
          type: string;
          user_id: string;
          workspace_id: string;
        };
        Update: {
          body?: string | null;
          created_at?: string;
          id?: string;
          link?: string | null;
          read_at?: string | null;
          title?: string;
          type?: string;
          user_id?: string;
          workspace_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "notifications_workspace_id_fkey";
            columns: ["workspace_id"];
            isOneToOne: false;
            referencedRelation: "workspaces";
            referencedColumns: ["id"];
          },
        ];
      };
      pipeline_events: {
        Row: {
          actor_id: string | null;
          created_at: string;
          from_stage: string | null;
          id: string;
          lead_id: string;
          reason: string | null;
          to_stage: string;
          workspace_id: string;
        };
        ComputedFields: never;
        Insert: {
          actor_id?: string | null;
          created_at?: string;
          from_stage?: string | null;
          id?: string;
          lead_id: string;
          reason?: string | null;
          to_stage: string;
          workspace_id: string;
        };
        Update: {
          actor_id?: string | null;
          created_at?: string;
          from_stage?: string | null;
          id?: string;
          lead_id?: string;
          reason?: string | null;
          to_stage?: string;
          workspace_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "pipeline_events_workspace_id_fkey";
            columns: ["workspace_id"];
            isOneToOne: false;
            referencedRelation: "workspaces";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "pipeline_events_workspace_id_lead_id_fkey";
            columns: ["workspace_id", "lead_id"];
            isOneToOne: false;
            referencedRelation: "leads";
            referencedColumns: ["workspace_id", "id"];
          },
        ];
      };
      profiles: {
        Row: {
          avatar_url: string | null;
          created_at: string;
          display_name: string | null;
          id: string;
          timezone: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          avatar_url?: string | null;
          created_at?: string;
          display_name?: string | null;
          id: string;
          timezone?: string;
          updated_at?: string;
        };
        Update: {
          avatar_url?: string | null;
          created_at?: string;
          display_name?: string | null;
          id?: string;
          timezone?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      rate_limit_buckets: {
        Row: {
          count: number;
          key: string;
          window_start: string;
        };
        ComputedFields: never;
        Insert: {
          count?: number;
          key: string;
          window_start: string;
        };
        Update: {
          count?: number;
          key?: string;
          window_start?: string;
        };
        Relationships: [];
      };
      research_sources: {
        Row: {
          company_id: string;
          content_hash: string | null;
          created_at: string;
          excerpt: string | null;
          id: string;
          is_simulated: boolean;
          research_id: string | null;
          retrieved_at: string;
          title: string | null;
          url: string;
          workspace_id: string;
        };
        ComputedFields: never;
        Insert: {
          company_id: string;
          content_hash?: string | null;
          created_at?: string;
          excerpt?: string | null;
          id?: string;
          is_simulated?: boolean;
          research_id?: string | null;
          retrieved_at?: string;
          title?: string | null;
          url: string;
          workspace_id: string;
        };
        Update: {
          company_id?: string;
          content_hash?: string | null;
          created_at?: string;
          excerpt?: string | null;
          id?: string;
          is_simulated?: boolean;
          research_id?: string | null;
          retrieved_at?: string;
          title?: string | null;
          url?: string;
          workspace_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "research_sources_research_fkey";
            columns: ["workspace_id", "research_id"];
            isOneToOne: false;
            referencedRelation: "company_research";
            referencedColumns: ["workspace_id", "id"];
          },
          {
            foreignKeyName: "research_sources_workspace_id_company_id_fkey";
            columns: ["workspace_id", "company_id"];
            isOneToOne: false;
            referencedRelation: "companies";
            referencedColumns: ["workspace_id", "id"];
          },
          {
            foreignKeyName: "research_sources_workspace_id_fkey";
            columns: ["workspace_id"];
            isOneToOne: false;
            referencedRelation: "workspaces";
            referencedColumns: ["id"];
          },
        ];
      };
      webhook_receipts: {
        Row: {
          id: string;
          idempotency_key: string;
          lead_id: string | null;
          processed_at: string | null;
          received_at: string;
          request_hash: string | null;
          result: Json | null;
          signature_timestamp: string | null;
          source: string;
          status: string;
          workspace_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          id?: string;
          idempotency_key: string;
          lead_id?: string | null;
          processed_at?: string | null;
          received_at?: string;
          request_hash?: string | null;
          result?: Json | null;
          signature_timestamp?: string | null;
          source: string;
          status?: string;
          workspace_id?: string | null;
        };
        Update: {
          id?: string;
          idempotency_key?: string;
          lead_id?: string | null;
          processed_at?: string | null;
          received_at?: string;
          request_hash?: string | null;
          result?: Json | null;
          signature_timestamp?: string | null;
          source?: string;
          status?: string;
          workspace_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "webhook_receipts_lead_fk";
            columns: ["workspace_id", "lead_id"];
            isOneToOne: false;
            referencedRelation: "leads";
            referencedColumns: ["workspace_id", "id"];
          },
          {
            foreignKeyName: "webhook_receipts_workspace_id_fkey";
            columns: ["workspace_id"];
            isOneToOne: false;
            referencedRelation: "workspaces";
            referencedColumns: ["id"];
          },
        ];
      };
      workflow_executions: {
        Row: {
          correlation_id: string | null;
          created_at: string;
          driver: string;
          duration_ms: number | null;
          error: string | null;
          finished_at: string | null;
          id: string;
          is_simulated: boolean;
          job_id: string | null;
          lead_id: string | null;
          n8n_execution_id: string | null;
          started_at: string;
          status: string;
          trigger: string;
          workflow_key: string;
          workspace_id: string;
        };
        ComputedFields: never;
        Insert: {
          correlation_id?: string | null;
          created_at?: string;
          driver: string;
          duration_ms?: number | null;
          error?: string | null;
          finished_at?: string | null;
          id?: string;
          is_simulated?: boolean;
          job_id?: string | null;
          lead_id?: string | null;
          n8n_execution_id?: string | null;
          started_at?: string;
          status?: string;
          trigger?: string;
          workflow_key: string;
          workspace_id: string;
        };
        Update: {
          correlation_id?: string | null;
          created_at?: string;
          driver?: string;
          duration_ms?: number | null;
          error?: string | null;
          finished_at?: string | null;
          id?: string;
          is_simulated?: boolean;
          job_id?: string | null;
          lead_id?: string | null;
          n8n_execution_id?: string | null;
          started_at?: string;
          status?: string;
          trigger?: string;
          workflow_key?: string;
          workspace_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "workflow_executions_workspace_id_fkey";
            columns: ["workspace_id"];
            isOneToOne: false;
            referencedRelation: "workspaces";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "workflow_executions_workspace_id_job_id_fkey";
            columns: ["workspace_id", "job_id"];
            isOneToOne: false;
            referencedRelation: "automation_jobs";
            referencedColumns: ["workspace_id", "id"];
          },
          {
            foreignKeyName: "workflow_executions_workspace_id_lead_id_fkey";
            columns: ["workspace_id", "lead_id"];
            isOneToOne: false;
            referencedRelation: "leads";
            referencedColumns: ["workspace_id", "id"];
          },
        ];
      };
      workspace_members: {
        Row: {
          created_at: string;
          id: string;
          role: Database["public"]["Enums"]["member_role"];
          updated_at: string;
          user_id: string;
          workspace_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          role?: Database["public"]["Enums"]["member_role"];
          updated_at?: string;
          user_id: string;
          workspace_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          role?: Database["public"]["Enums"]["member_role"];
          updated_at?: string;
          user_id?: string;
          workspace_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "workspace_members_workspace_id_fkey";
            columns: ["workspace_id"];
            isOneToOne: false;
            referencedRelation: "workspaces";
            referencedColumns: ["id"];
          },
        ];
      };
      workspace_settings: {
        Row: {
          ai_model_overrides: NonNullable<Json>;
          created_at: string;
          default_tone: string;
          icp: NonNullable<Json>;
          offering: string;
          scoring_version: string;
          timezone: string;
          updated_at: string;
          workspace_id: string;
        };
        ComputedFields: never;
        Insert: {
          ai_model_overrides?: NonNullable<Json>;
          created_at?: string;
          default_tone?: string;
          icp?: NonNullable<Json>;
          offering?: string;
          scoring_version?: string;
          timezone?: string;
          updated_at?: string;
          workspace_id: string;
        };
        Update: {
          ai_model_overrides?: NonNullable<Json>;
          created_at?: string;
          default_tone?: string;
          icp?: NonNullable<Json>;
          offering?: string;
          scoring_version?: string;
          timezone?: string;
          updated_at?: string;
          workspace_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "workspace_settings_workspace_id_fkey";
            columns: ["workspace_id"];
            isOneToOne: true;
            referencedRelation: "workspaces";
            referencedColumns: ["id"];
          },
        ];
      };
      workspaces: {
        Row: {
          created_at: string;
          created_by: string | null;
          demo_expires_at: string | null;
          id: string;
          is_demo: boolean;
          is_template: boolean;
          name: string;
          slug: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          demo_expires_at?: string | null;
          id?: string;
          is_demo?: boolean;
          is_template?: boolean;
          name: string;
          slug: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          demo_expires_at?: string | null;
          id?: string;
          is_demo?: boolean;
          is_template?: boolean;
          name?: string;
          slug?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      appointment_for_update: {
        Args: { p_appointment_id: string };
        Returns: {
          cancel_reason: string | null;
          cancelled_at: string | null;
          created_at: string;
          created_by: string | null;
          ends_at: string;
          id: string;
          idempotency_key: string;
          last_error: string | null;
          lead_id: string;
          meeting_url: string | null;
          notes: string | null;
          provider: string;
          provider_event_id: string | null;
          starts_at: string;
          status: string;
          timezone: string;
          title: string;
          updated_at: string;
          workspace_id: string;
        };
        SetofOptions: {
          from: "*";
          to: "appointments";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      approve_email_draft: {
        Args: { p_content_hash: string; p_draft_id: string; p_version: number };
        Returns: {
          actor_id: string | null;
          content_hash: string;
          created_at: string;
          decision: string;
          draft_id: string;
          draft_version: number;
          id: string;
          reason: string | null;
          recipient: string;
          workspace_id: string;
        };
        SetofOptions: {
          from: "*";
          to: "email_approvals";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      cancel_appointment: { Args: { p_appointment_id: string; p_reason: string }; Returns: Json };
      claim_job: {
        Args: { p_job_id: string; p_worker: string };
        Returns: {
          attempts: number;
          auto_retries: number;
          correlation_id: string;
          created_at: string;
          created_by: string | null;
          finished_at: string | null;
          id: string;
          idempotency_key: string;
          last_error: string | null;
          lead_id: string | null;
          locked_at: string | null;
          locked_by: string | null;
          manual_retries: number;
          max_attempts: number;
          next_run_at: string;
          payload: NonNullable<Json>;
          recovery_checked_at: string | null;
          reviewed_at: string | null;
          reviewed_by: string | null;
          status: string;
          type: string;
          updated_at: string;
          workspace_id: string;
        }[];
        SetofOptions: {
          from: "*";
          to: "automation_jobs";
          isOneToOne: false;
          isSetofReturn: true;
        };
      };
      claim_next_job: {
        Args: { p_types?: string[]; p_worker: string };
        Returns: {
          attempts: number;
          auto_retries: number;
          correlation_id: string;
          created_at: string;
          created_by: string | null;
          finished_at: string | null;
          id: string;
          idempotency_key: string;
          last_error: string | null;
          lead_id: string | null;
          locked_at: string | null;
          locked_by: string | null;
          manual_retries: number;
          max_attempts: number;
          next_run_at: string;
          payload: NonNullable<Json>;
          recovery_checked_at: string | null;
          reviewed_at: string | null;
          reviewed_by: string | null;
          status: string;
          type: string;
          updated_at: string;
          workspace_id: string;
        }[];
        SetofOptions: {
          from: "*";
          to: "automation_jobs";
          isOneToOne: false;
          isSetofReturn: true;
        };
      };
      clone_demo_workspace: { Args: { p_ttl_hours?: number }; Returns: string };
      complete_email_send: {
        Args: {
          p_actor_id?: string;
          p_draft_id: string;
          p_provider: string;
          p_provider_message_id: string;
        };
        Returns: {
          body: string;
          content_hash: string;
          created_at: string;
          created_by: string | null;
          delivery_provider: string | null;
          generation_assessment_id: string | null;
          id: string;
          is_simulated: boolean;
          last_error: string | null;
          lead_id: string;
          model: string | null;
          prompt_version: string | null;
          provider_message_id: string | null;
          sent_at: string | null;
          status: string;
          subject: string;
          tone: string;
          updated_at: string;
          validation_flags: NonNullable<Json>;
          version: number;
          workspace_id: string;
        };
        SetofOptions: {
          from: "*";
          to: "email_drafts";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      create_imported_lead: {
        Args: {
          p_actor?: string;
          p_correlation_id?: string;
          p_lead: Json;
          p_source: string;
          p_ws: string;
        };
        Returns: Json;
      };
      create_workspace: { Args: { p_name: string }; Returns: string };
      delete_my_account: { Args: Record<PropertyKey, never>; Returns: number };
      demo_remap: { Args: { old_id: string; ws: string }; Returns: string };
      dismiss_job: { Args: { p_job_id: string }; Returns: undefined };
      edit_email_draft: {
        Args: {
          p_body: string;
          p_draft_id: string;
          p_expected_version: number;
          p_subject: string;
          p_validation_flags?: Json;
        };
        Returns: {
          body: string;
          content_hash: string;
          created_at: string;
          created_by: string | null;
          delivery_provider: string | null;
          generation_assessment_id: string | null;
          id: string;
          is_simulated: boolean;
          last_error: string | null;
          lead_id: string;
          model: string | null;
          prompt_version: string | null;
          provider_message_id: string | null;
          sent_at: string | null;
          status: string;
          subject: string;
          tone: string;
          updated_at: string;
          validation_flags: NonNullable<Json>;
          version: number;
          workspace_id: string;
        };
        SetofOptions: {
          from: "*";
          to: "email_drafts";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      email_content_hash: { Args: { body: string; subject: string }; Returns: string };
      fail_email_send: {
        Args: { p_draft_id: string; p_error: string; p_outcome_unknown: boolean };
        Returns: {
          body: string;
          content_hash: string;
          created_at: string;
          created_by: string | null;
          delivery_provider: string | null;
          generation_assessment_id: string | null;
          id: string;
          is_simulated: boolean;
          last_error: string | null;
          lead_id: string;
          model: string | null;
          prompt_version: string | null;
          provider_message_id: string | null;
          sent_at: string | null;
          status: string;
          subject: string;
          tone: string;
          updated_at: string;
          validation_flags: NonNullable<Json>;
          version: number;
          workspace_id: string;
        };
        SetofOptions: {
          from: "*";
          to: "email_drafts";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      flag_lead_for_review: { Args: { p_lead_id: string }; Returns: undefined };
      get_public_lead_form: {
        Args: { p_key: string };
        Returns: {
          button_label: string;
          fields: string[];
          intro: string;
          is_demo: boolean;
          success_message: string;
          theme: string;
          title: string;
          workspace_name: string;
        }[];
      };
      hit_rate_limit: {
        Args: { p_key: string; p_limit: number; p_window_seconds: number };
        Returns: boolean;
      };
      import_csv_leads: {
        Args: { p_file_name?: string; p_rows: Json; p_workspace_id: string };
        Returns: Json;
      };
      ingest_webhook_lead: {
        Args: { p_correlation_id?: string; p_lead: Json; p_receipt_id: string };
        Returns: Json;
      };
      is_member: {
        Args: { min_role?: Database["public"]["Enums"]["member_role"]; ws: string };
        Returns: boolean;
      };
      is_service_role: { Args: Record<PropertyKey, never>; Returns: boolean };
      job_is_safe_to_retry: { Args: { p_type: string }; Returns: boolean };
      move_lead_stage: {
        Args: {
          p_expected_stage?: string;
          p_lead_id: string;
          p_reason?: string;
          p_to_stage: string;
        };
        Returns: {
          ai_score: number | null;
          archived_at: string | null;
          budget_text: string | null;
          company_id: string | null;
          company_name: string | null;
          created_at: string;
          created_by: string | null;
          crm_sync_status: string;
          crm_synced_at: string | null;
          email: string;
          email_normalized: string | null;
          external_source_id: string | null;
          full_name: string;
          hubspot_contact_id: string | null;
          id: string;
          job_title: string | null;
          last_activity_at: string;
          last_assessed_at: string | null;
          message: string | null;
          owner_id: string | null;
          phone: string | null;
          pipeline_stage: string;
          qualification: string;
          received_at: string;
          score_overridden: boolean;
          source: string;
          updated_at: string;
          urgency: string;
          workspace_id: string;
        };
        SetofOptions: {
          from: "*";
          to: "leads";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      move_lead_to_meeting: {
        Args: {
          p_row: Omit<
            Database["public"]["Tables"]["appointments"]["Row"],
            Database["public"]["Tables"]["appointments"]["ComputedFields"]
          >;
        };
        Returns: undefined;
      };
      override_assessment: {
        Args: { p_assessment_id: string; p_reason: string; p_score: number };
        Returns: {
          category_scores: Json | null;
          confidence: string | null;
          created_at: string;
          created_by: string | null;
          id: string;
          is_simulated: boolean;
          kind: string;
          label: string;
          lead_id: string;
          missing_info: NonNullable<Json>;
          model: string | null;
          needs_review: boolean;
          next_action: string | null;
          override_reason: string | null;
          prompt_version: string | null;
          provider: string | null;
          risks: NonNullable<Json>;
          strengths: NonNullable<Json>;
          summary: string | null;
          supersedes_id: string | null;
          total_score: number;
          workspace_id: string;
        };
        SetofOptions: {
          from: "*";
          to: "lead_assessments";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      prune_operational_data: {
        Args: { p_buckets_older_than?: string; p_receipts_older_than?: string };
        Returns: Json;
      };
      purge_expired_demo_workspaces: {
        Args: { p_limit?: number };
        Returns: {
          owner_id: string;
          workspace_id: string;
        }[];
      };
      qualification_label: { Args: { score: number }; Returns: string };
      record_appointment_result: {
        Args: {
          p_appointment_id: string;
          p_error?: string;
          p_meeting_url?: string;
          p_outcome: string;
          p_provider?: string;
          p_provider_event_id?: string;
        };
        Returns: {
          cancel_reason: string | null;
          cancelled_at: string | null;
          created_at: string;
          created_by: string | null;
          ends_at: string;
          id: string;
          idempotency_key: string;
          last_error: string | null;
          lead_id: string;
          meeting_url: string | null;
          notes: string | null;
          provider: string;
          provider_event_id: string | null;
          starts_at: string;
          status: string;
          timezone: string;
          title: string;
          updated_at: string;
          workspace_id: string;
        };
        SetofOptions: {
          from: "*";
          to: "appointments";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      record_assessment: {
        Args: {
          p_actor_id?: string;
          p_category_scores: Json;
          p_confidence: string;
          p_is_simulated: boolean;
          p_lead_id: string;
          p_missing_info: Json;
          p_model: string;
          p_needs_review: boolean;
          p_next_action: string;
          p_prompt_version: string;
          p_provider: string;
          p_risks: Json;
          p_strengths: Json;
          p_summary: string;
          p_total_score: number;
        };
        Returns: {
          category_scores: Json | null;
          confidence: string | null;
          created_at: string;
          created_by: string | null;
          id: string;
          is_simulated: boolean;
          kind: string;
          label: string;
          lead_id: string;
          missing_info: NonNullable<Json>;
          model: string | null;
          needs_review: boolean;
          next_action: string | null;
          override_reason: string | null;
          prompt_version: string | null;
          provider: string | null;
          risks: NonNullable<Json>;
          strengths: NonNullable<Json>;
          summary: string | null;
          supersedes_id: string | null;
          total_score: number;
          workspace_id: string;
        };
        SetofOptions: {
          from: "*";
          to: "lead_assessments";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      record_company_research: {
        Args: {
          p_actor_id?: string;
          p_company_id: string;
          p_error?: string;
          p_findings: Json;
          p_is_simulated: boolean;
          p_model: string;
          p_prompt_version: string;
          p_provider: string;
          p_skipped: Json;
          p_sources: Json;
          p_status: string;
          p_workspace_id: string;
        };
        Returns: string;
      };
      record_crm_sync: {
        Args: {
          p_contact_id?: string;
          p_correlation_id?: string;
          p_detail?: Json;
          p_hubspot_company_id?: string;
          p_lead_id: string;
          p_status: string;
        };
        Returns: undefined;
      };
      record_inbound_message: {
        Args: {
          p_correlation_id?: string;
          p_lead: Json;
          p_message: Json;
          p_provider: string;
          p_reason?: string;
          p_status?: string;
          p_workspace_id: string;
        };
        Returns: Json;
      };
      record_integration_test: {
        Args: {
          p_account_label?: string;
          p_demo: boolean;
          p_message: string;
          p_ok: boolean;
          p_provider: string;
          p_workspace_id: string;
        };
        Returns: {
          account_label: string | null;
          created_at: string;
          id: string;
          last_error: string | null;
          last_sync_at: string | null;
          last_test_at: string | null;
          mode: string;
          provider: string;
          status: string;
          updated_at: string;
          workspace_id: string;
        };
        SetofOptions: {
          from: "*";
          to: "integrations";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      recover_failed_jobs: { Args: { p_limit?: number; p_workspace_id: string }; Returns: Json };
      reject_email_draft: {
        Args: { p_draft_id: string; p_reason?: string; p_version: number };
        Returns: {
          actor_id: string | null;
          content_hash: string;
          created_at: string;
          decision: string;
          draft_id: string;
          draft_version: number;
          id: string;
          reason: string | null;
          recipient: string;
          workspace_id: string;
        };
        SetofOptions: {
          from: "*";
          to: "email_approvals";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      release_stale_jobs: { Args: { p_older_than_seconds?: number }; Returns: number };
      request_appointment: {
        Args: {
          p_ends_at: string;
          p_idempotency_key: string;
          p_lead_id: string;
          p_notes: string;
          p_starts_at: string;
          p_timezone: string;
          p_title: string;
        };
        Returns: Json;
      };
      request_crm_sync: {
        Args: {
          p_actor_id?: string;
          p_idempotency_key: string;
          p_lead_id: string;
          p_trigger?: string;
        };
        Returns: Json;
      };
      request_email_send: {
        Args: { p_content_hash: string; p_draft_id: string; p_version: number };
        Returns: string;
      };
      request_integration_test: {
        Args: { p_provider: string; p_workspace_id: string };
        Returns: Json;
      };
      require_member: {
        Args: { min_role: Database["public"]["Enums"]["member_role"]; ws: string };
        Returns: undefined;
      };
      reschedule_appointment: {
        Args: {
          p_appointment_id: string;
          p_ends_at: string;
          p_request_key: string;
          p_starts_at: string;
          p_timezone: string;
        };
        Returns: Json;
      };
      resolve_appointment: {
        Args: { p_appointment_id: string; p_created: boolean; p_note?: string };
        Returns: {
          cancel_reason: string | null;
          cancelled_at: string | null;
          created_at: string;
          created_by: string | null;
          ends_at: string;
          id: string;
          idempotency_key: string;
          last_error: string | null;
          lead_id: string;
          meeting_url: string | null;
          notes: string | null;
          provider: string;
          provider_event_id: string | null;
          starts_at: string;
          status: string;
          timezone: string;
          title: string;
          updated_at: string;
          workspace_id: string;
        };
        SetofOptions: {
          from: "*";
          to: "appointments";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      resolve_email_delivery: {
        Args: { p_delivered: boolean; p_draft_id: string; p_note?: string };
        Returns: {
          body: string;
          content_hash: string;
          created_at: string;
          created_by: string | null;
          delivery_provider: string | null;
          generation_assessment_id: string | null;
          id: string;
          is_simulated: boolean;
          last_error: string | null;
          lead_id: string;
          model: string | null;
          prompt_version: string | null;
          provider_message_id: string | null;
          sent_at: string | null;
          status: string;
          subject: string;
          tone: string;
          updated_at: string;
          validation_flags: NonNullable<Json>;
          version: number;
          workspace_id: string;
        };
        SetofOptions: {
          from: "*";
          to: "email_drafts";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      retry_job: { Args: { p_job_id: string }; Returns: Json };
      rotate_lead_form_key: { Args: { p_workspace_id: string }; Returns: string };
      save_generated_draft: {
        Args: {
          p_actor_id?: string;
          p_body: string;
          p_draft_id?: string;
          p_generation_assessment_id?: string;
          p_is_simulated: boolean;
          p_lead_id: string;
          p_model: string;
          p_prompt_version: string;
          p_subject: string;
          p_tone: string;
          p_validation_flags: Json;
          p_workspace_id: string;
        };
        Returns: {
          body: string;
          content_hash: string;
          created_at: string;
          created_by: string | null;
          delivery_provider: string | null;
          generation_assessment_id: string | null;
          id: string;
          is_simulated: boolean;
          last_error: string | null;
          lead_id: string;
          model: string | null;
          prompt_version: string | null;
          provider_message_id: string | null;
          sent_at: string | null;
          status: string;
          subject: string;
          tone: string;
          updated_at: string;
          validation_flags: NonNullable<Json>;
          version: number;
          workspace_id: string;
        };
        SetofOptions: {
          from: "*";
          to: "email_drafts";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      shares_workspace_with: { Args: { other_user: string }; Returns: boolean };
    };
    Enums: {
      member_role: "viewer" | "sales_operator" | "admin" | "owner";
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
  public: {
    Enums: {
      member_role: ["viewer", "sales_operator", "admin", "owner"],
    },
  },
} as const;
