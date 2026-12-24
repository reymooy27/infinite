import assert from "node:assert/strict";
import {
  applyShelpGuard,
  buildCommandPrompt,
  fixCommandTypos,
  normalizeSpokenShellCommand,
  parseCommandAnswer,
  riskReason,
} from "./command-model.js";

const prompt = buildCommandPrompt(" list files ");
assert.match(prompt, /<\|im_start\|>system\nYou are a GNU\/Linux shell command generator\./);
assert.match(prompt, /<\|im_start\|>user\nlist files<\|im_end\|>/);
assert.match(prompt, /<\|im_start\|>assistant\n$/);

const parsed = parseCommandAnswer(
  '{"kind":"COMMAND","value":"lsof -ti tcp:3000 | xargs kill"}',
);
assert.deepEqual(parsed, {
  command: "lsof -ti tcp:3000 | xargs kill",
  safety: "safe",
  explanation: "",
});

assert.equal(parseCommandAnswer('{"kind":"REFUSE","value":""}').command, "");
assert.equal(parseCommandAnswer("not json").command, "");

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
