import { runJob, type Job } from './villageJobs.js';

/** Osobny wątek: pobiera pliki wsi, rozpakowuje je i liczy tablice siatek. */

export interface JobRequest {
  id: number;
  job: Job;
}

export type JobReply = { id: number; result: unknown } | { id: number; error: string };

/** Bufory tablic z wyniku. Przekazuje się je bez kopiowania. */
function buffersOf(value: unknown, found = new Set<ArrayBuffer>()): Set<ArrayBuffer> {
  if (ArrayBuffer.isView(value)) {
    if (value.buffer instanceof ArrayBuffer) {
      found.add(value.buffer);
    }
  } else if (value instanceof Map) {
    for (const item of value.values()) {
      buffersOf(item, found);
    }
  } else if (typeof value === 'object' && value !== null) {
    for (const item of Object.values(value)) {
      buffersOf(item, found);
    }
  }
  return found;
}

const post = (reply: JobReply, transfer: Transferable[] = []): void => {
  (self as unknown as Worker).postMessage(reply, transfer);
};

self.addEventListener('message', ({ data }: MessageEvent<JobRequest>) => {
  const { id, job } = data;
  runJob(job).then(
    (result) => {
      post({ id, result }, [...buffersOf(result)]);
    },
    (error: unknown) => {
      post({ id, error: error instanceof Error ? error.message : String(error) });
    },
  );
});
