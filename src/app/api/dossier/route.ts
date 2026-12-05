import { buildDossier, TargetNotFound } from "@/lib/dossier";
import type { ProgressEvent } from "@/lib/types";
import { UpstreamError } from "@/lib/sources/http";

/** Large drug searches page through ~3,000 trials. Give them room on serverless platforms. */
export const maxDuration = 60;

/**
 * GET /api/dossier?drug=…&condition=… (or target=… in place of drug)
 *
 * Streams newline-delimited JSON: zero or more {type:"progress"} events, then one or two
 * {type:"result"} events (or an {type:"error"}). The first result can be a preview sent before
 * the PubMed check; the last one is final. Streaming keeps the UI honest about what is
 * happening during multi-second registry pulls.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const drug = url.searchParams.get("drug");
  const condition = url.searchParams.get("condition");
  const target = url.searchParams.get("target");

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (e: ProgressEvent) => controller.enqueue(encoder.encode(JSON.stringify(e) + "\n"));
      try {
        const dossier = await buildDossier(
          { drug, condition, target },
          (step, detail) => send({ type: "progress", step, detail }),
          (preview) => send({ type: "result", dossier: preview }),
        );
        send({ type: "result", dossier });
      } catch (e) {
        send({
          type: "error",
          message: (e as Error).message || "Something went wrong.",
          retryable: e instanceof UpstreamError,
          candidates: e instanceof TargetNotFound ? e.candidates : undefined,
        });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "content-type": "application/x-ndjson; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
