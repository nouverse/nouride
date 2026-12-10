/**
 * A link to one of Nouride's own files on the dashboard's preview page (`commons/lib/view.ts`): drawn where a link
 * used to open the file itself in a new tab.
 */

import { useRouter } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { viewPage } from "@/commons/lib/view";

export function ToView({ src, name, className, title, label, children }: { src: string; name: string; className?: string; title?: string; /** What it is called where it is drawn as an icon alone. */ label?: string; children: ReactNode }) {
  const router = useRouter({ warn: false }) as ReturnType<typeof useRouter> | undefined;
  const page = viewPage(src, name);
  return (
    <a
      href={`${(router?.basepath ?? "/dashboard").replace(/\/+$/, "")}${page}`}
      data-view
      {...(className ? { className } : {})}
      {...(title ? { title } : {})}
      {...(label ? { "aria-label": label } : {})}
      onClick={(event) => {
        // A plain click only: with a key held, or another button, the browser opens the page its own way.
        if (!router || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        void router.navigate({ href: page });
      }}
    >
      {children}
    </a>
  );
}
