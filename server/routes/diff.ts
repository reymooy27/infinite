import { Router, type Request, type Response } from "express";
import {
  buildApplyPatchScript,
  buildPatchForHunks,
  parseUnifiedDiff,
  type DiffFile,
} from "../lib/diff-review.js";
import {
  createExecutionContext,
  getGitStatus,
  GitActionError,
} from "./git-lib.js";

const router = Router();

type ReviewPayload = {
  path: string;
  staged: boolean;
  untracked: boolean;
  diff: string;
  file: DiffFile | null;
};

function parseConnectionId(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number.parseInt(value, 10);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function parseDirectory(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

async function fetchFileDiff(
  ctx: Awaited<ReturnType<typeof createExecutionContext>>,
  file: string,
  staged: boolean,
): Promise<{ diff: string; untracked: boolean }> {
  const status = await ctx.runGit(["status", "--short", "--", file]);
  const untracked = status.ok && status.stdout.trimStart().startsWith("??");
  if (untracked) {
    // `git diff --no-index` exits 1 when files differ; stdout still holds the diff.
    const res = await ctx.runGit(["diff", "--no-color", "--no-index", "--", "/dev/null", file]);
    if (res.stdout.trim()) return { diff: res.stdout, untracked: true };
    if (res.ok) return { diff: "", untracked: true };
    throw new GitActionError(res.stderr.trim() || "Failed to read untracked file diff", {
      stdout: res.stdout,
      stderr: res.stderr,
      statusCode: 500,
    });
  }

  const args = ["diff", "--no-color"];
  if (staged) args.push("--cached");
  args.push("--", file);
  const res = await ctx.runGit(args);
  if (!res.ok) {
    throw new GitActionError(res.stderr.trim() || res.stdout.trim() || "Failed to fetch diff", {
      stdout: res.stdout,
      stderr: res.stderr,
      statusCode: 500,
    });
  }
  return { diff: res.stdout, untracked: false };
}

function buildReviewPayload(
  file: string,
  staged: boolean,
  diff: string,
  untracked: boolean,
): ReviewPayload {
  const parsed = parseUnifiedDiff(diff);
  return {
    path: file,
    staged,
    untracked,
    diff,
    file: parsed[0] ?? null,
  };
}

function handleError(res: Response, error: unknown, fallback: string) {
  if (error instanceof GitActionError) {
    res.status(error.statusCode).json({ error: error.message });
    return;
  }
  res.status(500).json({ error: fallback });
}

// GET /api/projects/:id/git/review?file=...&staged=...&directory=...&connectionId=...
router.get("/:id/git/review", async (req: Request<{ id: string }>, res: Response) => {
  try {
    const file = (req.query.file as string)?.trim();
    if (!file) {
      res.status(400).json({ error: "File path is required" });
      return;
    }
    const staged = req.query.staged === "true";
    const ctx = await createExecutionContext(
      req.params.id,
      parseDirectory(req.query.directory),
      parseConnectionId(req.query.connectionId),
    );
    const { diff, untracked } = await fetchFileDiff(ctx, file, staged);
    res.json(buildReviewPayload(file, staged, diff, untracked));
  } catch (error) {
    handleError(res, error, "Failed to fetch diff review");
  }
});

// POST /api/projects/:id/git/revert-hunks
router.post("/:id/git/revert-hunks", async (req: Request<{ id: string }>, res: Response) => {
  try {
    const body = req.body ?? {};
    const file = typeof body.file === "string" ? body.file.trim() : "";
    if (!file) {
      res.status(400).json({ error: "File path is required" });
      return;
    }
    const rawHunkIds: unknown[] = Array.isArray(body.hunkIds) ? body.hunkIds : [];
    const hunkIds = [
      ...new Set(
        rawHunkIds
          .filter((value): value is string => typeof value === "string" && Boolean(value.trim()))
          .map((value) => value.trim()),
      ),
    ];
    if (hunkIds.length === 0) {
      res.status(400).json({ error: "hunkIds is required" });
      return;
    }
    const staged = body.staged === true;
    const connectionId = parseConnectionId(body.connectionId);
    const directory = parseDirectory(body.directory);

    const ctx = await createExecutionContext(req.params.id, directory, connectionId);
    const { diff, untracked } = await fetchFileDiff(ctx, file, staged);
    if (untracked) {
      throw new GitActionError(
        "Untracked files cannot be reverted by hunk; discard the file instead",
      );
    }
    const parsed = parseUnifiedDiff(diff);
    const target = parsed[0];
    if (!target || target.hunks.length === 0) {
      throw new GitActionError("No changes to revert");
    }
    if (target.binary) {
      throw new GitActionError("Binary files cannot be reverted by hunk");
    }
    const known = new Set(target.hunks.map((hunk) => hunk.id));
    const unknown = hunkIds.filter((id) => !known.has(id));
    if (unknown.length > 0) {
      throw new GitActionError(`Unknown hunk: ${unknown.join(", ")}`);
    }
    const patch = buildPatchForHunks(target, hunkIds);
    if (!patch) {
      throw new GitActionError("No hunks selected");
    }
    const result = await ctx.runShell(
      buildApplyPatchScript(patch, { reverse: true, cached: staged }),
    );
    if (!result.ok) {
      throw new GitActionError(
        result.stderr.trim() || result.stdout.trim() || "Failed to revert hunk",
        { stdout: result.stdout, stderr: result.stderr },
      );
    }

    const nextStatus = await getGitStatus({
      projectId: req.params.id,
      requestedDirectory: ctx.directory,
      connectionId,
    });
    let review: ReviewPayload | null = null;
    try {
      const fresh = await fetchFileDiff(ctx, file, staged);
      review = buildReviewPayload(file, staged, fresh.diff, fresh.untracked);
    } catch {}
    res.json({ ok: true, stdout: result.stdout, stderr: result.stderr, nextStatus, review });
  } catch (error) {
    if (error instanceof GitActionError) {
      res.status(error.statusCode).json({
        ok: false,
        error: error.message,
        stdout: error.stdout,
        stderr: error.stderr,
      });
      return;
    }
    res.status(500).json({ ok: false, error: "Failed to revert hunk", stdout: "", stderr: "" });
  }
});

export default router;
