import { createFileRoute } from "@tanstack/react-router";
import { isMissionTab, type MissionTab } from "@/modules/missions/lib/follow-up";
import MissionPage from "@/modules/missions/mission.page";

// `?tab=`: the part of the page a link opens it on. A press on a tab says so there too, so a reload stays where it was.
export const Route = createFileRoute("/missions/$missionId")({
  validateSearch: (search: Record<string, unknown>): { tab?: MissionTab } => (isMissionTab(search.tab) ? { tab: search.tab } : {}),
  component: MissionRoute,
});

function MissionRoute() {
  const { missionId } = Route.useParams();
  const { tab } = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <MissionPage
      key={missionId}
      missionId={missionId}
      {...(tab ? { tab } : {})}
      // In place: the page keeps its own tabs where they are (`useTabsInPlace`), and is not shown from its top.
      onTab={(next) => void navigate({ search: { tab: next }, replace: true, state: { inPlace: true } })}
    />
  );
}
