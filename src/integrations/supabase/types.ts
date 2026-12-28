export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      audit_log: {
        Row: {
          action: string
          actor_user_id: string | null
          after_data: Json | null
          before_data: Json | null
          created_at: string
          entity_id: string | null
          entity_type: string
          id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_user_id?: string | null
          after_data?: Json | null
          before_data?: Json | null
          created_at?: string
          entity_id?: string | null
          entity_type: string
          id?: string
        }
        Update: {
          action?: string
          actor_user_id?: string | null
          after_data?: Json | null
          before_data?: Json | null
          created_at?: string
          entity_id?: string | null
          entity_type?: string
          id?: string
        }
        Relationships: []
      }
      catering_order_adjustments: {
        Row: {
          amount_cents: number
          created_at: string
          created_by: string | null
          gst_applicable: boolean
          id: string
          internal_reason: string
          kind: Database["public"]["Enums"]["catering_adjustment_kind"]
          label: string
          order_id: string
          void_reason: string | null
          voided_at: string | null
          voided_by: string | null
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          created_at?: string
          created_by?: string | null
          gst_applicable?: boolean
          id?: string
          internal_reason: string
          kind: Database["public"]["Enums"]["catering_adjustment_kind"]
          label: string
          order_id: string
          void_reason?: string | null
          voided_at?: string | null
          voided_by?: string | null
        }
        Update: {
          amount_cents?: number
          created_at?: string
          created_by?: string | null
          gst_applicable?: boolean
          id?: string
          internal_reason?: string
          kind?: Database["public"]["Enums"]["catering_adjustment_kind"]
          label?: string
          order_id?: string
          void_reason?: string | null
          voided_at?: string | null
          voided_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "catering_order_adjustments_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "catering_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      catering_order_selections: {
        Row: {
          course_id: string | null
          course_name: string
          created_at: string
          id: string
          option_id: string | null
          option_name: string
          order_id: string
          position: number
          surcharge_per_pax_cents: number
        }
        ComputedFields: never
        Insert: {
          course_id?: string | null
          course_name: string
          created_at?: string
          id?: string
          option_id?: string | null
          option_name: string
          order_id: string
          position: number
          surcharge_per_pax_cents?: number
        }
        Update: {
          course_id?: string | null
          course_name?: string
          created_at?: string
          id?: string
          option_id?: string | null
          option_name?: string
          order_id?: string
          position?: number
          surcharge_per_pax_cents?: number
        }
        Relationships: [
          {
            foreignKeyName: "catering_order_selections_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "package_menu_courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "catering_order_selections_option_id_fkey"
            columns: ["option_id"]
            isOneToOne: false
            referencedRelation: "package_menu_options"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "catering_order_selections_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "catering_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      catering_orders: {
        Row: {
          access_notes: string | null
          adjustments_cents: number
          balance_due_on: string
          base_price_per_pax_cents: number
          billing_address: string | null
          cancellation_amount_payable_cents: number
          cancellation_outcome:
            | Database["public"]["Enums"]["catering_cancellation_outcome"]
            | null
          cancellation_reason: string | null
          cancelled_at: string | null
          cancelled_by: string | null
          cancelled_by_customer: boolean
          client_request_id: string | null
          collection_next_day: boolean
          collection_time: string
          company_name: string | null
          company_uen: string | null
          contact_email: string
          contact_mobile: string
          contact_name: string
          corporate_needs: string[]
          corporate_notes: string | null
          created_at: string
          created_by: string | null
          customer_id: string | null
          customer_notes: string | null
          decline_reason: string | null
          delivery_order_signed_at: string | null
          deposit_due_cents: number
          difficult_access: boolean
          escort_required: boolean
          event_date: string
          event_type: string | null
          extra_chairs_requested: number
          extra_tables_requested: number
          food_subtotal_cents: number
          gst_cents: number
          gst_rate_bp: number
          has_direct_lift: boolean | null
          id: string
          internal_notes: string | null
          invoice_needs_update: boolean
          invoice_recorded_at: string | null
          logistics_attention: boolean
          min_pax: number
          onsite_contact_mobile: string | null
          onsite_contact_name: string | null
          options_per_pax_cents: number
          order_reference: string
          package_code: string
          package_id: string | null
          package_name: string
          paid_cents: number
          pass_exchange: boolean
          pax: number
          payment_attention: boolean
          payment_due_on: string | null
          payment_last_method: string | null
          payment_last_note: string | null
          payment_last_reconciled_at: string | null
          payment_last_reference: string | null
          payment_status: Database["public"]["Enums"]["catering_payment_status"]
          payment_terms: Database["public"]["Enums"]["catering_payment_terms"]
          po_number: string | null
          postal_code: string
          price_locked_at: string | null
          price_per_pax_cents: number
          quote_reference: string | null
          review_priority: Database["public"]["Enums"]["catering_review_priority"]
          review_reasons: string[]
          saved_address_id: string | null
          security_check: boolean
          serve_time: string
          setup_fee_cents: number
          setup_other_request: string | null
          setup_type: Database["public"]["Enums"]["catering_setup_type"]
          signed_approval_received_at: string | null
          status: Database["public"]["Enums"]["catering_order_status"]
          total_cents: number
          unit_number: string | null
          unloading_distance: Database["public"]["Enums"]["catering_unloading_distance"]
          updated_at: string
          venue_address: string
          venue_name: string
          xero_invoice_number: string | null
          xero_invoice_total_cents: number | null
          catering_order_customer_view: Json | null
        }
        ComputedFields: "catering_order_customer_view"
        Insert: {
          access_notes?: string | null
          adjustments_cents?: number
          balance_due_on: string
          base_price_per_pax_cents: number
          billing_address?: string | null
          cancellation_amount_payable_cents?: number
          cancellation_outcome?:
            | Database["public"]["Enums"]["catering_cancellation_outcome"]
            | null
          cancellation_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          cancelled_by_customer?: boolean
          client_request_id?: string | null
          collection_next_day?: boolean
          collection_time: string
          company_name?: string | null
          company_uen?: string | null
          contact_email: string
          contact_mobile: string
          contact_name: string
          corporate_needs?: string[]
          corporate_notes?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          customer_notes?: string | null
          decline_reason?: string | null
          delivery_order_signed_at?: string | null
          deposit_due_cents: number
          difficult_access?: boolean
          escort_required?: boolean
          event_date: string
          event_type?: string | null
          extra_chairs_requested?: number
          extra_tables_requested?: number
          food_subtotal_cents: number
          gst_cents: number
          gst_rate_bp: number
          has_direct_lift?: boolean | null
          id?: string
          internal_notes?: string | null
          invoice_needs_update?: boolean
          invoice_recorded_at?: string | null
          logistics_attention?: boolean
          min_pax: number
          onsite_contact_mobile?: string | null
          onsite_contact_name?: string | null
          options_per_pax_cents?: number
          order_reference: string
          package_code: string
          package_id?: string | null
          package_name: string
          paid_cents?: number
          pass_exchange?: boolean
          pax: number
          payment_attention?: boolean
          payment_due_on?: string | null
          payment_last_method?: string | null
          payment_last_note?: string | null
          payment_last_reconciled_at?: string | null
          payment_last_reference?: string | null
          payment_status?: Database["public"]["Enums"]["catering_payment_status"]
          payment_terms?: Database["public"]["Enums"]["catering_payment_terms"]
          po_number?: string | null
          postal_code: string
          price_locked_at?: string | null
          price_per_pax_cents: number
          quote_reference?: string | null
          review_priority?: Database["public"]["Enums"]["catering_review_priority"]
          review_reasons?: string[]
          saved_address_id?: string | null
          security_check?: boolean
          serve_time: string
          setup_fee_cents: number
          setup_other_request?: string | null
          setup_type?: Database["public"]["Enums"]["catering_setup_type"]
          signed_approval_received_at?: string | null
          status: Database["public"]["Enums"]["catering_order_status"]
          total_cents: number
          unit_number?: string | null
          unloading_distance?: Database["public"]["Enums"]["catering_unloading_distance"]
          updated_at?: string
          venue_address: string
          venue_name: string
          xero_invoice_number?: string | null
          xero_invoice_total_cents?: number | null
        }
        Update: {
          access_notes?: string | null
          adjustments_cents?: number
          balance_due_on?: string
          base_price_per_pax_cents?: number
          billing_address?: string | null
          cancellation_amount_payable_cents?: number
          cancellation_outcome?:
            | Database["public"]["Enums"]["catering_cancellation_outcome"]
            | null
          cancellation_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          cancelled_by_customer?: boolean
          client_request_id?: string | null
          collection_next_day?: boolean
          collection_time?: string
          company_name?: string | null
          company_uen?: string | null
          contact_email?: string
          contact_mobile?: string
          contact_name?: string
          corporate_needs?: string[]
          corporate_notes?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          customer_notes?: string | null
          decline_reason?: string | null
          delivery_order_signed_at?: string | null
          deposit_due_cents?: number
          difficult_access?: boolean
          escort_required?: boolean
          event_date?: string
          event_type?: string | null
          extra_chairs_requested?: number
          extra_tables_requested?: number
          food_subtotal_cents?: number
          gst_cents?: number
          gst_rate_bp?: number
          has_direct_lift?: boolean | null
          id?: string
          internal_notes?: string | null
          invoice_needs_update?: boolean
          invoice_recorded_at?: string | null
          logistics_attention?: boolean
          min_pax?: number
          onsite_contact_mobile?: string | null
          onsite_contact_name?: string | null
          options_per_pax_cents?: number
          order_reference?: string
          package_code?: string
          package_id?: string | null
          package_name?: string
          paid_cents?: number
          pass_exchange?: boolean
          pax?: number
          payment_attention?: boolean
          payment_due_on?: string | null
          payment_last_method?: string | null
          payment_last_note?: string | null
          payment_last_reconciled_at?: string | null
          payment_last_reference?: string | null
          payment_status?: Database["public"]["Enums"]["catering_payment_status"]
          payment_terms?: Database["public"]["Enums"]["catering_payment_terms"]
          po_number?: string | null
          postal_code?: string
          price_locked_at?: string | null
          price_per_pax_cents?: number
          quote_reference?: string | null
          review_priority?: Database["public"]["Enums"]["catering_review_priority"]
          review_reasons?: string[]
          saved_address_id?: string | null
          security_check?: boolean
          serve_time?: string
          setup_fee_cents?: number
          setup_other_request?: string | null
          setup_type?: Database["public"]["Enums"]["catering_setup_type"]
          signed_approval_received_at?: string | null
          status?: Database["public"]["Enums"]["catering_order_status"]
          total_cents?: number
          unit_number?: string | null
          unloading_distance?: Database["public"]["Enums"]["catering_unloading_distance"]
          updated_at?: string
          venue_address?: string
          venue_name?: string
          xero_invoice_number?: string | null
          xero_invoice_total_cents?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "catering_orders_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "catering_orders_package_id_fkey"
            columns: ["package_id"]
            isOneToOne: false
            referencedRelation: "package_menus"
            referencedColumns: ["id"]
          },
        ]
      }
      catering_settings: {
        Row: {
          created_at: string
          description: string | null
          id: string
          key: string
          updated_at: string
          value_int: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          key: string
          updated_at?: string
          value_int: number
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          key?: string
          updated_at?: string
          value_int?: number
        }
        Relationships: []
      }
      change_requests: {
        Row: {
          created_at: string
          id: string
          message: string
          order_id: string
          resolved_at: string | null
          status: Database["public"]["Enums"]["change_request_status"]
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          message: string
          order_id: string
          resolved_at?: string | null
          status?: Database["public"]["Enums"]["change_request_status"]
        }
        Update: {
          created_at?: string
          id?: string
          message?: string
          order_id?: string
          resolved_at?: string | null
          status?: Database["public"]["Enums"]["change_request_status"]
        }
        Relationships: [
          {
            foreignKeyName: "change_requests_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "tingkat_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_accounts: {
        Row: {
          created_at: string
          customer_id: string
          id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          customer_id: string
          id?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          customer_id?: string
          id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_accounts_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: true
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_accounts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_addresses: {
        Row: {
          address: string
          created_at: string
          customer_id: string
          delivery_instructions: string | null
          id: string
          is_default: boolean
          label: string
          postal_code: string
          recipient_name: string | null
          recipient_phone: string | null
          unit_number: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          address: string
          created_at?: string
          customer_id: string
          delivery_instructions?: string | null
          id?: string
          is_default?: boolean
          label?: string
          postal_code: string
          recipient_name?: string | null
          recipient_phone?: string | null
          unit_number?: string | null
          updated_at?: string
        }
        Update: {
          address?: string
          created_at?: string
          customer_id?: string
          delivery_instructions?: string | null
          id?: string
          is_default?: boolean
          label?: string
          postal_code?: string
          recipient_name?: string | null
          recipient_phone?: string | null
          unit_number?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_addresses_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_preferences: {
        Row: {
          created_at: string
          customer_id: string
          email_marketing_opt_in: boolean
          marketing_consent_updated_at: string | null
          updated_at: string
          whatsapp_marketing_opt_in: boolean
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          customer_id: string
          email_marketing_opt_in?: boolean
          marketing_consent_updated_at?: string | null
          updated_at?: string
          whatsapp_marketing_opt_in?: boolean
        }
        Update: {
          created_at?: string
          customer_id?: string
          email_marketing_opt_in?: boolean
          marketing_consent_updated_at?: string | null
          updated_at?: string
          whatsapp_marketing_opt_in?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "customer_preferences_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: true
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      customers: {
        Row: {
          created_at: string
          email: string
          full_name: string
          id: string
          phone: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          full_name: string
          id?: string
          phone: string
        }
        Update: {
          created_at?: string
          email?: string
          full_name?: string
          id?: string
          phone?: string
        }
        Relationships: []
      }
      delivery_date_flags: {
        Row: {
          created_at: string
          flag_date: string
          flag_type: Database["public"]["Enums"]["delivery_date_flag_type"]
          id: string
          is_active: boolean
          note: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          flag_date: string
          flag_type: Database["public"]["Enums"]["delivery_date_flag_type"]
          id?: string
          is_active?: boolean
          note?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          flag_date?: string
          flag_type?: Database["public"]["Enums"]["delivery_date_flag_type"]
          id?: string
          is_active?: boolean
          note?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      delivery_restricted_locations: {
        Row: {
          category: string | null
          created_at: string
          id: string
          is_active: boolean
          match_type: Database["public"]["Enums"]["restricted_location_match"]
          match_value: string
          range_end: string | null
          reason: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          category?: string | null
          created_at?: string
          id?: string
          is_active?: boolean
          match_type: Database["public"]["Enums"]["restricted_location_match"]
          match_value: string
          range_end?: string | null
          reason: string
          updated_at?: string
        }
        Update: {
          category?: string | null
          created_at?: string
          id?: string
          is_active?: boolean
          match_type?: Database["public"]["Enums"]["restricted_location_match"]
          match_value?: string
          range_end?: string | null
          reason?: string
          updated_at?: string
        }
        Relationships: []
      }
      delivery_windows: {
        Row: {
          created_at: string
          display_order: number
          end_time: string
          excluded_isodow: number[]
          id: string
          is_active: boolean
          start_time: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          display_order?: number
          end_time: string
          excluded_isodow?: number[]
          id?: string
          is_active?: boolean
          start_time: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          display_order?: number
          end_time?: string
          excluded_isodow?: number[]
          id?: string
          is_active?: boolean
          start_time?: string
          updated_at?: string
        }
        Relationships: []
      }
      food_order_delivery_charges: {
        Row: {
          amount_cents: number
          created_at: string
          id: string
          included_in_total: boolean
          note: string | null
          order_id: string
          reason: Database["public"]["Enums"]["delivery_charge_reason"]
          recorded_by: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          created_at?: string
          id?: string
          included_in_total: boolean
          note?: string | null
          order_id: string
          reason: Database["public"]["Enums"]["delivery_charge_reason"]
          recorded_by?: string | null
          updated_at?: string
        }
        Update: {
          amount_cents?: number
          created_at?: string
          id?: string
          included_in_total?: boolean
          note?: string | null
          order_id?: string
          reason?: Database["public"]["Enums"]["delivery_charge_reason"]
          recorded_by?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "food_order_delivery_charges_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "food_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      food_order_delivery_details: {
        Row: {
          base_delivery_fee_cents: number
          created_at: string
          date_flag:
            | Database["public"]["Enums"]["delivery_date_flag_type"]
            | null
          delivery_address: string
          delivery_instructions: string | null
          delivery_window_id: string | null
          fee_breakdown: NonNullable<Json>
          id: string
          is_specific_time: boolean
          order_id: string
          postal_code: string
          requested_time: string | null
          restricted_confirmed_at: string | null
          restricted_confirmed_by: string | null
          restricted_fee_cents: number | null
          restricted_note: string | null
          restricted_reason: string | null
          restricted_rule_id: string | null
          restricted_status: Database["public"]["Enums"]["food_order_review_status"]
          saved_address_id: string | null
          specific_time_note: string | null
          specific_time_reviewed_at: string | null
          specific_time_reviewed_by: string | null
          specific_time_status: Database["public"]["Enums"]["food_order_review_status"]
          unit_number: string | null
          updated_at: string
          window_end: string | null
          window_start: string | null
        }
        ComputedFields: never
        Insert: {
          base_delivery_fee_cents: number
          created_at?: string
          date_flag?:
            | Database["public"]["Enums"]["delivery_date_flag_type"]
            | null
          delivery_address: string
          delivery_instructions?: string | null
          delivery_window_id?: string | null
          fee_breakdown: NonNullable<Json>
          id?: string
          is_specific_time?: boolean
          order_id: string
          postal_code: string
          requested_time?: string | null
          restricted_confirmed_at?: string | null
          restricted_confirmed_by?: string | null
          restricted_fee_cents?: number | null
          restricted_note?: string | null
          restricted_reason?: string | null
          restricted_rule_id?: string | null
          restricted_status?: Database["public"]["Enums"]["food_order_review_status"]
          saved_address_id?: string | null
          specific_time_note?: string | null
          specific_time_reviewed_at?: string | null
          specific_time_reviewed_by?: string | null
          specific_time_status?: Database["public"]["Enums"]["food_order_review_status"]
          unit_number?: string | null
          updated_at?: string
          window_end?: string | null
          window_start?: string | null
        }
        Update: {
          base_delivery_fee_cents?: number
          created_at?: string
          date_flag?:
            | Database["public"]["Enums"]["delivery_date_flag_type"]
            | null
          delivery_address?: string
          delivery_instructions?: string | null
          delivery_window_id?: string | null
          fee_breakdown?: NonNullable<Json>
          id?: string
          is_specific_time?: boolean
          order_id?: string
          postal_code?: string
          requested_time?: string | null
          restricted_confirmed_at?: string | null
          restricted_confirmed_by?: string | null
          restricted_fee_cents?: number | null
          restricted_note?: string | null
          restricted_reason?: string | null
          restricted_rule_id?: string | null
          restricted_status?: Database["public"]["Enums"]["food_order_review_status"]
          saved_address_id?: string | null
          specific_time_note?: string | null
          specific_time_reviewed_at?: string | null
          specific_time_reviewed_by?: string | null
          specific_time_status?: Database["public"]["Enums"]["food_order_review_status"]
          unit_number?: string | null
          updated_at?: string
          window_end?: string | null
          window_start?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "food_order_delivery_details_delivery_window_id_fkey"
            columns: ["delivery_window_id"]
            isOneToOne: false
            referencedRelation: "delivery_windows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "food_order_delivery_details_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "food_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "food_order_delivery_details_restricted_rule_id_fkey"
            columns: ["restricted_rule_id"]
            isOneToOne: false
            referencedRelation: "delivery_restricted_locations"
            referencedColumns: ["id"]
          },
        ]
      }
      food_order_items: {
        Row: {
          category_name: string
          created_at: string
          gst_applicable: boolean
          id: string
          item_name: string
          line_total_cents: number
          menu_item_id: string | null
          modifiers: NonNullable<Json>
          modifiers_total_cents: number
          notes: string | null
          order_id: string
          position: number
          quantity: number
          unit_price_cents: number
        }
        ComputedFields: never
        Insert: {
          category_name: string
          created_at?: string
          gst_applicable: boolean
          id?: string
          item_name: string
          line_total_cents: number
          menu_item_id?: string | null
          modifiers?: NonNullable<Json>
          modifiers_total_cents?: number
          notes?: string | null
          order_id: string
          position: number
          quantity: number
          unit_price_cents: number
        }
        Update: {
          category_name?: string
          created_at?: string
          gst_applicable?: boolean
          id?: string
          item_name?: string
          line_total_cents?: number
          menu_item_id?: string | null
          modifiers?: NonNullable<Json>
          modifiers_total_cents?: number
          notes?: string | null
          order_id?: string
          position?: number
          quantity?: number
          unit_price_cents?: number
        }
        Relationships: [
          {
            foreignKeyName: "food_order_items_menu_item_id_fkey"
            columns: ["menu_item_id"]
            isOneToOne: false
            referencedRelation: "menu_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "food_order_items_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "food_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      food_order_settings: {
        Row: {
          created_at: string
          description: string | null
          id: string
          key: string
          updated_at: string
          value_int: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          key: string
          updated_at?: string
          value_int: number
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          key?: string
          updated_at?: string
          value_int?: number
        }
        Relationships: []
      }
      food_order_status_history: {
        Row: {
          action: string
          actor_user_id: string | null
          created_at: string
          from_status: Database["public"]["Enums"]["food_order_status"] | null
          id: string
          note: string | null
          order_id: string
          to_status: Database["public"]["Enums"]["food_order_status"]
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_user_id?: string | null
          created_at?: string
          from_status?: Database["public"]["Enums"]["food_order_status"] | null
          id?: string
          note?: string | null
          order_id: string
          to_status: Database["public"]["Enums"]["food_order_status"]
        }
        Update: {
          action?: string
          actor_user_id?: string | null
          created_at?: string
          from_status?: Database["public"]["Enums"]["food_order_status"] | null
          id?: string
          note?: string | null
          order_id?: string
          to_status?: Database["public"]["Enums"]["food_order_status"]
        }
        Relationships: [
          {
            foreignKeyName: "food_order_status_history_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "food_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      food_orders: {
        Row: {
          cancellation_financial_outcome:
            | Database["public"]["Enums"]["food_order_cancellation_outcome"]
            | null
          cancellation_reason: string | null
          cancelled_at: string | null
          cancelled_by: string | null
          cancelled_by_customer: boolean
          client_request_id: string | null
          created_at: string
          created_by: string | null
          customer_id: string | null
          customer_notes: string | null
          delivery_fee_cents: number
          extra_delivery_fee_cents: number
          fulfilment_date: string
          fulfilment_time: string
          gst_cents: number
          gst_rate_bp: number
          guest_email: string
          guest_mobile: string
          guest_name: string
          id: string
          internal_notes: string | null
          order_reference: string
          order_type: Database["public"]["Enums"]["food_order_type"]
          paid_amount_cents: number | null
          paid_at: string | null
          payment_provider: string | null
          payment_reference: string | null
          payment_requested_at: string | null
          payment_status: Database["public"]["Enums"]["food_order_payment_status"]
          review_reason: string | null
          status: Database["public"]["Enums"]["food_order_status"]
          subtotal_cents: number
          total_cents: number
          updated_at: string
          food_order_customer_view: Json | null
        }
        ComputedFields: "food_order_customer_view"
        Insert: {
          cancellation_financial_outcome?:
            | Database["public"]["Enums"]["food_order_cancellation_outcome"]
            | null
          cancellation_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          cancelled_by_customer?: boolean
          client_request_id?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          customer_notes?: string | null
          delivery_fee_cents?: number
          extra_delivery_fee_cents?: number
          fulfilment_date: string
          fulfilment_time: string
          gst_cents: number
          gst_rate_bp: number
          guest_email: string
          guest_mobile: string
          guest_name: string
          id?: string
          internal_notes?: string | null
          order_reference: string
          order_type: Database["public"]["Enums"]["food_order_type"]
          paid_amount_cents?: number | null
          paid_at?: string | null
          payment_provider?: string | null
          payment_reference?: string | null
          payment_requested_at?: string | null
          payment_status?: Database["public"]["Enums"]["food_order_payment_status"]
          review_reason?: string | null
          status: Database["public"]["Enums"]["food_order_status"]
          subtotal_cents: number
          total_cents: number
          updated_at?: string
        }
        Update: {
          cancellation_financial_outcome?:
            | Database["public"]["Enums"]["food_order_cancellation_outcome"]
            | null
          cancellation_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          cancelled_by_customer?: boolean
          client_request_id?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          customer_notes?: string | null
          delivery_fee_cents?: number
          extra_delivery_fee_cents?: number
          fulfilment_date?: string
          fulfilment_time?: string
          gst_cents?: number
          gst_rate_bp?: number
          guest_email?: string
          guest_mobile?: string
          guest_name?: string
          id?: string
          internal_notes?: string | null
          order_reference?: string
          order_type?: Database["public"]["Enums"]["food_order_type"]
          paid_amount_cents?: number | null
          paid_at?: string | null
          payment_provider?: string | null
          payment_reference?: string | null
          payment_requested_at?: string | null
          payment_status?: Database["public"]["Enums"]["food_order_payment_status"]
          review_reason?: string | null
          status?: Database["public"]["Enums"]["food_order_status"]
          subtotal_cents?: number
          total_cents?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "food_orders_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      menu_categories: {
        Row: {
          created_at: string
          description: string | null
          display_order: number
          id: string
          is_active: boolean
          name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          display_order?: number
          id?: string
          is_active?: boolean
          name: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          description?: string | null
          display_order?: number
          id?: string
          is_active?: boolean
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
      menu_items: {
        Row: {
          base_price_cents: number
          category_id: string
          created_at: string
          description: string | null
          display_order: number
          gst_applicable: boolean
          id: string
          is_active: boolean
          is_available: boolean
          minimum_quantity: number
          name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          base_price_cents: number
          category_id: string
          created_at?: string
          description?: string | null
          display_order?: number
          gst_applicable?: boolean
          id?: string
          is_active?: boolean
          is_available?: boolean
          minimum_quantity?: number
          name: string
          updated_at?: string
        }
        Update: {
          base_price_cents?: number
          category_id?: string
          created_at?: string
          description?: string | null
          display_order?: number
          gst_applicable?: boolean
          id?: string
          is_active?: boolean
          is_available?: boolean
          minimum_quantity?: number
          name?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "menu_items_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "menu_categories"
            referencedColumns: ["id"]
          },
        ]
      }
      menu_modifier_groups: {
        Row: {
          created_at: string
          display_order: number
          id: string
          is_active: boolean
          max_select: number
          menu_item_id: string
          min_select: number
          name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          display_order?: number
          id?: string
          is_active?: boolean
          max_select?: number
          menu_item_id: string
          min_select?: number
          name: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          display_order?: number
          id?: string
          is_active?: boolean
          max_select?: number
          menu_item_id?: string
          min_select?: number
          name?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "menu_modifier_groups_menu_item_id_fkey"
            columns: ["menu_item_id"]
            isOneToOne: false
            referencedRelation: "menu_items"
            referencedColumns: ["id"]
          },
        ]
      }
      menu_modifier_options: {
        Row: {
          created_at: string
          display_order: number
          group_id: string
          id: string
          is_active: boolean
          name: string
          price_delta_cents: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          display_order?: number
          group_id: string
          id?: string
          is_active?: boolean
          name: string
          price_delta_cents?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          display_order?: number
          group_id?: string
          id?: string
          is_active?: boolean
          name?: string
          price_delta_cents?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "menu_modifier_options_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "menu_modifier_groups"
            referencedColumns: ["id"]
          },
        ]
      }
      mini_buffet_order_packages: {
        Row: {
          add_5_pax_cents: number
          base_15_pax_cents: number
          created_at: string
          id: string
          included_items: string[]
          line_subtotal_cents: number
          order_id: string
          package_code: string
          package_id: string | null
          package_name: string
          pax: number
          position: number
        }
        ComputedFields: never
        Insert: {
          add_5_pax_cents: number
          base_15_pax_cents: number
          created_at?: string
          id?: string
          included_items: string[]
          line_subtotal_cents: number
          order_id: string
          package_code: string
          package_id?: string | null
          package_name: string
          pax: number
          position: number
        }
        Update: {
          add_5_pax_cents?: number
          base_15_pax_cents?: number
          created_at?: string
          id?: string
          included_items?: string[]
          line_subtotal_cents?: number
          order_id?: string
          package_code?: string
          package_id?: string | null
          package_name?: string
          pax?: number
          position?: number
        }
        Relationships: [
          {
            foreignKeyName: "mini_buffet_order_packages_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "mini_buffet_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mini_buffet_order_packages_package_id_fkey"
            columns: ["package_id"]
            isOneToOne: false
            referencedRelation: "package_menus"
            referencedColumns: ["id"]
          },
        ]
      }
      mini_buffet_orders: {
        Row: {
          cancellation_outcome:
            | Database["public"]["Enums"]["food_order_cancellation_outcome"]
            | null
          cancellation_reason: string | null
          cancelled_at: string | null
          cancelled_by: string | null
          cancelled_by_customer: boolean
          client_request_id: string | null
          complimentary_teh_tarik_3l: boolean
          created_at: string
          created_by: string | null
          customer_email: string
          customer_id: string | null
          customer_mobile: string
          customer_name: string
          customer_notes: string | null
          date_flag:
            | Database["public"]["Enums"]["delivery_date_flag_type"]
            | null
          delivery_address: string
          delivery_contact_mobile: string | null
          delivery_contact_name: string | null
          delivery_date: string
          delivery_fee_breakdown: NonNullable<Json>
          delivery_fee_cents: number
          delivery_notes: string | null
          delivery_window_id: string | null
          food_subtotal_cents: number
          gst_cents: number
          gst_rate_bp: number
          id: string
          internal_notes: string | null
          order_reference: string
          paid_at: string | null
          paid_cents: number
          payment_note: string | null
          payment_provider: string | null
          payment_reference: string | null
          payment_status: Database["public"]["Enums"]["food_order_payment_status"]
          postal_code: string
          requested_specific_time: string | null
          saved_address_id: string | null
          status: Database["public"]["Enums"]["mini_buffet_order_status"]
          total_cents: number
          total_pax: number
          unit_number: string | null
          updated_at: string
          window_end: string | null
          window_start: string | null
          mini_buffet_order_customer_view: Json | null
          mini_buffet_order_staff_view: Json | null
        }
        ComputedFields:
          | "mini_buffet_order_customer_view"
          | "mini_buffet_order_staff_view"
        Insert: {
          cancellation_outcome?:
            | Database["public"]["Enums"]["food_order_cancellation_outcome"]
            | null
          cancellation_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          cancelled_by_customer?: boolean
          client_request_id?: string | null
          complimentary_teh_tarik_3l?: boolean
          created_at?: string
          created_by?: string | null
          customer_email: string
          customer_id?: string | null
          customer_mobile: string
          customer_name: string
          customer_notes?: string | null
          date_flag?:
            | Database["public"]["Enums"]["delivery_date_flag_type"]
            | null
          delivery_address: string
          delivery_contact_mobile?: string | null
          delivery_contact_name?: string | null
          delivery_date: string
          delivery_fee_breakdown?: NonNullable<Json>
          delivery_fee_cents: number
          delivery_notes?: string | null
          delivery_window_id?: string | null
          food_subtotal_cents: number
          gst_cents: number
          gst_rate_bp: number
          id?: string
          internal_notes?: string | null
          order_reference: string
          paid_at?: string | null
          paid_cents?: number
          payment_note?: string | null
          payment_provider?: string | null
          payment_reference?: string | null
          payment_status?: Database["public"]["Enums"]["food_order_payment_status"]
          postal_code: string
          requested_specific_time?: string | null
          saved_address_id?: string | null
          status?: Database["public"]["Enums"]["mini_buffet_order_status"]
          total_cents: number
          total_pax: number
          unit_number?: string | null
          updated_at?: string
          window_end?: string | null
          window_start?: string | null
        }
        Update: {
          cancellation_outcome?:
            | Database["public"]["Enums"]["food_order_cancellation_outcome"]
            | null
          cancellation_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          cancelled_by_customer?: boolean
          client_request_id?: string | null
          complimentary_teh_tarik_3l?: boolean
          created_at?: string
          created_by?: string | null
          customer_email?: string
          customer_id?: string | null
          customer_mobile?: string
          customer_name?: string
          customer_notes?: string | null
          date_flag?:
            | Database["public"]["Enums"]["delivery_date_flag_type"]
            | null
          delivery_address?: string
          delivery_contact_mobile?: string | null
          delivery_contact_name?: string | null
          delivery_date?: string
          delivery_fee_breakdown?: NonNullable<Json>
          delivery_fee_cents?: number
          delivery_notes?: string | null
          delivery_window_id?: string | null
          food_subtotal_cents?: number
          gst_cents?: number
          gst_rate_bp?: number
          id?: string
          internal_notes?: string | null
          order_reference?: string
          paid_at?: string | null
          paid_cents?: number
          payment_note?: string | null
          payment_provider?: string | null
          payment_reference?: string | null
          payment_status?: Database["public"]["Enums"]["food_order_payment_status"]
          postal_code?: string
          requested_specific_time?: string | null
          saved_address_id?: string | null
          status?: Database["public"]["Enums"]["mini_buffet_order_status"]
          total_cents?: number
          total_pax?: number
          unit_number?: string | null
          updated_at?: string
          window_end?: string | null
          window_start?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "mini_buffet_orders_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mini_buffet_orders_delivery_window_id_fkey"
            columns: ["delivery_window_id"]
            isOneToOne: false
            referencedRelation: "delivery_windows"
            referencedColumns: ["id"]
          },
        ]
      }
      package_menu_courses: {
        Row: {
          choose_count: number
          created_at: string
          display_order: number
          id: string
          is_active: boolean
          name: string
          package_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          choose_count?: number
          created_at?: string
          display_order?: number
          id?: string
          is_active?: boolean
          name: string
          package_id: string
          updated_at?: string
        }
        Update: {
          choose_count?: number
          created_at?: string
          display_order?: number
          id?: string
          is_active?: boolean
          name?: string
          package_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "package_menu_courses_package_id_fkey"
            columns: ["package_id"]
            isOneToOne: false
            referencedRelation: "package_menus"
            referencedColumns: ["id"]
          },
        ]
      }
      package_menu_options: {
        Row: {
          course_id: string
          created_at: string
          display_order: number
          id: string
          is_active: boolean
          name: string
          surcharge_per_pax_cents: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          course_id: string
          created_at?: string
          display_order?: number
          id?: string
          is_active?: boolean
          name: string
          surcharge_per_pax_cents?: number
          updated_at?: string
        }
        Update: {
          course_id?: string
          created_at?: string
          display_order?: number
          id?: string
          is_active?: boolean
          name?: string
          surcharge_per_pax_cents?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "package_menu_options_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "package_menu_courses"
            referencedColumns: ["id"]
          },
        ]
      }
      package_menus: {
        Row: {
          base_price_per_pax_cents: number
          block_base_price_cents: number | null
          block_step_price_cents: number | null
          code: string
          course_label: string | null
          created_at: string
          display_order: number
          id: string
          included_items: string[] | null
          is_active: boolean
          max_pax: number | null
          min_pax: number
          name: string
          pax_step: number
          service: Database["public"]["Enums"]["package_service"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          base_price_per_pax_cents: number
          block_base_price_cents?: number | null
          block_step_price_cents?: number | null
          code: string
          course_label?: string | null
          created_at?: string
          display_order?: number
          id?: string
          included_items?: string[] | null
          is_active?: boolean
          max_pax?: number | null
          min_pax: number
          name: string
          pax_step?: number
          service: Database["public"]["Enums"]["package_service"]
          updated_at?: string
        }
        Update: {
          base_price_per_pax_cents?: number
          block_base_price_cents?: number | null
          block_step_price_cents?: number | null
          code?: string
          course_label?: string | null
          created_at?: string
          display_order?: number
          id?: string
          included_items?: string[] | null
          is_active?: boolean
          max_pax?: number | null
          min_pax?: number
          name?: string
          pax_step?: number
          service?: Database["public"]["Enums"]["package_service"]
          updated_at?: string
        }
        Relationships: []
      }
      payments: {
        Row: {
          amount_cents: number
          created_at: string
          id: string
          method: string | null
          order_id: string
          paid_at: string | null
          reference: string | null
          status: Database["public"]["Enums"]["payment_status"]
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          created_at?: string
          id?: string
          method?: string | null
          order_id: string
          paid_at?: string | null
          reference?: string | null
          status?: Database["public"]["Enums"]["payment_status"]
        }
        Update: {
          amount_cents?: number
          created_at?: string
          id?: string
          method?: string | null
          order_id?: string
          paid_at?: string | null
          reference?: string | null
          status?: Database["public"]["Enums"]["payment_status"]
        }
        Relationships: [
          {
            foreignKeyName: "payments_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "tingkat_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar_url: string | null
          created_at: string
          email: string | null
          full_name: string | null
          id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          created_at?: string
          email?: string | null
          full_name?: string | null
          id: string
          updated_at?: string
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          email?: string | null
          full_name?: string | null
          id?: string
          updated_at?: string
        }
        Relationships: []
      }
      reservation_date_overrides: {
        Row: {
          capacity_override: number | null
          created_at: string
          id: string
          internal_note: string | null
          online_booking_disabled: boolean
          public_note: string | null
          reservation_date: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          capacity_override?: number | null
          created_at?: string
          id?: string
          internal_note?: string | null
          online_booking_disabled?: boolean
          public_note?: string | null
          reservation_date: string
          updated_at?: string
        }
        Update: {
          capacity_override?: number | null
          created_at?: string
          id?: string
          internal_note?: string | null
          online_booking_disabled?: boolean
          public_note?: string | null
          reservation_date?: string
          updated_at?: string
        }
        Relationships: []
      }
      reservation_notifications: {
        Row: {
          attempted_at: string | null
          attempts: number
          created_at: string
          dedupe_key: string
          details: NonNullable<Json>
          event_type: string
          failure_reason: string | null
          id: string
          recipient: string | null
          reservation_id: string
          reservation_reference: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          attempted_at?: string | null
          attempts?: number
          created_at?: string
          dedupe_key: string
          details?: NonNullable<Json>
          event_type: string
          failure_reason?: string | null
          id?: string
          recipient?: string | null
          reservation_id: string
          reservation_reference: string
          status?: string
          updated_at?: string
        }
        Update: {
          attempted_at?: string | null
          attempts?: number
          created_at?: string
          dedupe_key?: string
          details?: NonNullable<Json>
          event_type?: string
          failure_reason?: string | null
          id?: string
          recipient?: string | null
          reservation_id?: string
          reservation_reference?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "reservation_notifications_reservation_id_fkey"
            columns: ["reservation_id"]
            isOneToOne: false
            referencedRelation: "reservations"
            referencedColumns: ["id"]
          },
        ]
      }
      reservations: {
        Row: {
          cancellation_financial_outcome:
            | Database["public"]["Enums"]["reservation_cancellation_outcome"]
            | null
          cancellation_reason: string | null
          cancelled_at: string | null
          cancelled_by: string | null
          cancelled_by_customer: boolean
          client_request_id: string | null
          created_at: string
          created_by: string | null
          customer_id: string | null
          customer_notes: string | null
          deposit_amount_cents: number
          deposit_proof_content_type: string | null
          deposit_proof_path: string | null
          deposit_proof_reference: string | null
          deposit_status: Database["public"]["Enums"]["reservation_deposit_status"]
          deposit_submitted_at: string | null
          deposit_verified_at: string | null
          deposit_verified_by: string | null
          end_time: string
          guest_email: string | null
          guest_mobile: string | null
          guest_name: string
          hold_expires_at: string | null
          id: string
          internal_notes: string | null
          pax: number
          preorder_status: Database["public"]["Enums"]["reservation_preorder_status"]
          requires_deposit: boolean
          requires_preorder: boolean
          reservation_date: string
          reservation_reference: string
          review_hold_released_at: string | null
          review_reason: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          start_time: string
          status: Database["public"]["Enums"]["reservation_status"]
          updated_at: string
          reservation_customer_view: Json | null
        }
        ComputedFields: "reservation_customer_view"
        Insert: {
          cancellation_financial_outcome?:
            | Database["public"]["Enums"]["reservation_cancellation_outcome"]
            | null
          cancellation_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          cancelled_by_customer?: boolean
          client_request_id?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          customer_notes?: string | null
          deposit_amount_cents?: number
          deposit_proof_content_type?: string | null
          deposit_proof_path?: string | null
          deposit_proof_reference?: string | null
          deposit_status?: Database["public"]["Enums"]["reservation_deposit_status"]
          deposit_submitted_at?: string | null
          deposit_verified_at?: string | null
          deposit_verified_by?: string | null
          end_time: string
          guest_email?: string | null
          guest_mobile?: string | null
          guest_name: string
          hold_expires_at?: string | null
          id?: string
          internal_notes?: string | null
          pax: number
          preorder_status?: Database["public"]["Enums"]["reservation_preorder_status"]
          requires_deposit?: boolean
          requires_preorder?: boolean
          reservation_date: string
          reservation_reference?: string
          review_hold_released_at?: string | null
          review_reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          start_time: string
          status: Database["public"]["Enums"]["reservation_status"]
          updated_at?: string
        }
        Update: {
          cancellation_financial_outcome?:
            | Database["public"]["Enums"]["reservation_cancellation_outcome"]
            | null
          cancellation_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          cancelled_by_customer?: boolean
          client_request_id?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          customer_notes?: string | null
          deposit_amount_cents?: number
          deposit_proof_content_type?: string | null
          deposit_proof_path?: string | null
          deposit_proof_reference?: string | null
          deposit_status?: Database["public"]["Enums"]["reservation_deposit_status"]
          deposit_submitted_at?: string | null
          deposit_verified_at?: string | null
          deposit_verified_by?: string | null
          end_time?: string
          guest_email?: string | null
          guest_mobile?: string | null
          guest_name?: string
          hold_expires_at?: string | null
          id?: string
          internal_notes?: string | null
          pax?: number
          preorder_status?: Database["public"]["Enums"]["reservation_preorder_status"]
          requires_deposit?: boolean
          requires_preorder?: boolean
          reservation_date?: string
          reservation_reference?: string
          review_hold_released_at?: string | null
          review_reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          start_time?: string
          status?: Database["public"]["Enums"]["reservation_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "reservations_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_permissions: {
        Row: {
          created_at: string
          granted_by: string | null
          id: string
          permission: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          granted_by?: string | null
          id?: string
          permission: string
          user_id: string
        }
        Update: {
          created_at?: string
          granted_by?: string | null
          id?: string
          permission?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "staff_permissions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      tingkat_orders: {
        Row: {
          confirmation_token: string
          created_at: string
          customer_id: string
          delivery_address: string
          delivery_instructions: string | null
          id: string
          order_number: string
          pax: number
          postal_code: string
          price_cents: number
          status: Database["public"]["Enums"]["order_status"]
          unit_number: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          confirmation_token?: string
          created_at?: string
          customer_id: string
          delivery_address: string
          delivery_instructions?: string | null
          id?: string
          order_number?: string
          pax: number
          postal_code: string
          price_cents: number
          status?: Database["public"]["Enums"]["order_status"]
          unit_number?: string | null
          updated_at?: string
        }
        Update: {
          confirmation_token?: string
          created_at?: string
          customer_id?: string
          delivery_address?: string
          delivery_instructions?: string | null
          id?: string
          order_number?: string
          pax?: number
          postal_code?: string
          price_cents?: number
          status?: Database["public"]["Enums"]["order_status"]
          unit_number?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "tingkat_orders_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      catering_cancel: {
        Args: {
          _action: string
          _by_customer: boolean
          _order_id: string
          _reason: string
        }
        Returns: {
          access_notes: string | null
          adjustments_cents: number
          balance_due_on: string
          base_price_per_pax_cents: number
          billing_address: string | null
          cancellation_amount_payable_cents: number
          cancellation_outcome:
            | Database["public"]["Enums"]["catering_cancellation_outcome"]
            | null
          cancellation_reason: string | null
          cancelled_at: string | null
          cancelled_by: string | null
          cancelled_by_customer: boolean
          client_request_id: string | null
          collection_next_day: boolean
          collection_time: string
          company_name: string | null
          company_uen: string | null
          contact_email: string
          contact_mobile: string
          contact_name: string
          corporate_needs: string[]
          corporate_notes: string | null
          created_at: string
          created_by: string | null
          customer_id: string | null
          customer_notes: string | null
          decline_reason: string | null
          delivery_order_signed_at: string | null
          deposit_due_cents: number
          difficult_access: boolean
          escort_required: boolean
          event_date: string
          event_type: string | null
          extra_chairs_requested: number
          extra_tables_requested: number
          food_subtotal_cents: number
          gst_cents: number
          gst_rate_bp: number
          has_direct_lift: boolean | null
          id: string
          internal_notes: string | null
          invoice_needs_update: boolean
          invoice_recorded_at: string | null
          logistics_attention: boolean
          min_pax: number
          onsite_contact_mobile: string | null
          onsite_contact_name: string | null
          options_per_pax_cents: number
          order_reference: string
          package_code: string
          package_id: string | null
          package_name: string
          paid_cents: number
          pass_exchange: boolean
          pax: number
          payment_attention: boolean
          payment_due_on: string | null
          payment_last_method: string | null
          payment_last_note: string | null
          payment_last_reconciled_at: string | null
          payment_last_reference: string | null
          payment_status: Database["public"]["Enums"]["catering_payment_status"]
          payment_terms: Database["public"]["Enums"]["catering_payment_terms"]
          po_number: string | null
          postal_code: string
          price_locked_at: string | null
          price_per_pax_cents: number
          quote_reference: string | null
          review_priority: Database["public"]["Enums"]["catering_review_priority"]
          review_reasons: string[]
          saved_address_id: string | null
          security_check: boolean
          serve_time: string
          setup_fee_cents: number
          setup_other_request: string | null
          setup_type: Database["public"]["Enums"]["catering_setup_type"]
          signed_approval_received_at: string | null
          status: Database["public"]["Enums"]["catering_order_status"]
          total_cents: number
          unit_number: string | null
          unloading_distance: Database["public"]["Enums"]["catering_unloading_distance"]
          updated_at: string
          venue_address: string
          venue_name: string
          xero_invoice_number: string | null
          xero_invoice_total_cents: number | null
        }
        SetofOptions: {
          from: "*"
          to: "catering_orders"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      catering_evaluate: {
        Args: { _now?: string; _order: Json; _uid: string }
        Returns: Json
      }
      catering_log: {
        Args: { _action: string; _data: Json; _order_id: string }
        Returns: undefined
      }
      catering_order_customer_view: {
        Args: {
          _o: Omit<
            Database["public"]["Tables"]["catering_orders"]["Row"],
            Database["public"]["Tables"]["catering_orders"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      catering_pick_options: {
        Args: { _package_id: string; _selections: Json }
        Returns: Json
      }
      catering_recalculate: {
        Args: { _order_id: string }
        Returns: {
          access_notes: string | null
          adjustments_cents: number
          balance_due_on: string
          base_price_per_pax_cents: number
          billing_address: string | null
          cancellation_amount_payable_cents: number
          cancellation_outcome:
            | Database["public"]["Enums"]["catering_cancellation_outcome"]
            | null
          cancellation_reason: string | null
          cancelled_at: string | null
          cancelled_by: string | null
          cancelled_by_customer: boolean
          client_request_id: string | null
          collection_next_day: boolean
          collection_time: string
          company_name: string | null
          company_uen: string | null
          contact_email: string
          contact_mobile: string
          contact_name: string
          corporate_needs: string[]
          corporate_notes: string | null
          created_at: string
          created_by: string | null
          customer_id: string | null
          customer_notes: string | null
          decline_reason: string | null
          delivery_order_signed_at: string | null
          deposit_due_cents: number
          difficult_access: boolean
          escort_required: boolean
          event_date: string
          event_type: string | null
          extra_chairs_requested: number
          extra_tables_requested: number
          food_subtotal_cents: number
          gst_cents: number
          gst_rate_bp: number
          has_direct_lift: boolean | null
          id: string
          internal_notes: string | null
          invoice_needs_update: boolean
          invoice_recorded_at: string | null
          logistics_attention: boolean
          min_pax: number
          onsite_contact_mobile: string | null
          onsite_contact_name: string | null
          options_per_pax_cents: number
          order_reference: string
          package_code: string
          package_id: string | null
          package_name: string
          paid_cents: number
          pass_exchange: boolean
          pax: number
          payment_attention: boolean
          payment_due_on: string | null
          payment_last_method: string | null
          payment_last_note: string | null
          payment_last_reconciled_at: string | null
          payment_last_reference: string | null
          payment_status: Database["public"]["Enums"]["catering_payment_status"]
          payment_terms: Database["public"]["Enums"]["catering_payment_terms"]
          po_number: string | null
          postal_code: string
          price_locked_at: string | null
          price_per_pax_cents: number
          quote_reference: string | null
          review_priority: Database["public"]["Enums"]["catering_review_priority"]
          review_reasons: string[]
          saved_address_id: string | null
          security_check: boolean
          serve_time: string
          setup_fee_cents: number
          setup_other_request: string | null
          setup_type: Database["public"]["Enums"]["catering_setup_type"]
          signed_approval_received_at: string | null
          status: Database["public"]["Enums"]["catering_order_status"]
          total_cents: number
          unit_number: string | null
          unloading_distance: Database["public"]["Enums"]["catering_unloading_distance"]
          updated_at: string
          venue_address: string
          venue_name: string
          xero_invoice_number: string | null
          xero_invoice_total_cents: number | null
        }
        SetofOptions: {
          from: "*"
          to: "catering_orders"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      catering_reference_new: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      catering_require_manage: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      catering_setting: { Args: { _key: string }; Returns: number }
      catering_setup_fee: {
        Args: { _collection: string; _next_day: boolean }
        Returns: number
      }
      catering_totals: {
        Args: {
          _adj_other: number
          _adj_taxable: number
          _deposit_bp: number
          _food: number
          _gst_bp: number
          _setup: number
        }
        Returns: Json
      }
      catering_transition: {
        Args: {
          _action: string
          _note?: string
          _order_id: string
          _to: Database["public"]["Enums"]["catering_order_status"]
        }
        Returns: {
          access_notes: string | null
          adjustments_cents: number
          balance_due_on: string
          base_price_per_pax_cents: number
          billing_address: string | null
          cancellation_amount_payable_cents: number
          cancellation_outcome:
            | Database["public"]["Enums"]["catering_cancellation_outcome"]
            | null
          cancellation_reason: string | null
          cancelled_at: string | null
          cancelled_by: string | null
          cancelled_by_customer: boolean
          client_request_id: string | null
          collection_next_day: boolean
          collection_time: string
          company_name: string | null
          company_uen: string | null
          contact_email: string
          contact_mobile: string
          contact_name: string
          corporate_needs: string[]
          corporate_notes: string | null
          created_at: string
          created_by: string | null
          customer_id: string | null
          customer_notes: string | null
          decline_reason: string | null
          delivery_order_signed_at: string | null
          deposit_due_cents: number
          difficult_access: boolean
          escort_required: boolean
          event_date: string
          event_type: string | null
          extra_chairs_requested: number
          extra_tables_requested: number
          food_subtotal_cents: number
          gst_cents: number
          gst_rate_bp: number
          has_direct_lift: boolean | null
          id: string
          internal_notes: string | null
          invoice_needs_update: boolean
          invoice_recorded_at: string | null
          logistics_attention: boolean
          min_pax: number
          onsite_contact_mobile: string | null
          onsite_contact_name: string | null
          options_per_pax_cents: number
          order_reference: string
          package_code: string
          package_id: string | null
          package_name: string
          paid_cents: number
          pass_exchange: boolean
          pax: number
          payment_attention: boolean
          payment_due_on: string | null
          payment_last_method: string | null
          payment_last_note: string | null
          payment_last_reconciled_at: string | null
          payment_last_reference: string | null
          payment_status: Database["public"]["Enums"]["catering_payment_status"]
          payment_terms: Database["public"]["Enums"]["catering_payment_terms"]
          po_number: string | null
          postal_code: string
          price_locked_at: string | null
          price_per_pax_cents: number
          quote_reference: string | null
          review_priority: Database["public"]["Enums"]["catering_review_priority"]
          review_reasons: string[]
          saved_address_id: string | null
          security_check: boolean
          serve_time: string
          setup_fee_cents: number
          setup_other_request: string | null
          setup_type: Database["public"]["Enums"]["catering_setup_type"]
          signed_approval_received_at: string | null
          status: Database["public"]["Enums"]["catering_order_status"]
          total_cents: number
          unit_number: string | null
          unloading_distance: Database["public"]["Enums"]["catering_unloading_distance"]
          updated_at: string
          venue_address: string
          venue_name: string
          xero_invoice_number: string | null
          xero_invoice_total_cents: number | null
        }
        SetofOptions: {
          from: "*"
          to: "catering_orders"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      catering_working_days_until: {
        Args: { _event: string; _from?: string }
        Returns: number
      }
      check_reservation_availability: {
        Args: { _pax: number; _reservation_date: string; _start_time: string }
        Returns: Json
      }
      claim_reservation_notifications: {
        Args: { _limit?: number }
        Returns: {
          attempted_at: string | null
          attempts: number
          created_at: string
          dedupe_key: string
          details: NonNullable<Json>
          event_type: string
          failure_reason: string | null
          id: string
          recipient: string | null
          reservation_id: string
          reservation_reference: string
          status: string
          updated_at: string
        }[]
        SetofOptions: {
          from: "*"
          to: "reservation_notifications"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      create_catering_order: {
        Args: { _order: Json; _request_id?: string }
        Returns: Json
      }
      create_food_order: {
        Args: { _order: Json; _request_id?: string }
        Returns: Json
      }
      create_mini_buffet_order: {
        Args: { _client_request_id?: string; _request: Json }
        Returns: Json
      }
      create_reservation: {
        Args: {
          _customer_notes?: string
          _guest_email?: string
          _guest_mobile?: string
          _guest_name?: string
          _pax: number
          _request_id?: string
          _reservation_date: string
          _start_time: string
        }
        Returns: Json
      }
      customer_cancel_catering_order: {
        Args: {
          _email?: string
          _mobile?: string
          _reason?: string
          _reference: string
        }
        Returns: Json
      }
      customer_cancel_food_order: {
        Args: {
          _email?: string
          _mobile?: string
          _reason?: string
          _reference: string
        }
        Returns: Json
      }
      customer_cancel_mini_buffet_order: {
        Args: {
          _email?: string
          _mobile?: string
          _reason?: string
          _reference: string
        }
        Returns: Json
      }
      customer_cancel_reservation: {
        Args: {
          _guest_email?: string
          _guest_mobile?: string
          _reason?: string
          _reference: string
        }
        Returns: Json
      }
      ensure_my_customer: { Args: { _mobile_number: string }; Returns: Json }
      expire_reservation_holds: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      food_order_after_review: {
        Args: { _action: string; _note: string; _order_id: string }
        Returns: {
          cancellation_financial_outcome:
            | Database["public"]["Enums"]["food_order_cancellation_outcome"]
            | null
          cancellation_reason: string | null
          cancelled_at: string | null
          cancelled_by: string | null
          cancelled_by_customer: boolean
          client_request_id: string | null
          created_at: string
          created_by: string | null
          customer_id: string | null
          customer_notes: string | null
          delivery_fee_cents: number
          extra_delivery_fee_cents: number
          fulfilment_date: string
          fulfilment_time: string
          gst_cents: number
          gst_rate_bp: number
          guest_email: string
          guest_mobile: string
          guest_name: string
          id: string
          internal_notes: string | null
          order_reference: string
          order_type: Database["public"]["Enums"]["food_order_type"]
          paid_amount_cents: number | null
          paid_at: string | null
          payment_provider: string | null
          payment_reference: string | null
          payment_requested_at: string | null
          payment_status: Database["public"]["Enums"]["food_order_payment_status"]
          review_reason: string | null
          status: Database["public"]["Enums"]["food_order_status"]
          subtotal_cents: number
          total_cents: number
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "food_orders"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      food_order_cancel: {
        Args: {
          _action: string
          _by_customer: boolean
          _now?: string
          _order_id: string
          _reason: string
        }
        Returns: {
          cancellation_financial_outcome:
            | Database["public"]["Enums"]["food_order_cancellation_outcome"]
            | null
          cancellation_reason: string | null
          cancelled_at: string | null
          cancelled_by: string | null
          cancelled_by_customer: boolean
          client_request_id: string | null
          created_at: string
          created_by: string | null
          customer_id: string | null
          customer_notes: string | null
          delivery_fee_cents: number
          extra_delivery_fee_cents: number
          fulfilment_date: string
          fulfilment_time: string
          gst_cents: number
          gst_rate_bp: number
          guest_email: string
          guest_mobile: string
          guest_name: string
          id: string
          internal_notes: string | null
          order_reference: string
          order_type: Database["public"]["Enums"]["food_order_type"]
          paid_amount_cents: number | null
          paid_at: string | null
          payment_provider: string | null
          payment_reference: string | null
          payment_requested_at: string | null
          payment_status: Database["public"]["Enums"]["food_order_payment_status"]
          review_reason: string | null
          status: Database["public"]["Enums"]["food_order_status"]
          subtotal_cents: number
          total_cents: number
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "food_orders"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      food_order_customer_view: {
        Args: {
          _o: Omit<
            Database["public"]["Tables"]["food_orders"]["Row"],
            Database["public"]["Tables"]["food_orders"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      food_order_evaluate: {
        Args: { _now?: string; _order: Json; _public: boolean; _uid: string }
        Returns: Json
      }
      food_order_log: {
        Args: { _action: string; _data: Json; _order_id: string }
        Returns: undefined
      }
      food_order_place: {
        Args: {
          _now?: string
          _order: Json
          _public: boolean
          _request_id: string
          _staff_actor: string
        }
        Returns: Json
      }
      food_order_recalculate: {
        Args: { _order_id: string }
        Returns: undefined
      }
      food_order_reference_new: {
        Args: { _type: Database["public"]["Enums"]["food_order_type"] }
        Returns: string
      }
      food_order_require_manage: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      food_order_setting: { Args: { _key: string }; Returns: number }
      food_order_transition: {
        Args: {
          _action: string
          _note?: string
          _order_id: string
          _to: Database["public"]["Enums"]["food_order_status"]
        }
        Returns: {
          cancellation_financial_outcome:
            | Database["public"]["Enums"]["food_order_cancellation_outcome"]
            | null
          cancellation_reason: string | null
          cancelled_at: string | null
          cancelled_by: string | null
          cancelled_by_customer: boolean
          client_request_id: string | null
          created_at: string
          created_by: string | null
          customer_id: string | null
          customer_notes: string | null
          delivery_fee_cents: number
          extra_delivery_fee_cents: number
          fulfilment_date: string
          fulfilment_time: string
          gst_cents: number
          gst_rate_bp: number
          guest_email: string
          guest_mobile: string
          guest_name: string
          id: string
          internal_notes: string | null
          order_reference: string
          order_type: Database["public"]["Enums"]["food_order_type"]
          paid_amount_cents: number | null
          paid_at: string | null
          payment_provider: string | null
          payment_reference: string | null
          payment_requested_at: string | null
          payment_status: Database["public"]["Enums"]["food_order_payment_status"]
          review_reason: string | null
          status: Database["public"]["Enums"]["food_order_status"]
          subtotal_cents: number
          total_cents: number
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "food_orders"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      get_catering_packages: { Args: Record<PropertyKey, never>; Returns: Json }
      get_delivery_windows: { Args: { _date: string }; Returns: Json }
      get_food_menu: { Args: Record<PropertyKey, never>; Returns: Json }
      get_mini_buffet_packages: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      get_my_catering_orders: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      get_my_customer: { Args: Record<PropertyKey, never>; Returns: Json }
      get_my_food_orders: { Args: Record<PropertyKey, never>; Returns: Json }
      get_my_mini_buffet_orders: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      get_my_reservations: { Args: Record<PropertyKey, never>; Returns: Json }
      get_order_confirmation: { Args: { _token: string }; Returns: Json }
      grant_staff_permission: {
        Args: { _permission: string; _user_id: string }
        Returns: boolean
      }
      has_permission: {
        Args: { _permission: string; _user_id: string }
        Returns: boolean
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      lookup_catering_order: {
        Args: { _email: string; _mobile: string; _reference: string }
        Returns: Json
      }
      lookup_food_order: {
        Args: { _email: string; _mobile: string; _reference: string }
        Returns: Json
      }
      lookup_mini_buffet_order: {
        Args: { _email: string; _mobile: string; _reference: string }
        Returns: Json
      }
      lookup_reservation: {
        Args: { _contact: string; _reference: string }
        Returns: Json
      }
      mini_buffet_address_evaluate: {
        Args: { _order: Json; _uid: string }
        Returns: Json
      }
      mini_buffet_apply_payment: {
        Args: {
          _note?: string
          _order_id: string
          _paid_total_cents: number
          _provider?: string
          _reference?: string
        }
        Returns: {
          cancellation_outcome:
            | Database["public"]["Enums"]["food_order_cancellation_outcome"]
            | null
          cancellation_reason: string | null
          cancelled_at: string | null
          cancelled_by: string | null
          cancelled_by_customer: boolean
          client_request_id: string | null
          complimentary_teh_tarik_3l: boolean
          created_at: string
          created_by: string | null
          customer_email: string
          customer_id: string | null
          customer_mobile: string
          customer_name: string
          customer_notes: string | null
          date_flag:
            | Database["public"]["Enums"]["delivery_date_flag_type"]
            | null
          delivery_address: string
          delivery_contact_mobile: string | null
          delivery_contact_name: string | null
          delivery_date: string
          delivery_fee_breakdown: NonNullable<Json>
          delivery_fee_cents: number
          delivery_notes: string | null
          delivery_window_id: string | null
          food_subtotal_cents: number
          gst_cents: number
          gst_rate_bp: number
          id: string
          internal_notes: string | null
          order_reference: string
          paid_at: string | null
          paid_cents: number
          payment_note: string | null
          payment_provider: string | null
          payment_reference: string | null
          payment_status: Database["public"]["Enums"]["food_order_payment_status"]
          postal_code: string
          requested_specific_time: string | null
          saved_address_id: string | null
          status: Database["public"]["Enums"]["mini_buffet_order_status"]
          total_cents: number
          total_pax: number
          unit_number: string | null
          updated_at: string
          window_end: string | null
          window_start: string | null
        }
        SetofOptions: {
          from: "*"
          to: "mini_buffet_orders"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      mini_buffet_cancel: {
        Args: {
          _action: string
          _by_customer: boolean
          _order_id: string
          _reason: string
        }
        Returns: {
          cancellation_outcome:
            | Database["public"]["Enums"]["food_order_cancellation_outcome"]
            | null
          cancellation_reason: string | null
          cancelled_at: string | null
          cancelled_by: string | null
          cancelled_by_customer: boolean
          client_request_id: string | null
          complimentary_teh_tarik_3l: boolean
          created_at: string
          created_by: string | null
          customer_email: string
          customer_id: string | null
          customer_mobile: string
          customer_name: string
          customer_notes: string | null
          date_flag:
            | Database["public"]["Enums"]["delivery_date_flag_type"]
            | null
          delivery_address: string
          delivery_contact_mobile: string | null
          delivery_contact_name: string | null
          delivery_date: string
          delivery_fee_breakdown: NonNullable<Json>
          delivery_fee_cents: number
          delivery_notes: string | null
          delivery_window_id: string | null
          food_subtotal_cents: number
          gst_cents: number
          gst_rate_bp: number
          id: string
          internal_notes: string | null
          order_reference: string
          paid_at: string | null
          paid_cents: number
          payment_note: string | null
          payment_provider: string | null
          payment_reference: string | null
          payment_status: Database["public"]["Enums"]["food_order_payment_status"]
          postal_code: string
          requested_specific_time: string | null
          saved_address_id: string | null
          status: Database["public"]["Enums"]["mini_buffet_order_status"]
          total_cents: number
          total_pax: number
          unit_number: string | null
          updated_at: string
          window_end: string | null
          window_start: string | null
        }
        SetofOptions: {
          from: "*"
          to: "mini_buffet_orders"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      mini_buffet_complimentary_items: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      mini_buffet_evaluate: {
        Args: { _now?: string; _order: Json; _uid: string }
        Returns: Json
      }
      mini_buffet_log: {
        Args: { _action: string; _data: Json; _order_id: string }
        Returns: undefined
      }
      mini_buffet_order_customer_view: {
        Args: {
          _o: Omit<
            Database["public"]["Tables"]["mini_buffet_orders"]["Row"],
            Database["public"]["Tables"]["mini_buffet_orders"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      mini_buffet_order_packages_json: {
        Args: { _order_id: string }
        Returns: Json
      }
      mini_buffet_order_staff_view: {
        Args: {
          _o: Omit<
            Database["public"]["Tables"]["mini_buffet_orders"]["Row"],
            Database["public"]["Tables"]["mini_buffet_orders"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      mini_buffet_reference_new: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      mini_buffet_schedule_evaluate: {
        Args: {
          _enforce_lead: boolean
          _now?: string
          _order: Json
          _total_pax: number
        }
        Returns: Json
      }
      mini_buffet_transition: {
        Args: {
          _action: string
          _note?: string
          _order_id: string
          _to: Database["public"]["Enums"]["mini_buffet_order_status"]
        }
        Returns: {
          cancellation_outcome:
            | Database["public"]["Enums"]["food_order_cancellation_outcome"]
            | null
          cancellation_reason: string | null
          cancelled_at: string | null
          cancelled_by: string | null
          cancelled_by_customer: boolean
          client_request_id: string | null
          complimentary_teh_tarik_3l: boolean
          created_at: string
          created_by: string | null
          customer_email: string
          customer_id: string | null
          customer_mobile: string
          customer_name: string
          customer_notes: string | null
          date_flag:
            | Database["public"]["Enums"]["delivery_date_flag_type"]
            | null
          delivery_address: string
          delivery_contact_mobile: string | null
          delivery_contact_name: string | null
          delivery_date: string
          delivery_fee_breakdown: NonNullable<Json>
          delivery_fee_cents: number
          delivery_notes: string | null
          delivery_window_id: string | null
          food_subtotal_cents: number
          gst_cents: number
          gst_rate_bp: number
          id: string
          internal_notes: string | null
          order_reference: string
          paid_at: string | null
          paid_cents: number
          payment_note: string | null
          payment_provider: string | null
          payment_reference: string | null
          payment_status: Database["public"]["Enums"]["food_order_payment_status"]
          postal_code: string
          requested_specific_time: string | null
          saved_address_id: string | null
          status: Database["public"]["Enums"]["mini_buffet_order_status"]
          total_cents: number
          total_pax: number
          unit_number: string | null
          updated_at: string
          window_end: string | null
          window_start: string | null
        }
        SetofOptions: {
          from: "*"
          to: "mini_buffet_orders"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      my_reservation_proof_paths: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      normalise_sg_phone: { Args: { _input: string }; Returns: string }
      place_tingkat_order: {
        Args: {
          _delivery_address: string
          _delivery_instructions: string
          _email: string
          _full_name: string
          _pax: number
          _phone: string
          _postal_code: string
          _unit_number: string
        }
        Returns: Json
      }
      quote_catering_order: { Args: { _order: Json }; Returns: Json }
      quote_food_order: { Args: { _order: Json }; Returns: Json }
      quote_mini_buffet_order: { Args: { _request: Json }; Returns: Json }
      record_food_order_payment: {
        Args: {
          _amount_cents?: number
          _order_id: string
          _outcome: string
          _provider: string
          _provider_reference: string
        }
        Returns: Json
      }
      record_reservation_notification_result: {
        Args: {
          _failure_reason?: string
          _id: string
          _recipient?: string
          _sent: boolean
        }
        Returns: boolean
      }
      request_reservation_deposit_upload: {
        Args: { _contact?: string; _content_type: string; _reference: string }
        Returns: Json
      }
      reservation_customer_view: {
        Args: {
          _r: Omit<
            Database["public"]["Tables"]["reservations"]["Row"],
            Database["public"]["Tables"]["reservations"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      reservation_reference_new: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      reservation_require_manage: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      reservation_rules: {
        Args: {
          _date: string
          _exclude: string
          _now?: string
          _pax: number
          _public: boolean
          _start: string
        }
        Returns: Json
      }
      revoke_staff_permission: {
        Args: { _permission: string; _user_id: string }
        Returns: boolean
      }
      staff_add_catering_adjustment: {
        Args: {
          _amount_cents: number
          _gst_applicable: boolean
          _internal_reason: string
          _kind: Database["public"]["Enums"]["catering_adjustment_kind"]
          _label: string
          _order_id: string
        }
        Returns: Json
      }
      staff_add_delivery_charge: {
        Args: {
          _amount_cents: number
          _note?: string
          _order_id: string
          _reason: Database["public"]["Enums"]["delivery_charge_reason"]
        }
        Returns: Json
      }
      staff_approve_catering_order: {
        Args: { _note?: string; _order_id: string }
        Returns: Json
      }
      staff_approve_reservation_review: {
        Args: { _note?: string; _reservation_id: string }
        Returns: Json
      }
      staff_approve_restricted_quote: {
        Args: { _extra_fee_cents: number; _note?: string; _order_id: string }
        Returns: Json
      }
      staff_approve_specific_time: {
        Args: { _note?: string; _order_id: string }
        Returns: Json
      }
      staff_cancel_catering_order: {
        Args: { _order_id: string; _reason: string }
        Returns: Json
      }
      staff_cancel_food_order: {
        Args: { _order_id: string; _reason: string }
        Returns: Json
      }
      staff_cancel_mini_buffet_order: {
        Args: { _order_id: string; _reason: string }
        Returns: Json
      }
      staff_cancel_reservation: {
        Args: { _reason: string; _reservation_id: string }
        Returns: Json
      }
      staff_complete_catering_order: {
        Args: {
          _delivery_order_signed_at?: string
          _note?: string
          _order_id: string
        }
        Returns: Json
      }
      staff_confirm_corporate_catering: {
        Args: {
          _note?: string
          _order_id: string
          _payment_due_on: string
          _signed_approval_received_at?: string
        }
        Returns: Json
      }
      staff_confirm_food_order: {
        Args: { _note?: string; _order_id: string }
        Returns: Json
      }
      staff_create_food_order: {
        Args: { _bypass_cutoff?: boolean; _order: Json; _request_id?: string }
        Returns: Json
      }
      staff_create_reservation: {
        Args: {
          _allow_over_capacity?: boolean
          _customer_id?: string
          _customer_notes?: string
          _guest_email?: string
          _guest_mobile?: string
          _guest_name: string
          _internal_notes?: string
          _pax: number
          _reservation_date: string
          _start_time: string
          _status?: Database["public"]["Enums"]["reservation_status"]
        }
        Returns: Json
      }
      staff_decline_catering_order: {
        Args: { _order_id: string; _reason: string }
        Returns: Json
      }
      staff_reconcile_catering_paid_total: {
        Args: {
          _method?: string
          _note?: string
          _order_id: string
          _paid_cents: number
          _reference?: string
        }
        Returns: Json
      }
      staff_reconcile_mini_buffet_paid_total: {
        Args: {
          _method?: string
          _note?: string
          _order_id: string
          _paid_total_cents: number
          _reference?: string
        }
        Returns: Json
      }
      staff_record_catering_invoice: {
        Args: {
          _invoice_number: string
          _invoice_total_cents: number
          _order_id: string
        }
        Returns: Json
      }
      staff_refresh_reservation_holds: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      staff_reject_reservation_deposit: {
        Args: {
          _allow_resubmission?: boolean
          _reason: string
          _reservation_id: string
        }
        Returns: Json
      }
      staff_reject_reservation_review: {
        Args: { _reason: string; _reservation_id: string }
        Returns: Json
      }
      staff_reject_restricted_quote: {
        Args: { _order_id: string; _reason: string }
        Returns: Json
      }
      staff_reject_specific_time: {
        Args: { _order_id: string; _reason: string }
        Returns: Json
      }
      staff_request_catering_details: {
        Args: { _note: string; _order_id: string }
        Returns: Json
      }
      staff_return_catering_to_review: {
        Args: { _note?: string; _order_id: string }
        Returns: Json
      }
      staff_update_catering_order: {
        Args: { _changes: Json; _order_id: string; _reason: string }
        Returns: Json
      }
      staff_update_food_order_status: {
        Args: {
          _note?: string
          _order_id: string
          _to_status: Database["public"]["Enums"]["food_order_status"]
        }
        Returns: Json
      }
      staff_update_mini_buffet_order: {
        Args: { _changes: Json; _order_id: string; _reason?: string }
        Returns: Json
      }
      staff_update_mini_buffet_status: {
        Args: {
          _note?: string
          _order_id: string
          _status: Database["public"]["Enums"]["mini_buffet_order_status"]
        }
        Returns: Json
      }
      staff_update_reservation: {
        Args: {
          _allow_over_capacity?: boolean
          _internal_notes?: string
          _pax?: number
          _reason: string
          _reservation_date?: string
          _reservation_id: string
          _start_time?: string
          _status?: Database["public"]["Enums"]["reservation_status"]
        }
        Returns: Json
      }
      staff_verify_reservation_deposit: {
        Args: { _reservation_id: string }
        Returns: Json
      }
      staff_void_catering_adjustment: {
        Args: { _adjustment_id: string; _reason: string }
        Returns: Json
      }
      submit_change_request: {
        Args: { _message: string; _order_number: string; _phone: string }
        Returns: boolean
      }
      submit_reservation_deposit: {
        Args: {
          _contact?: string
          _proof_reference?: string
          _reference: string
        }
        Returns: Json
      }
      submit_reservation_deposit_proof: {
        Args: {
          _contact?: string
          _proof_path: string
          _proof_reference?: string
          _reference: string
        }
        Returns: Json
      }
      tingkat_price_cents: { Args: { _pax: number }; Returns: number }
    }
    Enums: {
      app_role: "admin"
      catering_adjustment_kind:
        | "DISCOUNT"
        | "EXTRA_TABLES"
        | "EXTRA_CHAIRS"
        | "ACCESS_SURCHARGE"
        | "OTHER"
      catering_cancellation_outcome:
        | "NOTHING_PAYABLE"
        | "HALF_PAYABLE"
        | "FULL_PAYABLE"
      catering_order_status:
        | "PENDING_REVIEW"
        | "CORPORATE_REVIEW"
        | "AWAITING_CUSTOMER"
        | "AWAITING_DEPOSIT"
        | "CONFIRMED"
        | "COMPLETED"
        | "DECLINED"
        | "CANCELLED"
      catering_payment_status:
        | "NOT_DUE"
        | "DEPOSIT_DUE"
        | "DEPOSIT_PAID"
        | "PAID_IN_FULL"
        | "ON_TERMS"
      catering_payment_terms: "DEPOSIT_50" | "CREDIT_TERMS"
      catering_review_priority: "STANDARD" | "CAPACITY_CHECK" | "URGENT"
      catering_setup_type: "STANDARD" | "NO_TABLE"
      catering_unloading_distance:
        | "UNDER_20M"
        | "20_TO_50M"
        | "OVER_50M"
        | "UNSURE"
      change_request_status: "OPEN" | "RESOLVED"
      delivery_charge_reason:
        | "RESTRICTED_LOCATION"
        | "WRONG_ADDRESS"
        | "REDIRECT"
        | "UNDISCLOSED_ACCESS_RESTRICTION"
        | "PASS_SECURITY_REQUIREMENT"
        | "NO_LIFT_DIFFICULT_ACCESS"
        | "OTHER"
      delivery_date_flag_type: "PUBLIC_HOLIDAY" | "EVE_OF_PUBLIC_HOLIDAY"
      food_order_cancellation_outcome:
        | "NOT_APPLICABLE"
        | "REFUND_ELIGIBLE"
        | "CREDIT_NOTE_PREFERRED"
      food_order_payment_status:
        | "NOT_REQUESTED"
        | "AWAITING_PAYMENT"
        | "PAID"
        | "FAILED"
        | "REFUNDED"
      food_order_review_status:
        | "NOT_REQUIRED"
        | "PENDING"
        | "APPROVED"
        | "REJECTED"
      food_order_status:
        | "DRAFT"
        | "PENDING_REVIEW"
        | "AWAITING_PAYMENT"
        | "PAID"
        | "CONFIRMED"
        | "PREPARING"
        | "READY"
        | "OUT_FOR_DELIVERY"
        | "COMPLETED"
        | "CANCELLED"
        | "PAYMENT_FAILED"
      food_order_type: "DELIVERY" | "TAKEAWAY"
      mini_buffet_order_status:
        | "AWAITING_PAYMENT"
        | "PAID"
        | "CONFIRMED"
        | "PREPARING"
        | "OUT_FOR_DELIVERY"
        | "COMPLETED"
        | "CANCELLED"
        | "PAYMENT_FAILED"
      order_status:
        | "ORDER SUBMITTED"
        | "AWAITING PAYMENT"
        | "PAYMENT CHECK"
        | "CONFIRMED"
        | "ACTIVE"
        | "COMPLETED"
        | "CANCELLED"
      package_service: "CATERING" | "MINI_BUFFET"
      payment_status: "UNPAID" | "PAID" | "REFUNDED"
      reservation_cancellation_outcome:
        | "NOT_APPLICABLE"
        | "STAFF_REVIEW_REQUIRED"
        | "CREDIT_NOTE_ELIGIBLE"
        | "DEPOSIT_FORFEITED"
      reservation_deposit_status:
        | "NOT_REQUIRED"
        | "PENDING"
        | "SUBMITTED"
        | "VERIFIED"
        | "REJECTED"
      reservation_preorder_status: "NOT_SUBMITTED" | "SUBMITTED" | "WAIVED"
      reservation_status:
        | "PENDING_REVIEW"
        | "AWAITING_DEPOSIT"
        | "DEPOSIT_SUBMITTED"
        | "CONFIRMED"
        | "REJECTED"
        | "CANCELLED"
        | "EXPIRED"
        | "LARGE_PARTY_INQUIRY"
      restricted_location_match:
        | "POSTCODE"
        | "POSTCODE_PREFIX"
        | "POSTCODE_RANGE"
        | "BUILDING_NAME"
        | "KEYWORD"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin"],
      catering_adjustment_kind: [
        "DISCOUNT",
        "EXTRA_TABLES",
        "EXTRA_CHAIRS",
        "ACCESS_SURCHARGE",
        "OTHER",
      ],
      catering_cancellation_outcome: [
        "NOTHING_PAYABLE",
        "HALF_PAYABLE",
        "FULL_PAYABLE",
      ],
      catering_order_status: [
        "PENDING_REVIEW",
        "CORPORATE_REVIEW",
        "AWAITING_CUSTOMER",
        "AWAITING_DEPOSIT",
        "CONFIRMED",
        "COMPLETED",
        "DECLINED",
        "CANCELLED",
      ],
      catering_payment_status: [
        "NOT_DUE",
        "DEPOSIT_DUE",
        "DEPOSIT_PAID",
        "PAID_IN_FULL",
        "ON_TERMS",
      ],
      catering_payment_terms: ["DEPOSIT_50", "CREDIT_TERMS"],
      catering_review_priority: ["STANDARD", "CAPACITY_CHECK", "URGENT"],
      catering_setup_type: ["STANDARD", "NO_TABLE"],
      catering_unloading_distance: [
        "UNDER_20M",
        "20_TO_50M",
        "OVER_50M",
        "UNSURE",
      ],
      change_request_status: ["OPEN", "RESOLVED"],
      delivery_charge_reason: [
        "RESTRICTED_LOCATION",
        "WRONG_ADDRESS",
        "REDIRECT",
        "UNDISCLOSED_ACCESS_RESTRICTION",
        "PASS_SECURITY_REQUIREMENT",
        "NO_LIFT_DIFFICULT_ACCESS",
        "OTHER",
      ],
      delivery_date_flag_type: ["PUBLIC_HOLIDAY", "EVE_OF_PUBLIC_HOLIDAY"],
      food_order_cancellation_outcome: [
        "NOT_APPLICABLE",
        "REFUND_ELIGIBLE",
        "CREDIT_NOTE_PREFERRED",
      ],
      food_order_payment_status: [
        "NOT_REQUESTED",
        "AWAITING_PAYMENT",
        "PAID",
        "FAILED",
        "REFUNDED",
      ],
      food_order_review_status: [
        "NOT_REQUIRED",
        "PENDING",
        "APPROVED",
        "REJECTED",
      ],
      food_order_status: [
        "DRAFT",
        "PENDING_REVIEW",
        "AWAITING_PAYMENT",
        "PAID",
        "CONFIRMED",
        "PREPARING",
        "READY",
        "OUT_FOR_DELIVERY",
        "COMPLETED",
        "CANCELLED",
        "PAYMENT_FAILED",
      ],
      food_order_type: ["DELIVERY", "TAKEAWAY"],
      mini_buffet_order_status: [
        "AWAITING_PAYMENT",
        "PAID",
        "CONFIRMED",
        "PREPARING",
        "OUT_FOR_DELIVERY",
        "COMPLETED",
        "CANCELLED",
        "PAYMENT_FAILED",
      ],
      order_status: [
        "ORDER SUBMITTED",
        "AWAITING PAYMENT",
        "PAYMENT CHECK",
        "CONFIRMED",
        "ACTIVE",
        "COMPLETED",
        "CANCELLED",
      ],
      package_service: ["CATERING", "MINI_BUFFET"],
      payment_status: ["UNPAID", "PAID", "REFUNDED"],
      reservation_cancellation_outcome: [
        "NOT_APPLICABLE",
        "STAFF_REVIEW_REQUIRED",
        "CREDIT_NOTE_ELIGIBLE",
        "DEPOSIT_FORFEITED",
      ],
      reservation_deposit_status: [
        "NOT_REQUIRED",
        "PENDING",
        "SUBMITTED",
        "VERIFIED",
        "REJECTED",
      ],
      reservation_preorder_status: ["NOT_SUBMITTED", "SUBMITTED", "WAIVED"],
      reservation_status: [
        "PENDING_REVIEW",
        "AWAITING_DEPOSIT",
        "DEPOSIT_SUBMITTED",
        "CONFIRMED",
        "REJECTED",
        "CANCELLED",
        "EXPIRED",
        "LARGE_PARTY_INQUIRY",
      ],
      restricted_location_match: [
        "POSTCODE",
        "POSTCODE_PREFIX",
        "POSTCODE_RANGE",
        "BUILDING_NAME",
        "KEYWORD",
      ],
    },
  },
} as const
