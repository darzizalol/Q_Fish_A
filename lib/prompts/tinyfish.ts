import type { RepoDigest } from "@/lib/qa/types";

export function buildInitialTinyFishGoal(params: {
  targetUrl: string;
  repoDigest: RepoDigest | null;
}) {
  const repoContext = params.repoDigest
    ? `
Public repo hints:
- Package name: ${params.repoDigest.packageName ?? "unknown"}
- Package manager: ${params.repoDigest.packageManager ?? "unknown"}
- Route hints: ${params.repoDigest.routeHints.join(", ") || "none found"}
- Component hints: ${params.repoDigest.componentHints.join(", ") || "none found"}
- Scripts: ${params.repoDigest.scripts.join(", ") || "none found"}
- README excerpt:
${params.repoDigest.readmeExcerpt ?? "No README available"}
`
    : "No repository digest was available.";

  return `
Act as a chaotic Frontend QA Engineer. Navigate ${params.targetUrl} like an adversarial tester trying to break layout, interactions, responsiveness, empty states, navigation, and forms.

Testing directives:
- Click suspicious or important CTAs, navigation, modals, tabs, drawers, accordions, and menus.
- Try invalid or annoying input values.
- Look for overlapping elements, clipped text, broken loading states, console-visible error indicators, dead buttons, and missing feedback.
- Watch for non-200 or failed network behavior if the page exposes that context.
- Capture clear evidence for any issue you find.
- Return structured findings with screenshots when possible.

${repoContext}
`;
}

export function buildFollowUpTinyFishGoal(params: {
  previousGoal: string;
  nextGoal: string;
  iterationNumber: number;
}) {
  return `
Continue the autonomous QA session.

Previous goal:
${params.previousGoal}

Refined focus for iteration ${params.iterationNumber}:
${params.nextGoal}

Stay adversarial and search for deeper regressions rather than repeating the same exact interaction path.
`;
}
