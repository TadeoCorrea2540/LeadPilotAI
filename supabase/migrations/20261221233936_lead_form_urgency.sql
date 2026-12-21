-- Website form: an optional "When do you want to start?" question. It fills the
-- lead's urgency, which qualification reads as purchase intent.

alter table public.lead_forms drop constraint lead_forms_fields_check;
alter table public.lead_forms add constraint lead_forms_fields_check check (
  fields <@ array[
    'job_title', 'company_name', 'website', 'phone', 'budget', 'urgency', 'message'
  ]::text[]
  and cardinality(fields) <= 7
);
