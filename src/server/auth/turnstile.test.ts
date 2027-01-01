import { expect, it, vi, afterEach } from "vitest";
vi.stubEnv("STORAGE_MODE", "firestore");
const { challenge } = await import("./index");
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it("checks the provider hostname against public configuration behind a proxy", async () => {
  vi.stubEnv("TURNSTILE_SECRET", "test");
  const request = new Request("https://service.a.run.app/api/session", {
    headers: { "x-turnstile-token": "token", "x-forwarded-host": "other.example" },
  });
  const verify = vi.fn();
  vi.stubGlobal("fetch", verify);
  vi.stubEnv("APP_HOSTNAMES", "");
  await expect(challenge(request)).rejects.toMatchObject({ status: 503 });
  expect(verify).not.toHaveBeenCalled();
  vi.stubEnv("APP_HOSTNAMES", "site.example, WWW.site.example");
  for (const hostname of ["site.example", "www.site.example"]) {
    verify.mockResolvedValueOnce(Response.json({ hostname, success: true }));
    await expect(challenge(request)).resolves.toBeUndefined();
  }
  for (const hostname of ["service.a.run.app", "other.example", "site.example.invalid", undefined]) {
    verify.mockResolvedValueOnce(Response.json({ hostname, success: true }));
    await expect(challenge(request)).rejects.toMatchObject({ status: 403 });
  }
  verify.mockResolvedValueOnce(Response.json({ hostname: "site.example", success: false }));
  await expect(challenge(request)).rejects.toMatchObject({ status: 403 });
});
