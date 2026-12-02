import type { StopReason, Verdict, VerdictFamily } from "@/lib/types";

export const VERDICT_COLOR: Record<Verdict, string> = {
  safety_stop: "var(--v-safety)",
  efficacy_stop: "var(--v-efficacy)",
  null_result: "var(--v-null)",
  superseded: "var(--v-superseded)",
  not_tested: "var(--v-not-tested)",
  stopped_unclear: "var(--v-unclear)",
  significant: "var(--v-significant)",
  early_benefit: "var(--v-benefit)",
  published: "var(--v-published)",
  silent: "var(--v-silent)",
  lapsed: "var(--v-lapsed)",
  ongoing: "var(--v-ongoing)",
};

export const FAMILY_COLOR: Record<VerdictFamily, string> = {
  negative: "var(--v-safety)",
  untested: "var(--v-not-tested)",
  signal: "var(--v-significant)",
  elsewhere: "var(--v-published)",
  unknown: "var(--v-silent)",
  ongoing: "var(--v-ongoing)",
};

/** Stop-reason highlight colours reuse the verdict hue they lead to. */
export const REASON_COLOR: Record<StopReason, string> = {
  safety: "var(--v-safety)",
  efficacy: "var(--v-efficacy)",
  benefit: "var(--v-benefit)",
  external: "var(--v-superseded)",
  enrollment: "var(--v-not-tested)",
  funding: "var(--v-not-tested)",
  business: "var(--v-not-tested)",
  regulatory: "var(--v-not-tested)",
  logistics: "var(--v-not-tested)",
  covid: "var(--v-not-tested)",
  other: "var(--v-silent)",
};

export const STATUS_LABEL: Record<string, string> = {
  RECRUITING: "Recruiting",
  NOT_YET_RECRUITING: "Not yet recruiting",
  ACTIVE_NOT_RECRUITING: "Active, not recruiting",
  ENROLLING_BY_INVITATION: "Enrolling by invitation",
  COMPLETED: "Completed",
  TERMINATED: "Terminated",
  WITHDRAWN: "Withdrawn",
  SUSPENDED: "Suspended",
  UNKNOWN: "Unknown status",
};

export const ROLE_LABEL = {
  investigational: "Tested drug",
  background: "Background therapy",
  comparator: "Active comparator",
  unmatched: "Not an intervention",
} as const;

export const APPROVAL_META = {
  exact: { label: "Approved indication", short: "Approved", tone: "var(--v-silent)" },
  narrower: { label: "Subtype of an approved indication", short: "Subtype of approved", tone: "var(--v-null)" },
  none: { label: "Off-label: repurposing attempt", short: "Off-label", tone: "var(--v-not-tested)" },
} as const;

export const fmt = (n: number) => n.toLocaleString("en-US");
