import { Extension } from "@tiptap/core";
import type { Editor } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import {
  externalDropFiles,
  trackInPageDrags,
} from "@/hooks/use-external-file-drop";

export interface ExternalFileDropOptions {
  allowedMimeTypes: ReadonlyArray<string>;
  onDrop: (editor: Editor, files: Array<File>, pos: number) => void;
}

/**
 * Hands the editor image files dropped from outside the page. Tiptap's own
 * FileHandler would take a picture dragged from elsewhere on the editor's page
 * for a file too (the browser puts it into the drag), so it takes paste only
 * and this does the drop through `externalDropFiles`.
 *
 * A drag that began in this page (an image block moved inside the editor, a
 * picture in a panel beside it) is never taken: it returns false, and
 * ProseMirror does what it does for the drag.
 */
export const ExternalFileDrop = Extension.create<ExternalFileDropOptions>({
  name: "externalFileDrop",

  addOptions() {
    return {
      allowedMimeTypes: [],
      onDrop: () => {},
    };
  },

  addProseMirrorPlugins() {
    const { editor } = this;
    const { allowedMimeTypes, onDrop } = this.options;

    return [
      new Plugin({
        key: new PluginKey("externalFileDrop"),
        view: () => ({ destroy: trackInPageDrags() }),
        props: {
          handleDrop(view, event) {
            const files = externalDropFiles(event);
            if (!files) return false;
            const accepted = files.filter((file) =>
              allowedMimeTypes.includes(file.type),
            );
            if (accepted.length === 0) return false;

            const at = view.posAtCoords({
              left: event.clientX,
              top: event.clientY,
            });
            event.preventDefault();
            event.stopPropagation();
            onDrop(editor, accepted, at?.pos ?? 0);
            return true;
          },
        },
      }),
    ];
  },
});
