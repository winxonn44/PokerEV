/**
 * Runs batches on worker threads, one slice of hands per thread.
 * Workers load TypeScript through tsx, the same way the CLI does.
 */
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { mergeResults, runBatch, slices, type BatchResult, type BatchSpec } from "./batch";

const TSX = pathToFileURL(createRequire(import.meta.url).resolve("tsx")).href;

/** Plays hands [0, hands) of `spec` on `workers` threads and merges the results. */
export async function runParallel(spec: Omit<BatchSpec, "from" | "to">, hands: number, workers: number): Promise<BatchResult> {
  const jobs = slices(hands, workers).map(
    ([from, to]) =>
      new Promise<BatchResult>((resolve, reject) => {
        const w = new Worker(new URL(import.meta.url), {
          workerData: { ...spec, from, to } satisfies BatchSpec,
          execArgv: ["--import", TSX],
        });
        w.once("message", resolve);
        w.once("error", reject);
        w.once("exit", (code) => code !== 0 && reject(new Error(`Worker exited with code ${code}`)));
      }),
  );
  return mergeResults(await Promise.all(jobs));
}

if (!isMainThread && parentPort && workerData) {
  parentPort.postMessage(runBatch(workerData as BatchSpec));
}
