/// <reference lib="webworker" />
import {
  OBJ_PARSE_CHUNK_BYTES,
  parseObjFromBlobInChunks,
  parseObjFromUint8Array,
  type ObjParseProgress,
  type ParsedObjBinaryResult,
} from '../utils/objStreamingParser';

export type ObjParserWorkerRequest =
  | {
      type: 'parse-blob';
      blob: Blob;
      chunkBytes?: number;
    }
  | {
      type: 'parse-buffer';
      buffer: ArrayBuffer;
      chunkBytes?: number;
    };

export type ObjParserWorkerMessage =
  | ({ type: 'progress' } & ObjParseProgress)
  | {
      type: 'done';
      result: Omit<ParsedObjBinaryResult, 'transferables'>;
    }
  | {
      type: 'error';
      message: string;
    };

const ctx = self as unknown as DedicatedWorkerGlobalScope;

ctx.onmessage = async (event: MessageEvent<ObjParserWorkerRequest>) => {
  const req = event.data;
  if (!req) return;

  try {
    const chunkBytes = req.chunkBytes ?? OBJ_PARSE_CHUNK_BYTES;
    const onProgress = (progress: ObjParseProgress) => {
      const msg: ObjParserWorkerMessage = { type: 'progress', ...progress };
      ctx.postMessage(msg);
    };

    const parsed =
      req.type === 'parse-blob'
        ? await parseObjFromBlobInChunks(req.blob, {
            chunkBytes,
            onProgress,
            progressIntervalMs: 120,
          })
        : parseObjFromUint8Array(new Uint8Array(req.buffer), {
            chunkBytes,
            onProgress,
            progressIntervalMs: 120,
          });

    const { transferables, ...serializableResult } = parsed;
    const doneMsg: ObjParserWorkerMessage = {
      type: 'done',
      result: serializableResult,
    };
    ctx.postMessage(doneMsg, transferables);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const errMsg: ObjParserWorkerMessage = { type: 'error', message };
    ctx.postMessage(errMsg);
  }
};
