import type { Manga } from "./types";

function normalizeTitle(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/đ/g, "d").trim().replace(/\s+/g, " ");
}

export function isAliasList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((alias) => typeof alias === "string");
}

export function cleanAliases(aliases: string[], title: string): string[] {
  const seen = new Set([title.trim().toLowerCase()]);
  return aliases.map((alias) => alias.trim()).filter((alias) => {
    const key = alias.toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function matchesMangaTitle(manga: Pick<Manga, "title" | "aliases">, query: string): boolean {
  const search = normalizeTitle(query);
  return [manga.title, ...(manga.aliases ?? [])].some((title) => normalizeTitle(title).includes(search));
}
