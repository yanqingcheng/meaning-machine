import { expect, it } from "vitest";
import { inviteCode } from "./invite";

const origin = "https://example.org";
const code = "123456789abcde";
const link = origin + "/contribute?invite=" + code;

it("accepts the same invite from a copied code or contribution link", () => {
  for (const value of [code, link, link + "&lang=en", "/contribute?invite=" + code])
    expect(inviteCode(" " + value + "\n", origin)).toBe(code);
});

it("keeps unrelated clipboard contents out of session requests", () => {
  for (const value of ["", code.repeat(3), link + "&invite=" + code, link.replace(".org", ".net"),
    link.replace("contribute", "other"), link + "a", "https://["])
    expect(inviteCode(value, origin)).toBe("");
});
