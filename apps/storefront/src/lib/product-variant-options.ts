import type { CatalogProduct } from "./catalog-product";

type Variant = CatalogProduct["variants"][number];

export function variantsForSelectedColor(
  variants: CatalogProduct["variants"],
  colorAttributeId?: string,
  selectedColor?: string,
) {
  if (!colorAttributeId || !selectedColor) return variants;
  return variants.filter((variant) =>
    variant.attributeValues.some(
      (value) =>
        value.productAttributeId === colorAttributeId && value.value === selectedColor,
    ),
  );
}

export function variantForOption(
  variants: Variant[],
  selected: Variant | undefined,
  attributeId: string,
  value: string,
) {
  const candidates = variants.filter((variant) =>
    variant.attributeValues.some(
      (entry) => entry.productAttributeId === attributeId && entry.value === value,
    ),
  );
  const matching = candidates.find((candidate) =>
    selected?.attributeValues
      .filter((entry) => entry.productAttributeId !== attributeId)
      .every((entry) =>
        candidate.attributeValues.some(
          (other) =>
            other.productAttributeId === entry.productAttributeId &&
            other.value === entry.value,
        ),
      ),
  );
  return matching ?? candidates.find((candidate) => candidate.inStock) ?? candidates[0];
}

export function needsVariantSelector(
  variants: CatalogProduct["variants"],
  optionAttributeIds: string[],
) {
  if (variants.length < 2) return false;
  const combinations = new Set<string>();
  for (const variant of variants) {
    const values = optionAttributeIds.map(
      (id) =>
        variant.attributeValues.find((value) => value.productAttributeId === id)?.value,
    );
    if (!values.length || values.some((value) => value === undefined)) return true;
    const combination = JSON.stringify(values);
    if (combinations.has(combination)) return true;
    combinations.add(combination);
  }
  return false;
}
