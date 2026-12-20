import { createFileRoute } from "@tanstack/react-router";
import { mediaSearchSchema } from "@/features/media/media-search";
import { MEDIA_UPLOAD_ACTION } from "@/features/media/upload-action";
import { MediaLibrary } from "@/features/media/components/media-library";
import { MediaLibraryPageSkeleton } from "@/features/media/components/media-library/media-library-skeleton";
import { m } from "@/paraglide/messages";

export const Route = createFileRoute("/admin/media/")({
  ssr: false,
  validateSearch: mediaSearchSchema,
  component: MediaLibrary,
  pendingComponent: MediaLibraryPageSkeleton,
  pendingMs: 0,
  staticData: { primaryAction: MEDIA_UPLOAD_ACTION },
  loader: () => ({
    title: m.media_title(),
  }),
  head: ({ loaderData }) => ({
    meta: [
      {
        title: loaderData?.title,
      },
    ],
  }),
});
