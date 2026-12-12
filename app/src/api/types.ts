export type Role = 'patient' | 'doctor';

export interface ClinicRef {
  clinic_id: string;
  clinic_name: string;
}

export interface Me {
  account_id: number;
  phone: string;
  roles: { patient: ClinicRef[]; doctor: ClinicRef[] };
}

export interface Branch {
  id: number;
  name: string;
  address?: string;
}

export interface Clinic {
  id: string;
  name: string;
  branches: Branch[];
}

export interface Appointment {
  id: number;
  clinic_id: string;
  clinic_name: string;
  branch: Branch;
  doctor: { id: number; name: string };
  services: { id: number; name: string; cost: number | null }[];
  total_cost: number;
  start: string;
  end: string;
  status_code: number;
  status: string;
  cancelled: boolean;
  past: boolean;
  from_app: boolean;
  protocol_status?: 'draft' | 'signed' | null;
  questionnaire_filled?: boolean;
  visit_state?: 'in_progress' | 'done' | 'no_show' | null;
  patient?: { id: number; fio: string; dob?: string };
  protocol?: Protocol | null;
  files?: MedFile[];
  paid?: number;
  can_cancel?: boolean;
}

export type FieldType = 'text' | 'textarea' | 'number' | 'select' | 'date' | 'checkbox' | 'list' | 'media';

export interface TemplateField {
  key: string;
  label: string;
  type: FieldType;
  required?: boolean;
  options?: string[];
  unit?: string;
  min?: number;
  max?: number;
  pattern?: string;
  hint?: string;
  item_fields?: TemplateField[];
  prefill_from?: string;
}

export interface Template {
  id: string;
  name: string;
  sections: { title: string; fields: TemplateField[] }[];
}

export interface Protocol {
  id: number | null;
  journal_id: number;
  template_id: string;
  template_name: string;
  template?: Template;
  values: Record<string, any>;
  status: 'new' | 'draft' | 'signed';
  version: number;
  doctor_name?: string;
  updated?: string;
  signed_at?: string | null;
  signature_url?: string;
  stamp_url?: string;
  prefilled?: string[];
  patient_id?: number;
  files?: MedFile[];
}

export interface MedFile {
  id: string;
  journal_id: number | null;
  kind: 'image' | 'video' | 'lab' | 'document';
  title: string;
  mime: string;
  url: string;
  source?: string;
  created: string;
  content?: { name: string; value: string; unit: string; ref: string; flag: string }[] | null;
}

export interface NotificationItem {
  id: number;
  role: Role;
  clinic_id: string | null;
  clinic_name?: string;
  title: string;
  body: string;
  ref?: string;
  created: string;
  read: number;
}

export interface RecordItem {
  kind: 'protocol' | 'visit';
  id: number;
  title: string;
  date: string;
  doctor: string;
  journal_id?: number;
  details?: { name: string; text: string }[];
}
