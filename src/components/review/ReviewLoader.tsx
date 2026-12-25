"use client";

import dynamic from "next/dynamic";
import { Spinner } from "../ui";

const ReviewApp = dynamic(() => import("./ReviewApp").then((m) => m.ReviewApp), {
  ssr: false,
  loading: () => (
    <div className="paper-grid flex h-screen items-center justify-center gap-2 text-[13px] text-ink-faint">
      <Spinner /> Opening the diagram…
    </div>
  ),
});

export function ReviewLoader({ token }: { token: string }) {
  return <ReviewApp token={token} />;
}
