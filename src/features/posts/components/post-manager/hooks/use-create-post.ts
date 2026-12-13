import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "@/lib/toast";
import { orpc, orpcClient } from "@/lib/orpc";
import { m } from "@/paraglide/messages";

/**
 * Creates a Post and opens it in the editor: the sidebar's compose button,
 * the command palette, the overview and the Posts list all start here.
 */
export function useCreatePost() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (files: Array<File> | void) => {
      if (!files) return orpcClient.posts.admin.create();
      const { importMarkdown } =
        await import("@/features/posts/utils/import-markdown");
      const result = await importMarkdown(
        files,
        (source) =>
          typeof source === "string"
            ? orpcClient.media.importFromUrl({ url: source })
            : orpcClient.media.upload({ image: source }),
        window.location.origin,
      );
      if (result.error) {
        toast.error(
          result.error === "document"
            ? m.admin_posts_import_invalid()
            : m.admin_posts_import_image({
                name: result.src.startsWith("data:")
                  ? "data:image"
                  : result.src.slice(0, 120),
              }),
        );
        return null;
      }
      return orpcClient.posts.admin.create({ data: result.data });
    },
    onSettled: (_, _error, files) => {
      if (files)
        void queryClient.invalidateQueries({ queryKey: orpc.media.key() });
    },
    onSuccess: (post) => {
      if (!post) return;
      void queryClient.invalidateQueries({
        queryKey: orpc.posts.admin.list.key(),
      });
      void queryClient.invalidateQueries({
        queryKey: orpc.dashboard.overview.key(),
      });
      void navigate({
        to: "/admin/posts/edit/$id",
        params: { id: String(post.id) },
      });
    },
    onError: () => toast.error(m.admin_posts_create_failed()),
  });
}
