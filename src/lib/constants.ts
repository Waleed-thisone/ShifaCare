// Fixed facts (MASTER_PLAN §1). Defaults must match the challenge pack exactly.
export const DEMO_PASSWORD = "Demo123!";

export interface DoctorDef {
  slug: string; name: string; speciality: string; gender: "f" | "m";
  workingDays: number[]; startMinute: number; endMinute: number;
}
export const DOCTORS: DoctorDef[] = [
  { slug: "nadia",  name: "Dr. Nadia Rehman", speciality: "General Physician",          gender: "f", workingDays: [1,2,3,4,5], startMinute: 600, endMinute: 780 },
  { slug: "kashif", name: "Dr. Kashif Mir",   speciality: "Dentist",                    gender: "m", workingDays: [1,3,5],     startMinute: 900, endMinute: 1080 },
  { slug: "amna",   name: "Dr. Amna Farooq",  speciality: "Paediatrician (children)",   gender: "f", workingDays: [2,4],       startMinute: 660, endMinute: 840 },
];
export const doctorBySlug = (slug: string) => DOCTORS.find(d => d.slug === slug);

export interface DemoUser { email: string; name: string; role: "RECEPTION"|"PATIENT"|"DOCTOR"; doctorSlug?: string }
export const DEMO_USERS: DemoUser[] = [
  { email: "reception@shifacare.example", name: "Reception",        role: "RECEPTION" },
  { email: "bilal@shifacare.example",     name: "Bilal Hassan",     role: "PATIENT" },
  { email: "usama@shifacare.example",     name: "Usama Tariq",      role: "PATIENT" },
  { email: "rabia@shifacare.example",     name: "Rabia Anwar",      role: "PATIENT" },
  { email: "hira@shifacare.example",      name: "Hira Siddiqui",    role: "PATIENT" },
  { email: "nadia@shifacare.example",     name: "Dr. Nadia Rehman", role: "DOCTOR", doctorSlug: "nadia" },
  { email: "kashif@shifacare.example",    name: "Dr. Kashif Mir",   role: "DOCTOR", doctorSlug: "kashif" },
  { email: "amna@shifacare.example",      name: "Dr. Amna Farooq",  role: "DOCTOR", doctorSlug: "amna" },
];

export interface SeedAppt { id: string; patientEmail: string; doctorSlug: string; dateStr: string; timeStr: string; forChild: boolean }
export const SEED_APPOINTMENTS: SeedAppt[] = [
  { id: "seed-bilal", patientEmail: "bilal@shifacare.example", doctorSlug: "nadia",  dateStr: "2026-12-17", timeStr: "11:00", forChild: false },
  { id: "seed-usama", patientEmail: "usama@shifacare.example", doctorSlug: "kashif", dateStr: "2026-12-16", timeStr: "16:00", forChild: false },
  { id: "seed-rabia", patientEmail: "rabia@shifacare.example", doctorSlug: "amna",   dateStr: "2026-12-17", timeStr: "11:00", forChild: true },
];
