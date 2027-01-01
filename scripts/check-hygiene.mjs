import { execFileSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
const rules = {
  punctuation: /\u2014/u,
  private:
    /\/(?:home|Users)\/[\w.-]+|[A-Z]:\\Users\\|\.ts\.net\b|https?:\/\/(?:localhost|127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/i,
  secret:
    /AIza[\w-]{35}|(?:gh[pousr]_|github_pat_|sk-(?:live-|proj-)?|xox[baprs]-)[\w-]{20,}|AKIA[A-Z\d]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:SECRET|PASSWORD|API_KEY|TOKEN)[ \t]*[:=][ \t]*["']?[\w-]{14,}/i,
};
for (const file of execFileSync("git", ["ls-files", "-co", "--exclude-standard", "-z"], {
  encoding: "utf8",
}).split("\0")) {
  if (!file || !existsSync(file)) continue;
  const body = readFileSync(file, "utf8");
  const fail = (reason) => {
    console.error(file, reason);
    process.exitCode = 1;
  };
  if (/(^|\/)\.env($|\.)/.test(file) && file !== ".env.example") fail("environment file");
  for (const [label, rule] of Object.entries(rules))
    if (rule.test(file === "apphosting.yaml" ? body.replace(/^ +secret: [A-Z0-9_]+$/gm, "") : body))
      fail(label);
  if (
    !file.startsWith("src/server/store/") &&
    /["'](?:firebase-admin(?:\/[^"']*)?|@google-cloud\/firestore|firebase\/firestore)["']/.test(body) &&
    file !== "package.json" &&
    file !== "package-lock.json" &&
    file !== "next.config.ts"
  )
    fail("database boundary");
}
