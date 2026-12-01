/**
 * The link to the source code of the running version (AGPL-3.0: whoever uses the app over the
 * network has the right to it). The address comes from the server (SOURCE_URL), known before the
 * login; without a server (offline) the project's own.
 */
import { CodeIcon } from "lucide-react";
import { DEFAULT_SOURCE_URL } from "@bridge/core/project";
import { cn } from "@/lib/utils";

let url = DEFAULT_SOURCE_URL;
/** the address the server sent (GET /api/auth/me) */
export function setSourceUrl(u: string | undefined) {
  if (u) url = u;
}

export function SourceLink({ className }: { className?: string }) {
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className={cn("hover:text-foreground inline-flex items-center gap-2 font-medium underline-offset-4 hover:underline", className)}>
      <CodeIcon className="size-3.5" /> Codice sorgente (AGPL-3.0)
    </a>
  );
}
