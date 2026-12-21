import { z } from "zod";

export const bloodGroups = [
  "A+",
  "A-",
  "B+",
  "B-",
  "AB+",
  "AB-",
  "O+",
  "O-",
] as const;

export const requestSchema = z.object({
  group: z.enum(bloodGroups, { error: "Select a valid blood group." }),
  units: z.coerce.number().int().min(1).max(10),
  hospital: z.string().trim().min(2).max(100),
  location: z.string().trim().min(2).max(160).optional(),
  neededBy: z.string().min(1).refine(
    (value) => Number.isFinite(Date.parse(value)) && Date.parse(value) > Date.now(),
    "Choose a future date and time.",
  ),
  urgent: z.boolean(),
  urgency: z.enum(["critical", "urgent", "normal"]).optional(),
  patientIdentifier: z.string().trim().max(160).optional(),
  patientCondition: z.string().trim().max(1000).optional(),
  instructions: z.string().trim().max(1500).optional(),
});

export type RequestFormInput = z.input<typeof requestSchema>;
export type RequestFormValues = z.infer<typeof requestSchema>;
