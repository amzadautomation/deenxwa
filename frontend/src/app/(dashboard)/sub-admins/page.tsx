import { redirect } from "next/navigation";

/** Merged into the Team page — keep old links and bookmarks working. */
export default function LegacyTeamRedirect() {
  redirect("/team");
}
