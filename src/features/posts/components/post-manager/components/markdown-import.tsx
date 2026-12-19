import { FileUp, FolderOpen, Upload } from "lucide-react";
import { useRef, type ChangeEvent } from "react";
import { ActionMenu } from "@/components/ui/action-menu";
import { buttonClass } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { m } from "@/paraglide/messages";

export function MarkdownImport({
  disabled,
  onSelect,
}: {
  disabled: boolean;
  onSelect: (files: Array<File>) => void;
}) {
  const file = useRef<HTMLInputElement>(null);
  const folder = useRef<HTMLInputElement>(null);
  const select = (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    if (input.files?.length) onSelect(Array.from(input.files));
    input.value = "";
  };
  return (
    <>
      <ActionMenu
        label={m.admin_posts_import()}
        disabled={disabled}
        trigger={
          <>
            <Upload size={16} aria-hidden />
            {m.admin_posts_import()}
          </>
        }
        triggerClassName={buttonClass({ variant: "outline" })}
        items={[
          {
            label: m.admin_posts_import_file(),
            icon: FileUp,
            onSelect: () => file.current?.click(),
          },
          {
            label: m.admin_posts_import_folder(),
            icon: FolderOpen,
            onSelect: () => folder.current?.click(),
          },
        ]}
      />
      <Input ref={file} hidden type="file" accept=".md" onChange={select} />
      <Input
        ref={folder}
        hidden
        type="file"
        {...{ webkitdirectory: "" }}
        onChange={select}
      />
    </>
  );
}
