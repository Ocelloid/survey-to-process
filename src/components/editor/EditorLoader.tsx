"use client";

import dynamic from "next/dynamic";
import { Spinner } from "../ui";

// bpmn-js works only in the browser, so the editor is not rendered on the server.
const Editor = dynamic(() => import("./Editor").then((m) => m.Editor), {
  ssr: false,
  loading: () => (
    <div className="paper-grid flex h-screen items-center justify-center gap-2 text-[13px] text-ink-faint">
      <Spinner /> Opening the editor…
    </div>
  ),
});

export function EditorLoader({ processId }: { processId: string }) {
  return <Editor processId={processId} />;
}
