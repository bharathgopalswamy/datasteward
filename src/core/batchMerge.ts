import type { DuplicateGroup } from './duplicates';
import { mergeConfidence, type MergeConfidence } from './confidence';
import { NOT_CONFLICTS, proposeMerge, sameValueKey, survivorId, type FieldChoice } from './merge';
import type { ContactField, ContactRecord } from './types';

/** One group offered for "merge all likely", with the merge the survivorship rules propose. */
export interface BatchCandidate {
  groupId: string;
  recordIds: string[];
  keepId: string;
  bestScore: number;
  reasons: string[];
  choices: FieldChoice[];
  /**
   * Fields where the records disagree and the value was picked only because it
   * is the newest. These are the ones a reviewer should look at before
   * confirming, so the review list shows them.
   */
  conflicts: { field: ContactField; kept: string; dropped: string[]; fromRecordId: string; agreeing: number; filled: number }[];
  /** Field-level confidence of the proposed merge (see `mergeConfidence`). */
  confidence: MergeConfidence;
}

export interface BatchPlan {
  candidates: BatchCandidate[];
  /**
   * "Likely" groups that also contain a record joined only by a "possible"
   * link (A~B likely, B~C possible). They are never merged in bulk: one weak
   * link could pull a different person into the merge.
   */
  needsIndividualReview: DuplicateGroup[];
}

/** True when the likely pairs alone connect every record in the group. */
export function isLikelyConnected(group: DuplicateGroup): boolean {
  const ids = group.recordIds;
  if (ids.length < 2) return false;
  const reached = new Set([ids[0]]);
  const likely = group.pairs.filter((p) => p.level === 'likely');
  let grew = true;
  while (grew) {
    grew = false;
    for (const { a, b } of likely) {
      if (reached.has(a) !== reached.has(b)) {
        reached.add(a);
        reached.add(b);
        grew = true;
      }
    }
  }
  return ids.every((id) => reached.has(id));
}

/**
 * Decides which duplicate groups can be merged in one batch and proposes each
 * merge with the same survivorship rules the single-group editor uses.
 * Only groups where every record is joined by "likely" links qualify.
 */
export function planBatchMerge(groups: DuplicateGroup[], records: ContactRecord[]): BatchPlan {
  const byId = new Map(records.map((r) => [r.id, r]));
  const candidates: BatchCandidate[] = [];
  const needsIndividualReview: DuplicateGroup[] = [];

  for (const group of groups) {
    if (group.level !== 'likely') continue;
    if (!isLikelyConnected(group)) {
      needsIndividualReview.push(group);
      continue;
    }
    const members = group.recordIds.map((id) => byId.get(id));
    if (members.some((r) => !r)) continue; // stale group; the next render recomputes it
    const rs = members as ContactRecord[];
    const choices = proposeMerge(rs);
    const confidence = mergeConfidence(choices, rs);
    const support = new Map(confidence.fields.map((f) => [f.field, f]));
    const conflicts = choices
      .filter((c) => c.rule === 'most recently updated' && !NOT_CONFLICTS.has(c.field))
      .map((c) => ({
        field: c.field,
        kept: c.value,
        fromRecordId: c.fromRecordId,
        agreeing: support.get(c.field)!.agreeing,
        filled: support.get(c.field)!.filled,
        // Another spelling of the kept value ("NOAH" for "Noah") is not a value lost.
        dropped: [
          ...new Set(rs.map((r) => r[c.field]).filter((v) => v.trim() && sameValueKey(c.field, v) !== sameValueKey(c.field, c.value))),
        ],
      }));
    candidates.push({
      groupId: group.id,
      recordIds: group.recordIds,
      keepId: survivorId(group.recordIds),
      bestScore: group.bestScore,
      reasons: [...new Set(group.pairs.flatMap((p) => p.reasons))],
      choices,
      conflicts,
      confidence,
    });
  }
  return { candidates, needsIndividualReview };
}
