/** Where a conversation would be and none is: the way back to the list on a phone, over what is said in its place. */

import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { ChevronLeft } from "lucide-react";

export function NoConversation({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-[4.25rem] shrink-0 items-center border-b border-base-content/[0.08] px-2 md:hidden">
        <Link to="/chat" className="btn btn-ghost btn-square size-11 rounded-[14px]" aria-label="Back to chats">
          <ChevronLeft size={22} aria-hidden="true" />
        </Link>
      </div>
      {children}
    </div>
  );
}
