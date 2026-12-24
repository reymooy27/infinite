import assert from "node:assert/strict";
import {
  applyShelpGuard,
  buildShelpPrompt,
  fixCommandTypos,
  normalizeSpokenShellCommand,
  parseShelpAnswer,
  riskReason,
} from "./command-model.js";

const prompt = buildShelpPrompt(" list files ");
assert.match(prompt, /<\|im_start\|>system\nYou are shelp\./);
assert.match(prompt, /request: list files<\|im_end\|>/);
assert.match(prompt, /<\|im_start\|>assistant\n$/);

const parsed = parseShelpAnswer(
  "command: lsof -ti tcp:3000 | xargs kill\nsafety: safe\nexplanation: Stops it.\ncommand: other",
);
assert.deepEqual(parsed, {
  command: "lsof -ti tcp:3000 | xargs kill",
  safety: "safe",
  explanation: "Stops it.",
});

const v2 = parseShelpAnswer("command: none\nsafety: none\nexplain: Not a command");
assert.equal(v2.command, "");
assert.equal(v2.explanation, "Not a command");

assert.equal(riskReason("ls -la"), null);
assert.equal(riskReason("rm -rf build"), "deletes files");
assert.equal(riskReason("git rm --cached secret.env"), null);
assert.equal(riskReason("git push --force origin main"), "rewrites or deletes remote");

const safe = applyShelpGuard({ command: "rm notes.txt", safety: "safe", explanation: "x" });
assert.equal(safe.safety, "confirm");
assert.match(safe.explanation, /deletes files/);

const blocked = applyShelpGuard({ command: "", safety: "safe", explanation: "x" });
assert.equal(blocked.command, "");
assert.equal(blocked.safety, "blocked");

assert.equal(normalizeSpokenShellCommand("git commit dot"), "git commit .");
assert.equal(normalizeSpokenShellCommand("Git Commit dot"), "git commit .");
assert.equal(normalizeSpokenShellCommand("git comet dot"), "git commit .");
assert.equal(normalizeSpokenShellCommand("git add dot"), "git add .");
assert.equal(normalizeSpokenShellCommand("docker compose up"), "docker compose up");
assert.equal(normalizeSpokenShellCommand("Docker Compose up"), "docker compose up");
assert.equal(normalizeSpokenShellCommand("please run git status"), "git status");
assert.equal(normalizeSpokenShellCommand("show disk usage"), null);
assert.equal(normalizeSpokenShellCommand("cat notes dot txt"), "cat notes.txt");
assert.equal(fixCommandTypos('Git comet .'), "git commit .");
assert.equal(fixCommandTypos("Docker compos up"), "docker compose up");

console.log("command model checks passed");
