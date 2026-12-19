import { ORPCError } from "@orpc/client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { mediaInvalidReason } from "@/features/media/utils/media-invalid-reason";
import {
  contentTooLargeMessage,
  isContentTooLarge,
} from "@/features/posts/components/post-editor/post-editor.model";
import type {
  ImageProblem,
  ImportMarkdownError,
  UnsavedImage,
} from "@/features/posts/utils/import-markdown";
import { toast } from "@/lib/toast";
import { orpc, orpcClient } from "@/lib/orpc";
import { m } from "@/paraglide/messages";

// What an import answers names files and gives reasons, and comes after a wait
// the Admin may have looked away in: it stays longer than other toasts, and a
// long address wraps.
const IMPORT_TOAST = {
  duration: 12_000,
  classNames: {
    title: "wrap-anywhere",
    description: "wrap-anywhere whitespace-pre-line",
  },
};

const IMAGE_PROBLEMS: Record<ImageProblem, () => string> = {
  TYPE_MISMATCH: m.media_invalid_type_mismatch,
  EMPTY: m.admin_posts_import_image_empty,
  TOO_LARGE: m.media_validation_file_too_large,
};

/** An address short enough for a toast, with its end, the file name, kept. */
function shortAddress(address: string) {
  return address.length > 100
    ? `${address.slice(0, 50)}…${address.slice(-49)}`
    : address;
}

function imageName(src: string) {
  return /^data:/i.test(src) ? "data:image" : shortAddress(src);
}

/** The first few of `lines`, and how many more there are. */
function shortList(lines: Array<string>) {
  const rest = lines.length - 3;
  return [
    ...lines.slice(0, 3),
    ...(rest > 0 ? [m.admin_posts_import_more({ count: rest })] : []),
  ].join("\n");
}

function showImportError(error: ImportMarkdownError) {
  const { reason } = error;
  switch (reason) {
    case "DOCUMENT_INVALID":
      toast.error(m.admin_posts_import_invalid(), IMPORT_TOAST);
      return;
    case "SEVERAL_DOCUMENTS":
      toast.error(m.admin_posts_import_several(), IMPORT_TOAST);
      return;
    case "DOCUMENT_NOT_UTF8":
      toast.error(m.admin_posts_import_not_utf8(), {
        ...IMPORT_TOAST,
        description: m.admin_posts_import_not_utf8_desc(),
      });
      return;
    case "IMAGE_MISSING":
      toast.error(
        m.admin_posts_import_image_missing({ name: imageName(error.src) }),
        {
          ...IMPORT_TOAST,
          description: m.admin_posts_import_image_missing_desc(),
        },
      );
      return;
    case "IMAGE_REFUSED":
      toast.error(
        m.admin_posts_import_image_failed({ name: imageName(error.src) }),
        { ...IMPORT_TOAST, description: IMAGE_PROBLEMS[error.detail]() },
      );
      return;
    case "IMAGE_UPLOAD_FAILED":
      toast.error(
        m.admin_posts_import_image_failed({ name: imageName(error.src) }),
        {
          ...IMPORT_TOAST,
          description:
            mediaInvalidReason(error.cause) ??
            m.admin_posts_import_image_upload_failed(),
        },
      );
      return;
    default:
      reason satisfies never;
  }
}

/** Why the server did not take the draft of an imported article. */
function showImportedDraftError(error: unknown) {
  if (isContentTooLarge(error)) {
    toast.error(contentTooLargeMessage(error), IMPORT_TOAST);
    return;
  }
  if (error instanceof ORPCError && error.code === "CONTENT_IMAGE_NOT_FOUND") {
    const { images = [] } = (error.data ?? {}) as { images?: Array<string> };
    toast.error(m.admin_posts_import_images_not_found(), {
      ...IMPORT_TOAST,
      description: shortList(images.map(imageName)),
    });
    return;
  }
  if (error instanceof ORPCError && error.code === "CONTENT_LINK_INVALID") {
    const { links = [] } = (error.data ?? {}) as { links?: Array<string> };
    toast.error(m.admin_posts_import_links_invalid(), {
      ...IMPORT_TOAST,
      description: shortList(links.map(shortAddress)),
    });
    return;
  }
  toast.error(m.admin_posts_create_failed());
}

function unsavedImageReason(cause: unknown) {
  const code = cause instanceof ORPCError ? cause.code : null;
  if (code === "MEDIA_IMPORT_FAILED") {
    return m.admin_posts_import_unsaved_download();
  }
  if (code === "MEDIA_INVALID_URL") {
    return m.admin_posts_import_unsaved_address();
  }
  return mediaInvalidReason(cause) ?? m.admin_posts_import_unsaved_unknown();
}

function showUnsavedImages(images: Array<UnsavedImage>) {
  if (!images.length) return;
  const lines = images.map(({ src, cause }) =>
    m.admin_posts_import_unsaved_image({
      name: imageName(src),
      reason: unsavedImageReason(cause),
    }),
  );
  toast.warning(m.admin_posts_import_unsaved({ count: images.length }), {
    ...IMPORT_TOAST,
    description: shortList(lines),
  });
}

/**
 * Creates a Post and opens it in the editor: the sidebar's compose button,
 * the command palette, the overview and the Posts list all start here. With
 * files, the Post is the Markdown article among them, and it opens only if the
 * Admin is still on the Posts list.
 */
export function useCreatePost() {
  const navigate = useNavigate();
  const router = useRouter();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (files: Array<File> | void) => {
      if (!files) {
        const { id } = await orpcClient.posts.admin.create();
        return { id, importedTitle: null };
      }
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
        showImportError(result.error);
        return null;
      }
      const { post, unsavedImages } = result.data;
      const { id } = await orpcClient.posts.admin.create({ data: post });
      showUnsavedImages(unsavedImages);
      return { id, importedTitle: post.title };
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
      const open = () =>
        void navigate({
          to: "/admin/posts/edit/$id",
          params: { id: String(post.id) },
        });
      // An import can take a while; an Admin who went on to another page is not
      // pulled off it.
      const { pathname } = router.state.location;
      if (
        post.importedTitle === null ||
        pathname.replace(/\/$/, "") === "/admin/posts"
      ) {
        open();
        return;
      }
      toast.success(m.admin_posts_import_done({ title: post.importedTitle }), {
        ...IMPORT_TOAST,
        action: { label: m.admin_posts_import_open(), onClick: open },
      });
    },
    onError: (error, files) => {
      if (files) showImportedDraftError(error);
      else toast.error(m.admin_posts_create_failed());
    },
  });
}
