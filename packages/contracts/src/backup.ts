import { z } from "zod";

export const backupExportSchema = z.strictObject({
  backupSecret: z.string().min(1).max(1024),
  password: z.string().min(1).max(128),
});
