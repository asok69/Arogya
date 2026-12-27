/** An expected problem. The client turns `code` into a sentence in the user's language. */
export class AppError extends Error {
  constructor(
    public code: string,
    public status = 409,
    public params: Record<string, string | number> = {},
    public fields: Record<string, string> = {},
  ) { super(code); }
}
export const notFound = () => new AppError("not_found", 404);
