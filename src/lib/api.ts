"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { JobState } from "./types";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export async function api<T>(path: string, init?: { method?: string; body?: unknown; signal?: AbortSignal }): Promise<T> {
  const res = await fetch(path, {
    method: init?.method ?? (init?.body !== undefined ? "POST" : "GET"),
    headers: init?.body !== undefined ? { "content-type": "application/json" } : undefined,
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
    signal: init?.signal,
  });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    /* not JSON */
  }
  if (!res.ok) throw new ApiError((json as { error?: string } | null)?.error ?? `Error ${res.status}`, res.status);
  return json as T;
}

/** Loads data and reloads it on demand. */
export function useFetch<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(Boolean(path));
  const seq = useRef(0);

  const reload = useCallback(async () => {
    if (!path) return;
    const my = ++seq.current;
    setLoading(true);
    try {
      const value = await api<T>(path);
      if (my !== seq.current) return;
      setData(value);
      setError(null);
    } catch (e) {
      if (my !== seq.current) return;
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (my === seq.current) setLoading(false);
    }
  }, [path]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { data, error, loading, reload, setData };
}

/**
 * A background job on the server: start it and poll its state.
 * `run` returns the final state once the job has finished.
 */
export function useJob() {
  const [job, setJob] = useState<JobState | null>(null);
  const [starting, setStarting] = useState(false);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const run = useCallback(async (start: () => Promise<{ jobId: string }>): Promise<JobState> => {
    setStarting(true);
    setJob(null);
    try {
      const { jobId } = await start();
      setStarting(false);
      for (;;) {
        const { job: state } = await api<{ job: JobState }>(`/api/jobs/${jobId}`);
        if (alive.current) setJob(state);
        if (state.status !== "running") return state;
        await new Promise((r) => setTimeout(r, 900));
      }
    } catch (e) {
      const failed: JobState = {
        id: "",
        kind: "",
        status: "error",
        title: "",
        done: 0,
        total: 1,
        message: null,
        error: e instanceof Error ? e.message : String(e),
        result: null,
        createdAt: new Date().toISOString(),
        finishedAt: new Date().toISOString(),
      };
      if (alive.current) setJob(failed);
      return failed;
    } finally {
      if (alive.current) setStarting(false);
    }
  }, []);

  const reset = useCallback(() => setJob(null), []);
  const running = starting || job?.status === "running";
  return { job, running, run, reset };
}
