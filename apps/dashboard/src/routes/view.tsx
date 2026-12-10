import { createFileRoute } from "@tanstack/react-router";
import ViewPage from "@/modules/view/view.page";

/** `?src=` is the file's own address under the control API, `?name=` what it is called: a link to a file is this address. */
export const Route = createFileRoute("/view")({
  staticData: { fillsViewport: true },
  validateSearch: (search: Record<string, unknown>): { src: string; name: string } => ({ src: typeof search.src === "string" ? search.src : "", name: typeof search.name === "string" ? search.name : "" }),
  component: ViewRoute,
});

function ViewRoute() {
  const { src, name } = Route.useSearch();
  return <ViewPage key={src} src={src} name={name} />;
}
