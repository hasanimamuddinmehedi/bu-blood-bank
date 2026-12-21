import { z } from "zod";

export const postSchema = z.object({
  kind: z.enum(["awareness", "donation", "announcement"]),
  details: z.string().trim().min(1).max(2000),
});

export type PostFormValues = z.infer<typeof postSchema>;
