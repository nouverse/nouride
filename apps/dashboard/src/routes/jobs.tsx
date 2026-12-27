import { createFileRoute, useParams } from "@tanstack/react-router";
import JobsPage from "@/modules/jobs/index.page";
import { parseJobsSearch } from "@/modules/jobs/lib/job";

/**
 * Helpers, under `/jobs` and `/jobs/<id>`: one page for both, since it shows the one that is open beside the list. The
 * two routes under it are addresses and draw nothing. `?tab=` and `?agent=` narrow the list.
 */
export const Route = createFileRoute("/jobs")({
  validateSearch: parseJobsSearch,
  component: JobsRoute,
});

function JobsRoute() {
  const search = Route.useSearch();
  const { jobId } = useParams({ strict: false });
  return <JobsPage search={search} {...(jobId ? { jobId } : {})} />;
}
