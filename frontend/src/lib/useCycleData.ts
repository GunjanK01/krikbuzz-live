import { useEffect, useState } from "react";

export function useCycleData<T extends { cycle: number }>(
  request: ((signal: AbortSignal) => Promise<T>) | null,
  cycle: number,
  revision: number,
) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!request) return;
    const controller = new AbortController();
    void request(controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      if (result.cycle === cycle) setData(result);
      setError("");
    }, (error: unknown) => {
      if (!controller.signal.aborted) {
        setError(error instanceof Error ? error.message : "Could not load match data.");
      }
    });
    return () => controller.abort();
  }, [request, cycle, revision, retry]);

  return { data, error, reload: () => setRetry((value) => value + 1) };
}
