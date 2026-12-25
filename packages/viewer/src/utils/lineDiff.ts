export type DiffLineType = "context" | "add" | "del" | "hunk";

export interface DiffLine {
  type: DiffLineType;
  oldLine?: number;
  newLine?: number;
  text: string;
}

export interface LineDiffResult {
  lines: DiffLine[];
  added: number;
  removed: number;
  unchanged: number;
}

function splitNormalized(text: string): string[] {
  if (text.length === 0) return [];
  return text.replace(/\r\n|\r/g, "\n").split("\n");
}

function pushCollapsedUnchanged(
  rawLines: DiffLine[],
  contextLines: number
): DiffLine[] {
  const result: DiffLine[] = [];
  let i = 0;

  while (i < rawLines.length) {
    if (rawLines[i].type !== "context") {
      result.push(rawLines[i]);
      i += 1;
      continue;
    }

    let j = i;
    while (j < rawLines.length && rawLines[j].type === "context") {
      j += 1;
    }
    const runLen = j - i;
    const isAtStart = i === 0;
    const isAtEnd = j === rawLines.length;

    if (runLen > contextLines * 2 + 1) {
      if (!isAtStart) {
        for (let k = 0; k < contextLines; k += 1) {
          result.push(rawLines[i + k]);
        }
      }
      const hiddenStart = isAtStart ? 0 : contextLines;
      const hiddenEnd = isAtEnd ? runLen : runLen - contextLines;
      const hiddenCount = hiddenEnd - hiddenStart;
      if (hiddenCount > 0) {
        result.push({
          type: "hunk",
          text: `⋯ 折叠 ${hiddenCount} 行未改动 ⋯`,
        });
      }
      if (!isAtEnd) {
        for (let k = runLen - contextLines; k < runLen; k += 1) {
          result.push(rawLines[i + k]);
        }
      }
    } else {
      for (let k = i; k < j; k += 1) {
        result.push(rawLines[k]);
      }
    }

    i = j;
  }

  return result;
}

/**
 * Pure line-by-line LCS diff generator with prefix/suffix trimming and context collapsing.
 */
export function computeLineDiff(
  oldText: string,
  newText: string,
  baseStartLine = 1,
  contextLines = 2
): LineDiffResult {
  const oldLines = splitNormalized(oldText);
  const newLines = splitNormalized(newText);

  if (oldLines.length === 0 && newLines.length === 0) {
    return { lines: [], added: 0, removed: 0, unchanged: 0 };
  }

  if (oldLines.length === 0) {
    const lines: DiffLine[] = newLines.map((text, idx) => ({
      type: "add",
      newLine: baseStartLine + idx,
      text,
    }));
    return { lines, added: newLines.length, removed: 0, unchanged: 0 };
  }

  // Trim common prefix and suffix to keep LCS table compact
  let prefix = 0;
  const minLen = Math.min(oldLines.length, newLines.length);
  while (prefix < minLen && oldLines[prefix] === newLines[prefix]) {
    prefix += 1;
  }

  let suffix = 0;
  while (
    suffix < oldLines.length - prefix &&
    suffix < newLines.length - prefix &&
    oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]
  ) {
    suffix += 1;
  }

  const midOld = oldLines.slice(prefix, oldLines.length - suffix);
  const midNew = newLines.slice(prefix, newLines.length - suffix);

  const raw: DiffLine[] = [];
  let added = 0;
  let removed = 0;
  let unchanged = prefix + suffix;

  for (let i = 0; i < prefix; i += 1) {
    raw.push({
      type: "context",
      oldLine: baseStartLine + i,
      newLine: baseStartLine + i,
      text: oldLines[i],
    });
  }

  if (midOld.length === 0 && midNew.length > 0) {
    for (let j = 0; j < midNew.length; j += 1) {
      raw.push({ type: "add", newLine: baseStartLine + prefix + j, text: midNew[j] });
      added += 1;
    }
  } else if (midNew.length === 0 && midOld.length > 0) {
    for (let i = 0; i < midOld.length; i += 1) {
      raw.push({ type: "del", oldLine: baseStartLine + prefix + i, text: midOld[i] });
      removed += 1;
    }
  } else if (midOld.length > 0 && midNew.length > 0) {
    const m = midOld.length;
    const n = midNew.length;
    if (m * n <= 160_000) {
      // Standard LCS DP matrix on trimmed middle region
      const dp: Int32Array[] = Array.from({ length: m + 1 }, () => new Int32Array(n + 1));
      for (let i = m - 1; i >= 0; i -= 1) {
        const row = dp[i];
        const nextRow = dp[i + 1];
        for (let j = n - 1; j >= 0; j -= 1) {
          if (midOld[i] === midNew[j]) {
            row[j] = nextRow[j + 1] + 1;
          } else {
            row[j] = nextRow[j] >= row[j + 1] ? nextRow[j] : row[j + 1];
          }
        }
      }

      let i = 0;
      let j = 0;
      while (i < m && j < n) {
        if (midOld[i] === midNew[j]) {
          raw.push({
            type: "context",
            oldLine: baseStartLine + prefix + i,
            newLine: baseStartLine + prefix + j,
            text: midOld[i],
          });
          unchanged += 1;
          i += 1;
          j += 1;
        } else if (dp[i + 1][j] >= dp[i][j + 1]) {
          raw.push({
            type: "del",
            oldLine: baseStartLine + prefix + i,
            text: midOld[i],
          });
          removed += 1;
          i += 1;
        } else {
          raw.push({
            type: "add",
            newLine: baseStartLine + prefix + j,
            text: midNew[j],
          });
          added += 1;
          j += 1;
        }
      }
      while (i < m) {
        raw.push({ type: "del", oldLine: baseStartLine + prefix + i, text: midOld[i] });
        removed += 1;
        i += 1;
      }
      while (j < n) {
        raw.push({ type: "add", newLine: baseStartLine + prefix + j, text: midNew[j] });
        added += 1;
        j += 1;
      }
    } else {
      // Large diff fallback to avoid excessive memory allocation
      for (let i = 0; i < m; i += 1) {
        raw.push({ type: "del", oldLine: baseStartLine + prefix + i, text: midOld[i] });
        removed += 1;
      }
      for (let j = 0; j < n; j += 1) {
        raw.push({ type: "add", newLine: baseStartLine + prefix + j, text: midNew[j] });
        added += 1;
      }
    }
  }

  for (let s = 0; s < suffix; s += 1) {
    const oldIdx = oldLines.length - suffix + s;
    const newIdx = newLines.length - suffix + s;
    raw.push({
      type: "context",
      oldLine: baseStartLine + oldIdx,
      newLine: baseStartLine + newIdx,
      text: oldLines[oldIdx],
    });
  }

  if (added === 0 && removed === 0) {
    return { lines: [], added: 0, removed: 0, unchanged };
  }

  return {
    lines: pushCollapsedUnchanged(raw, contextLines),
    added,
    removed,
    unchanged,
  };
}
