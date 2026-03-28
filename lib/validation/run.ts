import { z } from "zod";

function isPublicHttpUrl(value: string) {
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol);
  } catch {
    return false;
  }
}

export const createRunSchema = z.object({
  githubUrl: z
    .string()
    .trim()
    .refine(
      (value) =>
        /^https:\/\/github\.com\/[^/]+\/[^/]+(?:\/)?$/.test(value) &&
        !value.includes("/tree/") &&
        !value.includes("/blob/"),
      "Use a public GitHub repository URL like https://github.com/org/repo"
    ),
  targetUrl: z
    .string()
    .trim()
    .refine(isPublicHttpUrl, "Enter a valid public http(s) URL")
});

export type CreateRunInput = z.infer<typeof createRunSchema>;
