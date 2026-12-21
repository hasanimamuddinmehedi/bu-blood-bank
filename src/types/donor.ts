export type DonorDirectoryEntry = {
  id: string;
  full_name: string;
  department: string;
  program: string;
  blood_group: string;
  last_donation_date: string | null;
  availability_status: "available" | "unavailable" | "hidden";
};
