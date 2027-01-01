export function inviteCode(input: string, origin: string): string {
  const value = input.trim();
  if (/^[a-f0-9]{14}$/.test(value)) return value;
  if (!URL.canParse(value, origin)) return "";
  const link = new URL(value, origin);
  if (link.origin !== origin || link.pathname !== "/contribute") return "";
  const codes = link.searchParams.getAll("invite");
  return codes.length === 1 && /^[a-f0-9]{14}$/.test(codes[0]) ? codes[0] : "";
}
