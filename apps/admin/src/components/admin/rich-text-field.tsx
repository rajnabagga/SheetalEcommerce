"use client";

import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Link from "@tiptap/extension-link";
import { TableKit } from "@tiptap/extension-table";
import Image from "@tiptap/extension-image";
import { Color, TextStyle } from "@tiptap/extension-text-style";
import { useEffect, useRef, useState } from "react";
import { prepareImage } from "@/lib/prepare-image";

export type RichTextValue = { text: string; html: string | null };

export function RichTextField({
  label,
  value,
  onChange,
  enableTablesAndLinks = false,
  onUploadingChange,
  disabled = false,
}: {
  label: string;
  value: RichTextValue;
  onChange: (value: RichTextValue) => void;
  enableTablesAndLinks?: boolean;
  onUploadingChange?: (uploading: boolean) => void;
  disabled?: boolean;
}) {
  const [linkUrl, setLinkUrl] = useState("");
  const [linkError, setLinkError] = useState("");
  const [textColor, setTextColor] = useState("#344054");
  const [imageAlt, setImageAlt] = useState("");
  const [imageError, setImageError] = useState("");
  const [uploading, setUploading] = useState(false);
  const imageInput = useRef<HTMLInputElement>(null);
  const editor = useEditor({
    immediatelyRender: false,
    injectCSS: false,
    extensions: [
      StarterKit.configure({ link: false }),
      ...(enableTablesAndLinks
        ? [
            TableKit,
            TextStyle,
            Color,
            Image.configure({ allowBase64: true }),
            Link.configure({ openOnClick: false, autolink: false, linkOnPaste: false }),
          ]
        : []),
    ],
    content: value.html ?? {
      type: "doc",
      content: value.text.split("\n").map((line) => ({
        type: "paragraph",
        ...(line ? { content: [{ type: "text", text: line }] } : {}),
      })),
    },
    editorProps: {
      attributes: {
        role: "textbox",
        "aria-label": label,
        "aria-multiline": "true",
        class:
          "min-h-36 whitespace-pre-wrap break-words p-3 text-sm text-[#344054] outline-none [&_img]:h-auto [&_img]:max-w-full [&_a]:text-blue-700 [&_a]:underline [&_h2]:text-lg [&_h2]:font-semibold [&_h3]:font-semibold [&_ol]:list-decimal [&_ol]:pl-5 [&_table]:w-full [&_table]:border-collapse [&_td]:min-w-20 [&_td]:border [&_td]:p-2 [&_th]:min-w-20 [&_th]:border [&_th]:p-2 [&_th]:text-left [&_ul]:list-disc [&_ul]:pl-5",
      },
    },
    onUpdate: ({ editor: current }) => {
      const text = current.getText({ blockSeparator: "\n" });
      onChange({ text, html: current.isEmpty ? null : current.getHTML() });
    },
  });

  useEffect(() => {
    editor?.setEditable(!disabled && !uploading, false);
  }, [editor, disabled, uploading]);

  const controls = [
    { label: "Undo", action: () => editor?.chain().focus().undo().run(), text: "↶" },
    { label: "Redo", action: () => editor?.chain().focus().redo().run(), text: "↷" },
    {
      label: "Heading",
      action: () => editor?.chain().focus().toggleHeading({ level: 2 }).run(),
      text: "H2",
    },
    {
      label: "Subheading",
      action: () => editor?.chain().focus().toggleHeading({ level: 3 }).run(),
      text: "H3",
    },
    {
      label: "Bold",
      action: () => editor?.chain().focus().toggleBold().run(),
      text: "B",
    },
    {
      label: "Italic",
      action: () => editor?.chain().focus().toggleItalic().run(),
      text: "I",
    },
    {
      label: "Underline",
      action: () => editor?.chain().focus().toggleUnderline().run(),
      text: "U",
    },
    {
      label: "Strikethrough",
      action: () => editor?.chain().focus().toggleStrike().run(),
      text: "S",
    },
    {
      label: "Bulleted list",
      action: () => editor?.chain().focus().toggleBulletList().run(),
      text: "• List",
    },
    {
      label: "Numbered list",
      action: () => editor?.chain().focus().toggleOrderedList().run(),
      text: "1. List",
    },
    {
      label: "Quote",
      action: () => editor?.chain().focus().toggleBlockquote().run(),
      text: "Quote",
    },
    ...(enableTablesAndLinks
      ? [
          {
            label: "Insert table",
            action: () =>
              editor
                ?.chain()
                .focus()
                .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
                .run(),
            text: "Insert table",
          },
          {
            label: "Add table row",
            action: () => editor?.chain().focus().addRowAfter().run(),
            text: "+ Row",
          },
          {
            label: "Remove table row",
            action: () => editor?.chain().focus().deleteRow().run(),
            text: "− Row",
          },
          {
            label: "Add table column",
            action: () => editor?.chain().focus().addColumnAfter().run(),
            text: "+ Column",
          },
          {
            label: "Remove table column",
            action: () => editor?.chain().focus().deleteColumn().run(),
            text: "− Column",
          },
          {
            label: "Remove table",
            action: () => editor?.chain().focus().deleteTable().run(),
            text: "Remove table",
          },
          {
            label: "Remove link",
            action: () =>
              editor?.chain().focus().extendMarkRange("link").unsetLink().run(),
            text: "Remove link",
          },
        ]
      : []),
  ];

  return (
    <fieldset disabled={disabled || uploading} className="min-w-0">
      <p className="text-xs font-medium text-[#475467]">{label}</p>
      <div className="mt-1.5 rounded-lg border border-[#dfe4eb] bg-white">
        <div
          role="toolbar"
          aria-label={`${label} formatting`}
          className="flex flex-wrap gap-1 border-b border-[#dfe4eb] bg-[#f7f9fc] p-1"
        >
          {controls.map((control) => (
            <button
              key={control.label}
              type="button"
              aria-label={control.label}
              title={control.label}
              disabled={!editor}
              onMouseDown={(event) => event.preventDefault()}
              onClick={control.action}
              className="rounded px-2 py-1 text-xs text-[#344054] hover:bg-[#e8f0ea] disabled:opacity-50"
            >
              {control.text}
            </button>
          ))}
        </div>
        {enableTablesAndLinks && (
          <div className="flex flex-wrap items-end gap-2 border-b border-[#dfe4eb] p-2">
            <label className="grid gap-1 text-xs text-[#475467]">
              Text color
              <input
                type="color"
                aria-label={`${label} text color`}
                value={textColor}
                disabled={!editor || uploading}
                onChange={(event) => setTextColor(event.target.value)}
                className="h-9 w-12 cursor-pointer rounded border border-[#dfe4eb] bg-white p-1"
              />
            </label>
            <button
              type="button"
              disabled={!editor || uploading}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => editor?.chain().focus().setColor(textColor).run()}
              className="h-9 rounded border border-[#dfe4eb] px-3 text-xs hover:bg-[#e8f0ea] disabled:opacity-50"
            >
              Apply color
            </button>
            <button
              type="button"
              disabled={!editor || uploading}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => editor?.chain().focus().unsetColor().run()}
              className="h-9 rounded border border-[#dfe4eb] px-3 text-xs hover:bg-[#e8f0ea] disabled:opacity-50"
            >
              Reset color
            </button>
            <label className="grid gap-1 text-xs text-[#475467]">
              Image alternative text
              <input
                type="text"
                maxLength={180}
                value={imageAlt}
                disabled={uploading}
                onChange={(event) => setImageAlt(event.target.value)}
                className="h-9 rounded border border-[#dfe4eb] px-2 text-sm"
              />
            </label>
            <button
              type="button"
              disabled={!editor || uploading}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => imageInput.current?.click()}
              className="h-9 rounded bg-[#273c31] px-3 text-xs font-semibold text-white disabled:opacity-50"
            >
              {uploading ? "Preparing image..." : "Insert image"}
            </button>
            <input
              ref={imageInput}
              type="file"
              accept="image/*"
              hidden
              aria-label={`${label} image file`}
              disabled={!editor || uploading}
              onChange={async (event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (!file || !editor) return;
                setImageError("");
                setUploading(true);
                onUploadingChange?.(true);
                try {
                  const src = await prepareImage(file, "jpeg", { fitToLimit: true });
                  if (editor.isDestroyed) return;
                  if (editor.getHTML().length + src.length + 2000 > 2_000_000) {
                    throw new Error(
                      "This content is too large. Remove an image before adding another.",
                    );
                  }
                  if (!editor.chain().focus().setImage({ src, alt: imageAlt }).run()) {
                    throw new Error("Could not insert the image at this position.");
                  }
                  setImageAlt("");
                } catch (error) {
                  setImageError(
                    error instanceof Error
                      ? error.message
                      : "Could not insert the image.",
                  );
                } finally {
                  setUploading(false);
                  onUploadingChange?.(false);
                }
              }}
            />
            {imageError && (
              <p role="alert" className="w-full text-xs text-rose-700">
                {imageError}
              </p>
            )}
          </div>
        )}
        {enableTablesAndLinks && (
          <div className="flex flex-wrap items-end gap-2 border-b border-[#dfe4eb] p-2">
            <label className="flex-1 text-xs text-[#475467]">
              Link URL (select text first)
              <input
                type="text"
                value={linkUrl}
                onChange={(event) => {
                  setLinkUrl(event.target.value);
                  setLinkError("");
                }}
                placeholder="/shipping-policy or https://example.com"
                className="mt-1 h-9 w-full rounded border border-[#dfe4eb] px-2 text-sm"
              />
            </label>
            <button
              type="button"
              disabled={!editor}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                const url = linkUrl.trim();
                let valid = url.startsWith("/") && !url.startsWith("//");
                if (!valid) {
                  try {
                    const parsed = new URL(url);
                    valid = parsed.protocol === "https:" || parsed.protocol === "http:";
                  } catch {
                    valid = false;
                  }
                }
                if (!valid) {
                  setLinkError("Enter a site path or an HTTP(S) URL.");
                } else if (
                  !editor ||
                  (editor.state.selection.empty && !editor.isActive("link"))
                ) {
                  setLinkError("Select text in the editor first.");
                } else {
                  editor
                    .chain()
                    .focus()
                    .extendMarkRange("link")
                    .setLink({ href: url })
                    .run();
                  setLinkUrl("");
                  setLinkError("");
                }
              }}
              className="h-9 rounded border border-[#dfe4eb] px-3 text-xs hover:bg-[#e8f0ea] disabled:opacity-50"
            >
              Apply link
            </button>
            {linkError && (
              <p role="alert" className="w-full text-xs text-rose-700">
                {linkError}
              </p>
            )}
          </div>
        )}
        <EditorContent editor={editor} />
      </div>
    </fieldset>
  );
}
