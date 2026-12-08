import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/r2-storage")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { handleR2StorageRequest } = await import("@/lib/r2-storage.server");
        return handleR2StorageRequest(request);
      },
    },
  },
});
