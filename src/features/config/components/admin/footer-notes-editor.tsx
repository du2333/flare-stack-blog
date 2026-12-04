import { ImageIcon, Plus, Trash2, X } from "lucide-react";
import { useFieldArray, useFormContext, useWatch } from "react-hook-form";
import { AdminFormRow } from "@/components/admin/admin-page";
import { Button } from "@/components/ui/button";
import { DragHandle } from "@/components/ui/drag-handle";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { OverlayUpload } from "@/features/config/components/admin/overlay-upload";
import { previewSrc } from "@/features/config/components/admin/preview-src";
import { newListItemIconPath } from "@/features/config/config.asset.schema";
import type { SystemConfig } from "@/features/config/config.schema";
import {
  FOOTER_NOTE_TEXT_MAX,
  FOOTER_NOTES_MAX,
  type FooterNote,
} from "@/features/config/utils/footer-notes";
import { canonicalizeNavHref } from "@/features/config/utils/nav-links";
import { m } from "@/paraglide/messages";
import { sortableRow, useNavSort } from "./use-nav-sort";
import "./footer-notes-editor.css";

type NavSorting = ReturnType<typeof useNavSort>;

/** A new row; the form drops its empty link and icon when it saves. */
const EMPTY_NOTE: Required<FooterNote> = { text: "", href: "", icon: "" };

/**
 * The Footer Notes of 「设置」 · 站点: a sortable list as the social links
 * are, each note its text, an optional link and an optional icon.
 */
export function FooterNotesEditor() {
  const { control } = useFormContext<SystemConfig>();
  const { fields, append, remove, move } = useFieldArray({
    control,
    name: "site.footerNotes",
  });
  const sorting = useNavSort(
    fields.map((field) => field.id),
    move,
  );
  const full = fields.length >= FOOTER_NOTES_MAX;

  return (
    <AdminFormRow
      label={m.settings_footer_notes_title()}
      description={
        <>
          {m.settings_footer_notes_hint({ max: FOOTER_NOTES_MAX })}
          <span className="site-sort-hint">{m.settings_nav_drag_hint()}</span>
        </>
      }
    >
      {fields.length > 0 ? (
        <div className="site-footer-notes">
          {fields.map((field, index) => (
            <FooterNoteRow
              key={field.id}
              id={field.id}
              index={index}
              sortable={fields.length > 1}
              sorting={sorting}
              onRemove={() => remove(index)}
            />
          ))}
        </div>
      ) : (
        <p className="site-footer-notes-hint">
          {m.settings_footer_notes_empty()}
        </p>
      )}
      <p className="site-footer-notes-hint">
        {m.settings_footer_notes_placeholders({
          year: "{year}",
          author: "{author}",
        })}
      </p>
      <div className="site-footer-notes-add">
        <Button
          variant="outline"
          size="sm"
          disabled={full}
          aria-describedby={full ? "site-footer-notes-limit" : undefined}
          icon={<Plus size={15} />}
          onClick={() => append({ ...EMPTY_NOTE })}
        >
          {m.settings_footer_notes_add()}
        </Button>
        {full ? (
          <span id="site-footer-notes-limit" className="site-footer-notes-hint">
            {m.settings_footer_notes_limit({ max: FOOTER_NOTES_MAX })}
          </span>
        ) : null}
      </div>
    </AdminFormRow>
  );
}

/**
 * One note: a handle, its icon, its text and remove; under them its link and
 * the icon's upload.
 */
function FooterNoteRow({
  id,
  index,
  sortable,
  sorting,
  onRemove,
}: {
  id: string;
  index: number;
  sortable: boolean;
  sorting: NavSorting;
  onRemove: () => void;
}) {
  const { control, register, setValue, formState } =
    useFormContext<SystemConfig>();
  const text = useWatch({ control, name: `site.footerNotes.${index}.text` });
  const icon = useWatch({ control, name: `site.footerNotes.${index}.icon` });
  const errors = formState.errors.site?.footerNotes?.[index];
  const error =
    errors?.text?.message ?? errors?.href?.message ?? errors?.icon?.message;
  const preview = previewSrc(icon);
  const hrefName = `site.footerNotes.${index}.href` as const;

  return (
    <div
      {...sortableRow(sorting, id)}
      className="site-footer-note site-nav-item"
    >
      <div className="site-footer-note-row">
        <DragHandle
          {...sorting.handleProps(id)}
          label={
            text?.trim()
              ? m.settings_footer_notes_drag_label({ name: text.trim() })
              : m.settings_footer_notes_drag_label_unnamed({
                  position: index + 1,
                })
          }
          title={m.settings_nav_drag_hint()}
          disabled={!sortable}
        />
        <span className="site-footer-note-icon" aria-hidden="true">
          {preview ? <img src={preview} alt="" /> : <ImageIcon size={16} />}
        </span>
        <Input
          {...register(`site.footerNotes.${index}.text`)}
          maxLength={FOOTER_NOTE_TEXT_MAX}
          aria-label={m.settings_footer_notes_text_label()}
          aria-invalid={errors?.text ? true : undefined}
          placeholder={m.settings_footer_notes_text_ph()}
        />
        <IconButton
          size="md"
          tone="danger"
          onClick={onRemove}
          label={m.settings_footer_notes_remove()}
        >
          <Trash2 size={16} />
        </IconButton>
      </div>
      <div className="site-footer-note-row site-footer-note-extra">
        <Input
          {...register(hrefName, {
            onBlur: (event) => {
              // A bare host gets https://, as the navigation links do.
              const next = canonicalizeNavHref(event.target.value);
              if (next !== event.target.value)
                setValue(hrefName, next, {
                  shouldDirty: true,
                  shouldValidate: true,
                });
            },
          })}
          aria-label={m.settings_footer_notes_href_label()}
          aria-invalid={errors?.href ? true : undefined}
          placeholder={m.settings_footer_notes_href_ph()}
        />
        <OverlayUpload
          name={`site.footerNotes.${index}.icon`}
          // A new file each time, so no other note's icon is overwritten.
          assetPath={() => newListItemIconPath("footer/")}
          accept=".svg,.png,.webp"
          variant="regular"
          label={
            icon ? m.settings_replace() : m.settings_footer_notes_icon_upload()
          }
        />
        {icon ? (
          <IconButton
            size="md"
            onClick={() =>
              setValue(`site.footerNotes.${index}.icon`, "", {
                shouldDirty: true,
              })
            }
            label={m.settings_footer_notes_icon_remove()}
          >
            <X size={16} />
          </IconButton>
        ) : null}
      </div>
      {error ? <p className="fuwari-form-field-error">{error}</p> : null}
    </div>
  );
}
