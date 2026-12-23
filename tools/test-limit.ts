// Node's test timeout needs the test thread to yield. A separate clock can stop
// even a synchronous spin. Only arm it inside the runner's isolated file process.
import { writeSync } from "node:fs";
import { Worker, isMainThread, workerData } from "node:worker_threads";

if (isMainThread && process.env.NODE_TEST_CONTEXT === "child-v8") {
  const limit = Number(process.execArgv.findLast((arg) => arg.startsWith("--test-timeout="))?.split("=")[1]);
  if (!(limit > 0)) throw new Error("Expected --test-timeout in milliseconds");
  new Worker(new URL(import.meta.url), { execArgv: [], workerData: { limit, file: process.argv[1] } }).unref();
} else if (!isMainThread && import.meta.main) {
  const { limit, file } = workerData;
  setTimeout(() => {
    writeSync(2, `Test file timed out after ${limit} ms: ${file}\n`);
    process.kill(process.pid, "SIGKILL");
  }, limit);
}
