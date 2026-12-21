"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Modal } from "@/components/admin/ui";
import { getAuthData, putAuthData } from "@/lib/auth-client";

type Category = {
  id: string;
  name: string;
  isActive: boolean;
  tags: { id: string; groupName: string; label: string }[];
};

export function ProductClassification({
  product,
  onClose,
  onSaved,
}: {
  product: { id: string; name: string; categoryIds: string[]; tagIds: string[] };
  onClose: () => void;
  onSaved: () => void;
}) {
  const [categories, setCategories] = useState<Category[] | null>(null);
  const [selected, setSelected] = useState(product.categoryIds);
  const [tags, setTags] = useState(product.tagIds);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    getAuthData<Category[]>("/categories/manage")
      .then((data) => {
        if (active) setCategories(data);
      })
      .catch((caught: unknown) => {
        if (active)
          setError(
            caught instanceof Error ? caught.message : "Could not load categories.",
          );
      });
    return () => {
      active = false;
    };
  }, []);

  async function save(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      await putAuthData(`/products/${product.id}/classification`, {
        categoryIds: selected,
        tagIds: tags,
      });
      onSaved();
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Could not save product classification.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title={`Categories and attributes: ${product.name}`}
      description="Choose the product’s categories and matching tags."
      onClose={onClose}
      width="max-w-3xl"
    >
      <form className="space-y-4 p-5" onSubmit={save}>
        {!categories && !error && <p role="status">Loading categories…</p>}
        {categories?.length === 0 && <p>No categories available.</p>}
        {categories?.map((category) => (
          <fieldset key={category.id} className="rounded-lg border p-3">
            <label className="flex items-center gap-2 font-semibold">
              <input
                type="checkbox"
                checked={selected.includes(category.id)}
                onChange={(event) => {
                  if (event.target.checked)
                    setSelected((current) => [...current, category.id]);
                  else {
                    setSelected((current) =>
                      current.filter((id) => id !== category.id),
                    );
                    setTags((current) =>
                      current.filter(
                        (id) => !category.tags.some((tag) => tag.id === id),
                      ),
                    );
                  }
                }}
              />
              {category.name}
              {!category.isActive && " (inactive)"}
            </label>
            {selected.includes(category.id) && category.tags.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-3">
                {category.tags.map((tag) => (
                  <label key={tag.id} className="flex items-center gap-1 text-sm">
                    <input
                      type="checkbox"
                      checked={tags.includes(tag.id)}
                      onChange={(event) =>
                        setTags((current) =>
                          event.target.checked
                            ? [...current, tag.id]
                            : current.filter((id) => id !== tag.id),
                        )
                      }
                    />
                    {tag.groupName}: {tag.label}
                  </label>
                ))}
              </div>
            )}
          </fieldset>
        ))}
        {error && (
          <p role="alert" className="text-sm text-rose-700">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className="rounded border px-4 py-2" onClick={onClose}>
            Cancel
          </button>
          <button
            disabled={!categories || saving}
            className="rounded bg-[#273c31] px-4 py-2 text-white disabled:opacity-50"
          >
            {saving ? "Saving…" : "Save classification"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
